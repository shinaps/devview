import { existsSync } from "node:fs"
import { basename } from "node:path"
import type { SpecSummary } from "@shinaps/devview-schema"
import { documentFile, load, specFiles, type Loaded } from "./documents.js"

/** serve 一つにつき一つの名前帳。本文や画像は保存後に古いものを返さないよう、リクエストをまたいで保持しない。 */
export function documentLibrary(dir: string, pick?: string) {
  const files = () => (pick ? specFiles(documentFile(pick)) : specFiles(dir))
  // 書きかけの JSON でも URL と選択中の題名を変えない。
  const names = new Map<string, { id: string; title: string }>()
  const known = (file: string) => names.get(file) ?? { id: basename(file).replace(/\.(json|md)$/, ""), title: basename(file) }
  function read(file: string) {
    const doc = load(file)
    if (doc.spec) {
      const { id, title } = doc.spec.feature
      names.set(file, { id, title })
    }
    return doc
  }
  // 一覧・単独取得・保存通知で同じ識別子を使う。補った名前が別の文書の id と一致する場合も上書きしない。
  function keys(paths: string[]) {
    const byId = new Map<string, string>()
    for (const file of paths) {
      let { id } = known(file)
      while (byId.has(id)) id += ` (${basename(file)})`
      byId.set(id, file)
    }
    return byId
  }
  function scan() {
    const paths = files()
    const docs = new Map(paths.map((file) => [file, read(file)]))
    const documents = new Map<string, Loaded>()
    const specs: Required<SpecSummary>[] = []
    for (const [id, file] of keys(paths)) {
      const doc = docs.get(file)!
      documents.set(id, doc)
      specs.push({ id, file: basename(file), title: known(file).title, errors: doc.errors.length })
    }
    return { specs, documents }
  }
  // HTML 保存や個別取得では、名前が変わっていなければ他の文書を読み直さない。
  function one(id: string) {
    const paths = files()
    const file = keys(paths).get(id)
    if (file) {
      const doc = read(file)
      if (keys(paths).get(id) === file) return doc
    }
    return scan().documents.get(id)
  }
  function refresh(file: string) {
    const previous = known(file).id
    if (!existsSync(file)) {
      names.delete(file)
      return { ok: true, id: previous }
    }
    const doc = read(file)
    const id = [...keys(files())].find(([, f]) => f === file)?.[0] ?? known(file).id
    return { ok: doc.ok, id }
  }
  return { files, scan, one, refresh }
}
