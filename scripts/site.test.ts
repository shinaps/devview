import { expect, test } from "bun:test"
import { validate } from "../packages/schema/src/index.ts"
import { parseSite } from "../packages/schema/src/site.ts"
import { guideHtml, inlineData } from "../packages/cli/src/html.ts"
import weekly from "../catalog/site/weekly.json"
const sample = weekly.layout

test("通常の本文からカードだけで続きのページへ移れ、同じキーの本文を設定で上書きしない", () => {
  const doc = { feature: { id: "weekly", title: "週報" }, doc: "今週の集計", pages: [{ id: "detail", title: "内訳", doc: "昼が最多です。" }] }
  const sections = [{ type: "cards", links: [{ to: "detail" }] }]
  expect(validate({ ...doc, layout: { sections } }).errors).toEqual([])
  expect(validate({ ...doc, layout: { sections, pages: [{ key: "detail", title: "内訳", source: "別の本文" }] } }).ok).toBe(false)
})

test("別プロジェクトのページ、見本、文書への参照を公開前に解決する", () => {
  const docs = new Map([["weekly", "本文"]])
  expect(parseSite(sample, docs).pages).toHaveLength(sample.pages.length + 1)
  expect(() => parseSite({ ...sample, pages: [{ key: "report", title: "週報", document: "weekly" }, ...sample.pages] }, new Map())).toThrow("weekly")
  expect(() => parseSite({ ...sample, items: sample.items.slice(1) }, docs)).toThrow("タブ")
  expect(() => parseSite({ ...sample, pages: [...sample.pages, sample.pages[0]] }, docs)).toThrow("重複")
})

test("リンクに認証情報や実行コードを含めず、題と説明は文字として埋め込む", () => {
  const title = "</title><script>alert(1)</script>"
  const site = (to: string) => ({ title, description: title, pages: [{ key: "", title, sections: [{ type: "links", links: [{ to, title }] }] }] })
  for (const target of ["missing", "javascript:void(0)", "https://user:pass@example.com", "doc:unknown"]) {
    expect(() => parseSite(site(target), new Map())).toThrow("リンク先")
  }
  const guide = parseSite(site("https://example.com"), new Map())
  const html = guideHtml('<title>devview</title><script type="application/json" id="spec"></script>', inlineData({ specs: [{ spec: { layout: guide } }] }))
  expect(html).not.toContain("<script>")
  expect(html).toContain("&lt;/title&gt;")
})
