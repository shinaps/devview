// 人が見る部品カタログの文書を、書き手の資料 catalog/parts.md から組み立てる。
// parts.md の頭の「表現の名前」の表が、名前・まとめ(伝えたいこと)・書き方・向くことの正本。各項目の見出しはその名前で、
// 項目は「描かれ方(文書のソースそのもの)・説明の文・書き方(````markdown の囲み)」でできている。
// 書き出しには、名前の一覧(目次)と、名前・向くこと・描かれ方だけを残す: 書き方の囲みの中身と同じ文が、その前に描かれ方として書いてあるので、そこを残し、
// 書き方の囲み・説明の文・データの形の見本(json のコード)は外す。項目ごとの手作業はしない(名前の表に行を足し、同じ見出しの節を書けば、そのまま並ぶ)
import { parseDoc } from "../packages/schema/src/index.ts"

/** 表現の名前の表の1行。group は伝えたいことのまとめ、how は書き手向けの書き方、use は人に見せる「何を伝えるのに向くか」 */
export type Expression = { name: string; group: string; how: string; use: string }
export type CatalogItem = Expression & { body: string }

const NAMES_HEAD = "## 表現の名前"

/** parts.md の頭の「表現の名前」の表を読む。まとめは ### の見出し、行は「名前 | 書き方 | 向くこと」 */
export function expressions(md: string): Expression[] {
  const lines = md.split("\n")
  const start = lines.indexOf(NAMES_HEAD)
  if (start < 0) throw new Error(`catalog/parts.md に「${NAMES_HEAD}」の節がありません`)
  const out: Expression[] = []
  let group = ""
  for (const l of lines.slice(start + 1)) {
    if (/^## /.test(l)) break
    const h = /^### (.+)$/.exec(l)
    if (h) group = h[1].trim()
    const cells = /^\|(.*)\|\s*$/.exec(l)?.[1].split("|").map((x) => x.trim())
    if (!cells || cells[0] === "名前" || /^-+$/.test(cells[0])) continue
    if (cells.length !== 3 || !group) throw new Error(`catalog/parts.md の表現の名前の行が「名前 | 書き方 | 向くこと」の3つではないか、まとめの見出しの下にありません: ${l}`)
    out.push({ name: cells[0], group, how: cells[1], use: cells[2] })
  }
  return out
}

/** 名前の表のまとめを、表の順に */
export const groupsOf = (xs: Expression[]) => [...new Set(xs.map((x) => x.group))]

// 囲みの開き。閉じは同じ数の ` で始まる行(parseDoc と同じ読み方。5つの ` の囲みの中の4つの ` の囲みは閉じにならない)
const FENCE = /^(`{3,})\s*(\S*)/
const HEADING = /^#{2,3}\s+(.+)$/

/**
 * parts.md を項目に分け、名前の表の順に並べる。項目は、描かれ方が1つでもある見出し(中身のない見出し「地の文」などは書き手向けのまとまりなので項目にしない)。
 * 名前の表にない項目・項目のない名前は、目次から辿れない・飛べない名前になるのでエラーにする
 */
export function catalogItems(md: string): CatalogItem[] {
  const lines = md.split("\n")
  const fences: { start: number; end: number; how: boolean }[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(lines[i])
    if (!m) continue
    let j = i + 1
    while (j < lines.length && !lines[j].startsWith(m[1])) j++
    fences.push({ start: i, end: Math.min(j, lines.length - 1), how: m[2] === "markdown" && m[1].length >= 4 })
    i = j
  }
  // 書き方の囲みの中身と同じ行の並びを、その囲みより前で一番近い所から探す。そこが描かれ方
  const shown = new Set<number>()
  for (const f of fences.filter((f) => f.how)) {
    const want = lines.slice(f.start + 1, f.end)
    for (let s = f.start - want.length; s >= 0; s--) {
      if (want.every((l, k) => lines[s + k] === l)) {
        want.forEach((_, k) => shown.add(s + k))
        break
      }
    }
  }
  type Draft = { title: string; parts: string[] }
  const drafts: Draft[] = []
  let cur: Draft | undefined
  for (let i = 0; i < lines.length; i++) {
    if (shown.has(i)) {
      let j = i
      while (shown.has(j + 1)) j++
      cur?.parts.push(lines.slice(i, j + 1).join("\n"))
      i = j
      continue
    }
    const f = fences.find((x) => x.start === i)
    if (f) {
      const text = lines.slice(f.start, f.end + 1).join("\n")
      // 書き方の囲みとふつうのコード(データの形の見本の json など)は外す。部品になる囲み(devview・chart など、新しい種類も)は描かれ方として残す
      if (!f.how && parseDoc(text).some((b) => b.type !== "code")) cur?.parts.push(text)
      i = f.end
      continue
    }
    const h = HEADING.exec(lines[i])
    if (h) {
      cur = { title: h[1].trim(), parts: [] }
      drafts.push(cur)
    }
  }
  const items = drafts.filter((d) => d.parts.length)
  const names = expressions(md)
  const unnamed = items.filter((d) => !names.some((x) => x.name === d.title)).map((d) => d.title)
  const missing = names.filter((x) => !items.some((d) => d.title === x.name)).map((x) => x.name)
  if (unnamed.length || missing.length)
    throw new Error(
      [unnamed.length && `表現の名前の表にない節: ${unnamed.join("・")}(表に名前・書き方・向くことの行を足してください)`, missing.length && `節のない名前: ${missing.join("・")}(同じ見出しの節を書いてください)`].filter(Boolean).join(" / "),
    )
  return names.map((x) => ({ ...x, body: items.find((d) => d.title === x.name)!.parts.join("\n\n") }))
}

/**
 * 名前の一覧から節の見出しへ送るリンクの行き先。見出しの文字から空白・記号を外したもの(大文字・小文字はそのまま)。
 * # の行き先は要素の ID を先に探すので、見出しの id の規則(小文字にする)で「API」を api と書くと、見出しではなく api の部品へ送ってしまう。
 * 見出しの文字のまま(空白・記号なし)なら、要素の ID に当たらず、見出しの文字との照らし合わせで、その名前の節に送られる
 */
const headHref = (name: string) => `#${name.replace(/[^\p{L}\p{N}]/gu, "")}`

/**
 * 書き出す文書。頭に伝えたいことごとの名前の一覧(押すとその節へ移る)、続けてまとめごとの見出しの下に、名前・向くこと・描かれ方を並べる。
 * 文章の書き方は表の最後のまとめなので、最後に並ぶ
 */
export function catalogDoc(md: string): string {
  const items = catalogItems(md)
  const groups = groupsOf(items)
  const toc = [
    "名前で「これで表現して」と頼めます。括弧の付いた名前は、同じ部品の変わり種です。",
    "| 伝えたいこと | 名前 |\n|---|---|\n" + groups.map((g) => `| ${g} | ${items.filter((x) => x.group === g).map((x) => `[${x.name}](${headHref(x.name)})`).join("、")} |`).join("\n"),
  ]
  return [...toc, ...groups.flatMap((g) => [`## ${g}`, ...items.filter((x) => x.group === g).flatMap((x) => [`### ${x.name}`, x.use, x.body])])].join("\n\n") + "\n"
}
