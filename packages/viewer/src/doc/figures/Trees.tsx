import type { FigureNode } from "@shinaps/devview-schema"
import { Fragment, useLayoutEffect, useRef, useState } from "react"
import { cssWidth, FONT, rem, useFontsVersion } from "../../lib/measure"
import { cn } from "@/lib/utils"
import { HScroll } from "@/components/parts"
import { chunks } from "../ArchCanvas"
import { color, FRAME, useWidth } from "./common"

const leaves = (n: FigureNode): number => (n.children.length ? n.children.reduce((a, c) => a + leaves(c), 0) : 1)

/** 枝の間(親の箱の端と子の箱の端の間)。線のカーブが読める長さ */
const BRANCH_GAP = rem(1.5)
/** 箱の幅の下限と上限。下限より狭くなるなら横に送る(縮小しない)。上限は、長い枝の言葉が1行で横に伸びきらないように */
const NODE_MIN = rem(8)
const NODE_MAX = rem(15)
/** 箱の文字のほかの幅(左右の余白 px-2.5 と枠線) */
const NODE_CHROME = rem(1.25) + 4

/**
 * 中心の枝を左右に分ける。葉の数がなるべく同じになる所で切り、書いた順の前半を右、後半を左にする
 * (右上から時計回りに読める。マインドマップの慣習)
 */
function split(children: FigureNode[]) {
  const total = children.reduce((a, c) => a + leaves(c), 0)
  let acc = 0
  let cut = children.length
  for (let i = 0; i < children.length; i++) {
    if (acc >= total / 2 && i > 0) {
      cut = i
      break
    }
    acc += leaves(children[i])
  }
  if (children.length > 1 && cut === children.length) cut = children.length - 1
  return { right: children.slice(0, cut), left: children.slice(cut) }
}

/**
 * マインドマップ(```mindmap)。中心の言葉から左右に枝を広げる。中心からの枝(1段目)ごとに系列の色を決まった順で付け、
 * その枝の先の線も同じ色にする(どの枝の話かを色で追えるように)。
 * 箱は HTML で並べ(文字の折り返しをブラウザに任せる)、線は並んだ箱の位置を測って SVG で引く。
 * 箱の幅は、列の幅を段の数で割った幅にする(列の幅に合わせる)。下限より狭くなるときだけ横に送る
 */
