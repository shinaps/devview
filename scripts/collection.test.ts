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
test("章から目次を一度だけ作り、コード内の章名や元の行番号は変えない", () => {
  const source = ["````deck 発表", "--- 表紙", "概要", "--- 問い", "chapter 課題", "```ts", "chapter test", "```", "--- 結論", "chapter 対応", "解決策", "````"].join("\n")
  expect(parseDoc(source.replace("--- 表紙", "overview\nnotes 章の紹介\n--- 表紙"))[0]).toMatchObject({
    overview: true,
    lead: "",
    items: [{}, { contents: true, notes: "章の紹介" }, {}, {}],
  })
  expect(parseDoc(source)[0]).toMatchObject({
    items: [{ name: "表紙" }, { contents: true }, { chapter: "課題", parts: [{ line: 6, text: "chapter test" }] }, { chapter: "対応", parts: [{ line: 11 }] }],
  })
  expect(parseDoc(source.replace("--- 表紙", "handout\noverview\n--- 表紙"))[0]).toMatchObject({ handout: true, overview: true, lead: "" })
  expect(parseDoc(source.replace("chapter 対応", ""))[0]).toMatchObject({ items: [{ name: "表紙" }, { name: "問い" }, { name: "結論" }] })
})
test("比較一覧は列名と値を対応させ、既存の選択項目名に含まれる縦線は残す", () => {
  const body = "--- 一 | A\n詳細\n--- 二 | B\n詳細"
  const doc = "```directory 名前 | 分類\n" + body + "\n```"
  const check = (doc: string) => validate({ feature: { id: "x", title: "一覧" }, components: [], connections: [], doc }).errors
  expect(check(doc)).toEqual([])
  expect(check(doc.replace("二 | B", "二")).some((e) => e.message.includes("列数"))).toBe(true)
  expect(parseDoc(doc.replace("directory", "select"))[0]).toMatchObject({ items: [{ name: "一 | A" }, { name: "二 | B" }] })
})

test("スライドのメモを本文から分け、重複診断は元の部品名と行を示す", () => {
  const doc = ["```deck 発表", "--- 一", "layout cover", "detail 読者向け", "notes 補足", "本文", "--- 一", "次", "```"].join("\n")
  expect(parseDoc(doc)[0]).toMatchObject({ items: [{ detail: "読者向け", notes: "補足", layout: "cover", parts: [{ line: 6, text: "本文" }] }, { line: 7 }] })
  const { errors } = validate({ feature: { id: "x", title: "発表" }, doc })
  expect(errors).toMatchObject([{ path: "文書 7 行目", message: expect.stringContaining("deck") }])
})
test("アンケートの条件は先行する設問の実在する選択肢だけを参照できる", () => {
  const q = { owner: "担当", due: "明日", survey: true }
  const check = (question: string, option: number) =>
    validate({
      feature: { id: "x", title: "希望" },
      doc: "```devview Q-1 Q-2\n```",
      questions: [
        { ...q, id: "Q-1", text: "希望", options: [{ title: "する" }, { title: "しない" }] },
        { ...q, id: "Q-2", text: "人数", when: { question, option } },
      ],
    })
  expect(check("Q-1", 1)).toMatchObject({ errors: [], warnings: [] })
  expect(check("Q-1", 3).errors.length).toBeGreaterThan(0)
  expect(check("Q-2", 1).errors.length).toBeGreaterThan(0)
})
