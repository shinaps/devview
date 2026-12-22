import { FileText } from "lucide-react"
import type { ReactNode } from "react"
import { findHeading } from "../lib/doc"
import { leadOf, pagePeek } from "../lib/pages"
import { useSpecData } from "../lib/store"
import { RefSummary } from "./parts"

/** 文の中のリンクの行き先。page はそのページ(今のページの中へのリンクなら今のページ)、hash は # の後ろ(要素の ID か見出し) */
export type LinkTarget = { page: string; hash?: string }

/**
 * 今のページの中の # の行き先。押したときの DocLink と同じ順で決める: 画面にある要素 → ほかのページに置いた要素(同じ名前の見出しがなければ)→ 見出し
 * (違う順で決めると、吹き出しに出たものと押して着く所が食い違う)
 */
export function samePageTarget(model: { placements: Map<string, string> }, target: string): { element: string } | { heading: HTMLElement } | undefined {
  // 表だけのときも送信元・送信先は図を開いて移れる。リンクのプレビューでは図を開かない。
  const id = CSS.escape(target)
  if (document.querySelector(`main :is([data-ref="${id}"],[data-diagram-ref="${id}"])`) || (model.placements.has(target) && !findHeading(target))) return { element: target }
  const h = findHeading(target)
  return h ? { heading: h } : undefined
}

/**
 * 画面にある見出しの下の、最初の段落の頭。次の見出しまでの地の文の段落だけを見る(部品のカード・表・注記の中の文は、その節の説明ではない)。
 * 描いた文を読むので、チップは画面と同じ名前で出る
 */
function domLead(h: HTMLElement): string | undefined {
  const all = [...document.querySelectorAll<HTMLElement>("main article :is(h1, h2, h3, h4, h5, h6, p)")]
  for (const el of all.slice(all.indexOf(h) + 1)) {
    if (el.tagName !== "P") return undefined
    if (el.closest("[data-block], [data-ref], table, [data-alert]")) continue
    const text = el.textContent?.trim()
    if (text) return leadOf(text)
  }
  return undefined
}

/**
 * リンクの吹き出しの中身。リンクの文で分からないことだけを出す: ほかのページならそのページの題(と # の見出しか要素、見出しの並び)、
 * 同じページの見出しなら見出しの文字と下の段落の頭、要素ならチップと同じ要素の概要
 */
export function LinkPeekBody({ to }: { to: LinkTarget }) {
  const { model } = useSpecData()
  const name = (id: string) => model.refs.get(id)?.label
  if (to.page === model.page && to.hash) {
    const t = samePageTarget(model, to.hash)
    if (!t) return <code className="text-xs text-muted-foreground">#{to.hash}</code>
    if ("element" in t) return <RefSummary id={t.element} />
    return <Head text={t.heading.textContent ?? ""} lead={domLead(t.heading)} />
  }
  const p = pagePeek(model, to.page, to.hash, name)
  if (!p) return null
  const page = (
    <div data-peek-page className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <FileText aria-hidden="true" className="size-3.5 flex-none" />
      <span className="min-w-0">{p.title}</span>
    </div>
  )
  if (p.element)
    return (
      <>
        {page}
        <div className="mt-2 border-t border-line pt-2">
          <RefSummary id={p.element} />
        </div>
      </>
    )
  if (p.head)
    return (
      <>
        {page}
        <Head text={p.head} lead={p.lead} className="mt-1" />
      </>
    )
  // # のないページへのリンク: ページの題を見出しにし、その下に見出しの並びか頭の段落
  return (
    <>
      <div className="flex items-center gap-1.5">
        <FileText aria-hidden="true" className="size-4 flex-none text-ink" />
        <span data-peek-title className="min-w-0 font-semibold">
          {p.title}
        </span>
      </div>
      {p.heads ? (
        <ul data-peek-heads className="mt-1.5 grid gap-0.5 text-muted-foreground">
          {p.heads.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
          {!!p.more && <li className="text-xs text-faint">ほか {p.more} 件</li>}
        </ul>
      ) : (
        p.lead && <Lead>{p.lead}</Lead>
      )}
    </>
  )
}

function Head({ text, lead, className }: { text: string; lead?: string; className?: string }) {
  return (
    <div className={className}>
      <div data-peek-title className="font-semibold">
        {text}
      </div>
      {lead && <Lead>{lead}</Lead>}
    </div>
  )
}

const Lead = ({ children }: { children: ReactNode }) => (
  <p data-peek-lead className="mt-1 text-muted-foreground">
    {children}
  </p>
)
