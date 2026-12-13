import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { Buffer } from "node:buffer"
import type { Report, DrawReport } from "@shinaps/devview-schema"
import { SERIES_COLORS } from "@shinaps/devview-schema/basics"
import { launchBrowser } from "./image-browser.js"
import { VIEWER_DIST } from "./viewer.js"

export type Panel =
  | { type: "chart"; data: { x?: string; series: readonly string[]; rows: readonly { at: string; values: readonly (number | null)[] }[] } }
  | { type: "stats"; data: readonly { label: string; value: string | number; note?: string; tone?: "good" | "warn" | "bad" }[] }
  | { type: "trace"; data: readonly { name: string; start: number; ms: number; slow?: boolean; color?: "blue" | "orange" | "teal" | "yellow" | "purple" | "green" }[] }

export type RenderInput = (Panel | { type: "report"; data: readonly Panel[] }) & {
  title?: string
  format?: "png" | "webp"
  dark?: boolean
}

function text(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError("空のラベルは使えません")
  return value
}

function block(panel: Panel, line: number): Report["blocks"][number] {
  switch (panel.type) {
    case "chart": {
      const { series, rows, x = "" } = panel.data
      if (!series.length || rows.length < 2) throw new TypeError("chart には系列と2行以上の値が必要です")
      const points = Array.from(rows, ({ at, values }) => {
        const point = Array.from(values)
        if (point.length !== series.length || !point.some(Number.isFinite) || point.some((v) => v !== null && !Number.isFinite(v)))
          throw new TypeError("chart の値は系列ごとに数値か null を指定してください。各行に数値が必要です")
        return { at: text(at), values: point }
      })
      if (series.some((_, i) => points.every((row) => row.values[i] === null))) throw new TypeError("chart の各系列に数値が必要です")
      return {
        type: "chart",
        line,
        bad: [],
        badSide: [],
        wide: [],
        unknown: [],
        chart: { x: x === "" ? "" : text(x), series: Array.from(series, text), rows: points, limits: [], events: [], ranges: [] },
      }
    }
    case "stats": {
      if (!panel.data.length) throw new TypeError("stats に指標がありません")
      const items = Array.from(panel.data, ({ label, value, note = "", tone }) => {
        if (tone !== undefined && !["good", "warn", "bad"].includes(tone)) throw new TypeError("stats の tone が不正です")
        return { label: text(label), value: typeof value === "number" && Number.isFinite(value) ? String(value) : text(value), note: note === "" ? "" : text(note), tone }
      })
      return { type: "stats", line, items }
    }
    case "trace": {
      if (!panel.data.length) throw new TypeError("trace に処理がありません")
      const spans = Array.from(panel.data, ({ name, start, ms, slow = false, color }) => {
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(ms) ||
          !Number.isFinite(start + ms) ||
          start < 0 ||
          ms < 0 ||
          typeof slow !== "boolean" ||
          (color !== undefined && !SERIES_COLORS.includes(color))
        )
          throw new TypeError("trace の開始・所要時間または強調指定が不正です")
        return { name: text(name), start, ms, slow, color, depth: 0 }
      })
      return { type: "trace", line, spans, bad: [] }
    }
    default:
      throw new TypeError("未対応の部品です")
  }
}

const titles = { chart: "グラフ", stats: "指標", trace: "処理時間", report: "レポート" }

function prepare(input: RenderInput) {
  const { format = "png", dark = false, title = titles[input.type] } = input
  if ((format !== "png" && format !== "webp") || typeof dark !== "boolean") throw new TypeError("format または dark が不正です")
  const blocks = Array.from(input.type === "report" ? input.data : [input], block)
  if (!blocks.length) throw new TypeError("report に部品がありません")
  return { format, report: { title: text(title), dark, blocks } }
}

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
      const { width, height } = await page.evaluate((data: Report) => (globalThis as unknown as { __devviewReport: DrawReport }).__devviewReport(data), report)
      // WebP の一辺の上限を共通の上限にし、途中で切れた画像を送らない。
      const scale = 2
      if (height * scale > 16383) throw new Error("画像が1枚に収まりません。データを分けてください")
      const { data } = await client.send("Page.captureScreenshot", { format, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale } })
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
