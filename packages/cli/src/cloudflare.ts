import { launch, type BrowserWorker } from "@cloudflare/puppeteer"
// scripts/bundle.ts で配布版の HTML を読み込む。
declare const template: string
import { prepare, drawReport, clipForReport } from "./report.js"
import type { RenderInput } from "./render-types.js"
export type { Panel, RenderInput } from "./render-types.js"

/** Cloudflare Browser Run のバインディングで描画する。入力の誤りはブラウザを借りる前に返す。 */
export async function render(input: RenderInput, binding: BrowserWorker): Promise<Uint8Array<ArrayBuffer>> {
  const { report, format } = prepare(input)
  const browser = await launch(binding)
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 880, height: 640 })
    // ビューアとデータを分けて渡す。外部ページの読み込みや、集計結果の HTML への埋め込みは不要。
    await page.setOfflineMode(true)
    await page.setContent(template.replace("<head>", "<head><script>window.__devviewBatch=true</script>"))
    const size = await page.evaluate(drawReport, report)
    return (await page.screenshot({ type: format, captureBeyondViewport: true, clip: clipForReport(size) })) as Uint8Array<ArrayBuffer>
  } finally {
    await browser.close()
  }
}
