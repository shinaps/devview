/**
 * 文書の読み方のうち、index.ts・figures.ts・lanes.ts が同じ規則で使う小さな部品。
 * index.ts に置くと、図の読み方(figures.ts など)が index.ts を読み、index.ts がそれを読む輪になるので、ここに分ける
 */

export const SERIES_COLORS = ["blue", "orange", "teal", "yellow", "purple", "green"] as const
export type SeriesColor = (typeof SERIES_COLORS)[number]

// 列を埋めずに末尾へ追加できるよう、日付や担当を読む前に色の欄だけを外す。
export type BarColor = { color?: SeriesColor; colorWarning?: string }

export function takeBarColor(cells: string[], required: number): BarColor {
  const name = cells.length > required && /^color\s+(.+)$/i.exec(cells.at(-1) ?? "")?.[1]
  if (!name) return {}
  cells.pop()
  const color = SERIES_COLORS.find((c) => c === name.toLowerCase())
  return color ? { color } : { colorWarning: `色「${name}」は使えません。color の後に ${SERIES_COLORS.join(" / ")} のいずれかを書いてください` }
}

/** 系列名の末尾の括弧書き(単位)。全角・半角どちらの括弧も読む */
export const SERIES_UNIT = /\s*[(（]([^()（）]+)[)）]\s*$/

/**
 * 書き手の書いた語で引く表(SERVICES・LIST_KINDS など)に、その語があるか。`in` や添字で引くと、
 * toString・constructor のような Object の持ち物まで「ある」になり、check が誤って通すか TypeError で落ちる
 */
export const hasKey = <T extends object>(table: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(table, key)

/**
 * 素の数の形(符号・整数部・小数部)。Number() に任せると Infinity・0x10・1e3・空白まで数に読み、
 * 書き間違いが黙って描かれるので、図の数はどれもこの形だけを数にする
 */
export const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/

/**
 * インラインのコード(`…`。` の数をそろえた囲み)を repl に置き換える。コードの中の [[ID]]・V-1・数は書き方の例なので、
 * チップ・参照・読み上げの確かめで数えない(ビューアもコードとして出す)
 */
const INLINE_CODE = /(`+)(.+?)(?<!`)\1(?!`)/g
export const stripInlineCode = (text: string, repl = "") => text.replace(INLINE_CODE, repl)
/** インラインのコードを同じ長さの _ で塗る。区切りの記号(| など)を探す位置を、元の文の位置のまま使うため */
export const maskInlineCode = (text: string) => text.replace(INLINE_CODE, (c) => "_".repeat(c.length))

/** [[ ]] で囲まずに書いた「英大文字-数字」の ID(Q-1・V-2 など)。英数字や - に続く所(COVID-19a・X-1-2)は ID にしない */
export const BARE_ID = /(?<![\w-])([A-Z]+-\d+)(?![\w-])/g

/** 見込みは単位の前後どちらにも付くので、単位を読む前に外す。 */
export const SERIES_FORECAST = /\s*[(（]見込み[)）]/
export const seriesPlain = (s: string) => s.replace(SERIES_FORECAST, "").trim()
export function hasSeriesUnit(name: string) {
  const plain = seriesPlain(name)
  return !!SERIES_UNIT.exec(plain)?.[1].trim() && !!plain.replace(SERIES_UNIT, "").trim()
}

/** Markdown の表の行のセル。\| はセルの区切りではなく、文字の | として読む(check とビューアが同じに読む) */
export const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim())
/** 表の行(| で始まり | で終わる)と、2行目の区切りの行(|---|:--:|) */
export const TABLE_ROW = /^\s*\|.*\|\s*$/
export const TABLE_RULE = /^[\s|:-]+$/
