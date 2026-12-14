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

/**
 * 文書が空のままのとき、保存の途中ではなく空にしたとみなすまでの長さ(ms)。切り詰めてから書くまでの間(150ms でも途中を読まないことを確かめた)より長くし、
 * わざと空にした文書の反映だけは、反映の上限(300ms)を少し越えてよいとする
 */
const EMPTY_WAIT = 300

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
  /** 空になったのを見た時刻(文書ごと) */
  const emptySince = new Map<string, number>()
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
          emptySince.delete(path)
          changed.add(documentFile(path))
        }
      for (const path of names) if (!sources.has(path)) sources.set(path, undefined)
    }
    for (const [path, before] of sources) {
      const now = stamp(path)
      if (now === before) continue
      // 空の文書は、切り詰めてから書く保存の途中とみなし、書き終えるのを待つ(読むと誤りの表示が一瞬出る)。
      // 通知をまとめる待ちは反映を急ぐため短く、書くまでに間のある保存ではその途中を読む。EMPTY_WAIT の間も空なら空の文書として読む
      // stamp の最後の欄は大きさ
      if (now?.endsWith(":0")) {
        const since = emptySince.get(path) ?? performance.now()
        emptySince.set(path, since)
        if (performance.now() - since < EMPTY_WAIT) continue
      }
      emptySince.delete(path)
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
  // 1回の保存で続けて届く通知(切り詰めと書き込み、置き換え)をまとめる待ち。保存から画面の反映までの目標(150ms)に
  // 直接足されるので短くする。途中まで書かれた内容を読んでも、続きの書き込みで印が変わり、次の通知で読み直す。
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(dir, (_, name) => {
    if ((name && !isSpecFile(name)) || timer) return
    timer = setTimeout(() => {
      timer = undefined
      refresh()
    }, 15)
  })
  watcher.on("error", () => watcher.close())
  // macOS の通知は数百ms遅れて届くことがあり、その間の反映はこの確認の間隔で決まる(1回の反映の上限 300ms に収める)。
  // 1回の確認は文書と画像の stat だけで、変わったときにしか読み直さない。
  const interval = setInterval(() => {
    if (active() && !timer) refresh()
  }, 100)
  return () => {
    watcher.close()
    clearTimeout(timer)
    clearInterval(interval)
  }
}
