import type { Model } from "./model"

/** 要素のデータに書いた文字すべて(手順のラベル・説明、項目の名前・説明、列名など)。名前だけで引くと、文書に出ている文で探して「見つかりません」になる */
export function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") {
    if (v.trim()) out.push(v)
  } else if (Array.isArray(v)) v.forEach((x) => texts(x, out))
  else if (v && typeof v === "object") Object.values(v).forEach((x) => texts(x, out))
  return out
}

/** 要素の画面に出す名前 */
export function refName(model: Model, id: string): string | undefined {
  return model.refs.get(id)?.label
}

/** 要素の ID だけの値と、文の中の [[ID]] を、画面に出す名前にする(内部の ID を検索の候補にそのまま出さない) */
export function shown(t: string, model: Model): string {
  const name = (id: string) => refName(model, id)
  return name(t.trim()) ?? t.replace(/\[\[([^\]]+)\]\]/g, (m, id: string) => name(id) ?? m)
}
