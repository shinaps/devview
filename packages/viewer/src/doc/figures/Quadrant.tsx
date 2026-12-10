import type { Figure } from "@shinaps/devview-schema"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { cssWidth, FONT, rem, useFontsVersion } from "../../lib/measure"
import { color, FRAME, hits, LINE, Lines, linesWidth, Tip, TipRow, useTip, useWidth, wrapLabel, type Box } from "./common"

type Q = Extract<Figure, { kind: "quadrant" }>

/** 点の半径と、点からラベルまでの間 */
const DOT = 5
const LABEL_GAP = rem(0.375)

/**
 * 点のラベルを、ほかのラベル・点・象限の名前に重ならない所に置く。点の右・左・上・下・斜めの順に試し、
 * どこもふさがっていれば少しずつ点から離して探す。ラベルは点のある象限の中に置き(区切りの線をまたぐと、どちらの象限の案か読み違える)、
 * 象限に入らないときだけ図の中に広げる。点の真横に付かなかったラベル(上下・斜め・離れた所)には点からの細い線を引く
 */
function placeLabels(pts: { x: number; y: number; w: number; h: number; area: Box }[], plot: Box, taken: Box[]) {
  const boxes: Box[] = []
  const dots = pts.map((p) => ({ x: p.x - DOT, y: p.y - DOT, w: DOT * 2, h: DOT * 2 }))
  const out = pts.map((p, i) => {
    const others = dots.filter((_, j) => j !== i)
    const cands = (r: number) => [
      [p.x + r, p.y - p.h / 2],
      [p.x - r - p.w, p.y - p.h / 2],
      [p.x - p.w / 2, p.y - r - p.h],
      [p.x - p.w / 2, p.y + r],
      [p.x + r * 0.7, p.y - r * 0.7 - p.h],
      [p.x + r * 0.7, p.y + r * 0.7],
      [p.x - r * 0.7 - p.w, p.y - r * 0.7 - p.h],
      [p.x - r * 0.7 - p.w, p.y + r * 0.7],
    ]
    const within = (b: Box, a: Box) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h
    let best: { b: Box; n: number } | undefined
    for (const area of [p.area, plot])
      for (let r = DOT + LABEL_GAP; r < DOT + LABEL_GAP + rem(8); r += rem(0.5)) {
        for (const [k, [x, y]] of cands(r).entries()) {
          const b = { x, y, w: p.w, h: p.h }
          if (!within(b, area)) continue
          const n = [...boxes, ...others, ...taken].filter((o) => hits(b, o)).length
          if (!n) {
            boxes.push(b)
            return { b, far: r > DOT + LABEL_GAP || k > 1 }
          }
          if (!best || n < best.n) best = { b, n }
        }
      }
    // どこにも空きがない(点が密集しすぎている)ときは、重なりの一番少ない所に置く
    const b = best?.b ?? { x: Math.min(p.x + DOT + LABEL_GAP, plot.x + plot.w - p.w), y: p.y - p.h / 2, w: p.w, h: p.h }
    boxes.push(b)
    return { b, far: true }
  })
  return out
}

/**
 * 象限図(```quadrant)。2つの軸(名前と低い・高いのラベル)で4つの象限に分け、案を点で置く。効果と工数のような優先度づけに使う。
 * 象限の名前は各象限の外側の角に、点のラベルは重ならない所に置く。指を置くと位置の値が出る
 */
