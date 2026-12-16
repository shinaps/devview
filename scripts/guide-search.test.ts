import { expect, test } from "bun:test"
import { aliases, guidePages } from "./guide-pages.ts"
import { guideSearch } from "../packages/viewer/src/guide/search.ts"
import { readFileSync } from "node:fs"
import { catalogItems } from "./catalog-doc.ts"
import { movedExample, partURL } from "../packages/viewer/src/guide/links.ts"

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
  expect(search("注文と決済")[0]).toMatchObject({ key: "examples" })
  expect(search("部品一覧")[0]).toMatchObject({ key: "components" })
  const demo = search("提案資料")[0]
  expect(partURL(demo.key, demo.example)).toBe("?example=deck")
  expect(search("Slack")[0]).toMatchObject({ key: "slack" })
  expect(search("")).toEqual([])
})

test("見本名で探すと該当する項目だけを縮図にし、部品名だけなら全体を返す", () => {
  const body = ["````select 表示方法", "--- 基本", "例1", "--- 信頼区間", "```chart", "日 | 時間", "1日 | 5", "```", "````"].join("\n")
  const item = { key: "chart", name: "グラフ", group: "推移", use: "", how: "", body }
  const search = guideSearch({ items: [item], pages: [], aliases })
  expect(search("ＣＨＡＲＴ 信頼区間")).toEqual([{ ...item, example: "信頼区間", body: "```chart\n日 | 時間\n1日 | 5\n```" }])
  expect(search("グラフ")).toEqual([item])
})

// 公開済みのキーは現行カタログから生成すると削除を検出できない。
test("旧ガイドの各URLと検索が、同じ見本を開く", () => {
  const legacy =
    "architecture class tree flow stage-views story journey states timeline trace api table er stats chart pie sankey calc calendar gantt checklist diff compare deck preview directory select image gitgraph replies decision question md-table impact review-focus list assumptions prose inline math chip callout pages live code".split(
      " ",
    )
  const items = catalogItems(readFileSync(new URL("../catalog/parts.md", import.meta.url), "utf8"))
  const search = guideSearch({ items, pages: [], aliases })
  const keys = new Set(items.map((i) => i.key))
  expect(keys.size).toBe(items.length)
  for (const key of legacy) {
    const moved = movedExample(aliases, key)
    if (!moved) {
      expect(keys.has(key)).toBe(true)
      continue
    }
    expect(keys.has(key)).toBe(false)
    const { part, example } = moved
    expect(search(key)[0]).toMatchObject({ key: part, example })
    expect(search(key === "list" ? "種類ごとの一覧" : example)[0]).toMatchObject({ key: part, example })
  }
  expect(search("前提").length).toBeGreaterThan(1)
  expect(search("pie ドーナツ")[0]).toMatchObject({ key: "chart", example: "ドーナツ" })
  expect(search("種類ごとの一覧 テーブル")[0]).toMatchObject({ key: "table", example: "テーブル一覧" })
  expect(movedExample(aliases, "pie", "ドーナツ")).toEqual({ part: "chart", example: "ドーナツ" })
  expect(movedExample(aliases, "list", "テーブル")).toEqual({ part: "table", example: "テーブル一覧" })
})
