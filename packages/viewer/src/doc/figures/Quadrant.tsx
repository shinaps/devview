import type { Figure } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { cssWidth, FONT, rem, useFontsVersion } from "../../lib/measure"
import { color, FRAME, hits, LINE, Lines, linesWidth, Tip, TipRow, useTip, useWidth, wrapLabel, type Box } from "./common"

type Q = Extract<Figure, { kind: "quadrant" }>

/** 点の半径と、点からラベルまでの間 */
const DOT = 5
const LABEL_GAP = rem(0.375)
/** 点のラベルと象限の名前の間 */
const NAME_GAP = rem(0.375)

/** 点から、ラベルの一番近い所への線 */
const leader = (p: { x: number; y: number }, b: Box) => ({ x1: p.x, y1: p.y, x2: Math.max(b.x, Math.min(p.x, b.x + b.w)), y2: Math.max(b.y, Math.min(p.y, b.y + b.h)) })
/** 線が箱の中を通るか(線の上の点を拾って確かめる。点の丸の縁から先だけを見る) */
const crosses = (l: { x1: number; y1: number; x2: number; y2: number }, o: Box) => {
  const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1)
  for (let d = DOT + 1; d < len; d += 2) {
    const x = l.x1 + ((l.x2 - l.x1) * d) / len
    const y = l.y1 + ((l.y2 - l.y1) * d) / len
    if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true
  }
  return false
}

/**
 * 点のラベルを、ほかのラベル・点・象限の名前に重ならない所に置く。点の右・左・上・下・斜めの順に試し、
 * どこもふさがっていれば少しずつ点から離して探す。ラベルは点のある象限の中に置き(区切りの線をまたぐと、どちらの象限の案か読み違える)、
 * 象限に入らないときだけ図の中に広げる。点の真横に付かなかったラベル(上下・斜め・離れた所)には点からの細い線を引き、その線もほかのラベル・点・象限の名前を横切らない所を選ぶ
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
          const far = r > DOT + LABEL_GAP || k > 1
          // 点から離れたラベルへの線も、ほかのラベル・点・象限の名前を横切らない(線が名前につながると、名前が点のラベルに読める)
          const crossed = far ? [...boxes, ...others, ...taken].filter((o) => crosses(leader(p, b), o)).length : 0
          // 重なりは線の横切りより重く数える(空きがないとき、文字どうしを重ねるより線が横切るほうが読める)
          const n = [...boxes, ...others, ...taken].filter((o) => hits(b, o)).length * 100 + crossed
          if (!n) {
            boxes.push(b)
            return { b, far }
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
 * 軸の名前と両端の言葉は、軸ごとに1か所にまとめる(横の軸は枠の下に「小さい 工数 大きい」、縦の軸は枠の左に「高い 効果 低い」を縦に)。
 * 値の 0〜1 は枠から少し内側に写す(端の点が枠の線で半分に切れないように)。象限の名前は各象限の外側の角に置き、点にかかれば内側へずらす。
 * 点のラベルは重ならない所に置く。指を置くと位置の値が出る
 */
