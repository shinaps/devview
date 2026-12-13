import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { Buffer } from "node:buffer"
import { launchBrowser } from "./image-browser.js"
import { VIEWER_DIST } from "./viewer.js"

import { prepare, drawReport, clipForReport } from "./report.js"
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
    return { browser, page, client }
  } catch (error) {
    await browser.close()
    throw error
  }
}

/** 連続生成用。最後に close() を呼んで Chrome を終了する。 */
export function createRenderer() {
  let session: Awaited<ReturnType<typeof start>> | undefined
  let queue = Promise.resolve()
  let closed = false
  async function draw({ report, format }: ReturnType<typeof prepare>) {
    const { page, client } = (session ??= await start())
    try {
      const size = await page.evaluate(drawReport, report)
      const { data } = await client.send("Page.captureScreenshot", { format, captureBeyondViewport: true, clip: clipForReport(size) })
      return Buffer.from(data, "base64")
    } catch (error) {
      await dispose()
      throw error
    }
  }
  async function dispose() {
    const previous = session
    session = undefined
    await previous?.browser.close()
  }
  return {
    async render(input: RenderInput): Promise<Buffer> {
      if (closed) throw new Error("レンダラーは終了しました")
      const request = prepare(input)
      // 同じタブで次のデータを描くのは撮影が終わった後。並列呼び出しでもブラウザは1つ。
      const result = queue.then(() => draw(request))
      queue = result.then(
        () => {},
        () => {},
      )
      return result
    },
    close() {
      if (!closed) {
        closed = true
        queue = queue.then(dispose)
      }
      return queue
    },
  }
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
