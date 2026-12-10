import type { Figure } from "@shinaps/devview-schema"
import { useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { cssWidth, FONT, rem, useFontsVersion } from "../../lib/measure"
import { FRAME, hits, useWidth, type Box } from "./common"

type Bk = Extract<Figure, { kind: "block" }>

/** 格子の列と段の間。矢印とそのラベルが通る幅 */
const COL_GAP = rem(3.5)
const ROW_GAP = rem(2.75)
/** ブロックの幅の下限。これより狭くなるなら横に送る(縮小しない) */
const CELL_MIN = rem(7)

type Pt = [number, number]
type Route = { pts: Pt[]; label: string; key: string }

/** 線分が箱を横切るか(端の箱は除いて確かめる) */
function crosses(a: Pt, b: Pt, r: Box) {
  const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = a[0] + (b[0] - a[0]) * t
    const y = a[1] + (b[1] - a[1]) * t
    if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true
  }
  return false
}

/** 箱の中心から p へ向かう線が、箱の縁を出る点 */
function edge(r: Box, p: Pt): Pt {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const dx = p[0] - cx
  const dy = p[1] - cy
  if (!dx && !dy) return [cx, cy]
  const t = Math.min(dx ? r.w / 2 / Math.abs(dx) : Infinity, dy ? r.h / 2 / Math.abs(dy) : Infinity)
  return [cx + dx * t, cy + dy * t]
}

/**
 * 矢印の道筋。まっすぐ引けるならまっすぐ、間のブロックを横切るなら、縦・横に折れる道(L 字)、それもだめなら格子の隙間を回る道(コの字)にする。
 * 同じ2つのブロックの間の行きと帰りは、少しずらして重ねない
 */
function route(a: Box, b: Box, others: Box[], shift: number): Pt[] {
  const ca: Pt = [a.x + a.w / 2, a.y + a.h / 2]
  const cb: Pt = [b.x + b.w / 2, b.y + b.h / 2]
  const ok = (pts: Pt[]) => pts.every((p, i) => i === 0 || !others.some((o) => crosses(pts[i - 1], p, o)))
  const sameRow = Math.abs(ca[1] - cb[1]) < 1
  const sameCol = Math.abs(ca[0] - cb[0]) < 1
  const off = (p: Pt): Pt => (sameRow ? [p[0], p[1] + shift] : sameCol ? [p[0] + shift, p[1]] : p)
  const straight = [edge(a, cb), edge(b, ca)].map(off)
  if (ok(straight)) return straight
  const cands: Pt[][] = []
  // L 字: 横に出てから縦に入る / 縦に出てから横に入る
  {
    const s: Pt = [cb[0] > ca[0] ? a.x + a.w : a.x, ca[1]]
    const t: Pt = [cb[0], cb[1] > ca[1] ? b.y : b.y + b.h]
    cands.push([s, [cb[0], ca[1]], t])
    const s2: Pt = [ca[0], cb[1] > ca[1] ? a.y + a.h : a.y]
    const t2: Pt = [cb[0] > ca[0] ? b.x : b.x + b.w, cb[1]]
    cands.push([s2, [ca[0], cb[1]], t2])
  }
  // コの字: 上・下の隙間を回る(同じ段のとき)、左・右の隙間を回る(同じ列のとき)
  for (const dir of [-1, 1]) {
    const yGap = dir < 0 ? Math.min(a.y, b.y) - ROW_GAP / 2 : Math.max(a.y + a.h, b.y + b.h) + ROW_GAP / 2
    cands.push([[ca[0], dir < 0 ? a.y : a.y + a.h], [ca[0], yGap], [cb[0], yGap], [cb[0], dir < 0 ? b.y : b.y + b.h]])
    const xGap = dir < 0 ? Math.min(a.x, b.x) - COL_GAP / 2 : Math.max(a.x + a.w, b.x + b.w) + COL_GAP / 2
    cands.push([[dir < 0 ? a.x : a.x + a.w, ca[1]], [xGap, ca[1]], [xGap, cb[1]], [dir < 0 ? b.x : b.x + b.w, cb[1]]])
  }
  return cands.find(ok) ?? straight
}

/**
 * ブロック図(```block)。ブロックを格子に並べ、矢印でつなぐ(構成図より簡単な概念図)。1行が格子の1段で、`|` で列を分け、空のセルは空き。
 * ブロックは HTML で並べ(名前の折り返しをブラウザに任せる)、矢印は並んだブロックの位置を測って SVG で引く。
 * 矢印は間のブロックを横切らないよう、格子の隙間を通る。ラベルは矢印の一番長い区間の真ん中に、面の色の下地で置く
 */
