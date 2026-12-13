import { launch, type BrowserWorker } from "@cloudflare/puppeteer"
// scripts/bundle.ts で配布版の HTML を読み込む。
declare const template: string
import { renderQueue } from "./render-queue.js"
import { type prepare, drawReport, clipForReport } from "./report.js"
import type { RenderInput } from "./render-types.js"
export type { Panel, RenderInput } from "./render-types.js"

/** 同じ Worker の一回の呼び出し内で共有する。処理の最後に close() する。 */
export function createRenderer(binding: BrowserWorker) {
  return renderQueue<Uint8Array<ArrayBuffer>>(async () => {
    const browser = await launch(binding)
    try {
      const page = await browser.newPage()
      await page.setViewport({ width: 880, height: 640 })
      // ビューアとデータを分けて渡す。外部ページの読み込みや、集計結果の HTML への埋め込みは不要。
      await page.setOfflineMode(true)
      await page.setContent(template.replace("<head>", "<head><script>window.__devviewBatch=true</script>"))
      return {
        close: () => browser.close(),
        async draw({ report, format }: ReturnType<typeof prepare>) {
          const size = await page.evaluate(drawReport, report)
          return (await page.screenshot({ type: format, captureBeyondViewport: true, clip: clipForReport(size) })) as Uint8Array<ArrayBuffer>
        },
      }
    } catch (error) {
      await browser.close()
      throw error
    }
  })
}

export async function render(input: RenderInput, binding: BrowserWorker): Promise<Uint8Array<ArrayBuffer>> {
  const renderer = createRenderer(binding)
  try {
    return await renderer.render(input)
  } finally {
    await renderer.close()
  }
}
