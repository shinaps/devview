// 人が見る部品カタログの文書を、書き手の資料 catalog/parts.md から組み立てる。
// parts.md の頭の「表現の名前」の表が、キー・名前・まとめ(伝えたいこと)・書き方・向くことの正本。各項目の見出しはその名前で、
// 項目は「描かれ方(文書のソースそのもの)・説明の文・書き方(````markdown の囲み)」でできている。
// 書き出しには、名前の一覧(目次)と、名前・向くこと・描かれ方だけを残す: 書き方の囲みの中身と同じ文が、その前に描かれ方として書いてあるので、そこを残し、
// 書き方の囲み・説明の文・データの形の見本(json のコード)は外す。項目ごとの手作業はしない(名前の表に行を足し、同じ見出しの節を書けば、そのまま並ぶ)
import { isFenceClose, parseDoc } from "../packages/schema/src/index.ts"

/**
 * 表現の名前の表の1行。key は利用者・エージェントが英語で呼べる一意の識別子(小文字の kebab-case。描く部品が違うものだけ。変わり種はキーにせず、節の「書けること」に並べる)、
 * name は日本語の名前(節の見出し)、group は伝えたいことのまとめ、how は書き手向けの書き方、use は人に見せる「何を伝えるのに向くか」
 */
export type Expression = { key: string; name: string; group: string; how: string; use: string }
export type CatalogItem = Expression & { body: string }

const NAMES_HEAD = "## 表現の名前"

/** parts.md の頭の「表現の名前」の表を読む。まとめは ### の見出し、行は「キー | 名前 | 書き方 | 向くこと」(キーはコードの書き方で) */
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
    const cells = /^\|(.*)\|\s*$/
      .exec(l)?.[1]
      .split("|")
      .map((x) => x.trim())
    if (!cells || cells[0] === "キー" || /^-+$/.test(cells[0])) continue
    if (cells.length !== 4 || !group) throw new Error(`catalog/parts.md の表現の名前の行が「キー | 名前 | 書き方 | 向くこと」の4つではないか、まとめの見出しの下にありません: ${l}`)
    out.push({ key: cells[0].replace(/^`|`$/g, ""), name: cells[1], group, how: cells[2], use: cells[3] })
  }
  return out
}

/** 名前の表のまとめを、表の順に */
export const groupsOf = (xs: Expression[]) => [...new Set(xs.map((x) => x.group))]

