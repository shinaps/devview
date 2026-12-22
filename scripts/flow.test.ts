import { expect, test } from "bun:test"
import { type Flow, validate } from "../packages/schema/src/index.ts"
import { flowPlayback } from "../packages/viewer/src/lib/flowPlayback.ts"

test("分岐は深さごと、並列は一緒に再生し、場面の間に空白や重なりを作らない", () => {
  const step = { from: "a", to: "b", label: "通知", say: "完了を伝えます。" }
  const steps: Flow["steps"] = [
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
  expect(starts[0]).toBe(0)
  expect(starts.map((start, i) => start + durs[i])).toEqual([...starts.slice(1), total])
  expect(durs.at(-1)).toBeGreaterThan(durs[0])
})

test("注釈がない場面と、一部の枝だけに補足がある場面でも再生順と番号を保つ", () => {
  const step = { from: "api", to: "api", label: "署名の期限を確認", must: true }
  const steps: Flow["steps"] = [
    step,
    { from: "api", to: "db", label: "写真を登録", when: "期限内" },
    { from: "api", to: "web", label: "HTTP 410 を返す", when: "期限切れ", end: true, say: "再送には新しい URL が必要です。" },
    { from: "api", to: "web", label: "登録完了を通知" },
  ]
  const { notes, scenes, durs, total } = flowPlayback(steps)
  expect(scenes).toEqual([[0], [1, 2], [3]])
  expect(notes).toEqual([[], [{ i: 2, text: steps[2].say }], []])
  expect(durs.every((d) => d > 0 && Number.isFinite(d))).toBe(true)
  expect(total).toBe(durs.reduce((a, b) => a + b))
})

test("手順は注釈を省ける。図に操作がなく補足に頼る場合と、空や重複の補足は修正箇所を示す", () => {
  const errors = (...rows: { label?: string; say?: string; when?: string }[]) =>
    validate({
      feature: { id: "test", title: "写真の登録" },
      components: [{ id: "api", name: "API", kind: "worker" }],
      flows: [
        { id: "register", title: "写真を登録", participants: ["api"], steps: rows.map((fields) => ({ from: "api", to: "api", label: "署名を確認", must: true, ...fields })) },
      ],
    }).errors.map((e) => e.path)
  expect(errors({})).toEqual([])
  expect(errors({ say: "発行から5分を過ぎると無効です。" })).toEqual([])
  expect(errors({ label: "処理", say: "署名を確認します。" })).toContain("flows.0.steps.0.label")
  for (const label of ["詳細は吹き出しを参照", "署名を確認\n"]) expect(errors({ label })).toContain("flows.0.steps.0.label")
  for (const when of [" ", "期限切れ "]) expect(errors({ when }, { when: "期限内" })).toContain("flows.0.steps.0.when")
  for (const say of [" ", "署名を確認。", "**署名を確認**。", "** **", "`署名を確認`"]) expect(errors({ say })).toContain("flows.0.steps.0.say")
  expect(errors({ label: "APIで署名を確認", say: "[[api]]で署名を確認。" })).toContain("flows.0.steps.0.say")
  expect(errors({ label: "APIで署名を確認", say: "`[[api]]`で署名を確認。" })).toEqual([])
})

test("段階の図の題を使う補足も、データと本文の手順図で同じように重複を判定する", () => {
  const data = {
    feature: { id: "photo", title: "写真の移行" },
    components: [{ id: "api", name: "API", kind: "worker" }],
    views: [{ id: "before", title: "移行前の構成", ids: ["api"] }],
  }
  for (const say of ["[[before]]を確認。", "詳細は [[before]] に記載しています。"]) {
    const steps = [{ from: "api", to: "api", label: "移行前の構成を確認", say, attach: "before" }]
    const flows = [{ id: "migrate", title: "移行の準備", participants: ["api"], steps }]
    const direct = validate({ ...data, flows, doc: "```devview migrate\n```" })
    const inline = validate({ ...data, doc: "```devview\n" + JSON.stringify({ flows }) + "\n```" })
    for (const result of [direct, inline]) expect(result.ok).toBe(say !== "[[before]]を確認。")
  }
})

test("ストーリーを置くと手順図も表示されるが、手順図だけではストーリーへ移動できない", () => {
  const data = {
    feature: { id: "register", title: "写真の登録" },
    components: [{ id: "api", name: "API", kind: "worker" }],
    stories: [{ id: "share", who: "撮影者", want: "写真を共有したい" }],
    flows: [{ id: "upload", title: "写真を送信", participants: ["api"], steps: [{ from: "api", to: "api", label: "署名を確認", story: "share" }] }],
  }
  const v = validate({ ...data, doc: "```devview share\n```" })
  expect(v.errors).toEqual([])
  expect(v.warnings.filter((w) => w.path.startsWith("flows."))).toEqual([])
  const onlyFlow = validate({ ...data, doc: "[共有する](register.md#share)\n\n```devview upload\n```" })
  expect(onlyFlow.errors.some((e) => e.message.includes("share"))).toBe(true)
})
