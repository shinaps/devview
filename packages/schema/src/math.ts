/**
 * 数式(```math の囲みと、文の中の $…$)。LaTeX の記法で書き、MathML にしてブラウザの組版で描く。
 *
 * 変換は Temml(LaTeX → MathML の小さなライブラリ)を使う。KaTeX と比べて選んだ理由:
 * - KaTeX は HTML と CSS で組み、専用のフォント(woff2 で数百 KB)が要る。devview の HTML は1枚で外へ取りに行かないので、フォントを全部埋め込むことになる。
 *   Temml は MathML を出し、ブラウザの MathML Core の組版と OS の数式のフォント(Cambria Math・STIX Two Math)で描くので、フォントを埋め込まない
 * - 画像の書き出し(foreignObject で canvas に描く)でも、MathML はただの要素なので、そのまま写る
 * - check(Node)でも同じ関数で読めるので、書き間違いを check で知らせられる
 * MathJax は大きすぎる(1枚の HTML に入れる重さに見合わない)。
 * \href などの外へのリンク・色の指定は使わせない(trust は既定の false)。
 */
import temml from "temml"

/** 数式を MathML の文字列にする。読めなければ error に理由を返す(描くときは書いたままの文字を出す) */
export function renderMath(tex: string, display: boolean): { html: string; error?: string } {
  try {
    return { html: temml.renderToString(tex, { displayMode: display, throwOnError: true, annotate: true }) }
  } catch (e) {
    return {
      html: "",
      error: String((e as Error).message ?? e)
        .replace(/\s+/g, " ")
        .trim(),
    }
  }
}

/**
 * ```math の中身を、空行で区切った式ごとに分ける(1つの囲みに式をいくつも並べられる。揃えて並べたいときは aligned の中で \\ で改行する)。
 * 囲みの後ろの語は書かない(番号は式の中に \tag{1} と書く)
 */
export type MathItem = { tex: string; html: string; tag?: string; line: number }

export function parseMath(body: string[]): { items: MathItem[]; issues: { line?: number; message: string; error?: boolean }[] } {
  const items: MathItem[] = []
  const issues: { line?: number; message: string; error?: boolean }[] = []
  let cur: string[] = []
  let start = 0
  const flush = () => {
    const tex = cur.join("\n").trim()
    cur = []
    if (!tex) return
    // 番号(\tag{1})は式から外し、ビューアが式の右端に置く。Temml は番号を幅 100% の表で右へ寄せるが、
    // ブラウザの MathML の組版は式の中の表の幅の % を効かせないので、番号が式のすぐ後ろに付いてしまう
    const tags = [...tex.matchAll(/\\tag\*?\{([^{}]*)\}/g)]
    const tag = tags.at(-1)?.[1]
    if (tags.length > 1) issues.push({ line: start, message: "1つの式に \\tag は1つだけ書いてください(揃えた複数行に番号を付けるなら、式を空行で分けます)" })
    const body = tex.replace(/\\tag\*?\{[^{}]*\}/g, "").trim()
    const r = renderMath(body, true)
    if (r.error) issues.push({ line: start, error: true, message: `数式が読めません: ${r.error}` })
    items.push({ tex, html: r.html, ...(tag !== undefined ? { tag } : {}), line: start })
  }
  body.forEach((l, k) => {
    if (!l.trim()) return flush()
    if (!cur.length) start = k
    cur.push(l)
  })
  flush()
  if (!items.length) issues.push({ error: true, message: "```math の中に LaTeX の記法で式を書いてください(例: x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a})" })
  return { items, issues }
}

/**
 * 文の中の数式 $…$。値段の $ と取り違えないための決まり:
 * - 開きの $ の直後と、閉じの $ の直前は空白でない(「$5 と $10」は、閉じの候補の前が空白なので式にならない)
 * - 閉じの $ の直後は数字でない(「$5-$10」は式にならない)
 * - 数字で始まる中身は、式の記号(\ ^ _ { } = < >)を含むときだけ式にする(「$5 and x$」のような、値段で始まる文を式にしない)
 * - 1行の中だけ・中に $ を含まない。前が \ の $ は式の始まりにしない
 */
export const INLINE_MATH_SOURCE = String.raw`(?<![\\$])\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?![\d$])`
const INLINE_MATH = new RegExp(INLINE_MATH_SOURCE, "g")
export const isInlineMath = (body: string) => !/^\d/.test(body) || /[\\^_{}=<>]/.test(body)

/** 文の中の数式(コードの中は除いてから渡す) */
export const inlineMaths = (text: string) => [...text.matchAll(INLINE_MATH)].filter((m) => isInlineMath(m[1])).map((m) => ({ tex: m[1], index: m.index }))
