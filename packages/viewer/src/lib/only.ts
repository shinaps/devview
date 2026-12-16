/**
 * 図を1つだけ書き出すページ。devview image が図1点を書き出すときは、URL に ?only=<部品の種類>:<ID> を付けて開く(CLI 用の引数。人が開く URL には付けない)。
 * そのときは、当たる部品(Part)とその中の部品だけが中身を描き、ほかの部品は同じ印(data-figure-part など)を持つ空の包みにする。
 * 見出しと地の文は描くので、図の一覧・名前・番号(lib/capture の captureParts)と CLI の突き合わせは変わらない。
 * ほかの図の配置・コードの色付け・表の組み立てを待たないので、書き出しが速い(写真の資料の図1点で約90ms)
 */
export type Only = { block: string; id: string }

const read = (): Only | undefined => {
  if (typeof location === "undefined") return undefined
  const v = new URLSearchParams(location.search).get("only")
  const at = v?.indexOf(":") ?? -1
  return v && at > 0 ? { block: v.slice(0, at), id: v.slice(at + 1) } : undefined
}

/** 開いたページの指定(図1点の書き出しでなければ undefined)。ページを開き直すまで変わらない */
export const only = read()

/** その部品の中身を描くか(図1点の書き出しでは当たる部品だけ) */
export const shown = (block: string, id: string | undefined) => !only || (only.block === block && only.id === (id ?? ""))

/** URL の値(CLI が作る) */
export const onlyParam = (o: Only) => `${o.block}:${o.id}`