// 囲みの開き。閉じは parseDoc と同じ isFenceClose で読む(開きと同じ数以上の ` だけの行。5つの ` の囲みの中の4つの ` の行や、``` の後ろに言語を書いた行は閉じにならない)
const FENCE = /^(`{3,})\s*(\S*)/
const HEADING = /^#{2,3}\s+(.+)$/

/**
 * 表現ではなく、いくつかの表現を組み合わせた文書の例の節(「## 例: 運用手順」)。名前の表には載せず、書き出しの最後に見出しのまま並べる
 * (表に載せると、利用者が頼める表現の名前のように読めるため)
 */
const EXAMPLE = /^例: /

/** parts.md を見出しごとに分け、描かれ方(と部品になる囲み)を集める。中身のない見出し(「文章」などの書き手向けのまとまり)は外す */
function sections(md: string): { title: string; body: string }[] {
  const lines = md.split("\n")
  const fences: { start: number; end: number; how: boolean }[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(lines[i])
    if (!m) continue
    let j = i + 1
    while (j < lines.length && !isFenceClose(lines[j], m[1])) j++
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
    // 「書けること」の表(書けること・書き方・描かれ方)は、変わり種の一覧として書き出しにも載せる(キーのない変わり種を、読む人が見本を選ぶ前に見渡せるように)
    if (/^\| 書けること \| 書き方 \| 描かれ方 \|/.test(lines[i])) {
      let j = i
      while (lines[j + 1]?.startsWith("|")) j++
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
  return drafts.filter((d) => d.parts.length).map((d) => ({ title: d.title, body: d.parts.join("\n\n") }))
}

/**
 * parts.md を項目に分け、名前の表の順に並べる。項目は、描かれ方が1つでもある見出しのうち、文書の例の節でないもの。
 * 名前の表にない項目・項目のない名前は、目次から辿れない・飛べない名前になるのでエラーにする
 */
export function catalogItems(md: string): CatalogItem[] {
  const items = sections(md).filter((d) => !EXAMPLE.test(d.title))
  const names = expressions(md)
  const unnamed = items.filter((d) => !names.some((x) => x.name === d.title)).map((d) => d.title)
  const missing = names.filter((x) => !items.some((d) => d.title === x.name)).map((x) => x.name)
  if (unnamed.length || missing.length)
    throw new Error(
      [
        unnamed.length && `表現の名前の表にない節: ${unnamed.join("・")}(表にキー・名前・書き方・向くことの行を足してください)`,
        missing.length && `節のない名前: ${missing.join("・")}(同じ見出しの節を書いてください)`,
      ]
        .filter(Boolean)
        .join(" / "),
    )
  return names.map((x) => ({ ...x, body: items.find((d) => d.title === x.name)!.body }))
}

/**
 * 書き出しの節の見出しはキーだけにし、日本語の名前はすぐ下の行の頭に太字で添える(「`sankey`」の下に「**サンキー** 量が…」)。
 * 見出しはそのまま右の目次に載り、目次の列は狭い(1440 の幅で約 200px)。キーと名前を並べた見出しは、長い名前が2行に折れて目次が読みにくくなる
 */
export const itemHeading = (x: Pick<Expression, "key">) => `\`${x.key}\``
/** 頭の一覧のリンクの文字。キーと名前の組(リンクの中のコードの書き方は描かれないので、キーは地の文字で) */
export const itemLink = (x: Pick<Expression, "key" | "name">) => `${x.key} ${x.name}`
/** 見出しのすぐ下の行。日本語の名前と、向くこと */
export const itemLead = (x: Pick<Expression, "name" | "use">) => `**${x.name}** ${x.use}`

/**
 * 一覧から節の見出しへ送るリンクの行き先。キーを大文字にしたもの。
 * # の行き先は要素の ID を先に探すので、キーのまま(`api`)だと、見出しではなく同じ ID の部品(api)へ送ってしまう。
 * 要素の ID の照らし合わせは大文字・小文字を区別し、見出しの文字との照らし合わせは区別しないので、大文字ならその節に送られる
 */
export const headHref = (x: Pick<Expression, "key">) => `#${x.key.toUpperCase()}`

/**
 * 書き出す文書。頭に伝えたいことごとのキーと名前の一覧(押すとその節へ移る)、続けてまとめごとの見出しの下に、キー・名前と向くこと・描かれ方を並べる。
 * 描かれ方の中の節へのリンク(parts.md の見出しの名前を指す [文](#注記))は、書き出しの見出しへ付け替える。
 * 文章の書き方は表の最後のまとめなので、表現の最後に並び、その後ろに文書の例の節が続く
 */
export function catalogDoc(md: string): string {
  const items = catalogItems(md)
  const groups = groupsOf(items)
  const relink = (body: string) => items.reduce((b, x) => b.replaceAll(`](#${x.name})`, `](${headHref(x)})`), body)
  const toc = [
    "キーか名前で「これで表現して」と頼めます。同じ部品の変わり種(構成図の障害、手順図の分岐など)は、節の中の選ぶボタンで切り替えて見られます。",
    "| 伝えたいこと | キーと名前 |\n|---|---|\n" +
      groups
        .map(
          (g) =>
            `| ${g} | ${items
              .filter((x) => x.group === g)
              .map((x) => `[${itemLink(x)}](${headHref(x)})`)
              .join("、")} |`,
        )
        .join("\n"),
  ]
  const examples = sections(md).filter((d) => EXAMPLE.test(d.title))
  return (
    [
      ...toc,
      ...groups.flatMap((g) => [`## ${g}`, ...items.filter((x) => x.group === g).flatMap((x) => [`### ${itemHeading(x)}`, itemLead(x), relink(x.body)])]),
      ...examples.flatMap((d) => [`## ${d.title}`, relink(d.body)]),
    ].join("\n\n") + "\n"
  )
}

/**
 * 選んで見る(```select)の囲みをほどき、どの項目も上から順に並べた文書にする(項目の前に「題: 項目の名前」の太字の行)。
 * smoke は部品カタログの見本の描かれ方を、全部の項目を描いた文書で確かめる(選ばれていない項目は描かれないので、そのままでは最初の項目しか見られない)。
 * 選んで見るそのものの動きは、ほどかない書き出しで確かめる
 */
export function flattenSelects(md: string): string {
  const out: string[] = []
  const lines = md.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(lines[i])
    if (!m) {
      out.push(lines[i])
      continue
    }
    let j = i + 1
    while (j < lines.length && !isFenceClose(lines[j], m[1])) j++
    if (m[2] !== "select") {
      out.push(...lines.slice(i, j + 1))
      i = j
      continue
    }
    const title = lines[i].slice(m[0].length).trim()
    let inner = ""
    for (const l of lines.slice(i + 1, j)) {
      const f = FENCE.exec(l)
      const item = !inner && !f && /^-{3,}\s+(\S.*?)\s*$/.exec(l)
      if (inner) {
        if (isFenceClose(l, inner)) inner = ""
      } else if (f) inner = f[1]
      out.push(item ? `\n**${title ? `${title}: ` : ""}${item[1]}**\n` : l)
    }
    i = j
  }
  return out.join("\n")
}
