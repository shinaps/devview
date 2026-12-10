import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { cssWidth, rem } from "../../lib/measure"
import { cn } from "@/lib/utils"

/**
 * 量と木の図に共通の部品。色・幅・吹き出し・凡例・ラベルの折り返しを、時系列グラフ(Charts.tsx)と同じ流儀でそろえる。
 */

/**
 * 系列の色の順(```chart と同じ。色覚の違いでも隣どうしが見分けられる組)。区切り・系列・まとまりの順にこの順で使う。
 * 名前は組み立てずにそのまま書く(Tailwind はソースに出てくる変数だけを CSS に残す)
 */
export const SERIES = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)", "var(--color-series-5)", "var(--color-series-6)"]
export const color = (i: number) => SERIES[i % SERIES.length]
/** 系列の色を使い切った後の区分と、いくつもの区分が混ざる節・帯の色(色を繰り返すと、違う区分が同じ色に見える) */
export const NEUTRAL = "var(--color-faint)"

/** 図の枠。ほかのグラフ(```chart)と同じ角・線・面 */
export const FRAME = "rounded-xl border border-line bg-panel"

/** 数の出し方(```chart と同じ。千以上は3桁区切り、端数は3桁まで) */
const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("ja-JP", { maximumFractionDigits: 3 }) : String(+v.toFixed(3)))
/** 割合。1% 未満も 0% と出さず、小数1桁で出す(区切りがあるのに 0% と読めると、書き間違いに見える) */
export const pct = (r: number) => (r >= 0.1 || r === 0 ? `${Math.round(r * 100)}%` : `${+(r * 100).toFixed(1)}%`)
export const withUnit = (v: number, unit: string) => `${fmt(v)}${unit}`

/** 要素の中身の幅(px)。幅に合わせて描き直す(viewBox で拡大すると、広い画面で文字まで大きくなる) */
export function useWidth(ref: RefObject<HTMLElement | null>, initial = 720) {
  const [w, setW] = useState(initial)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

/** 日本語の語の切れ目。図のラベルを語の途中(「インス/タンス」「半/分」)で折らないために使う */
const SEGMENTER = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null
/** 語の後ろに付く句読点・閉じ括弧・助詞のような1字は、前の語から離さない(行の頭に「。」や「)」が来ないように) */
const STICK = /^[、。,.)）」』\]］・ー]+$/

/** ラベルを折ってよい切れ目で分けた語(空白・英単語の境・日本語は Intl.Segmenter の語)。句読点・閉じ括弧は前の語に付ける */
export function labelWords(text: string): string[] {
  const raw = SEGMENTER ? [...SEGMENTER.segment(text)].map((x) => x.segment) : (text.match(/[A-Za-z0-9_.\-/()%+:]+\s*|\s+|./gu) ?? [text])
  return raw.reduce<string[]>((a, t) => (a.length && STICK.test(t) ? [...a.slice(0, -1), a[a.length - 1] + t] : [...a, t]), [])
}

/**
 * 図のラベルを、幅 max に入るように行に分ける(図のラベルだけは折ってよい。文は行末まで流す)。
 * 語の切れ目(空白・英単語の境・日本語は Intl.Segmenter の語)でだけ折る。1語で max を超える語だけ字で折る。「…」で切らない(全部の字を出す)
 * phrases なら日本語は文節の切れ目(かなの送りや助詞の後)だけで折る(象限図のラベル。語の切れ目より粗く、2つの語に読める折れ方を避ける)
 */
export function wrapLabel(text: string, max: number, size: number, weight = 400, phrases = false): string[] {
  if (cssWidth(text, size, weight) <= max) return [text]
  const lines: string[] = []
  let cur = ""
  for (const t of phrases ? (phraseTokens(text) ?? [text]) : labelWords(text)) {
    const next = cur + t
    if (!cur || cssWidth(next.trimEnd(), size, weight) <= max) {
      cur = next
      continue
    }
    if (cssWidth(t.trim(), size, weight) > max) {
      // 1語で max を超える語は字で折る
      for (const ch of t) {
        if (cur && cssWidth((cur + ch).trimEnd(), size, weight) > max) {
          lines.push(cur.trimEnd())
          cur = ""
        }
        cur += ch
      }
      continue
    }
    lines.push(cur.trimEnd())
    cur = t.trimStart()
  }
  if (cur.trim()) lines.push(cur.trimEnd())
  return lines
}
/**
 * 文節に近い区切り: 漢字・カタカナ・英数の続きと、その後ろのひらがな(送りがな・助詞)を1つにする(「入力欄を」「減らして」「半分にする」)。
 * ひらがなだけの区切り(「API を」の「を」)は前に付け、行の頭に助詞が来ないようにする
 */
