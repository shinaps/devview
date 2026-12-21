import { readFileSync } from "node:fs"
import { catalogItems } from "./catalog-doc.ts"
import { LIST_KINDS, parseDoc, parseFlowchart } from "../packages/schema/src/index.ts"

import { expect, test } from "bun:test"
import { guidePages } from "./guide-pages.ts"
import { guideSearch } from "../packages/viewer/src/guide/search.ts"
import { partURL } from "../packages/viewer/src/guide/links.ts"

test("部品とレシピを横断し、本文に登場する語より名前・識別子の一致を優先する", () => {
  const item = { key: "architecture", name: "構成図", group: "構造", use: "", how: "", body: "API の開発時間" }
  const api = { ...item, key: "api", name: "API", body: "リクエスト" }
  const recipe = { key: "recipe-time", keywords: ["time"], title: "開発時間", description: "API の集計", source: "" }
  const search = guideSearch({ items: [item, api], pages: [recipe] })
  expect(search(" Ａｐｉ ")).toEqual([api, item, recipe])
  expect(search("開発時間")).toEqual([recipe, item])
  expect(search("開発 時間")).toEqual([recipe, item])
  expect(search("API　リクエスト")).toEqual([api])
  expect(search("  ")).toEqual([item, api])
  const byTime = guideSearch({ items: [{ ...item, key: "timeline" }], pages: [recipe] })
  expect(byTime("time")[0]).toEqual(recipe)
  expect(byTime("time ＴＩＭＥ")).toEqual(byTime("time"))
})

test("使い方は本文でも探せ、検索を消すと部品だけに戻る", () => {
  const search = guideSearch({ items: [], pages: guidePages([]) })
  expect(search("createRenderer Node.js")[0]).toMatchObject({ key: "library" })
  expect(search("注文と決済")).toEqual([])
  expect(search("部品一覧")[0]).toMatchObject({ key: "components" })
  const demo = search("技術発表")[0]
  expect(partURL(demo.key, demo.example)).toBe("?example=deck")
  expect(search("Slack")[0]).toMatchObject({ key: "slack" })
  expect(search("")).toEqual([])
})

test("見本名で探すと該当する項目だけを縮図にし、部品名だけなら全体を返す", () => {
  const body = ["````select 表示方法", "--- 基本", "例1", "--- 信頼区間", "```chart", "日 | 時間", "1日 | 5", "```", "````"].join("\n")
  const item = { key: "chart", name: "グラフ", group: "推移", use: "", how: "", body }
  const search = guideSearch({ items: [item], pages: [] })
  expect(search("ＣＨＡＲＴ 信頼区間")).toEqual([{ ...item, example: "信頼区間", body: "```chart\n日 | 時間\n1日 | 5\n```" }])
  expect(search("グラフ")).toEqual([item])
})

test("公式サイトでは部品一覧から各種のデータを見られ、別文書への移動を必要としない", () => {
  const items = catalogItems(readFileSync(new URL("../catalog/parts.md", import.meta.url), "utf8"))
  const pages = guidePages(items)
  expect(pages.filter((p) => p.gallery)).toHaveLength(1)
  expect(pages.some((p) => p.nav || p.document)).toBe(false)
  expect(JSON.stringify(pages)).not.toContain('"to":"doc:')
  for (const kind of ["deck", "directory"]) {
    expect(parseDoc(items.find((i) => i.key === kind)!.body)[0]).toMatchObject({ type: "select", presentation: kind })
  }
  const examples: Record<string, string> = { api: "api", data: "table", stories: "flow" }
  for (const kind of Object.keys(LIST_KINDS)) {
    const item = items.find((i) => i.key === (examples[kind] ?? kind))
    expect(item?.body).toBeTruthy()
    if (!examples[kind]) expect(parseDoc(item!.body)).toContainEqual(expect.objectContaining({ type: "list", what: kind }))
  }
})

test("条件分岐表は各条件の両方の値と全条件通過時の操作を必要とする", () => {
  const check = "権限 | 投稿可能？ | 投稿可 | 閲覧のみ | 不可 | 申請"
  const end = "すべてはい | 可 | 投稿"
  const issues = (...rows: string[]) => parseFlowchart(rows, [], 1).issues
  expect(issues(check, end)).toEqual([])
  for (const rows of [[check], [end], [check, check, end], [end, check], [check.replace(" | 投稿可 |", " | 閲覧のみ |"), end], [check, end.slice(0, -2)]])
    expect(issues(...rows).length).toBeGreaterThan(0)
})
