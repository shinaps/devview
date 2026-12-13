import { expect, test } from "bun:test"
import { parseDoc, traceOverflows } from "../packages/schema/src/index.ts"
import { traceTiming } from "../packages/viewer/src/lib/trace.ts"

function trace(source: string) {
  const [block] = parseDoc("```trace\n" + source + "\n```")
  if (block.type !== "trace") throw new Error("トレースを読み取れない")
  return block
}

test("親の自己時間から並列の子区間を一度だけ引き、実行ごとに割合の基準を分ける", () => {
  const { spans } = trace(`変更前 | 0 | 1s
  DB | 300 | 500
    接続 | 320 | 20
  API | 100 | 400
  通知 | 400 | 20
変更後 | 0 | 250
  DB | 20 | 150`)
  const { rows, parallel } = traceTiming(spans)
  expect(rows.map((row) => row.self)).toEqual([300, 480, 20, 400, 20, 100, 150])
  expect(rows.map((row) => row.total)).toEqual([1000, 1000, 1000, 1000, 1000, 250, 250])
  expect(parallel).toBe(true)
  expect(traceOverflows(spans)).toEqual([])
})

test("短い区間もミリ秒に揃え、ゼロを保ち、負の長さは表示しない", () => {
  const { spans, bad } = trace(`読込 | 0 | 900µs
  取得 | 100us | 800μs
  終了 | 900us | 0
  不正 | 0 | -1`)
  const { rows, parallel } = traceTiming(spans)
  expect(rows[0].self).toBeCloseTo(0.1)
  expect(rows[1].self).toBeCloseTo(0.8)
  expect(rows[2].self).toBe(0)
  expect(parallel).toBe(false)
  expect(bad).toEqual([3])
  expect(traceOverflows(trace("読込 | 0.7 | 0.1\n  終了 | 0.8 | 0").spans)).toEqual([])
})

test("開始時刻の丸めや親区間を超えた記録を並列処理と取り違えない", () => {
  const single = traceTiming(trace("処理 | 1000 | 1\n  DB | 1000 | 300us").spans)
  expect(single.parallel).toBe(false)
  expect(single.rows[0].self).toBeCloseTo(0.7)
  const invalid = traceTiming(trace("処理 | 0 | 100us\n  DB | 0 | 400us").spans)
  expect(invalid.invalid).toBe(true)
  expect(invalid.parallel).toBe(false)
})

test("色を加えても遅い区間や添付を保ち、未知の色を担当者にしない", () => {
  const [span] = trace("DB | 0 | 200 | slow | color purple").spans
  expect(span).toMatchObject({ slow: true, color: "purple" })
  const [block] = parseDoc("```gantt\n移行 | 2026-12-01 | 2d | attach V-1 | color blue\n確認 | after 移行 | 1d | color unknown\n```")
  if (block.type !== "gantt") throw new Error("ガントを読み取れない")
  expect(block.gantt.tasks[0]).toMatchObject({ attach: ["V-1"], color: "blue", assignee: "" })
  expect(block.gantt.tasks[1]).toMatchObject({ colorWarning: expect.stringContaining("unknown"), assignee: "" })
})
