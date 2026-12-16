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

export function guideHtml(template: string, data: string) {
  const page = template.replace(
    "<title>devview</title>",
    '<title>DevView ドキュメント</title><meta name="description" content="図表を含む HTML 文書や画像を作る DevView の使い方。Skills、CLI、ライブラリ、外部連携、部品と作例。">',
  )
  return withDocumentData(page, data)
}