export function Quadrant({ f }: { f: Q }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const tickH = rem(1.5)
  // 縦の軸の言葉は左の余白に: 低い・高いは横書き、軸の名前は縦書き(日本語は縦に読める)
  const nameW = FONT.sm * 1.25
  const left = Math.max(cssWidth(f.y.low, FONT.fine, 400), cssWidth(f.y.high, FONT.fine, 400), nameW) + rem(0.75)
  const top = rem(0.5)
  const bottom = tickH + rem(0.25)
  const plotW = W - left - rem(0.25)
  const normal = Math.min(rem(26), Math.max(rem(16), plotW * 0.62))
  const plotH = overlay === null ? normal : Math.max(normal, overlay - rem(7))
  const H = top + plotH + bottom
  // 0 と 1 の点の丸と縁取りが枠の内に入るだけ内側に寄せる(区切りの線は枠の真ん中のまま)
  const INSET = DOT + 3
  const X = (v: number) => left + INSET + v * (plotW - INSET * 2)
  const Y = (v: number) => top + INSET + (1 - v) * (plotH - INSET * 2)
  const labelMax = Math.max(rem(6), plotW / 3)
  const pts = f.points.map((p) => {
    const lines = wrapLabel(p.name, labelMax, FONT.sm, 500)
    return { ...p, lines, cx: X(p.x), cy: Y(p.y), w: linesWidth(lines, FONT.sm, 500), h: lines.length * LINE }
  })
  const dots = pts.map((p) => ({ x: p.cx - DOT - 2, y: p.cy - DOT - 2, w: DOT * 2 + 4, h: DOT * 2 + 4 }))
  // 象限の名前は、象限の外側の角(右上の象限なら右上)に置く。点にかかるときは、まず枠の辺に沿って横へ、それでもかかれば縦へ、象限の内側にずらして空いた所を探す(縦にずらすと、角の点のラベルと上下に並んで1つのラベルに読める)
  const PAD = rem(0.5)
  const qmax = plotW / 2 - PAD * 2
  const corners = (["tl", "tr", "bl", "br"] as const).flatMap((k) => {
    const name = f.corners[k]
    if (!name) return []
    const lines = wrapLabel(name, qmax, FONT.sm, 600)
    const w = linesWidth(lines, FONT.sm, 600)
    const h = lines.length * LINE
    const sx = k.endsWith("l") ? 1 : -1
    const sy = k.startsWith("t") ? 1 : -1
    const x0 = k.endsWith("l") ? left + PAD : left + plotW - PAD - w
    const y0 = k.startsWith("t") ? top + PAD : top + plotH - PAD - h
    const room = { x: Math.max(0, plotW / 2 - PAD * 2 - w), y: Math.max(0, plotH / 2 - PAD * 2 - h) }
    const tries = [...Array(9).keys()].flatMap((j) => [...Array(9).keys()].map((i) => ({ dx: (room.x * i) / 8, dy: (room.y * j) / 8 }))).sort((a, b) => a.dy - b.dy || a.dx - b.dx)
    const at = tries.map(({ dx, dy }) => ({ x: x0 + sx * dx, y: y0 + sy * dy, w, h })).find((b) => !dots.some((d) => hits(b, d))) ?? { x: x0, y: y0, w, h }
    return [{ k, lines, b: at }]
  })
  // 点のある象限の箱(区切りの線から少し離す)
  const quad = (p: { x: number; y: number }): Box => {
    const r = p.x >= 0.5
    const t = p.y >= 0.5
    const cx = left + plotW / 2
    const cy = top + plotH / 2
    return { x: r ? cx + 2 : left + 1, y: t ? top + 1 : cy + 2, w: plotW / 2 - 3, h: plotH / 2 - 3 }
  }
  const placed = placeLabels(
    pts.map((p) => ({ x: p.cx, y: p.cy, w: p.w, h: p.h, area: quad(p) })),
    { x: left + 1, y: top + 1, w: plotW - 2, h: plotH - 2 },
    // 点のラベルは名前から離す。横は少し、縦は1行ぶん(名前のすぐ上下に並ぶと、名前とラベルが2行の1つのラベルに読める)
    corners.map((c) => ({ x: c.b.x - NAME_GAP, y: c.b.y - LINE, w: c.b.w + NAME_GAP * 2, h: c.b.h + LINE * 2 })),
  )
  const axisX = left - rem(0.375)
  return (
    <figure data-figure="quadrant" className={cn(FRAME, "px-4 pt-3 pb-2")}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={box} className="relative" onPointerLeave={hide}>
        <svg width={W} height={H} role="img" aria-label={`${f.y.name}と${f.x.name}の象限図`} className="block">
          {/* 象限の面。対角の象限どうしを同じ網にして、4つの区切りを網の違いで見せる(ダークでも見分けられる濃さの面の色) */}
          <rect x={left} y={top} width={plotW / 2} height={plotH / 2} className="fill-hover" />
          <rect x={left + plotW / 2} y={top + plotH / 2} width={plotW / 2} height={plotH / 2} className="fill-hover" />
          <rect data-quadrant-plot x={left} y={top} width={plotW} height={plotH} fill="none" className="stroke-line-2" />
          <line x1={left + plotW / 2} x2={left + plotW / 2} y1={top} y2={top + plotH} className="stroke-line-2" />
          <line x1={left} x2={left + plotW} y1={top + plotH / 2} y2={top + plotH / 2} className="stroke-line-2" />
          <g data-quadrant-axis="y">
            <text x={axisX} y={top + rem(0.5)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
              {f.y.high}
            </text>
            <text x={axisX - nameW / 2} y={top + plotH / 2} textAnchor="middle" dominantBaseline="central" style={{ writingMode: "vertical-rl" }} className="fill-muted-foreground text-sm font-medium">
              {f.y.name}
            </text>
            <text x={axisX} y={top + plotH - rem(0.5)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
              {f.y.low}
            </text>
          </g>
          <g data-quadrant-axis="x">
            <text x={left} y={top + plotH + tickH / 2 + rem(0.125)} dominantBaseline="central" className="fill-faint text-fine">
              {f.x.low}
            </text>
            <text x={left + plotW / 2} y={top + plotH + tickH / 2 + rem(0.125)} textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground text-sm font-medium">
              {f.x.name}
            </text>
            <text x={left + plotW} y={top + plotH + tickH / 2 + rem(0.125)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine">
              {f.x.high}
            </text>
          </g>
          {corners.map((c) => (
            <Lines key={c.k} data-quadrant-name={c.k} lines={c.lines} x={c.k.endsWith("l") ? c.b.x : c.b.x + c.b.w} y={c.b.y + LINE / 2} anchor={c.k.endsWith("l") ? "start" : "end"} className="fill-muted-foreground text-sm font-semibold" />
          ))}
          {pts.map((p, i) => {
            const l = leader({ x: p.cx, y: p.cy }, placed[i].b)
            // 離れたラベルは、点からラベルの一番近い所へ細い線を引く(どの点のラベルか読めるように)
            return placed[i].far ? <line key={`l${i}`} data-quadrant-leader={p.name} {...l} className="stroke-faint" strokeWidth={1} /> : null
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