export function MindMap({ root }: { root: FigureNode }) {
  useFontsVersion()
  const frame = useRef<HTMLDivElement>(null)
  const W = useWidth(frame)
  const { right, left } = split(root.children)
  // 段ごとの箱の幅: その段の一番長い言葉が1行に入る幅(上限 NODE_MAX)。全部の段が列に入らなければ、段の幅を同じ比で狭め(下限 NODE_MIN)、言葉を折る
  const need = (ns: FigureNode[], d = 1, out: number[] = []): number[] => {
    for (const n of ns) {
      out[d] = Math.max(out[d] ?? 0, Math.min(NODE_MAX, cssWidth(n.name, FONT.sm, d === 1 ? 500 : 400) + NODE_CHROME))
      need(n.children, d + 1, out)
    }
    return out
  }
  const cols = [Math.min(NODE_MAX, cssWidth(root.name, FONT.base, 600) + rem(1.75) + 4), ...need(right).slice(1), ...need(left).slice(1)]
  const room = W - (cols.length - 1) * BRANCH_GAP
  // 入らないときは、下限まで狭めた段を固定し、残りの段を同じ比で狭める(下限で止まった段の分だけ、ほかの段をさらに狭める)
  let scale = 1
  for (let k = 0; k < cols.length; k++) {
    const fixed = cols.filter((c) => c * scale <= NODE_MIN)
    const flex = cols.filter((c) => c * scale > NODE_MIN)
    const left = room - fixed.reduce((a, c) => a + Math.min(c, NODE_MIN), 0)
    const want = flex.reduce((a, c) => a + c, 0)
    const next = want > left ? Math.max(0, left / want) : 1
    if (Math.abs(next - scale) < 1e-6) break
    scale = Math.min(scale, next)
  }
  const fit = (w: number) => Math.max(Math.min(w, NODE_MIN), w * scale)
  const widthR = need(right).map(fit)
  const widthL = need(left).map(fit)
  const rootMax = fit(cols[0])
  // 葉(子のない箱)は、その側の空いた幅まで広げる(段の幅で折ると「確認メールをすぐ送/る」のように1字だけ落ちる)。
  // 葉の右(左の枝は左)にはその枝より深い段の箱がないので、より深い段の幅も使える。列に余りがあれば、葉の足りない側に配る
  const oneLine = (n: FigureNode) => cssWidth(n.name, FONT.sm, 400) + NODE_CHROME
  const deeper = (ws: number[], d: number) => ws.slice(d).reduce((a, w) => a + (w ? w + BRANCH_GAP : 0), 0) - BRANCH_GAP
  const leafNeed = (ns: FigureNode[], ws: number[], d = 1): number =>
    Math.max(0, ...ns.map((n) => (n.children.length ? leafNeed(n.children, ws, d + 1) : d > 1 ? oneLine(n) - deeper(ws, d) : 0)))
  const slack = Math.max(0, room - rootMax - [...widthR, ...widthL].reduce((a, w) => a + (w || 0), 0))
  const [needR, needL] = [leafNeed(right, widthR), leafNeed(left, widthL)]
  const share = needR + needL > slack ? slack / (needR + needL) : 1
  const extra = { right: needR * share, left: needL * share }
  const leafMax = (n: FigureNode, level: number, side: "left" | "right") => {
    const ws = side === "left" ? widthL : widthR
    return Math.max(ws[level], Math.min(oneLine(n), deeper(ws, level) + extra[side]))
  }
  const nodeMax = Math.max(...widthR.filter(Boolean), ...widthL.filter(Boolean), rootMax)
  const inner = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<{ d: string; c: string; key: string }[]>([])
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const draw = () => {
      const o = el.getBoundingClientRect()
      const box = (id: string) => el.querySelector<HTMLElement>(`[data-mind-id="${id}"]`)?.getBoundingClientRect()
      const out: { d: string; c: string; key: string }[] = []
      for (const n of el.querySelectorAll<HTMLElement>("[data-mind-parent]")) {
        const p = box(n.dataset.mindParent!)
        const c = n.getBoundingClientRect()
        if (!p) continue
        const toLeft = c.left < p.left
        const x1 = (toLeft ? p.left : p.right) - o.left
        const y1 = p.top + p.height / 2 - o.top
        const x2 = (toLeft ? c.right : c.left) - o.left
        const y2 = c.top + c.height / 2 - o.top
        const mx = (x1 + x2) / 2
        out.push({ key: n.dataset.mindId!, c: n.dataset.mindColor!, d: `M${x1},${y1}C${mx},${y1} ${mx},${y2} ${x2},${y2}` })
      }
      setPaths(out)
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    return () => ro.disconnect()
  }, [root, nodeMax, W])
  const branch = (n: FigureNode, id: string, parent: string, c: string, level: number, side: "left" | "right") => (
    <div key={id} className={cn("flex items-center", side === "left" && "flex-row-reverse")} style={{ gap: BRANCH_GAP }}>
      <div
        data-mind-node
        data-mind-id={id}
        data-mind-parent={parent}
        data-mind-color={c}
        className={cn(
          // 折るときは文節で折る: 字の間では折らず(keep-all)、文節の切れ目(chunks。図のラベルと同じ区切り)に置いた <wbr> でだけ折る。
          // 1つの文節が箱より長いときだけ字の間で折る(overflow-wrap)。ブラウザの auto-phrase は「満席の / ときキャンセル待ちを」のように区切りが粗い
          "shrink-0 rounded-md border bg-panel px-2.5 py-1 text-sm leading-snug [word-break:keep-all] [overflow-wrap:anywhere]",
          level === 1 ? "border-2 font-medium text-ink" : "border-line text-ink",
          // 左の枝も字は左揃え(箱は右に寄せる)。右揃えにすると、折り返した行の頭が揃わず読みにくい
          "text-left",
        )}
        style={{ maxWidth: level > 1 && !n.children.length ? leafMax(n, level, side) : (side === "left" ? widthL : widthR)[level], ...(level === 1 ? { borderColor: c } : {}) }}
      >
        <Phrases text={n.name} />
      </div>
      {n.children.length > 0 && (
        <div className={cn("flex flex-col gap-2", side === "left" ? "items-end" : "items-start")}>{n.children.map((k, i) => branch(k, `${id}.${i}`, id, c, level + 1, side))}</div>
      )}
    </div>
  )
  // 色は右の枝から書いた順に付ける(左の枝は右の続きの色)
  return (
    <figure ref={frame} data-figure="mindmap" className={cn(FRAME, "px-4 py-4")}>
      <HScroll>
      <div ref={inner} className="relative mx-auto flex w-max min-w-full items-center justify-center" style={{ gap: BRANCH_GAP }}>
        {/* 線の SVG は中身の枠いっぱいに置く(中身の大きさを測って幅を決めると、SVG 自身がその大きさに入って縮まなくなる) */}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {paths.map((p) => (
            <path key={p.key} data-mind-edge d={p.d} fill="none" stroke={p.c} strokeWidth={2} strokeOpacity={0.7} strokeLinecap="round" />
          ))}
        </svg>
        {left.length > 0 && <div className="flex flex-col items-end gap-3">{left.map((c, i) => branch(c, `l${i}`, "root", color(right.length + i), 1, "left"))}</div>}
        <div data-mind-node data-mind-id="root" className="relative shrink-0 rounded-lg border-2 border-primary bg-primary-soft px-3.5 py-2 text-center text-base leading-snug font-semibold text-ink [word-break:keep-all] [overflow-wrap:anywhere]" style={{ maxWidth: rootMax }}>
          <Phrases text={root.name} />
        </div>
        {right.length > 0 && <div className="flex flex-col items-start gap-3">{right.map((c, i) => branch(c, `r${i}`, "root", color(i), 1, "right"))}</div>}
      </div>
      </HScroll>
    </figure>
  )
}

