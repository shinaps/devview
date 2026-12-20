import { expect, test } from "bun:test"
import { parseDoc, Spec } from "../packages/schema/src/index.ts"
import { firstFigure, itemRefs, planDoc } from "../packages/viewer/src/lib/docPlan.ts"
import { outline } from "../packages/viewer/src/lib/doc.ts"
import { otherPages, pagePeek } from "../packages/viewer/src/lib/pages.ts"
import { buildModel, documentSpec, pageModel } from "../packages/viewer/src/lib/model.ts"

test("選択肢ごとにカードを独立して描き、同じ手順図は実際に描く場所だけを移動先にする", () => {
  const model = buildModel(
    Spec.parse({
      feature: { id: "test", title: "手順" },
      components: [{ id: "api", kind: "worker", name: "API" }],
      stories: ["US-1", "US-2"].map((id) => ({ id, who: "利用者", want: "登録する", refs: ["F-1"] })),
      flows: [{ id: "F-1", title: "登録", participants: ["api"], steps: [{ from: "api", to: "api", label: "確かめる", say: "登録前に入力内容を検証します。" }] }],
    }),
  )
  const blocks = parseDoc(
    ["````select 見本", "--- 一つ目", "```devview US-1 api US-1", "```", "--- 二つ目", "```devview US-1", "```", "````", "", "```devview US-2", "```"].join("\n"),
  )
  const { planOf } = planDoc(model, blocks)
  const select = blocks[0]
  if (select.type !== "select") throw new Error("見本が選択肢になっていません")
  const [first, second] = select.items
  expect(planOf(first.parts[0]).groups.map((g) => g.ids)).toEqual([["US-1"], ["api"]])
  expect(planOf(first.parts[0]).again).toEqual(["US-1"])
  expect(itemRefs(model, second.parts, planOf)).toEqual(new Set(["US-1", "F-1"]))
  const tail = blocks.slice(1)
  expect(itemRefs(model, tail, planOf)).toEqual(new Set(["US-2"]))
  const plan = planOf(tail.at(-1)!)
  expect(firstFigure(model, ["US-2"], plan.stories)).toBe(-1)
})

test("同じテーブルが ER 図とカードの両方にあるときはカードへ移動する", () => {
  const model = buildModel(
    Spec.parse({
      feature: { id: "db", title: "テーブル" },
      data: {
        tables: [
          { store: "db", name: "photos", columns: [{ name: "author", type: "int", ref: "users.id" }] },
          { store: "db", name: "users", columns: [{ name: "id", type: "int", key: "PK" }] },
        ],
      },
    }),
  )
  const blocks = parseDoc(["```devview photos users", "```", "", "```devview photos", "```"].join("\n"))
  const { planOf } = planDoc(model, blocks)
  expect(itemRefs(model, [blocks[0]], planOf).has("photos")).toBe(false)
  expect(itemRefs(model, [blocks.at(-1)!], planOf).has("photos")).toBe(true)
})

test("開いているページを替えても、文書全体と先頭ページの見出しは変わらない", () => {
  const root = buildModel(
    Spec.parse({
      feature: { id: "test", title: "設計" },
      doc: "```devview Q-1\n```\n\n## 概要\n\n対象は全員です。\n\n[詳細](test.api.md)",
      questions: [{ id: "Q-1", text: "公開日", survey: true }],
      pages: [{ id: "api", title: "詳細", doc: "## 認証" }],
      assumptions: ["既存の契約を利用する"],
    }),
  )
  const sub = pageModel(root, "api")
  expect(sub.page).toBe("api")
  expect(documentSpec(sub)).toEqual(root.spec)
  const heads = outline(root)
  const hits = otherPages(sub, () => undefined)
  expect(hits.heads.map((h) => h.id)).toEqual(heads.map((h) => h.id))
  expect(hits.texts.find((h) => h.text.includes("対象"))?.id).toBe("概要")
  expect(pagePeek(sub, "", "前提", () => undefined)?.head).toBe("前提")
})
