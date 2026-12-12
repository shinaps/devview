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