function phraseTokens(text: string): string[] {
  const out: string[] = []
  for (const t of text.match(/\s+|[^\s\u3041-\u309f]*[\u3041-\u309f]+[、。]?|[^\s\u3041-\u309f]+/gu) ?? [text]) {
    if (out.length && /^[\u3041-\u309f]/u.test(t)) {
      // 前が空白なら、空白の前の語までまとめる(「API を」で行の頭に「を」が来ないように)
      const ws = /^\s+$/u.test(out[out.length - 1]) && out.length > 1 ? out.pop()! : ""
      out[out.length - 1] += ws + t
    } else out.push(t)
  }
  return out
}
/** 折った行の中で一番広い行の幅 */
export const linesWidth = (lines: string[], size: number, weight = 400) => Math.max(0, ...lines.map((l) => cssWidth(l, size, weight)))

/** 1行の高さ(text-sm の行の高さ 1.5rem より詰める。図の中のラベルは2行になっても1つのまとまりに見えるように) */
export const LINE = rem(1.25)

/** SVG の中の複数行のラベル。y は1行目の真ん中 */
export function Lines({ lines, x, y, anchor = "start", className, ...rest }: { lines: string[]; x: number; y: number; anchor?: "start" | "middle" | "end"; className?: string } & Record<`data-${string}`, string | number | boolean | undefined>) {
  return (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="central" className={className} {...rest}>
      {lines.map((l, i) => (
        <tspan key={i} x={x} dy={i ? LINE : 0}>
          {l}
        </tspan>
      ))}
    </text>
  )
}

/**
 * 指を置いた所の値を出す吹き出し。図の枠(relative)の中に、指の位置の右下(はみ出すなら左・上)に置く。
 * マウスでも指でも出るように pointer のできごとで動かす
 */
export function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const show = (e: React.PointerEvent, body: ReactNode) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body })
  }
  const hide = () => setTip(null)
  return { box, tip, show, hide }
}

export function Tip({ tip, width }: { tip: { x: number; y: number; body: ReactNode } | null; width: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
  }, [tip])
  if (!tip) return null
  const gap = rem(0.75)
  const left = tip.x + gap + size.w <= width ? tip.x + gap : Math.max(0, tip.x - gap - size.w)
  const top = tip.y - gap - size.h >= 0 ? tip.y - gap - size.h : tip.y + gap
  return (
    <div ref={ref} role="tooltip" className="pointer-events-none absolute z-10 rounded-md bg-tip px-2.5 py-1.5 text-xs whitespace-nowrap text-tip-ink tabular-nums shadow-pop" style={{ left, top }}>
      {tip.body}
    </div>
  )
}

/** 吹き出しの1行(色の点と文字) */
export function TipRow({ c, children, strong }: { c?: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex items-center gap-1.5", strong && "font-medium")}>
      {c && <span className="size-2 rounded-full" style={{ background: c }} aria-hidden="true" />}
      {children}
    </div>
  )
}

/** 凡例(```chart の凡例と同じ並べ方。色の四角と名前を折り返して並べる)。面・棒・区切りの見本は角の小さい四角にする(角の丸い見本は点に見え、面の見本と読めない) */
export function Legend({ items, className }: { items: { name: string; c: string; note?: string }[]; className?: string }) {
  return (
    <div data-figure-legend className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {items.map((x, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px]" style={{ background: x.c }} aria-hidden="true" />
          {x.name}
          {x.note && <span className="text-faint tabular-nums">{x.note}</span>}
        </span>
      ))}
    </div>
  )
}

type Box = { x: number; y: number; w: number; h: number }
/** 2つの箱が gap より近いか(ラベルどうしを重ねない・くっつけないための確かめ) */
export const hits = (a: Box, b: Box, gap = 2) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
export type { Box }

/**
 * 図の値を、読み上げとキーボードで読める表にして図の後ろに置く(画面には出さない)。図の値はホバーの吹き出しでしか出ないので、
 * それだけでは指を置けない人に値が届かない
 */
export function ValueTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <table data-value-table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
