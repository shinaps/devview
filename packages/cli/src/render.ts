import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { Buffer } from "node:buffer"
import { launchBrowser } from "./image-browser.js"
import { VIEWER_DIST } from "./viewer.js"

import { renderQueue } from "./render-queue.js"
import { type prepare, drawReport, clipForReport } from "./report.js"
import type { RenderInput } from "./render-types.js"
export type { Panel, RenderInput } from "./render-types.js"

async function start() {
  const browser = await launchBrowser(true)
  try {
    const page = await browser.newPage({ viewport: { width: 880, height: 640 }, reducedMotion: "reduce" })
    await page.addInitScript("window.__devviewBatch=true")
    const url = pathToFileURL(join(VIEWER_DIST, "index.html")).href
    await page.route("**/*", (route) => (route.request().url() === url ? route.continue() : route.abort()))
    await page.goto(url)
    const client = await page.context().newCDPSession(page)
    return {
      close: () => browser.close(),
      async draw({ report, format }: ReturnType<typeof prepare>) {
        const size = await page.evaluate(drawReport, report)
        const { data } = await client.send("Page.captureScreenshot", { format, captureBeyondViewport: true, clip: clipForReport(size) })
        return Buffer.from(data, "base64")
      },
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}

/** 連続生成用。最後に close() を呼んで Chrome を終了する。 */
export function createRenderer() {
  return renderQueue<Buffer>(start)
}

// Promise.all でも Chrome のプロセス数を増やさない。最後の呼び出しが終わったら常駐させずに閉じる。
let active: ReturnType<typeof createRenderer> | undefined
let pending = 0
let closing: Promise<void> | undefined
/** 画像を1枚返す。既定は PNG。 */
export async function render(input: RenderInput): Promise<Buffer> {
  // 入力エラーで直ちに終了する呼び出しも、前の終了処理を上書きしない。
  if (closing) await closing
  const renderer = (active ??= createRenderer())
  pending++
  try {
    return await renderer.render(input)
  } finally {
    if (--pending === 0) {
      active = undefined
      closing = renderer.close()
      try {
        await closing
      } finally {
        closing = undefined
      }
    }
  }
}