export function Quadrant({ f }: { f: Q }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const tickH = rem(1.5)
  // 縦の軸の低い・高いのラベルは左の余白に、横の軸のは下の余白に置く(目盛りと同じ小さな字)
  const left = Math.max(cssWidth(f.y.low, FONT.fine, 400), cssWidth(f.y.high, FONT.fine, 400)) + rem(0.75)
  const top = rem(0.5)
  const bottom = tickH + rem(0.25)
  const plotW = W - left - rem(0.25)
  const normal = Math.min(rem(26), Math.max(rem(16), plotW * 0.62))
  const plotH = overlay === null ? normal : Math.max(normal, overlay - rem(9))
  const H = top + plotH + bottom
  const X = (v: number) => left + v * plotW
  const Y = (v: number) => top + (1 - v) * plotH
  // 象限の名前は、象限の外側の角(右上の象限なら右上)に置く
  const PAD = rem(0.5)
  const qmax = plotW / 2 - PAD * 2
  const corners = (["tl", "tr", "bl", "br"] as const).flatMap((k) => {
    const name = f.corners[k]
    if (!name) return []
    const lines = wrapLabel(name, qmax, FONT.sm, 600)
    const w = linesWidth(lines, FONT.sm, 600)
    const h = lines.length * LINE
    const x = k.endsWith("l") ? left + PAD : left + plotW - PAD - w
    const y = k.startsWith("t") ? top + PAD : top + plotH - PAD - h
    return [{ k, lines, b: { x, y, w, h } }]
  })
  const labelMax = Math.max(rem(6), plotW / 3)
  const pts = f.points.map((p) => {
    const lines = wrapLabel(p.name, labelMax, FONT.sm, 500)
    return { ...p, lines, cx: X(p.x), cy: Y(p.y), w: linesWidth(lines, FONT.sm, 500), h: lines.length * LINE }
  })
  // 点のある象限の箱(区切りの線から少し離す)
  const quad = (p: { x: number; y: number }): Box => {
    const r = p.x >= 0.5
    const t = p.y >= 0.5
    return { x: r ? X(0.5) + 2 : left + 1, y: t ? top + 1 : Y(0.5) + 2, w: plotW / 2 - 3, h: plotH / 2 - 3 }
  }
  const placed = placeLabels(
    pts.map((p) => ({ x: p.cx, y: p.cy, w: p.w, h: p.h, area: quad(p) })),
    { x: left + 1, y: top + 1, w: plotW - 2, h: plotH - 2 },
    corners.map((c) => c.b),
  )
  return (
    <figure data-figure="quadrant" className={cn(FRAME, "px-4 pt-3 pb-2")}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 text-sm font-medium text-muted-foreground">
        <span data-quadrant-axis="y">↑ {f.y.name}</span>
        <span data-quadrant-axis="x">{f.x.name} →</span>
      </div>
      <div ref={box} className="relative" onPointerLeave={hide}>
        <svg width={W} height={H} role="img" aria-label={`${f.y.name}と${f.x.name}の象限図`} className="block">
          {/* 象限の面。対角の象限どうしを同じ網にして、4つの区切りを網の違いで見せる */}
          <rect x={left} y={top} width={plotW / 2} height={plotH / 2} className="fill-soft" />
          <rect x={left + plotW / 2} y={top + plotH / 2} width={plotW / 2} height={plotH / 2} className="fill-soft" />
          <rect data-quadrant-plot x={left} y={top} width={plotW} height={plotH} fill="none" className="stroke-line-2" />
          <line x1={X(0.5)} x2={X(0.5)} y1={top} y2={top + plotH} className="stroke-line-2" />
          <line x1={left} x2={left + plotW} y1={Y(0.5)} y2={Y(0.5)} className="stroke-line-2" />
          <text x={left - rem(0.375)} y={top + rem(0.5)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
            {f.y.high}
          </text>
          <text x={left - rem(0.375)} y={top + plotH - rem(0.5)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
            {f.y.low}
          </text>
          <text x={left} y={top + plotH + tickH / 2 + rem(0.125)} dominantBaseline="central" className="fill-faint text-fine">
            {f.x.low}
          </text>
          <text x={left + plotW} y={top + plotH + tickH / 2 + rem(0.125)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
            {f.x.high}
          </text>
          {corners.map((c) => (
            <Lines key={c.k} data-quadrant-name={c.k} lines={c.lines} x={c.k.endsWith("l") ? c.b.x : c.b.x + c.b.w} y={c.b.y + LINE / 2} anchor={c.k.endsWith("l") ? "start" : "end"} className="fill-muted-foreground text-sm font-semibold" />
          ))}
          {pts.map((p, i) => {
            const b = placed[i].b
            // 離れたラベルは、点からラベルの一番近い所へ細い線を引く(どの点のラベルか読めるように)
            const nx = Math.max(b.x, Math.min(p.cx, b.x + b.w))
            const ny = Math.max(b.y, Math.min(p.cy, b.y + b.h))
            return placed[i].far ? <line key={`l${i}`} x1={p.cx} y1={p.cy} x2={nx} y2={ny} className="stroke-faint" strokeWidth={1} /> : null
          })}
          {pts.map((p, i) => (
            <circle
              key={`d${i}`}
              data-quadrant-point={p.name}
              cx={p.cx}
              cy={p.cy}
              r={DOT}
              fill={color(0)}
              className="stroke-panel"
              strokeWidth={2}
              onPointerEnter={(e) =>
                show(
                  e,
                  <>
                    <TipRow c={color(0)} strong>
                      {p.name}
                    </TipRow>
                    <div>
                      {f.x.name}: {p.x}
                    </div>
                    <div>
                      {f.y.name}: {p.y}
                    </div>
                  </>,
                )
              }
            />
          ))}
          {pts.map((p, i) => {
            const b = placed[i].b
            return <Lines key={`t${i}`} data-quadrant-label={p.name} lines={p.lines} x={b.x} y={b.y + LINE / 2} className="fill-ink text-sm font-medium" />
          })}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
    </figure>
  )
}
