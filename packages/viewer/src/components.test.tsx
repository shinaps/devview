/// <reference types="bun" />
import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { parseDoc, type Chart } from "@shinaps/devview-schema"
import { ChartBlock } from "./doc/Charts"
import { Trace } from "./doc/Trace"

// 幅で変わる札の位置や吹き出しはブラウザで測る。系列の振り分けは、描かれた SVG の線と面で確かめる。
function panels(chart: Chart) {
  const result: { lines: string[]; areas: number; totals: number; limits: number }[] = []
  const current = () => result.at(-1)!
  new HTMLRewriter()
    .on("[data-chart-panel]", { element: () => void result.push({ lines: [], areas: 0, totals: 0, limits: 0 }) })
    .on("path[data-chart-line]", { element: (el) => void current().lines.push(el.getAttribute("data-chart-line")!) })
    .on("path[data-chart-area]", { element: () => void current().areas++ })
    .on("path[data-chart-total]", { element: () => void current().totals++ })
    .on("[data-limit-label]", { element: () => void current().limits++ })
    .transform(renderToStaticMarkup(<ChartBlock chart={chart} />))
  return result
}

const costs: Chart = {
  x: "月",
  series: ["計算", "DB", "NAT", "S3", "開発環境"],
  rows: [
    { at: "2026-01", values: [380, 170, 110, 90, 70] },
    { at: "2026-02", values: [699, 190, 120, 100, 60] },
  ],
  limits: [{ value: 600, label: "上限" }],
  events: [],
  ranges: [],
}

test("最大値が10倍に届く系列から図を分け、しきい値を対応する図だけに描く", () => {
  expect(panels(costs)).toEqual([{ lines: costs.series, areas: 0, totals: 0, limits: 1 }])
  const split = panels({ ...costs, rows: [...costs.rows, { at: "2026-03", values: [700, 200, 130, 100, 60] }] })
  expect(split.map((p) => [p.lines, p.limits])).toEqual([
    [["計算", "DB", "NAT", "S3"], 1],
    [["開発環境"], 0],
  ])
})

test("積み上げは全系列の面に合計の線を1本重ねる", () => {
  expect(panels({ ...costs, stacked: true })).toEqual([{ lines: [], areas: costs.series.length, totals: 1, limits: 1 }])
})

test("トレースは同じ時間軸でも区間ごとに長さに合う単位で示す", () => {
  const [trace] = parseDoc("```trace\n夜間の集計ジョブ | 0 | 7min\n  対象の抽出 | 0 | 850\n  集計 | 1s | 6min | slow\n  書き出し | 6.2min | 45s\n```")
  if (trace.type !== "trace") throw new Error("トレースを読み取れない")
  const html = renderToStaticMarkup(<Trace spans={trace.spans} showBreakdown={false} setBreakdown={() => {}} />)
  let axis = ""
  const durations: string[] = []
  new HTMLRewriter()
    .on("figure", { text: (chunk) => void (axis += chunk.text) })
    .on("[data-span-ms]", {
      element: () => void durations.push(""),
      text: (chunk) => void (durations[durations.length - 1] += chunk.text),
    })
    .transform(html)
  expect(axis).not.toMatch(/\d{5,}/)
  expect(durations).toEqual(["7min", "850ms", "6min", "45s"])
})
