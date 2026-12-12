import { expect, test } from "bun:test"
import { matchRange, searchText } from "../packages/viewer/src/lib/searchText.ts"

test("全角・半角の変換で長さが変わっても、検索結果は元の表記を強調する", () => {
  const text = "ﾃｽﾄ㍿のｶｰﾄﾞとAPI"
  for (const [query, original] of [
    ["会社", "㍿"],
    ["カード", "ｶｰﾄﾞ"],
    ["ａｐｉ", "API"],
  ]) {
    const range = matchRange(text, searchText(query))
    expect(text.slice(...range!)).toBe(original)
  }
})
