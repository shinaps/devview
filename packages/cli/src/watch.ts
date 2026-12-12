import { watch, existsSync, type FSWatcher } from "node:fs"
import { dirname, extname, resolve } from "node:path"
import { IMAGE_TYPES } from "@shinaps/devview-schema"
import { assetsOf, documentFile, ICON_TYPES, isSpecFile } from "./documents.js"

export function watchDocuments(dir: string, pick: string | undefined, files: () => string[], reload: (file: string) => void) {
  // 保存は続けて何度も来る(エディタの書き込みが複数回のイベントになる)ので、ファイルごとに少し待ってまとめる。
  // 待ちをファイルごとに分けるのは、続けて別のファイルを保存したとき、先のファイルの通知を消さないため
  const timers = new Map<string, NodeJS.Timeout>()
  const later = (key: string, fn: () => void) => {
    clearTimeout(timers.get(key))
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        fn()
      }, 80),
    )
  }
  /** 保存・削除されたファイル(絶対パス)に合わせて、読み直す文書を知らせる */
  const changedFile = (changed: string) => {
    const ext = extname(changed).toLowerCase()
    // 画像・アイコンを保存・削除したときは、それを貼った・使った文書を読み直す
    if (IMAGE_TYPES[ext] || ICON_TYPES[ext])
      return later(changed, () => {
        for (const f of files()) if (assetsOf(f).has(changed)) reload(f)
      })
    // 文書はフォルダの直下だけ
    if (dirname(changed) !== dir) return
    // 文書(.md)を保存したときは、同じ名前の .json があればそのデータと一緒に読み直す。ページ(<id>.<page>.md)はその文書を読み直す

    if (!isSpecFile(changed)) return
    const file = documentFile(changed)
    if (pick && documentFile(pick) !== file && changed !== pick && changed !== pick.replace(/\.md$/, ".json")) return
    later(file, () => {
      reload(file)
      if (pick) watchPicked()
    })
  }
  /**
   * ファイルを渡したときに見張るフォルダ(その文書のフォルダと、使う画像・icon のフォルダ。下のフォルダは見ない)。
   * ファイルそのものではなくフォルダを見張るのは、エディタが別名に書いて置き換える保存でも見失わないため。
   * フォルダの中のほかのファイルは changedFile で外す(文書のフォルダがリポジトリの根でも、node_modules まで見張らない)
   */
  const watchers = new Map<string, FSWatcher>()
  const watchPicked = () => {
    const want = new Set([dir, ...files().flatMap((f) => [...assetsOf(f)].map((a) => dirname(a)))])
    for (const [d, w] of watchers)
      if (!want.has(d)) {
        w.close()
        watchers.delete(d)
      }
    for (const d of want) {
      if (watchers.has(d) || !existsSync(d)) continue
      const w = watch(d, (_e, name) => name && changedFile(resolve(d, name)))
      // 見張るフォルダが消えても serve は止めない(次に文書を保存したときに合わせ直す)
      w.on("error", () => watchers.delete(d))
      watchers.set(d, w)
    }
  }
  if (pick) watchPicked()
  // フォルダを渡したときは、画像・アイコンを文書の下のフォルダにも置けるので、下のフォルダの保存も聞く
  else
    watchers.set(
      dir,
      watch(dir, { recursive: true }, (_e, name) => name && changedFile(resolve(dir, name))),
    )

  return () => {
    for (const w of watchers.values()) w.close()
    for (const t of timers.values()) clearTimeout(t)
  }
}
