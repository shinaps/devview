import { allBlocks, docHeadings, headingsOf, matchHeading, parseDoc, type DocBlock, type DocHeading } from "@shinaps/devview-schema"
import type { Model } from "./model"

/** ほかのページで検索に出すもの。見出し(id はそのページの見出しの id)と、地の文の行(head はその前の見出しの id) */
export type PageHit = { page: string; title: string; text: string; where: string; id?: string }

/** 検索の文字にする行。Markdown の記号を落とし、[[ID]] は要素の名前にする */
const plain = (line: string, name: (id: string) => string | undefined) =>
  line
    .replace(/^\s*(?:[-*+]|\d+\.|>|\|)\s*(?:\[[ x]\]\s*)?/, "")
    .replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => name(id.trim()) ?? id)
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*|`|\|/g, " ")
    .replace(/\s+/g, " ")
    .trim()

/**
 * 今のページのほかのページの見出しと地の文。⌘K の検索は全ページを対象にし、ほかのページの候補にはページの名前を添える
 * (ほかのページは画面に描いていないので、画面の文字ではなく文書の Markdown から拾う)
 */
export function otherPages(model: Pick<Model, "pages" | "page" | "refs" | "spec">, name: (id: string) => string | undefined): { heads: PageHit[]; texts: PageHit[] } {
  const heads: PageHit[] = []
  const texts: PageHit[] = []
  const taken = [...model.refs.keys(), ...(model.spec.review?.focus.map((f) => f.id) ?? [])]
  for (const p of model.pages) {
    if (p.id === model.page) continue
    const title = p.id ? p.title : model.spec.feature.title
    const blocks = parseDoc(p.doc)
    const hs = docHeadings(model.spec, blocks, taken, false)
    let k = 0
    let at: { text: string; id: string } | undefined
    for (const h of hs) heads.push({ page: p.id, title, text: h.text, where: title, id: h.id })
    for (const b of allBlocks(blocks)) {
      if (b.type !== "md") continue
      for (const l of b.text.split("\n")) {
        if (headingsOf(l).length) {
          at = hs.filter((h) => h.block !== "end")[k++]
          continue
        }
        const text = plain(l, name)
        if (text && !/^[-:\s]+$/.test(text)) texts.push({ page: p.id, title, text, where: at ? `${title} › ${at.text}` : title, id: at?.id })
      }
    }
  }
  return { heads, texts }
}

/**
 * 段落の頭。吹き出しで行き先の中身を思い出せるだけの長さ(吹き出しの幅で2〜3行)にする。途中で切らず文の切れ目で止め、省略の印も付けない
 * (切れた文は読み違えるので、最初の1文はどれだけ長くても全部出す)
 */
const LEAD_MAX = 90
export function leadOf(text: string): string {
  const sentences = text
    .trim()
    .split(/(?<=[。！？!?])|(?<=\.)\s+/)
    .filter((x) => x.trim())
  let out = ""
  for (const x of sentences) {
    if (out && out.length + x.length > LEAD_MAX) break
    out += (out && /[.!?]$/.test(out) ? " " : "") + x.trim()
  }
  return out
}

/** 段落の行(箇条書き・表・引用・注記・画像の行ではない、文の行) */
const PROSE_LINE = /^(?![-*+]\s|\d+\.\s|[|>!]|#{1,6}\s)\S/

/** その見出しの下の最初の段落(次の見出しまでに段落がなければ undefined)。図や表を挟んだ後の段落も、同じ節の中なら拾う */
function leadAfter(blocks: DocBlock[], heads: DocHeading[], h: DocHeading, name: (id: string) => string | undefined): string | undefined {
  if (h.block === "end") return undefined
  // 同じブロックの中の見出しの何番目か(見出しの行を数えて、その下から読む)
  let skip = heads.filter((x) => x.block === h.block).indexOf(h)
  for (let i = h.block; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.type !== "md") continue
    const para: string[] = []
    for (const l of b.text.split("\n")) {
      if (skip >= 0) {
        if (headingsOf(l).length) skip--
        continue
      }
      if (headingsOf(l).length) return para.length ? leadOf(plain(para.join(" "), name)) : undefined
      if (PROSE_LINE.test(l.trim())) para.push(l.trim())
      else if (para.length) return leadOf(plain(para.join(" "), name))
    }
    if (para.length) return leadOf(plain(para.join(" "), name))
  }
  return undefined
}

/** ページへのリンクの吹き出しに出す見出しの数。目次の代わりに全部並べず、ページの中身が分かる数で止める */
const PEEK_HEADS = 6

/**
 * ほかのページへのリンクの行き先。# があれば、移った先と同じ順(そのページに置いた要素 → そのページの見出し → ほかのページの要素)で決め、
 * 見出しならその文字と下の段落の頭、要素ならその ID。# がなければページの見出し(##)の並び、見出しがなければ頭の段落。
 * 描いていないページなので、画面ではなく文書の Markdown から拾う(見出しの id は目次・検索と同じ docHeadings で決める)
 */
export type PagePeek = { title: string; head?: string; lead?: string; heads?: string[]; more?: number; element?: string }
export function pagePeek(
  model: Pick<Model, "pages" | "refs" | "spec" | "placements">,
  page: string,
  hash: string | undefined,
  name: (id: string) => string | undefined,
): PagePeek | undefined {
  const p = model.pages.find((x) => x.id === page)
  if (!p) return undefined
  const title = p.id ? p.title : model.spec.feature.title
  const blocks = parseDoc(p.doc)
  const taken = [...model.refs.keys(), ...(model.spec.review?.focus.map((f) => f.id) ?? [])]
  const hs = docHeadings(model.spec, blocks, taken, false)
  if (hash) {
    if (model.placements.get(hash) === page) return { title, element: hash }
    const h = matchHeading(hs, hash)
    if (h) return { title, head: h.text, lead: leadAfter(blocks, hs, h, name) }
    return model.refs.has(hash) ? { title, element: hash } : { title }
  }
  const h2 = hs.filter((h) => h.level === 2)
  if (h2.length) return { title, heads: h2.slice(0, PEEK_HEADS).map((h) => h.text), more: Math.max(0, h2.length - PEEK_HEADS) }
  const top = hs.find((h) => h.level === 1)
  return { title, lead: top ? leadAfter(blocks, hs, top, name) : undefined }
}
