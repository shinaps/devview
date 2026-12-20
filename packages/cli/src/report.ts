import type { Report, DrawReport } from "@shinaps/devview-schema"
import { hasSeriesUnit, SERIES_COLORS } from "@shinaps/devview-schema/basics"
import type { Panel, RenderInput } from "./render-types.js"
function text(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError("空のラベルは使えません")
  return value
}

function block(panel: Panel, line: number): Report["blocks"][number] {
  switch (panel.type) {
    case "chart": {
      const { series, rows, x = "" } = panel.data
      if (!series.length || rows.length < 2) throw new TypeError("chart には系列と2行以上の値が必要です")
      if (!Array.from(series, text).every(hasSeriesUnit)) throw new TypeError("chart の各系列に「注文数(件)」のように名前と単位を指定してください")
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

export function prepare(input: RenderInput) {
  const { format = "png", dark = false, title = titles[input.type] } = input
  if ((format !== "png" && format !== "webp") || typeof dark !== "boolean") throw new TypeError("format または dark が不正です")
  const blocks = Array.from(input.type === "report" ? input.data : [input], block)
  if (!blocks.length) throw new TypeError("report に部品がありません")
  return { format, report: { title: text(title), dark, blocks } }
}

// Playwright と Puppeteer がブラウザ内で実行する。外側の変数は参照しない。
export const drawReport: DrawReport = (data) => (globalThis as unknown as { __devviewReport: DrawReport }).__devviewReport(data)
export function clipForReport({ width, height }: Awaited<ReturnType<DrawReport>>) {
  // WebP の一辺の上限を共通の上限にし、途中で切れた画像を送らない。
  const scale = 2
  if (height * scale > 16383) throw new Error("画像が1枚に収まりません。データを分けてください")
  return { x: 0, y: 0, width, height, scale }
}
