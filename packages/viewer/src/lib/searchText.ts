// 日本語入力のまま打った英数字や半角カナでも、ガイドと生成文書を同じ表記で探せるようにする。
export function searchText(text: string) {
  return text.normalize("NFKC").toLowerCase()
}

let graphemes: Intl.Segmenter | undefined

/** 検索用の文字列で見つけた範囲を、表示用の原文の位置に戻す。 */
export function matchRange(text: string, needle: string): [number, number] | undefined {
  if (!needle) return
  const normalized = searchText(text)
  const start = normalized.indexOf(needle)
  if (start < 0) return
  const end = start + needle.length
  if (normalized === text || (normalized.length === text.length && text.toLowerCase() === normalized)) return [start, end]
  // 「ﾄﾞ」は1文字に縮み「㍿」は4文字に広がる。濁点や結合文字の途中で強調を切らない。
  if (!("Segmenter" in Intl)) return
  graphemes ??= new Intl.Segmenter("ja", { granularity: "grapheme" })
  let offset = 0
  let from: number | undefined
  for (const { index, segment } of graphemes.segment(text)) {
    offset += searchText(segment).length
    if (offset > start) from ??= index
    if (offset >= end && from !== undefined) return [from, index + segment.length]
  }
}