export function BlockDiagram({ f }: { f: Bk }) {
  useFontsVersion()
  const frame = useRef<HTMLDivElement>(null)
  const W = useWidth(frame)
  const cols = Math.max(1, ...f.rows.map((r) => r.length))
  const scroll = cols * CELL_MIN + (cols - 1) * COL_GAP > W - rem(2)
  const grid = useRef<HTMLDivElement>(null)
  const [routes, setRoutes] = useState<Route[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const draw = () => {
      const o = el.getBoundingClientRect()
      const boxes = new Map(
        [...el.querySelectorAll<HTMLElement>("[data-block-node]")].map((n) => {
          const r = n.getBoundingClientRect()
          return [n.dataset.blockNode!, { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }]
        }),
      )
      setRoutes(
        f.arrows.flatMap((a, i) => {
          const s = boxes.get(a.from)
          const t = boxes.get(a.to)
          if (!s || !t) return []
          const back = f.arrows.some((x) => x.from === a.to && x.to === a.from)
          const others = [...boxes].filter(([k]) => k !== a.from && k !== a.to).map(([, b]) => b)
          return [{ key: `${i}`, label: a.label, pts: route(s, t, others, back ? (a.from < a.to ? -6 : 6) : 0) }]
        }),
      )
      setSize({ w: el.scrollWidth, h: el.scrollHeight })
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    return () => ro.disconnect()
  }, [f])
  // ラベルの置き場所: 一番長い区間の真ん中
  const labelAt = (pts: Pt[]) => {
    let best = 1
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > Math.hypot(pts[best][0] - pts[best - 1][0], pts[best][1] - pts[best - 1][1])) best = i
    return [(pts[best][0] + pts[best - 1][0]) / 2, (pts[best][1] + pts[best - 1][1]) / 2] as Pt
  }
  // ラベルどうしが重なるときは、後のラベルを少し下へずらす
  const taken: Box[] = []
  const labels = routes
    .filter((r) => r.label)
    .map((r) => {
      const [x, y] = labelAt(r.pts)
      let yy = y
      const w = cssWidth(r.label, FONT.sm, 400) + rem(0.5)
      for (let k = 0; k < 6 && taken.some((t) => hits({ x: x - w / 2, y: yy - rem(0.75), w, h: rem(1.5) }, t)); k++) yy += rem(1.5)
      taken.push({ x: x - w / 2, y: yy - rem(0.75), w, h: rem(1.5) })
      return { key: r.key, label: r.label, x, y: yy }
    })
  return (
    <figure ref={frame} data-figure="block" className={cn(FRAME, "px-4 py-5", scroll && "overflow-x-auto")}>
      <div ref={grid} className="relative grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(${scroll ? `${CELL_MIN}px` : "0"}, 1fr))`, columnGap: COL_GAP, rowGap: ROW_GAP, ...(scroll ? { minWidth: cols * CELL_MIN + (cols - 1) * COL_GAP } : {}) }}>
        {f.rows.map((row, r) =>
          row.map((name, c) =>
            name ? (
              <div key={`${r}-${c}`} data-block-node={name} className="relative z-[1] flex min-h-12 items-center justify-center rounded-lg border-2 border-line-2 bg-panel px-3 py-2 text-center text-sm leading-snug font-medium text-ink [overflow-wrap:anywhere]" style={{ gridRow: r + 1, gridColumn: c + 1 }}>
                {name}
              </div>
            ) : null,
          ),
        )}
        <svg aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-[2] overflow-visible" width={size.w} height={size.h}>
          <defs>
            <marker id="devview-block-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0L10,5L0,10Z" className="fill-edge" />
            </marker>
          </defs>
          {routes.map((r) => (
            <polyline key={r.key} data-block-arrow={r.key} points={r.pts.map((p) => p.join(",")).join(" ")} fill="none" className="stroke-edge" strokeWidth={1.75} strokeLinejoin="round" markerEnd="url(#devview-block-arrow)" />
          ))}
        </svg>
        {labels.map((l) => (
          <span key={l.key} data-block-label className="pointer-events-none absolute z-[3] -translate-x-1/2 -translate-y-1/2 rounded-sm bg-panel px-1 text-sm whitespace-nowrap text-muted-foreground" style={{ left: l.x, top: l.y }}>
            {l.label}
          </span>
        ))}
      </div>
    </figure>
  )
}
