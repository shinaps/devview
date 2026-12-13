import { readdirSync, realpathSync, statSync, watch } from "node:fs"
import { join, sep } from "node:path"
import { assetsOf, documentFile, isSpecFile, pageIndex } from "./documents.js"

// 同じ長さの上書きと、一時ファイルを置き換える保存の両方を拾う。
function stamp(path: string) {
  try {
    const stat = statSync(path, { throwIfNoEntry: false })
    return stat && `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`
  } catch {
    return undefined
  }
}

export function watchDocuments(dir: string, pick: string | undefined, files: () => string[], reload: (file: string) => void, active = () => true) {
  const root = realpathSync(dir) + sep
  const sources = new Map<string, string | undefined>()
  const assets = new Map<string, Map<string, string | undefined>>()
  let directory: string | undefined

  // 本文を保存したときだけ参照先を読み直す。まだ存在しない画像も残し、後でフォルダごと追加されても反映する。
  const references = (file: string, pages: ReturnType<typeof pageIndex>) => {
    const paths = new Map<string, string | undefined>()
    for (const path of assetsOf(file, pages)) {
      if (!path.startsWith(dir + sep)) continue
      paths.set(path, imageStamp(path))
    }
    return paths
  }
  function imageStamp(path: string) {
    try {
      return realpathSync(path).startsWith(root) ? stamp(path) : undefined
    } catch {
      return undefined
    }
  }

  const changed = new Set<string>()
  function scan(initial = false) {
    const current = stamp(dir)
    if (current !== directory) {
      const owner = pick && documentFile(pick)
      const names = new Set(
        (current ? readdirSync(dir) : [])
          .filter(isSpecFile)
          .map((name) => join(dir, name))
          .filter((path) => !owner || documentFile(path) === owner),
      )
      directory = current
      for (const path of sources.keys())
        if (!names.has(path)) {
          sources.delete(path)
          changed.add(documentFile(path))
        }
      for (const path of names) if (!sources.has(path)) sources.set(path, undefined)
    }
    for (const [path, before] of sources) {
      const now = stamp(path)
      if (now === before) continue
      sources.set(path, now)
      changed.add(documentFile(path))
    }
    if (initial || changed.size) {
      const docs = new Set(files())
      const pages = pageIndex()
      for (const file of assets.keys()) if (!docs.has(file)) assets.delete(file)
      for (const file of docs) if (changed.has(file) || !assets.has(file)) assets.set(file, references(file, pages))
    }
    if (initial) return changed.clear()
    for (const [file, paths] of assets)
      for (const [path, before] of paths) {
        const now = imageStamp(path)
        if (now !== before) {
          paths.set(path, now)
          changed.add(file)
        }
      }
    for (const file of changed) {
      reload(file)
      changed.delete(file)
    }
  }

  // 一時的にフォルダが読めなくても、未通知の文書は次の走査に引き継ぐ。
  function refresh(initial = false) {
    try {
      scan(initial)
    } catch (error) {
      if (!(error instanceof Error && "code" in error)) throw error
    }
  }
  refresh(true)
  // 通知は低遅延のきっかけにだけ使う。高負荷時の通知漏れとサブフォルダの画像は、
  // プレビューを開いている間だけ補う。リポジトリ全体を再帰的に監視しない。
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(dir, (_, name) => {
    if ((name && !isSpecFile(name)) || timer) return
    timer = setTimeout(() => {
      timer = undefined
      refresh()
    }, 80)
  })
  watcher.on("error", () => watcher.close())
  const interval = setInterval(() => {
    if (active() && !timer) refresh()
  }, 750)
  return () => {
    watcher.close()
    clearTimeout(timer)
    clearInterval(interval)
  }
}
