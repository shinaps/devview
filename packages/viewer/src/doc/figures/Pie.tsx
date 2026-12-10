import { pieSlices, type Figure } from "@shinaps/devview-schema"
import { useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion } from "../../lib/measure"
import { color, FRAME, Legend, LINE, Lines, pct, Tip, TipRow, useTip, useWidth, withUnit, wrapLabel } from "./common"

type P = Extract<Figure, { kind: "pie" }>

/** 円の半径の上限と下限。ラベルの列の幅を先に取り、残りで円を大きくする */
const R_MAX = rem(8)
const R_MIN = rem(4.5)
/** 円の縁からラベルまでの引き出し線の長さ */
const LEAD = rem(1)
/** ドーナツの穴の半径(外の半径との比) */
const HOLE = 0.58

const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => [cx + r * Math.sin(a0), cy - r * Math.cos(a0), cx + r * Math.sin(a1), cy - r * Math.cos(a1)]

/**
 * 割合(```pie、```pie donut)。12時から時計回りに、書いた順で区切る。区切りは6つまでにし、超えた分は小さい方から「その他」にまとめる
 * (細い区切りは角度で比べられず、色も尽きる)。各区切りの外に名前・割合・値のラベルを引き出し、上に凡例を必ず出す。
 * ラベルは左右の列に分け、縦に重ならないようずらす。指を置くとその区切りの値が出る
 */
