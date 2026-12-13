import { expect, test } from "bun:test"
import { reportSvg } from "../packages/cli/src/report-svg.ts"

test("Wasm の描画で入力を文字として扱い、欠測区間を線でつながない", () => {
  const svg = reportSvg(
    {
      type: "chart",
      title: "<集計>&",
      data: { series: ["A", "B"], rows: [1, null, 3].map((v, i) => ({ at: String(i), values: [v, i] })) },
    },
    "sans",
  )
  expect(svg).toContain("&lt;集計&gt;&amp;")
  expect(svg).toMatch(/<path d="M[^"L]+M[^"L]+"/)
  expect(svg).not.toMatch(/NaN|Infinity/)
})

test("Wasm の展開前に画像全体の高さと点数を制限する", () => {
  const item = { type: "stats", data: [{ label: "件数", value: 1 }] } as const
  expect(() => reportSvg({ type: "report", data: Array(17).fill(item) }, "sans")).toThrow(RangeError)
  expect(() => reportSvg({ type: "chart", data: { series: ["A"], rows: Array(1001).fill({ at: "a", values: [1] }) } }, "sans")).toThrow(RangeError)
})

test("日時を間引いても期間の両端と大きな目盛りを表示する", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ at: new Date(i * 3600000).toISOString(), values: [i * 1000000] }))
  const svg = reportSvg({ type: "chart", data: { series: ["件数"], rows } }, "sans")
  expect(svg).toContain(rows[0].at)
  expect(svg).toContain(rows[11].at)
  expect(svg).toContain("1.0e+7")
})
