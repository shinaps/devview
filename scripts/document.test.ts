// 文書の意味とエラーは DOM に依存しない。画面幅やテーマの数だけ同じ入力を検証しない。
import { load } from "../packages/cli/src/documents.ts"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compileLive, liveExamples } from "../packages/cli/src/live.ts"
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

test("旧記法は表示用の文書だけで直し、同名のIDやコード例には触れない", () => {
  const feature = { id: "sample", title: "例" }
  const doc = "```devview arch\n```"
  const example = "````md\n" + doc + "\n````"
  const raw = { feature, doc: doc + "\n" + example, pages: [{ id: "api", title: "一覧", doc: "``` devview list api\n```" }] }
  const v = validate(raw)
  expect(v.spec?.doc).toBe("```devview components\n```\n" + example)
  expect(v.spec?.pages?.[0].doc).toBe("```devview api\n```")
  expect(raw.pages[0].doc).toContain("list api")
  expect(validate({ feature, doc, components: [{ id: "arch", kind: "worker", name: "処理" }] }).spec?.doc).toBe(doc)
})

test("操作デモだけをコンパイルし、外部ファイルや変換できないコードを行付きで知らせる", () => {
  const doc = [
    ["tsx", "export default ("],
    ["vue", "<template>"],
    ["react-live", 'import App from "./App";export default App'],
    ["vue-live", '<template src="./view.html"/>'],
    ["react-live", "export default ("],
    ["vue-live", "<template><button></template>"],
  ]
    .map(([lang, source]) => "```" + lang + "\n" + source + "\n```")
    .join("\n")
  const v = validate({
    feature: { id: "live", title: "操作デモ" },
    doc: doc + "\n\n[続き](live.more.md)",
    pages: [{ id: "more", title: "続き", doc: '```react-live\nexport default ()=>import("./outside")\n```' }],
  })
  expect(v.ok).toBe(true)
  expect(liveExamples(v.spec!, v.errors)).toBeUndefined()
  expect(v.errors.map((e) => e.path)).toEqual([...[7, 10, 13, 16].map((line) => `文書 ${line} 行目`), "live.more.md 1 行目"])
})

test("操作デモの同期ループは実行時間で止まり、次の操作には持ち越さない", () => {
  // 有限のループと仮想の時計で、中断が壊れていてもテスト自体は終了させる。
  const code = compileLive(
    "react",
    `export default function count(n: number) {
    let sum = 0
    for (let i = 0; i < n; i++) for (const v of [1, 2]) sum += v
    return sum
  }`,
  ).script
  let now = 0
  let reset = () => {}
  const output: { default?: (n: number) => number } = {}
  new Function("exports", "performance", "setTimeout", code)(output, { now: () => (now += 10) }, (fn: () => void) => (reset = fn))
  const count = output.default!
  expect(count(2)).toBe(6)
  expect(() => count(1000)).toThrow("ループの実行時間")
  reset()
  expect(count(2)).toBe(6)
})

test("同名の部品 JSON を足しても本文の ID と題を引き継ぎ、誤ったデータは拒む", () => {
  const dir = mkdtempSync(join(tmpdir(), "devview-title-"))
  try {
    const md = join(dir, "guide.md")
    const json = join(dir, "guide.json")
    writeFileSync(md, "# 案内\n本文")
    const feature = load(md).spec?.feature
    expect(feature).toMatchObject({ id: "guide", title: "案内" })
    writeFileSync(json, JSON.stringify({ assumptions: ["既存の利用者"] }))
    expect(load(json).spec?.feature).toEqual(feature)
    for (const invalid of [{ unrelated: true }, { feature: null, components: [] }, { questions: "?" }]) {
      writeFileSync(json, JSON.stringify(invalid))
      expect(load(md).ok).toBe(false)
    }
    writeFileSync(md, "本文")
    writeFileSync(json, JSON.stringify({ questions: [] }))
    expect(load(md).ok).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
