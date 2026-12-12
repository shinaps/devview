import { expect, test } from "bun:test"
import { flowPlayback, labelOnly } from "../packages/viewer/src/lib/flowPlayback.ts"

test("分岐は深さごと、並列は一緒に再生し、場面の間に空白や重なりを作らない", () => {
  const step = { from: "a", to: "b", label: "通知" }
  const steps = [
    step,
    { ...step, when: "成功" },
    { ...step, when: "成功" },
    { ...step, when: "失敗" },
    { ...step, parallel: true },
    { ...step, parallel: true },
    { ...step, say: "説明".repeat(50) },
  ]
  const { scenes, starts, durs, total } = flowPlayback(steps)
  expect(scenes).toEqual([[0], [1, 3], [2], [4, 5], [6]])
  expect(scenes.map((scene) => labelOnly(steps, scene))).toEqual([true, false, false, false, false])
  expect(starts[0]).toBe(0)
  expect(starts.map((start, i) => start + durs[i])).toEqual([...starts.slice(1), total])
  expect(durs.at(-1)).toBeGreaterThan(durs[0])
})
