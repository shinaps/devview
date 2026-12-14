import { expect, test } from "bun:test"
import { parseDoc, validate } from "../packages/schema/src/index.ts"

test("スライドの段組みは内側のコードにある区切りを無視し、原文の行番号を保つ", () => {
  const [deck] = parseDoc(["````deck 発表", "--- 一", "```yaml", "---", "--- 内側", "```", "---", "右", "--- 二", "続き", "````"].join("\n"))
  expect(deck).toMatchObject({
    type: "select",
    presentation: "deck",
    items: [
      {
        name: "一",
        split: 1,
        parts: [
          { type: "code", line: 3 },
          { type: "md", line: 8 },
        ],
      },
      { name: "二", line: 9 },
    ],
  })
})
test("比較一覧は列名と値を対応させ、既存の選択項目名に含まれる縦線は残す", () => {
  const body = "--- 一 | A\n詳細\n--- 二 | B\n詳細"
  const doc = "```directory 名前 | 分類\n" + body + "\n```"
  const check = (doc: string) => validate({ feature: { id: "x", title: "一覧" }, components: [], connections: [], doc }).errors
  expect(check(doc)).toEqual([])
  expect(check(doc.replace("二 | B", "二")).some((e) => e.message.includes("列数"))).toBe(true)
  expect(parseDoc(doc.replace("directory", "select"))[0]).toMatchObject({ items: [{ name: "一 | A" }, { name: "二 | B" }] })
})
