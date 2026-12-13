import { SERIES_COLORS } from "@shinaps/devview-schema/basics"
import { ticks, fmt } from "@shinaps/devview-schema/chart-scale"
import type { RenderInput } from "./render-types.js"
import { prepare } from "./report.js"

// 128 MiB の isolate でフォント・RGBA・PNG のバッファを同時に持てるよう、展開前に寸法と点数を制限する。
const WIDTH = 960
const MAX_HEIGHT = 2400
const tooLarge = () => new RangeError("画像が1枚に収まりません。集計期間や部品を分けてください")
const labelUnits = (s: string) => Array.from(s).reduce((sum, c) => sum + (/[a-z0-9., :%+-]/.test(c) ? 0.66 : 1), 0)
function escapeXml(s: string) {
  if (Array.from(s).some((c) => c.charCodeAt(0) < 32 && !"\n\r\t".includes(c))) throw new TypeError("制御文字は使えません")
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
}
const colors = { light: ["#257de0", "#f47230", "#00a888", "#d28e05", "#8b5cf6", "#6a9a1f"], dark: ["#338ced", "#e76624", "#00b894", "#f2a600", "#a283f7", "#93c447"] }

export function reportSvg(input: RenderInput, family: string) {
  if (input.format !== undefined && input.format !== "png") throw new TypeError("Workers では PNG を指定してください")
  const panels = input.type === "report" ? input.data : [input]
  if (panels.length > 18) throw tooLarge()
  for (const p of panels) {
    if (p.type === "chart") {
      if (p.data.rows.length > 1000 || p.data.series.length > 6 || p.data.rows.some((r) => r.values.length > 6)) throw tooLarge()
    } else if (p.data.length > 60) throw tooLarge()
  }
  const {
    report: { blocks, dark, title },
  } = prepare(input)
  const ink = dark ? "#f1f2f4" : "#111114",
    muted = dark ? "#b8bcc4" : "#454951",
    edge = dark ? "#2b2d34" : "#dfe0e6",
    bg = dark ? "#0e0f11" : "#fff"
  const red = dark ? "#f47c7c" : "#ab2828",
    green = dark ? "#4fc985" : "#0c6630"
  const palette = colors[dark ? "dark" : "light"]
  const nodes: string[] = []
  const rect = (x: number, y: number, w: number, h: number, color?: string, r = 8) =>
    nodes.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color ?? "none"}" stroke="${color ? "none" : edge}"/>`)
  function text(x: number, y: number, s: string, room: number, size = 16, fill = ink, anchor = "start") {
    if (!s) return
    if (s.length > 256) throw tooLarge()
    const units = labelUnits(s)
    const px = Math.min(size, Math.floor(room / units))
    if (px < 12) throw new RangeError("ラベルや値が収まりません。短くしてください")
    nodes.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${px}" fill="${fill}">${escapeXml(s)}</text>`)
  }
  text(28, 50, title, 904, 26)
  let y = 78
  for (const b of blocks) {
    if (y >= MAX_HEIGHT) throw tooLarge()
    if (b.type === "stats") {
      const cols = Math.min(3, b.items.length)
      const w = (904 - 12 * (cols - 1)) / cols
      for (const [i, item] of b.items.entries()) {
        const x = 28 + (i % cols) * (w + 12),
          top = y + Math.floor(i / cols) * 132
        rect(x, top, w, 120)
        text(x + 18, top + 30, item.label, w - 36, 16, muted)
        text(x + 18, top + 75, item.value, w - 36, 32, item.tone === "good" ? green : item.tone === "bad" ? red : item.tone === "warn" ? palette[1] : ink)
        text(x + 18, top + 101, item.note, w - 36, 14, muted)
      }
      y += Math.ceil(b.items.length / cols) * 132 + 8
    } else if (b.type === "chart") {
      const { series, rows, x: axis } = b.chart
      const values = rows.flatMap((r) => r.values.filter((v): v is number => v !== null))
      const low = Math.min(...values),
        high = Math.max(...values)
      const scale = ticks(Math.min(0, low), low === 0 && high === 0 ? 1 : Math.max(0, high))
      const min = scale[0],
        span = scale[scale.length - 1] - min
      const top = y + 30 + Math.ceil(series.length / 3) * 28
      const x = (i: number) => 126 + (i * 746) / (rows.length - 1)
      const py = (v: number) => top + 210 * (1 - (v - min) / span)
      rect(28, y, 904, top - y + 284)
      series.forEach((name, i) => {
        const left = 50 + (i % 3) * 286,
          base = y + 29 + Math.floor(i / 3) * 28
        rect(left, base - 7, 16, 3, palette[i], 1)
        text(left + 23, base, name, 252)
      })
      for (const v of scale) {
        rect(126, py(v), 746, 1, edge, 0)
        const label = fmt(v)
        text(115, py(v) + 5, label.length > 9 ? v.toExponential(1) : label, 76, 13, muted, "end")
      }
      // 日時などの長いラベルは間引き、両端の値は必ず表示する。
      const room = Math.min(350, Math.max(108, ...rows.map((r) => Math.ceil(labelUnits(r.at.slice(0, 256)) * 14))))
      const centerAt = (i: number) => Math.max(42 + room / 2, Math.min(918 - room / 2, x(i)))
      const last = rows.length - 1
      let previous = -Infinity
      for (let i = 0; i <= last; i++) {
        const center = centerAt(i)
        if (i !== last && (center - previous < room + 12 || centerAt(last) - center < room + 12)) continue
        previous = center
        text(center, top + 236, rows[i].at, room, 14, muted, "middle")
      }
      text(494, top + 265, axis, 820, 14, muted, "middle")
      series.forEach((_, k) => {
        let path = "",
          move = true
        for (const [i, row] of rows.entries()) {
          const v = row.values[k]
          if (v === null) {
            move = true
            continue
          }
          const a = x(i).toFixed(2),
            c = py(v).toFixed(2)
          path += (move ? "M" : "L") + a + " " + c
          move = false
          if (rows.length <= 24 || (rows[i - 1]?.values[k] == null && rows[i + 1]?.values[k] == null)) nodes.push(`<circle cx="${a}" cy="${c}" r="3.5" fill="${palette[k]}"/>`)
        }
        nodes.push(`<path d="${path}" fill="none" stroke="${palette[k]}" stroke-width="2.5"/>`)
      })
      y = top + 304
    } else {
      const total = Math.max(...b.spans.map((s) => s.start + s.ms))
      rect(28, y, 904, 60 + b.spans.length * 42)
      text(48, y + 31, "処理", 180, 14, muted)
      text(272, y + 31, "0 ms", 120, 14, muted)
      text(740, y + 31, fmt(total) + " ms", 210, 14, muted, "end")
      text(910, y + 31, "所要時間", 140, 14, muted, "end")
      y += 48
      for (const s of b.spans) {
        text(48, y + 23, s.name, 210)
        rect(272, y + 10, 468, 13, edge, 4)
        if (s.ms > 0)
          rect(272 + 468 * (s.start / total), y + 10, Math.max(1, 468 * (s.ms / total)), 13, s.color ? palette[SERIES_COLORS.indexOf(s.color)] : s.slow ? red : muted, 4)
        text(910, y + 23, fmt(s.ms) + " ms", 150, 15, s.slow ? red : ink, "end")
        y += 42
      }
      y += 32
    }
  }
  if (y + 8 > MAX_HEIGHT) throw tooLarge()
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${y + 8}" font-family="${escapeXml(family)}"><rect width="100%" height="100%" fill="${bg}"/>${nodes.join("")}</svg>`
}