/** 文節の切れ目に折ってよい印(<wbr>)をはさんだ文字。親を keep-all にして、字の間では折らせない */
function Phrases({ text }: { text: string }) {
  return chunks(text).map((c, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {c}
    </Fragment>
  ))
}

/** WBS の1段目の列の幅の下限。これより狭くなるなら横に送る(縮小しない) */
const WBS_COL_MIN = rem(10)

/**
 * WBS(```wbs)。全体の作業を上に置き、1段目の作業を横に並べ、その下の作業を縦の字下げの木で下へ広げる(上から下の木)。
 * 番号(1・1.1・1.1.1)を付け、会議で「1.2 の見積もり」と指して話せるようにする。1段目の作業ごとに系列の色を付ける
 */
export function Wbs({ root }: { root: FigureNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const W = useWidth(frame)
  const n = root.children.length
  const scroll = n * WBS_COL_MIN > W - rem(2)
  const item = (x: FigureNode, num: string, last: boolean) => (
    <li key={num} className="relative pl-5">
      {/* 親から続く縦の線。最後の子は自分の箱の真ん中で止める */}
      <span aria-hidden="true" className="absolute top-0 left-2 w-px bg-line-2" style={{ height: last ? "1.125rem" : "100%" }} />
      <span aria-hidden="true" className="absolute top-[1.125rem] left-2 h-px w-3 bg-line-2" />
      <div data-wbs-node={num} className="flex items-start gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-sm leading-snug">
        <span className="mt-0.5 shrink-0 font-mono text-fine text-faint tabular-nums">{num}</span>
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="text-ink">{x.name}</span>
          {x.note && <span className="block text-muted-foreground">{x.note}</span>}
        </span>
      </div>
      {x.children.length > 0 && <ul className="mt-1.5 flex flex-col gap-1.5">{x.children.map((k, i) => item(k, `${num}.${i + 1}`, i === x.children.length - 1))}</ul>}
    </li>
  )
  return (
    <figure ref={frame} data-figure="wbs" className={cn(FRAME, "px-4 py-4")}>
      <HScroll>
      <div className="flex flex-col items-center" style={scroll ? { minWidth: n * WBS_COL_MIN } : undefined}>
        <div data-wbs-node="0" className="max-w-[24rem] rounded-lg border-2 border-primary bg-primary-soft px-3.5 py-2 text-center text-base leading-snug font-semibold text-ink [overflow-wrap:anywhere]">
          {root.name}
          {root.note && <span className="block text-sm font-normal text-muted-foreground">{root.note}</span>}
        </div>
        {n > 0 && (
          <>
            <span aria-hidden="true" className="h-4 w-px bg-line-2" />
            <div className="relative grid w-full gap-3" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {/* 1段目をつなぐ横の線。最初と最後の列の真ん中の間 */}
              {n > 1 && <span aria-hidden="true" className="absolute top-0 h-px bg-line-2" style={{ left: `calc((100% - ${(n - 1) * 0.75}rem) / ${2 * n})`, right: `calc((100% - ${(n - 1) * 0.75}rem) / ${2 * n})` }} />}
              {root.children.map((x, i) => {
                const c = color(i)
                const num = String(i + 1)
                return (
                  <div key={i} className="flex min-w-0 flex-col">
                    <span aria-hidden="true" className="mx-auto h-4 w-px bg-line-2" />
                    <div data-wbs-node={num} className="flex items-start gap-1.5 rounded-md border border-line border-t-4 bg-panel px-2 py-1.5 text-sm leading-snug font-medium" style={{ borderTopColor: c }}>
                      <span className="mt-0.5 shrink-0 font-mono text-fine font-normal text-faint tabular-nums">{num}</span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="text-ink">{x.name}</span>
                        {x.note && <span className="block font-normal text-muted-foreground">{x.note}</span>}
                      </span>
                    </div>
                    {x.children.length > 0 && <ul className="mt-1.5 flex flex-col gap-1.5">{x.children.map((k, j) => item(k, `${num}.${j + 1}`, j === x.children.length - 1))}</ul>}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
      </HScroll>
    </figure>
  )
}
