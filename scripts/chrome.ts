import { chromium } from "playwright-core"
import { chromes } from "../packages/cli/src/image.ts"
export async function launch() {
  let cause
  for (const opts of chromes({ preferShell: true })) {
    // 短時間で閉じる検査ページでは V8 の上位コンパイラの費用を回収できない。
    const b = await chromium.launch({ ...opts, args: ["--js-flags=--no-opt"] }).catch((e) => void (cause = e))
    if (b) {
      // 画像 CLI と操作検査のレンダリング環境をそろえる。
      if (opts.executablePath) process.env.DEVVIEW_CHROME = opts.executablePath
      return b
    }
  }
  throw new Error("Chrome を起動できません。DEVVIEW_CHROME に実行ファイルのパスを入れてください", { cause })
}
