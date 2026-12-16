import { expect, test } from "bun:test"
import { Flow } from "../packages/schema/src/index.ts"
import { layoutGraph, type GLaid } from "../packages/viewer/src/lib/boxGraph.ts"
import { provideElk } from "../packages/viewer/src/lib/elk.ts"
import { elkOnMainThread } from "../packages/viewer/src/lib/elkMain.ts"
import { chooseFit, crossings, landscape, landscapeRead, readCost, wideAim } from "../packages/viewer/src/lib/fit.ts"
import { flowPlayback, labelOnly } from "../packages/viewer/src/lib/flowPlayback.ts"
import authz from "./fixtures/authz.json"
import untangle from "./fixtures/untangle.json"
// ビューアは ELK を Worker で動かす(main.tsx)。テストは主スレッドで動くものを渡す
provideElk(elkOnMainThread)

test("クラス図の縮図では線の交わりを減らし、大きく見るときは等倍で幅に入る配置を優先する", async () => {
  const { boxes, relations } = untangle.models[0]
  // 文字の実測はブラウザに任せ、同じ寸法の箱で並びによる違いを比べる。
  const nodes = boxes.map(({ id }) => ({ id, w: 160, h: 43 }))
  const edges = relations.map(({ from, to }, i) => ({ id: String(i), from, to }))
  const layouts = await Promise.all([wideAim("DOWN"), wideAim("RIGHT")].map((aim) => layoutGraph(nodes, [], edges, aim)))
  const lines = (layout: GLaid) => [...layout.edges.values()].map((edge) => edge.pts)
  const plain = layouts.map((layout) => layout.plain ?? layout)
  const cost = layouts.map((layout) => readCost(lines(layout)))
  const chosen = layouts[landscapeRead(layouts, cost)]
  expect(chosen.edges.size).toBe(edges.length)
  expect(crossings(lines(chosen))).toBeLessThan(crossings(lines(plain[landscape(plain)])))

  // 縦の配置だけが幅に入り、どちらも全体は入らない枠では、縦に送るだけで読める。
  const fit = chooseFit(layouts, 600, { pad: 16, overlay: 300, cost })
  expect(fit).toMatchObject({ whole: false, scale: 1 })
  expect(layouts[fit.index].width).toBeLessThanOrEqual(600 - 32)
})

test("請求書の認可は拒否で終わり、許可の枝だけが続く。再送と監査は同じ番号に枝番が付く", () => {
  const [open, resend] = authz.flows.map((flow) => Flow.parse(flow).steps)
  const branch = flowPlayback(open)
  expect(branch.scenes.slice(-2).map((scene) => scene.map((i) => branch.nums[i]))).toEqual([["⑥a", "⑥b"], ["⑦a"]])
  expect(branch.cont.slice(-3)).toEqual([false, false, true])
  expect(labelOnly(open, branch.scenes.at(-1)!)).toBe(false)
  const parallel = flowPlayback(resend)
  expect(parallel.scenes.map((scene) => scene.map((i) => parallel.nums[i]))).toEqual([["①"], ["②-1", "②-2"], ["③"]])
})
