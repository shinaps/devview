import { chromium } from "playwright-core"
import { chromes } from "../packages/cli/src/image.ts"
export async function launch() {
  let cause
  for (const opts of chromes({ preferShell: true })) {
    // 同時に開く検査ページの V8 ヒープを小さく保つ。利用者の Chrome の設定は変えない。
    const b = await chromium.launch({ ...opts, args: ["--js-flags=--optimize-for-size"] }).catch((e) => void (cause = e))
    if (b) {
      // 画像 CLI と操作検査のレンダリング環境をそろえる。
      if (opts.executablePath) process.env.DEVVIEW_CHROME = opts.executablePath
      return b
    }
  }
  throw new Error("Chrome を起動できません。DEVVIEW_CHROME に実行ファイルのパスを入れてください", { cause })
}
