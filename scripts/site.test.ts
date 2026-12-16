import { expect, test } from "bun:test"
import { parseSite } from "../packages/schema/src/site.ts"
import { guideHtml, inlineData } from "../packages/cli/src/html.ts"
import sample from "../catalog/site/site.json"

test("別プロジェクトのページ、見本、文書への参照を公開前に解決する", () => {
  const docs = new Map([["weekly", "本文"]])
  expect(parseSite(sample, docs).pages).toHaveLength(sample.pages.length)
  expect(() => parseSite(sample, new Map())).toThrow("weekly")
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
  const html = guideHtml('<title>devview</title><script type="application/json" id="spec"></script>', inlineData({ guide }))
  expect(html).not.toContain("<script>")
  expect(html).toContain("&lt;/title&gt;")
})
