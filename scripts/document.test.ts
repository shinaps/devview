// 文書の意味とエラーは DOM に依存しない。画面幅やテーマの数だけ同じ入力を検証しない。
import { load } from "../packages/cli/src/documents.ts"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compileLive, liveExamples } from "../packages/cli/src/live.ts"
import { ResponseUnion, unionType, Column, Field, highlightedCodes, parseProgress, Spec, validate } from "../packages/schema/src/index.ts"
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

test("廃止した設計レビューのデータと囲みは書き換えを案内する", () => {
  const feature = { id: "x", title: "例" }
  for (const key of ["questions", "decisions", "impacts", "review", "assumptions"]) {
    expect(validate({ feature, [key]: key === "review" ? {} : [] }).errors.some((e) => e.path === key && e.message.includes("書いてください"))).toBe(true)
    expect(validate({ feature, doc: "```devview " + key + "\n```" }).errors.some((e) => e.message.includes("書いてください"))).toBe(true)
  }
})

test("先頭が題だけでも続きのページの廃止部品を拒否する", () => {
  for (const doc of ["```directory 名前 | 地域\n```", "```devview questions\n```"]) {
    const result = validate({ feature: { id: "x", title: "例" }, doc: "", pages: [{ id: "sub", title: "続き", doc }] })
    expect(result.errors.some((e) => e.message.includes("書いてください"))).toBe(true)
  }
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
    writeFileSync(json, JSON.stringify({ components: [] }))
    expect(load(json).spec?.feature).toEqual(feature)
    for (const invalid of [{ unrelated: true }, { feature: null, components: [] }, { questions: "?" }]) {
      writeFileSync(json, JSON.stringify(invalid))
      expect(load(md).ok).toBe(false)
    }
    writeFileSync(md, "本文")
    writeFileSync(json, JSON.stringify({ components: [] }))
    expect(load(md).ok).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("判別後のオブジェクトと配列は親の判別キーから独立し、子の型と例を照合する", () => {
  const title = { name: "title", type: "string", required: true }
  const owner = { name: "owner", type: "object", required: true, fields: [{ name: "id", type: "integer", required: true }] }
  const event = { name: "event", type: "object", required: true, fields: [title, owner] }
  const tasks = { name: "tasks", type: "object[]", required: true, fields: [title, { ...owner, required: false, null: true }] }
  const variants = [
    { value: "topic", fields: [title], example: { kind: "topic", title: "週報" } },
    { value: "greeting", fields: [], example: { kind: "greeting" } },
    { value: "event", fields: [event], example: { kind: "event", event: { title: "定例", owner: { id: 1 } } } },
    { value: "todo", fields: [tasks], example: { kind: "todo", tasks: [{ title: "確認", owner: null }, { title: "送付" }] } },
  ]
  const spec = { name: "Message", discriminator: "kind", variants }
  const output = unionType(ResponseUnion.parse(spec))
  expect(output).toContain("event: {")
  expect(output).toContain("owner?: {")
  expect(output).toContain("} | null")
  expect(output).toContain("}[]")
  expect(ResponseUnion.safeParse({ ...spec, common: [{ ...owner, required: false }] }).success).toBe(true)
  const bad = (changes: object) => {
    const parsed = ResponseUnion.safeParse({ ...spec, variants: [variants[0], { ...variants[3], ...changes }] })
    return parsed.error?.issues.map((i) => i.path.join("."))
  }
  expect(bad({ example: { kind: "todo", tasks: [{ title: "確認" }, { title: "送付", owner: { id: "x" } }] } })).toContain("variants.1.example.tasks.1.owner.id")
  for (const tasks of [null, {}, [null], [{}], [{ title: "確認", extra: true }]]) expect(bad({ example: { kind: "todo", tasks } })).toBeDefined()
  for (const fields of [undefined, [], [title, title]]) expect(bad({ fields: [{ ...tasks, fields }] })).toContainEqual(expect.stringContaining("variants.1.fields.0.fields"))
  expect(bad({ fields: [{ ...tasks, type: "string" }] })).toContain("variants.1.fields.0.type")
})

test("API は送信・応答のそれぞれで本文例と本文なしを区別する", () => {
  const endpoint = { id: "E-1", component: "api", method: "POST", path: "/photos" }
  const issues = (request: object, response: object, doc = "```devview E-1\n```", stories: object[] = []) =>
    validate({
      feature: { id: "upload", title: "写真を送る" },
      components: [{ id: "api", name: "写真", kind: "worker" }],
      endpoints: [{ ...endpoint, ...request, response: { status: "200", ...response } }],
      stories,
      doc,
    }).errors.map((x) => x.path)
  const union = {
    name: "Result",
    discriminator: "status",
    variants: [
      { value: "ok", fields: [{ name: "size", type: "integer", required: true }], example: { status: "ok", size: 42 } },
      { value: "failed", fields: [], example: { status: "failed" } },
    ],
  }
  const checkUnion = (u: object) => issues({ requestNoBody: true }, { union: u })
  expect(checkUnion(union)).toEqual([])
  expect(issues({ requestNoBody: true }, { union }, "```devview US-1\n```", [{ id: "US-1", who: "利用者", want: "投稿", refs: ["E-1"] }])).toContain("endpoints.0")
  expect(issues({ requestNoBody: true }, { union }, "[[E-1]]")).toContain("endpoints.0")
  expect(issues({ requestNoBody: true }, { union }, "```devview api\n```")).toEqual([])
  const nested = (value: unknown, field: object = {}, parent: object = {}) => ({
    fields: [{ name: "data", type: "Data", required: true, fields: [{ name: "result", type: "Result", required: true, union, ...field }], ...parent }],
    example: { data: { result: value } },
  })
  const ok = { status: "ok", size: 2 }
  const checkNested = (response: object, doc?: string) => issues({ requestNoBody: true }, response, doc)
  expect(checkNested(nested(ok))).toEqual([])
  expect(checkNested(nested(ok, {}, { type: "Data[]" }))).toContain("endpoints.0.response.example.data")
  expect(checkNested(nested(ok, { union: undefined, discriminatedUnion: union }))).toContain("endpoints.0.response.fields.0.fields.0.discriminatedUnion")
  expect(issues({ request: [{ name: "x", type: "Result", required: true, union }], requestExample: { x: ok } }, { noBody: true })).toContain("endpoints.0.request.0.union")
  expect(checkNested(nested(null, { null: true }))).toEqual([])
  expect(checkNested(nested([ok, ok], { type: "Result[]" }))).toEqual([])
  expect(checkNested(nested(ok), "[[E-1]]")).toContain("endpoints.0")
  const child = "endpoints.0.response.example.data.result"
  expect(checkNested(nested([ok, { status: "ok" }], { type: "Result[]" }))).toContain(child + ".1.size")
  expect(checkNested(nested({ status: "unknown" }))).toContain(child + ".status")
  expect(checkNested(nested({ ...ok, size: 1.2 }))).toContain(child + ".size")
  expect(checkNested(nested({ ...ok, extra: 1 }))).toContain(child + ".extra")
  for (const value of [null, 1, [ok]]) expect(checkNested(nested(value))).toContain(child)
  const at = "endpoints.0.response.fields.0.fields.0"
  expect(checkNested(nested(ok, { type: "Other" }))).toContain(at + ".type")
  expect(checkNested(nested(ok, { fields: [] }))).toContain(at + ".fields")
  expect(checkNested(nested(ok, { in: "header" }))).toContain(at + ".union")
  expect(
    checkNested(
      nested(ok, {
        union: undefined,
        fields: [
          { name: "status", type: "string", required: true },
          { name: "size", type: "integer", required: false, desc: "status が ok の場合のみ返す" },
        ],
      }),
    ),
  ).toContain(at + ".union")
  const key = { name: "status", type: '"ok" | "failed"', required: true }
  for (const desc of ["status が failed の場合のみ true、それ以外は false", "status が failed の場合のみ返却値は true、それ以外は false"])
    expect(issues({ requestNoBody: true }, { fields: [key, { name: "retry", type: "boolean", required: true, desc }], example: { status: "ok", retry: false } })).toEqual([])
  const count = { name: "size", type: "integer", required: false }
  const flat = { fields: [key, count], example: { status: "ok", size: 42 } }
  expect(issues({ requestNoBody: true }, flat)).toEqual([])
  for (const invalid of [
    { ...flat, discriminatedUnion: union },
    { ...flat, discriminator: "status" },
    { ...flat, fields: [key, { ...count, desc: "status が ok の場合のみ返す" }] },
    {
      ...flat,
      fields: [
        { ...key, type: "string" },
        { ...count, desc: 'status="ok" のときだけ返す' },
      ],
    },
  ])
    expect(issues({ requestNoBody: true }, invalid).some((path) => path.startsWith("endpoints.0.response."))).toBe(true)
  const [first, second] = union.variants
  for (const invalid of [
    first,
    { ...second, example: first.example },
    { ...first, value: "other", example: { status: "other", size: "42" } },
    { ...second, example: { status: "failed", size: 42 } },
    { ...second, fields: first.fields },
  ]) {
    expect(checkUnion({ ...union, variants: [first, invalid] }).length).toBeGreaterThan(0)
  }
  expect(issues({ requestNoBody: true }, { union, noBody: true })).toContain("endpoints.0.response.union")
  expect(issues({}, {})).toEqual(["endpoints.0.requestExample", "endpoints.0.response.example"])
  expect(issues({ requestNoBody: true }, { example: null })).toEqual([])
  const request = [{ name: "size", type: "number", required: true }]
  expect(issues({ request, requestExample: {} }, { noBody: true, example: null })).toEqual(["endpoints.0.requestExample", "endpoints.0.response.noBody"])
  expect(issues({ request, requestExample: { size: 0 } }, { noBody: true })).toEqual([])
  expect(issues({ request, requestExample: { size: null } }, { noBody: true })).toEqual(["endpoints.0.requestExample.size"])
  expect(issues({ request: [{ ...request[0], null: true }], requestExample: { size: null } }, { noBody: true })).toEqual([])
  const items = { name: "items", type: "Photo[]", fields: request }
  expect(issues({ requestNoBody: true }, { fields: [items], example: { items: [] } })).toEqual(["endpoints.0.response.fields.0.required"])
  const fields = [{ ...items, required: false }]
  expect(issues({ requestNoBody: true }, { fields: [...fields, ...request], example: { size: 0 } })).toEqual([])
  expect(issues({ requestNoBody: true }, { fields, example: { items: null } })).toEqual(["endpoints.0.response.example.items"])
  expect(issues({ request: [{ ...request[0], in: "path", required: false }], requestNoBody: true }, { noBody: true })).toEqual(["endpoints.0.request.0.required"])
  expect(issues({ requestNoBody: true }, { fields, example: { items: [{ size: 0 }, {}] } })).toEqual(["endpoints.0.response.example.items.1.size"])
  expect(issues({ requestNoBody: true }, { fields, example: { items: [] } })).toEqual([])
})

test("段階の図でも箱の名前と列の定義を検査する", () => {
  const { errors } = validate({
    feature: { id: "stage", title: "段階" },
    views: [{ id: "V-1", title: "初期", components: [{ id: "db", name: " ", kind: "db" }], tables: [{ name: "users", store: "db", columns: [] }] }],
    doc: "[[V-1]]",
  })
  expect(errors.map((x) => x.path)).toEqual(expect.arrayContaining(["views.0.components.0.name", "views.0.tables.0"]))
})

test("入れ子の比較でも条件と各系列の単位を通常の検査で求める", () => {
  const check = (condition: string, unit: string) =>
    validate({
      feature: { id: "orders", title: "注文" },
      doc: "````compare 旧版 | 新版" + condition + "\n```chart\n日 | 注文(件) | 返品(見込み)" + unit + "\n月 | 10 | 1\n火 | 12 | 2\n```\n---\n返品を受け付けない\n````",
    }).errors.map((x) => x.path)
  expect(check("", "")).toEqual(["文書 1 行目", "文書 2 行目"])
  expect(check(" | 同じ店舗の月曜と火曜", "(件)")).toEqual([])
})

test("進捗ボードは予定に対応し、時系列で現在地を追える記録だけを受け付ける", () => {
  const errors = (latest: string) =>
    validate({
      feature: { id: "upload", title: "写真を送る" },
      doc: ["```progress", "Issue | PHOTO-1 | 写真の送信 | Codex", "作業 | 調査 | 修正 | 検証", "2026-12-09 12:00 | 作業中 | 1 | 調査中", latest, "```"].join("\n"),
    }).errors
  expect(errors("2026-12-09 12:30 | 確認待ち | 2 | 容量上限を相談中")).toEqual([])
  for (const row of ["11:00 | 作業中 | 2", "12:30 | 作業中 | 4", "12:30 | 完了 | 2"]) {
    expect(errors(`2026-12-09 ${row} | 修正`).map((issue) => issue.path)).toContain("文書 5 行目")
  }
})

test("進捗の履歴も最新の状況も本文と同じリンク検査を行う", () => {
  const doc = [
    "```progress",
    "Issue | PHOTO-1 | 写真の送信 | Codex",
    "作業 | 調査",
    "2026-12-09 12:00 | 作業中 | 1 | [ログ](../log.md)",
    "2026-12-09 12:15 | 作業中 | 1 | ![写真](../photo.png)",
    "2026-12-09 12:30 | 完了 | 1 | [!結果](../result.md)",
    "```",
  ].join("\n")
  const { errors } = validate({ feature: { id: "upload", title: "写真を送る" }, doc })
  expect(errors.map((e) => e.path)).toEqual(["文書 4 行目", "文書 5 行目", "文書 6 行目"])
})

test("進捗の分類ラベルは Issue ごとに省略でき、空欄は行番号付きで知らせる", () => {
  const issue = (id: string, suffix: string) => [`Issue | ${id} | 写真 | Codex${suffix}`, "作業 | 修正", "2026-12-09 12:30 | 作業中 | 1 | 修正中"]
  const board = parseProgress([...issue("PHOTO-1", " | 不具合"), ...issue("PHOTO-2", "")], [], 1)
  expect(board.issues).toEqual([])
  expect(board.items.map((item) => item.tag)).toEqual(["不具合", undefined])
  expect(parseProgress(issue("PHOTO-3", " | "), [], 1).issues[0].path).toBe("文書 2 行目")
})

test("API 項目と列の補足は単独で読める部品だけを受け付ける", () => {
  for (const schema of [Field, Column]) {
    const field = { name: "photo", type: "Photo", required: true, desc: "登録した写真。" }
    const details = "保存先の例\n```tree\nuploads/\n  sea.jpg\n```\n```ts\ntype Photo = { id: string }\n```"
    expect(schema.parse({ ...field, details }).details).toBe(details)
    for (const invalid of ["![例](photo.png)", "[[unknown]]", "```devview photos\n```", "```react-live\nexport default () => null\n```", "```ts\n未完", "```stats\n12\n```"]) {
      expect(schema.safeParse({ ...field, details: invalid }).success).toBe(false)
    }
  }
})

test("本文に登場しない言語も、入れ子の列や API 項目の説明から色付け対象に含める", () => {
  const column = { name: "id", type: "TEXT", details: "```sql\nSELECT id FROM photos;\n```" }
  const field = { name: "photo", type: "Photo", required: true, details: "```ts\ntype Photo = { id: string }\n```" }
  const spec = Spec.parse({
    feature: { id: "upload", title: "写真" },
    data: { tables: [{ name: "photos", store: "db", columns: [column] }] },
    endpoints: [{ id: "E-1", method: "POST", path: "/photos", component: "api", request: [{ name: "item", type: "Item", required: true, fields: [field] }] }],
  })
  expect(
    highlightedCodes(spec)
      .map((c) => c.path)
      .sort(),
  ).toEqual(["code.sql", "code.ts"])
})

test("表は見出しに対応する列とデータが必要。セル内の縦線は列に数えない", () => {
  const check = (doc: string) => validate({ feature: { id: "x", title: "例" }, doc }).errors
  const head = "| 案 | 費用 |\n"
  expect(check(head + "|---|---|\n| A | 未定 |\n> | x | y | z |\n> |---|---|---|\n> | 1 | 2 | 3 |")).toEqual([])
  expect(check(head + "|---|---|")).toContainEqual(expect.objectContaining({ message: expect.stringContaining("データ") }))
  expect(check(head + "|---|---|\n| A |")).toContainEqual(expect.objectContaining({ path: "文書 3 行目", message: expect.stringContaining("列数") }))
  expect(check(head + "|---|---|---|\n| A | 未定 |")).toContainEqual(expect.objectContaining({ path: "文書 2 行目", message: expect.stringContaining("列数") }))
  expect(check(head + "|---|---|\n| A \\| B | 未定 |")).toEqual([])
})

test("同じ比較軸の反復と遷移表に提案し、単なる列挙や通常の表には提案しない", () => {
  const hints = (doc: string) =>
    validate({ feature: { id: "x", title: "例" }, doc })
      .warnings.map((w) => w.message)
      .join()
  const list = "- A：費用：安い、納期：遅い\n- B：費用：高い、納期：早い"
  const table = "| 案 | 費用 | 納期 |\n|---|---|---|\n| A | 安い | 遅い |\n| B | 高い | 早い |"
  expect(hints(list)).toContain("共通の観点")
  expect(hints(list + "\n\n" + table)).not.toContain("共通の観点")
  expect(hints("- A：安い\n- B：高い")).not.toContain("共通の観点")
  expect(hints(table)).not.toContain("状態遷移図")
  expect(hints("| 現在の状態 | イベント | 遷移先 |\n|---|---|---|\n| A | 開始 | B |\n| B | 戻る | A |")).toContain("状態遷移図")
})

test("表の列と値から一つの表現を提案し、根拠のない時間や量には提案しない", () => {
  const advice = (rows: string[]) =>
    validate({ feature: { id: "x", title: "例" }, doc: rows.map((r) => "|" + r + "|").join("\n") })
      .warnings.map((w) => w.message)
      .join()
  expect(advice(["送信元|送信先|処理", "端末|API|照会", "API|端末|結果"])).toContain("手順図")
  expect(advice(["日付|出来事", "2026-01-01|開始", "2026-01-02|終了"])).not.toContain("timeline")
  expect(advice(["元|先|費用(円)", "A|B|0", "A|C|10"])).not.toContain("sankey")
  expect(advice(["時刻|出来事", "09:01|検知", "09:12|復旧"])).toContain("timeline")
  expect(advice(["区間|開始|所要時間", "全体|0ms|20ms", "読込|1ms|5ms"])).toContain("trace")
  expect(advice(["区間|開始|所要時間", "全体|明日|半日", "読込|未定|未定"])).not.toContain("trace")
  expect(advice(["元|先|費用(円)", "A|B|20", "A|C|10"])).toContain("sankey")
  expect(advice(["元|先|費用", "A|B|20", "A|C|10"])).not.toContain("sankey")
})
