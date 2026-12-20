import assert from "node:assert/strict"
import { createRenderer, type Panel } from "../packages/cli/src/render.ts"

export async function checkRender() {
  const batch = createRenderer()
  const stats: Panel = { type: "stats", data: [{ label: "完了 | 保留", value: 0 }] }
  const chart: Panel = {
    type: "chart",
    data: {
      series: ["注文数(件)"],
      rows: [
        { at: "月", values: [5] },
        { at: "火", values: [8] },
      ],
    },
  }
  const trace: Panel = { type: "trace", data: [{ name: "集計", start: 0, ms: 150, color: "teal" }] }
  try {
    await assert.rejects(batch.render({ type: "chart", data: { ...chart.data, series: ["注文数"] } }), /単位/)
    await assert.rejects(
      batch.render({
        type: "chart",
        data: {
          series: ["注文数(件)"],
          rows: [
            { at: "月", values: [NaN] },
            { at: "火", values: [8] },
          ],
        },
      }),
      /数値/,
    )
    await assert.rejects(batch.render({ type: "stats", data: [{ label: "金額", value: "9".repeat(200) }] }), /カードに収まりません/)
    // 同時に依頼しても前後のデータが混ざらず、受け付けた仕事が終わるまで close は待つ。
    const [small, changed, repeated, large, webp] = await Promise.all([
      batch.render(stats),
      batch.render({ type: "stats", data: [{ label: "完了 | 保留", value: 9 }] }),
      batch.render(stats),
      batch.render({ type: "report", data: [stats, chart, trace] }),
      batch.render({ ...trace, dark: true, format: "webp" }),
      batch.close(),
    ])
    assert.equal(small.toString("ascii", 1, 4), "PNG")
    assert.ok(!small.equals(changed) && small.equals(repeated))
    assert.ok(large.readUInt32BE(20) > small.readUInt32BE(20))
    assert.equal(webp.toString("ascii", 8, 12), "WEBP")
    await assert.rejects(batch.render(stats), /終了/)
  } finally {
    await batch.close()
  }
}
