import { expect, test } from "bun:test"
import { guideSearch } from "../packages/viewer/src/guide/search.ts"

test("部品とレシピを横断し、本文に登場する語より名前・識別子の一致を優先する", () => {
  const item = { key: "architecture", name: "構成図", group: "構造", use: "", how: "", body: "API の開発時間" }
  const api = { ...item, key: "api", name: "API", body: "リクエスト" }
  const recipe = { key: "time", title: "開発時間", description: "API の集計", source: "" }
  const search = guideSearch({ items: [item, api], recipes: [recipe] })
  expect(search(" Ａｐｉ ")).toEqual([api, item, recipe])
  expect(search("開発時間")).toEqual([recipe, item])
  expect(search("開発 時間")).toEqual([recipe, item])
  expect(search("API　リクエスト")).toEqual([api])
  expect(search("  ")).toEqual([item, api])
  const byTime = guideSearch({ items: [{ ...item, key: "timeline" }], recipes: [recipe] })
  expect(byTime("time ＴＩＭＥ")).toEqual(byTime("time"))
})

test("見本名で探すと該当する項目だけを縮図にし、部品名だけなら全体を返す", () => {
  const body = ["````select 表示方法", "--- 基本", "例1", "--- 信頼区間", "```chart", "日 | 時間", "1日 | 5", "```", "````"].join("\n")
  const item = { key: "chart", name: "グラフ", group: "推移", use: "", how: "", body }
  const search = guideSearch({ items: [item], recipes: [] })
  expect(search("ＣＨＡＲＴ 信頼区間")).toEqual([{ ...item, example: "信頼区間", body: "```chart\n日 | 時間\n1日 | 5\n```" }])
  expect(search("グラフ")).toEqual([item])
})
