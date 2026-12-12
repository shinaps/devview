const specTag = /<script type="application\/json" id="spec">([\s\S]*?)<\/script>/

/** HTML へ埋め込み済みの JSON だけを取り出す。カタログと通常の文書でビューア本体を共有する。 */
export function documentData(html: string): string {
  const data = html.match(specTag)?.[1]
  if (!data) throw new Error("HTML に文書のデータがありません")
  return data
}

export function withDocumentData(template: string, data: string): string {
  // 置き換えは関数で渡す。埋め込むコードに含まれる $& などを置換パターンとして読ませない
  return template.replace(specTag, () => `<script type="application/json" id="spec">${data}</script>`)
}
