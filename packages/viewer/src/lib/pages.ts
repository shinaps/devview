import { allBlocks, docHeadings, headingsOf, parseDoc } from "@shinaps/devview-schema"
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
