import { Fragment, type ReactNode } from "react"
import { useSpecData } from "../lib/store"
import { RefChip, RowId } from "./parts"

/**
 * 文書の地の文を描く、小さな Markdown。エージェントが書いた文をそのまま HTML にしないよう、要る書き方だけを React で組む。
 * 見出し(# 〜 ###)・段落・箇条書き(- と 1.)・引用(>)・区切り線(---)と、
 * 行の中の `コード`・**強調**・[文](https://… か #要素ID)・[[要素ID]](その要素へのチップ)だけを扱う。ほかはそのまま文字で出す
 */
export function Markdown({ text }: { text: string }) {
  return <>{blocks(text.split("\n"))}</>
}

type Para = { kind: "p" | "quote"; lines: string[] } | { kind: "h"; level: number; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "hr" }

function parse(lines: string[]): Para[] {
  const out: Para[] = []
  for (const raw of lines) {
    const line = raw.trimEnd()
    const last = out.at(-1)
    const h = /^(#{1,3})\s+(.*)$/.exec(line)
    const ul = /^\s*[-*]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    if (!line.trim()) out.push({ kind: "p", lines: [] })
    else if (h) out.push({ kind: "h", level: h[1].length, text: h[2] })
    else if (/^(-{3,}|\*{3,})$/.test(line.trim())) out.push({ kind: "hr" })
    else if (ul) {
      if (last?.kind === "ul") last.items.push(ul[1])
      else out.push({ kind: "ul", items: [ul[1]] })
    } else if (ol) {
      if (last?.kind === "ol") last.items.push(ol[1])
      else out.push({ kind: "ol", items: [ol[1]] })
    } else if (quote) {
      if (last?.kind === "quote") last.lines.push(quote[1])
      else out.push({ kind: "quote", lines: [quote[1]] })
    }
    // 箇条書きの続きの行(字下げした行)は、直前の項目に足す
    else if ((last?.kind === "ul" || last?.kind === "ol") && /^\s+/.test(raw)) last.items[last.items.length - 1] += join(last.items.at(-1)!, line.trim())
    else if (last?.kind === "p" && last.lines.length) last.lines.push(line)
    else out.push({ kind: "p", lines: [line] })
  }
  return out.filter((p) => p.kind !== "p" || p.lines.length)
}

/** 改行で続く2行をつなぐ。日本語どうしは空白を入れない(Markdown の既定では空白が入り、「。 次」のようになる) */
const join = (a: string, b: string) => (/[　-鿿＀-￯]$/.test(a) && /^[　-鿿＀-￯]/.test(b) ? b : ` ${b}`)
const joinLines = (lines: string[]) => lines.reduce((acc, l, i) => (i ? acc + join(acc, l) : l), "")

const H_CLASS = ["", "mt-10 mb-3 text-lg font-semibold tracking-[-0.01em] first:mt-0", "mt-8 mb-2.5 text-base font-semibold first:mt-0", "mt-6 mb-2 text-sm font-semibold first:mt-0"]

function blocks(lines: string[]): ReactNode[] {
  return parse(lines).map((p, i) => {
    switch (p.kind) {
      case "h": {
        const Tag = (["h2", "h3", "h4"] as const)[p.level - 1]
        return (
          <Tag key={i} className={H_CLASS[p.level]}>
            {inline(p.text)}
          </Tag>
        )
      }
      case "hr":
        return <hr key={i} className="my-8 border-line" />
      case "ul":
      case "ol": {
        const Tag = p.kind
        return (
          <Tag key={i} className={`my-3 grid gap-1.5 pl-5 ${p.kind === "ul" ? "list-disc" : "list-decimal"} marker:text-faint`}>
            {p.items.map((x, j) => (
              <li key={j} className="pl-1">
                {inline(x)}
              </li>
            ))}
          </Tag>
        )
      }
      case "quote":
        return (
          <blockquote key={i} className="my-4 border-l-2 border-primary/50 bg-primary-soft/50 py-1.5 pr-3 pl-3.5">
            {inline(joinLines(p.lines))}
          </blockquote>
        )
      default:
        return (
          <p key={i} className="my-3">
            {inline(joinLines(p.lines))}
          </p>
        )
    }
  })
}

/** 行の中の書き方。長い一致から順に試し、合わないところは文字のまま出す */
const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)/g

function inline(text: string): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const [all, code, strong, ref, label, href] = m
    const k = m.index
    if (code) out.push(<code key={k} className="rounded bg-soft px-1 py-0.5 font-mono text-[0.85em] wrap-anywhere">{code}</code>)
    else if (strong) out.push(<strong key={k} className="font-semibold">{inline(strong)}</strong>)
    else if (ref) out.push(<InlineRef key={k} id={ref.trim()} />)
    // 外へのリンクは http(s) だけ、中は #要素ID だけ(書き手はエージェントなので、それ以外の形は文字のまま出す)
    else if (label && /^(https?:\/\/|#)/.test(href))
      out.push(
        <a key={k} href={href} className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary" {...(href.startsWith("#") ? {} : { target: "_blank", rel: "noreferrer" })}>
          {label}
        </a>,
      )
    else out.push(all)
    at = m.index + all.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out.map((x, i) => (typeof x === "string" ? <Fragment key={`t${i}`}>{x}</Fragment> : x))
}

/**
 * [[ID]] のチップ。要素なら、ほかのビューと同じチップ(押すとその要素へ)。
 * 見るべき所(R-n)は要素ではなく文書の中のカードなので、押すとそのカードまで送る
 */
function InlineRef({ id }: { id: string }) {
  const { model } = useSpecData()
  const focus = model.spec.review?.focus.find((f) => f.id === id)
  if (!focus)
    return (
      <span className="inline-flex align-middle">
        <RefChip id={id} />
      </span>
    )
  return (
    <button
      type="button"
      title={focus.title}
      className="inline-flex h-6 cursor-pointer items-center rounded-md border border-line bg-panel px-1.5 align-middle hover:bg-hover"
      onClick={() => document.querySelector(`[data-ref="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })}
    >
      <RowId>{id}</RowId>
    </button>
  )
}
