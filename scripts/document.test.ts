// 文書の意味とエラーは DOM に依存しない。画面幅やテーマの数だけ同じ入力を検証しない。
import { validate } from "../packages/schema/src/index.ts"
import { expect, test } from "bun:test"
import { figureSchemaChecks } from "./smoke-figures.ts"
import { calcSchemaChecks } from "./smoke-calc.ts"
import { proseFigureChecks } from "./smoke-prose.ts"
import { conclusionChecks } from "./smoke-conclusion.ts"
import { pageSchemaChecks } from "./smoke-pages.ts"
import { inlineFlowSchemaChecks } from "./smoke-inline-flow.ts"
import { saveSchemaChecks } from "./smoke-save.ts"

const root = process.cwd()
test("図と試算の読み取り、数式の検証", () => {
  const failures: string[] = []
  const fail = (message: string) => failures.push(message)
  figureSchemaChecks(fail)
  calcSchemaChecks(fail)
  expect(failures).toEqual([])
})
test("ページ間の参照、手順図、配布できないリンクの検証", () => {
  const failures: string[] = []
  pageSchemaChecks(failures)
  inlineFlowSchemaChecks(root, failures)
  saveSchemaChecks(failures)
  expect(failures).toEqual([])
})
test("図と本文の重複や結論についての注意", () => {
  const failures: string[] = []
  const fail = (message: string) => failures.push(message)
  proseFigureChecks(root, fail)
  conclusionChecks(root, fail)
  expect(failures).toEqual([])
})

test("推す案を区別でき、根拠をたどれるかを検査する", () => {
  const check = (title: string, reason?: string) =>
    validate({
      feature: { id: "plan", title: "公開案" },
      doc: "```devview Q-1\n```",
      questions: [
        { id: "Q-1", text: "公開範囲", owner: "運用", due: "未定", options: ["全員", title].map((title) => ({ title, pros: "速い", cons: "高い" })), recommend: 1, reason },
      ],
    })
      .warnings.filter((x) => x.path.startsWith("questions."))
      .map((x) => x.path)
  expect(check("全員")).toEqual(["questions.0.reason", "questions.0.options.1.title"])
  expect(check("社内", "全員への周知を優先するため")).toEqual([])
})
