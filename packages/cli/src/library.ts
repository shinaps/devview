import { existsSync } from "node:fs"
import { basename } from "node:path"
import type { SpecSummary } from "@shinaps/devview-schema"
import { documentFile, load, pageIndex, specFiles, type Loaded } from "./documents.js"

/** serve 一つにつき一つの名前帳。本文や画像は保存後に古いものを返さないよう、リクエストをまたいで保持しない。 */
export function documentLibrary(dir: string, pick?: string, onIssues?: (v: Loaded) => void) {
  const reported = new Map<string, string>()
  const files = () => (pick ? specFiles(documentFile(pick)) : specFiles(dir))
  // 書きかけの JSON でも URL と選択中の題名を変えない。
  const names = new Map<string, { id: string; title: string }>()
  const known = (file: string) => names.get(file) ?? { id: basename(file).replace(/\.(json|md)$/, ""), title: basename(file) }
  function read(file: string, pages = pageIndex()) {
    const doc = load(file, pages)
    if (onIssues && (doc.errors.length || doc.warnings.length)) {
      // 監視通知の直後にブラウザから同じ文書を取得しても、同じ診断は一度だけ出す。
      const signature = JSON.stringify([doc.errors, doc.warnings])
      if (reported.get(file) !== signature) onIssues(doc)
      reported.set(file, signature)
    } else reported.delete(file)
    if (doc.spec) {
      const { id, title } = doc.spec.feature
      names.set(file, { id, title })
    }
    return doc
  }
  // 一覧・単独取得・保存通知で同じ識別子を使う。補った名前が別の文書の id と一致する場合も上書きしない。
  function register(byId: Map<string, string>, file: string) {
    let { id } = known(file)
    while (byId.has(id)) id += ` (${basename(file)})`
    byId.set(id, file)
    return id
  }
  function keys(paths: string[]) {
    const byId = new Map<string, string>()
    for (const file of paths) register(byId, file)
    return byId
  }
  // 全件の検証結果と選んだ本文を一度の読み込みで揃える。
  // 画像を含む本文は、保存前と同じファイル名、指定 ID、先頭の順に候補を一つだけ残す。
  function scan(view?: { file?: string | null; id: string }) {
    const byId = new Map<string, string>()
    const specs: Required<SpecSummary>[] = []
    let selected: { id: string; file: string; doc: Loaded } | undefined
    const pages = pageIndex()
    for (const file of files()) {
      const doc = read(file, pages)
      const id = register(byId, file)
      const name = basename(file)
      specs.push({ id, file: name, title: known(file).title, errors: doc.errors.length })
      if (view && (!selected || name === view.file || (id === view.id && selected.file !== view.file))) selected = { id, file: name, doc }
    }
    return { specs, selected }
  }
  // HTML 保存や個別取得では、名前が変わっていなければ他の文書を読み直さない。
  function one(id: string) {
    const paths = files()
    const file = keys(paths).get(id)
    if (file) {
      const doc = read(file)
      if (keys(paths).get(id) === file) return doc
    }
    const { selected } = scan({ id })
    return selected?.id === id ? selected.doc : undefined
  }
  function refresh(file: string) {
    const previous = known(file).id
    if (!existsSync(file)) {
      names.delete(file)
      reported.delete(file)
      return { ok: true, id: previous }
    }
    const doc = read(file)
    const id = [...keys(files())].find(([, f]) => f === file)?.[0] ?? known(file).id
    return { ok: doc.ok, id }
  }
  return { files, scan, one, refresh }
}