export function Pie({ f }: { f: P }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<number | null>(null)
  const slices = pieSlices(f.slices)
  const total = slices.reduce((a, s) => a + s.value, 0)
  // ラベルの列の幅。左右に1列ずつ取り、残りを円にする。狭い枠では円を下限まで小さくし、ラベルを折る
  const colMax = rem(11)
  const side = 2 * (LEAD + rem(0.75))
  // とても狭い枠(比較の片側など)では、ラベルの列を 5rem 残すために円を下限より小さくする(ラベルを枠の外に出さない)
  const r0 = Math.min(Math.max(R_MIN, Math.min(R_MAX, (W - side - 2 * colMax) / 2)), Math.max(rem(3), (W - side - 2 * rem(5)) / 2))
  const r = overlay === null ? r0 : Math.max(r0, Math.min((overlay - rem(8)) / 2, (W - 2 * colMax) / 2 - LEAD * 2))
  const col = (W - 2 * r - side) / 2
  const cx = W / 2
  // 区切りの始まりの角度は、それより前の区切りの量の和から(12時が 0、時計回り)
  const starts = slices.map((_, i) => (slices.slice(0, i).reduce((acc, s) => acc + s.value, 0) / total) * Math.PI * 2)
  const parts = slices.map((s, i) => {
    const a0 = starts[i]
    const a1 = a0 + (s.value / total) * Math.PI * 2
    const mid = (a0 + a1) / 2
    const name = wrapLabel(s.name, col, FONT.sm, 500)
    // % で書いた割合は、書いた値をそのまま出す(量から計算した割合と同じ数を2回並べない)
    const detail = f.percent ? withUnit(s.value, "%") : `${pct(s.value / total)} · ${withUnit(s.value, f.unit)}`
    const lines = [...name, ...wrapLabel(detail, col, FONT.sm, 400)]
    return { ...s, i, a0, a1, mid, name, lines, nameLines: name.length, right: Math.sin(mid) >= 0 }
  })
  // ラベルの縦の位置: 区切りの真ん中の角度の高さに置き、同じ側で重なるものは下へずらす。下にはみ出したら上へ戻す
  const GAP = rem(0.375)
  const place = (half: typeof parts) => [...half].sort((p, q) => -Math.cos(p.mid) - -Math.cos(q.mid)).map((p) => ({ p, h: p.lines.length * LINE, y: 0 }))
  const sides = [place(parts.filter((p) => p.right)), place(parts.filter((p) => !p.right))]
  const need = Math.max(...sides.map((s) => s.reduce((acc, x) => acc + x.h + GAP, 0)))
  const H = Math.max(2 * r + rem(2), need + rem(1))
  const cy = H / 2
  for (const items of sides) {
    let floor = 0
    for (const x of items) {
      const want = cy - (r + LEAD / 2) * Math.cos(x.p.mid) - x.h / 2
      x.y = Math.max(floor, want)
      floor = x.y + x.h + GAP
    }
    let ceil = H
    for (const x of [...items].reverse()) {
      x.y = Math.min(x.y, ceil - x.h)
      ceil = x.y - GAP
    }
  }
  const labels = sides.flat()
  const hole = f.donut ? r * HOLE : 0
  const path = (p: (typeof parts)[number], rr: number) => {
    if (slices.length === 1) {
      // 1つだけなら円そのもの(弧の始まりと終わりが同じ点になり、描けないため)
      return hole ? `M${cx},${cy - rr}A${rr},${rr} 0 1 1 ${cx - 0.01},${cy - rr}ZM${cx},${cy - hole}A${hole},${hole} 0 1 0 ${cx + 0.01},${cy - hole}Z` : `M${cx},${cy - rr}A${rr},${rr} 0 1 1 ${cx - 0.01},${cy - rr}Z`
    }
    const big = p.a1 - p.a0 > Math.PI ? 1 : 0
    const [x0, y0, x1, y1] = arc(cx, cy, rr, p.a0, p.a1)
    if (!hole) return `M${cx},${cy}L${x0},${y0}A${rr},${rr} 0 ${big} 1 ${x1},${y1}Z`
    const [i0, j0, i1, j1] = arc(cx, cy, hole, p.a0, p.a1)
    return `M${x0},${y0}A${rr},${rr} 0 ${big} 1 ${x1},${y1}L${i1},${j1}A${hole},${hole} 0 ${big} 0 ${i0},${j0}Z`
  }
  const tipOf = (p: (typeof parts)[number]) => (
    <>
      <TipRow c={color(p.i)} strong>
        {p.name.join("")}
      </TipRow>
      <div>
        {withUnit(p.value, f.percent ? "%" : f.unit)}({pct(p.value / total)})
      </div>
      {"merged" in p && p.merged && <div className="whitespace-normal text-tip-ink/80">{p.merged.join("・")}</div>}
    </>
  )
  return (
    <figure data-figure="pie" data-pie-total={total} className={cn(FRAME, "px-4 pt-3 pb-2")}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Legend items={parts.map((p) => ({ name: p.name.join(""), c: color(p.i), note: "merged" in p && p.merged ? `(${p.merged.join("・")})` : undefined }))} />
        {(f.title || f.unit) && !f.percent && (
          <span className="text-xs text-muted-foreground">
            {f.title}
            {f.unit && `(${f.unit})`}
          </span>
        )}
      </div>
      <div ref={box} className="relative" onPointerLeave={() => (hide(), setHot(null))}>
        <svg width={W} height={H} role="img" aria-label={`${f.title || "割合"}の${f.donut ? "ドーナツ" : "円"}グラフ`} className="block">
          {parts.map((p) => (
            <path
              key={p.i}
              data-pie-slice={p.name.join("")}
              data-value={p.value}
              data-a0={p.a0}
              data-a1={p.a1}
              d={path(p, hot === p.i ? r + 3 : r)}
              fill={color(p.i)}
              className="stroke-panel"
              strokeWidth={2}
              strokeLinejoin="round"
              onPointerEnter={(e) => {
                setHot(p.i)
                show(e, tipOf(p))
              }}
            />
          ))}
          {f.donut && !f.percent && (
            <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className="fill-ink text-sm font-semibold tabular-nums">
              {withUnit(total, f.unit)}
            </text>
          )}
          {labels.map(({ p, y, h }) => {
            const [ex, ey] = arc(cx, cy, r, p.mid, p.mid)
            const [kx, ky] = arc(cx, cy, r + LEAD / 2, p.mid, p.mid)
            const tx = p.right ? cx + r + LEAD + rem(0.25) : cx - r - LEAD - rem(0.25)
            const ly = y + h / 2
            return (
              <g key={p.i}>
                <polyline points={`${ex},${ey} ${kx},${ky} ${p.right ? tx - rem(0.25) : tx + rem(0.25)},${ly}`} fill="none" className="stroke-faint" strokeWidth={1} />
                <g data-pie-label={p.name.join("")}>
                <Lines lines={p.lines.slice(0, p.nameLines)} x={tx} y={y + LINE / 2} anchor={p.right ? "start" : "end"} className="fill-ink text-sm font-medium" />
                <Lines lines={p.lines.slice(p.nameLines)} x={tx} y={y + LINE / 2 + p.nameLines * LINE} anchor={p.right ? "start" : "end"} className="fill-muted-foreground text-sm tabular-nums" />
                </g>
              </g>
            )
          })}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
    </figure>
  )
}
