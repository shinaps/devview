import { chromium } from "playwright-core"
import { chromes } from "../packages/cli/src/image.ts"
export async function launch() {
  let cause
  for (const opts of chromes()) {
    const b = await chromium.launch(opts).catch((e) => void (cause = e))
    if (b) return b
  }
  throw new Error("Chrome を起動できません。DEVVIEW_CHROME に実行ファイルのパスを入れてください", { cause })
}
