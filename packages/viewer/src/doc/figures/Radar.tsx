import { SERIES_UNIT, type Figure } from "@shinaps/devview-schema"
import { useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion } from "../../lib/measure"
import { color, fmt, FRAME, Legend, LINE, Lines, linesWidth, Tip, TipRow, useTip, useWidth, wrapLabel } from "./common"

type Rd = Extract<Figure, { kind: "radar" }>

/** 目盛りの最大を切りのよい値にする(1・2・5 の倍数)。満点(= 5)を書いたときはそれを使う */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= v) ?? 10 * p
}

/** 目盛りの輪。1・2・5 の切りのよい間隔で5本まで(満点 5 なら 1 ずつ。1.25 のような半端な目盛りにしない) */
function rings(max: number) {
  const p = 10 ** Math.floor(Math.log10(max / 5))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => max / s <= 5) ?? max
  const out: number[] = []
  for (let v = step; v < max - step * 1e-6; v += step) out.push(+v.toFixed(10))
  return [...out, max]
}

/**
 * レーダー(```radar)。軸(4〜8本)ごとの値を、中心 0 からの距離にして系列ごとの面で重ねる(案の強み・弱みの形を比べる)。
 * 系列の色は決まった順。全系列に共通の単位は、```chart と同じく系列名の末尾の括弧書きから外して1回だけ出す。
 * 軸の名前は円の外に、角度に合わせて寄せて置く。指を置いた軸の値を全系列ぶん出す
 */
export function Radar({ f }: { f: Rd }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<number | null>(null)
  const units = f.series.map((s) => SERIES_UNIT.exec(s)?.[1].trim() ?? "")
  const unit = units[0] && units.every((u) => u === units[0]) ? units[0] : ""
  const names = unit ? f.series.map((s) => s.replace(SERIES_UNIT, "")) : f.series
  const n = f.axes.length
  const max = f.max ?? niceMax(Math.max(0, ...f.axes.flatMap((a) => a.values.map((v) => v ?? 0))))
  // 軸の名前の幅(折って 8rem まで)を先に取り、残りで円を大きくする
  const labelMax = rem(8)
  const labels = f.axes.map((a) => wrapLabel(a.name, labelMax, FONT.sm, 500))
  const lw = Math.max(rem(3), ...labels.map((l) => linesWidth(l, FONT.sm, 500)))
  const lh = Math.max(...labels.map((l) => l.length)) * LINE
  const R0 = Math.max(rem(5), Math.min(rem(10), (W - 2 * lw - rem(2)) / 2))
  const R = overlay === null ? R0 : Math.max(R0, Math.min((overlay - rem(7)) / 2 - lh, (W - 2 * lw) / 2 - rem(2)))
  const H = 2 * R + 2 * lh + rem(1.5)
  const cx = W / 2
  const cy = H / 2
  const ang = (i: number) => (i / n) * Math.PI * 2
  const pt = (i: number, v: number) => [cx + (v / max) * R * Math.sin(ang(i)), cy - (v / max) * R * Math.cos(ang(i))] as const
  const ring = rings(max)
  const poly = (vs: number[]) => vs.map((v, i) => pt(i, v).join(",")).join(" ")
  return (
    <figure data-figure="radar" className={cn(FRAME, "px-4 pt-3 pb-2")}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4">
        <Legend items={names.map((s, i) => ({ name: s, c: color(i) }))} />
        {unit && <span className="text-xs text-muted-foreground">({unit})</span>}
      </div>
      <div ref={box} className="relative" onPointerLeave={() => (hide(), setHot(null))}>
        <svg width={W} height={H} role="img" aria-label={`${names.join("・")}のレーダー`} className="block">
          {ring.map((v) => (
            <polygon key={v} points={poly(f.axes.map(() => v))} fill="none" className="stroke-grid" strokeWidth={1} />
          ))}
          {f.axes.map((_, i) => {
            const [x, y] = pt(i, max)
            return <line key={i} x1={cx} y1={cy} x2={x} y2={y} className={hot === i ? "stroke-line-2" : "stroke-grid"} strokeWidth={hot === i ? 2 : 1} />
          })}
          {/* 目盛りの値は、最初の軸(真上)の右に添える */}
          {ring.map((v) => {
            const [x, y] = pt(0, v)
            return (
              <text key={v} x={x + rem(0.25)} y={y} dominantBaseline="central" className="fill-faint text-fine tabular-nums">
                {fmt(v)}
              </text>
            )
          })}
          {f.series.map((_, s) => {
            const vs = f.axes.map((a) => a.values[s] ?? 0)
            return (
              <g key={s} data-radar-series={names[s]}>
                <polygon points={poly(vs)} fill={color(s)} fillOpacity={0.14} stroke={color(s)} strokeWidth={2} strokeLinejoin="round" />
                {vs.map((v, i) => {
                  const [x, y] = pt(i, v)
                  return <circle key={i} data-radar-value={v} cx={x} cy={y} r={hot === i ? 4.5 : 3} fill={color(s)} className="stroke-panel" strokeWidth={1.5} />
                })}
              </g>
            )
          })}
          {f.axes.map((a, i) => {
            const s = Math.sin(ang(i))
            const c = Math.cos(ang(i))
            const anchor = Math.abs(s) < 0.2 ? "middle" : s > 0 ? "start" : "end"
            const [x, y] = pt(i, max * 1) as [number, number]
            const gap = rem(0.5)
            const h = labels[i].length * LINE
            // 上の軸は名前の下の端を、下の軸は上の端を円に合わせ、横の軸は真ん中をそろえる
            const top = c > 0.2 ? y - gap - h : c < -0.2 ? y + gap : y - h / 2
            return <Lines key={i} data-radar-axis={a.name} lines={labels[i]} x={x + s * gap} y={top + LINE / 2} anchor={anchor} className={cn("text-sm font-medium", hot === i ? "fill-ink" : "fill-muted-foreground")} />
          })}
          {/* 指を置く所: 軸ごとの扇形(軸の両側の半分ずつ) */}
          {f.axes.map((a, i) => {
            const a0 = ang(i) - Math.PI / n
            const a1 = ang(i) + Math.PI / n
            const rr = R + rem(1)
            const d = `M${cx},${cy}L${cx + rr * Math.sin(a0)},${cy - rr * Math.cos(a0)}A${rr},${rr} 0 0 1 ${cx + rr * Math.sin(a1)},${cy - rr * Math.cos(a1)}Z`
            return (
              <path
                key={i}
                d={d}
                fill="transparent"
                onPointerEnter={(e) => {
                  setHot(i)
                  show(
                    e,
                    <>
                      <div className="mb-0.5 font-medium">{a.name}</div>
                      {f.series.map((_, s) => (
                        <TipRow key={s} c={color(s)}>
                          {names[s]}: {a.values[s] === null ? "–" : `${fmt(a.values[s]!)}${unit}`}
                        </TipRow>
                      ))}
                    </>,
                  )
                }}
              />
            )
          })}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
    </figure>
  )
}
