const specTag = /<script type="application\/json" id="spec">([\s\S]*?)<\/script>/

/** HTML へ埋め込み済みの JSON だけを取り出す。カタログと通常の文書でビューア本体を共有する。 */
export function documentData(html: string): string {
  const data = html.match(specTag)?.[1]
  if (!data) throw new Error("HTML に文書のデータがありません")
  return data
}

/** JSON の中の「<」で script 要素を閉じさせない。文法中の U+FFFD も壊れた UTF-8 と区別する。 */
export function inlineData(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\uFFFD/g, "\\ufffd")
}

export function withDocumentData(template: string, data: string): string {
  // 置き換えは関数で渡す。埋め込むコードに含まれる $& などを置換パターンとして読ませない
  return template.replace(specTag, () => `<script type="application/json" id="spec">${data}</script>`)
}

export function guideHtml(template: string, data: string, site: { title: string; description?: string } = JSON.parse(data).specs[0].spec.layout) {
  const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
  const page = template.replace("<title>devview</title>", () => `<title>${escape(site.title)}</title><meta name="description" content="${escape(site.description ?? "")}">`)
  return withDocumentData(page, data)
}

// 公式ガイドと配布 CLI の catalog だけに同じ共有画像を付ける。利用者の文書には付けない。
export function withCatalogImage(html: string) {
  return html.replace("</title>", '</title><meta property="og:image" content="https://raw.githubusercontent.com/shinaps/devview/main/docs/guide.png">')
}
