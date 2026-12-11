import { KIND, type Model, type RefKind } from "./model"

/**
 * 要素の索引。検索(CommandPalette)と構成図の箱の吹き出し(その箱が出てくる手順図・API・テーブル)が同じ対応を使う
 * (検索で名前を打つと並ぶ要素と、箱の吹き出しに並ぶ要素が食い違わないように)
 */

/** 要素のデータに書いた文字すべて(手順のラベル・説明、項目の名前・説明、列名など)。名前だけで引くと、文書に出ている文で探して「見つかりません」になる */
export function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") {
    if (v.trim()) out.push(v)
  } else if (Array.isArray(v)) v.forEach((x) => texts(x, out))
  else if (v && typeof v === "object") Object.values(v).forEach((x) => texts(x, out))
  return out
}

/** 要素の画面に出す名前(題のある種類は「ID 題」) */
export function refName(model: Model, id: string): string | undefined {
  const ref = model.refs.get(id)
  return ref ? (KIND[ref.kind].titled && ref.title ? `${ref.label} ${ref.title}` : ref.label) : undefined
}

/** 要素の ID だけの値と、文の中の [[ID]] を、画面に出す名前にする(内部の ID を検索の候補にそのまま出さない) */
export function shown(t: string, model: Model): string {
  const name = (id: string) => refName(model, id)
  return name(t.trim()) ?? t.replace(/\[\[([^\]]+)\]\]/g, (m, id: string) => name(id) ?? m)
}

/** 箱の吹き出しに並べる種類と、その並び(手順図 → API → テーブル・バケット) */
const USED_IN: RefKind[] = ["flow", "endpoint", "table", "bucket"]

/**
 * その要素(コンポーネント)が出てくる手順図・API・テーブル。データの値がちょうどその ID か、文の中に [[ID]] と書いたものだけを拾う
 * (手順の from・to、API の component・calls・consumers、テーブルの store。検索の索引が名前で当てるのと同じ値)。
 * 名前の部分一致では拾わない(説明の文に「API」と出てくるだけの要素まで、その箱の行き先に並ぶ)。
 * 並びは種類の順、同じ種類はデータの順
 */
export function usedIn(model: Model, id: string): string[] {
  const mark = `[[${id}]]`
  return [...model.refs.values()]
    .filter((r) => USED_IN.includes(r.kind) && r.id !== id)
    .sort((a, b) => USED_IN.indexOf(a.kind) - USED_IN.indexOf(b.kind))
    .flatMap((r) => (texts(model.raw.get(r.id)).some((t) => t.trim() === id || t.includes(mark)) ? [r.id] : []))
}
