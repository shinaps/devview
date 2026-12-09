import { chartPos, chartTimes, type Chart, type Span } from "@shinaps/devview-schema"
import { useLayoutEffect, useRef, useState } from "react"
import { FONT, rem, textWidth } from "../lib/measure"
import { cn } from "../lib/utils"

/** 系列の色の順。5つ目からは色を作らず、グラフを分けてもらう(check ではなく描く側で4つまでにする) */
const SERIES = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)"]
/** 幅は枠に合わせて測る(viewBox で拡大すると、広い画面で文字まで大きくなる)。高さは決めておく */
const H = rem(18)
const BASE = { top: rem(1.75), right: rem(1.5), bottom: rem(2), left: rem(3.5) }
/** 線の右端に名前を添えるときの右の余白。いちばん長い名前が枠の中に収まる幅(点・間・枠との余白の分を足す) */
const labelRoom = (names: string[]) => Math.max(...names.map((n) => textWidth(n, FONT.sm, 500))) + rem(0.5) + 8 + rem(0.75)

/** 目盛りを 1・2・5 の切りのよい間隔で4〜6本にする */
function ticks(lo: number, hi: number) {
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10
  const out: number[] = []
  // 最大値を必ず含むところまで目盛りを伸ばす(上の目盛りが最大値より下だと、線の頂点が枠の外で切れる)
  for (let v = Math.floor(lo / step) * step; ; v += step) {
    out.push(+v.toFixed(10))
    if (v >= hi - step * 1e-9) break
  }
  return out
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("ja-JP") : String(+v.toFixed(3)))

/**
 * 時系列グラフ(```chart)。軸は1本(単位の違う数は別のグラフに)。しきい値は横の破線、出来事は縦の点線で、線の動きと出来事の前後を読ませる。
 * 系列が2つ以上なら凡例を出し、線の右端にも名前を添える。マウスを乗せると、その時刻の値をすべて出す
 */
export function LineChart({ chart }: { chart: Chart }) {
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(760)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const series = chart.series.slice(0, SERIES.length)
  const n = chart.rows.length
  // 横軸は、時刻が読めれば時間に比例させる(2分と10分の間隔が同じ幅に見えると、急な立ち上がりが緩やかに見える)。読めなければ行を等間隔に
  const times = chartTimes(chart)
  const frac = (i: number) => {
    if (n === 1) return 0
    if (!times) return i / (n - 1)
    const a = Math.floor(i)
    const v = a >= n - 1 ? times[n - 1] : times[a] + (i - a) * (times[a + 1] - times[a])
    return (v - times[0]) / (times[n - 1] - times[0])
  }
  // 出来事の名前は、横に重なるなら段を下げる(くっついて1つの言葉に読めないように)。段の数だけ上の余白を足す
  const evRows = (() => {
    const right = [-Infinity, -Infinity]
    return chart.events
      .map((e, k) => ({ k, i: chartPos(chart, e.at), w: textWidth(e.label, FONT.sm, 500) }))
      .sort((p, q) => p.i - q.i)
      .reduce((m, e) => {
        const px = frac(Math.max(0, e.i)) * (W - BASE.left - BASE.right)
        const row = px >= right[0] + rem(0.75) ? 0 : px >= right[1] + rem(0.75) ? 1 : 0
        right[row] = px + rem(0.25) + e.w
        return m.set(e.k, row)
      }, new Map<number, number>())
  })()
  const extra = [...evRows.values()].some((v) => v > 0) ? rem(1.375) : 0
  const M = { ...BASE, top: BASE.top + extra, right: series.length > 1 ? labelRoom(series) : BASE.right }
  const vals = [...chart.rows.flatMap((r) => r.values.slice(0, series.length)), ...chart.limits.map((l) => l.value)].filter((v): v is number => v !== null)
  const ys = ticks(Math.min(0, ...vals), Math.max(...vals))
  const lo = ys[0]
  const hi = ys[ys.length - 1]
  const x = (i: number) => M.left + frac(i) * (W - M.left - M.right)
  const y = (v: number) => M.top + (1 - (v - lo) / (hi - lo || 1)) * (H - M.top - M.bottom)
  const at = (label: string) => chartPos(chart, label)
  // 時刻の目盛りは重ならない数だけ間引く
  const every = Math.max(1, Math.ceil(n / 8))
  const line = (s: number) => {
    let d = ""
    chart.rows.forEach((r, i) => {
      const v = r.values[s]
      if (v === null) return void (d += " ")
      d += `${d && !d.endsWith(" ") ? "L" : "M"}${x(i)},${y(v)}`
    })
    return d.replace(/ M/g, "M").trim()
  }
  return (
    <figure className="rounded-xl border border-line bg-panel px-4 pt-3 pb-2">
      {/* 1系列でも、何の数か(単位を含む系列名)を縦軸の上に出す(数字だけでは、% なのか件数なのか読めない) */}
      {series.length === 1 && <figcaption className="mb-1 text-xs font-medium text-muted-foreground">{series[0]}</figcaption>}
      {series.length > 1 && (
        <figcaption className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s, i) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: SERIES[i] }} aria-hidden="true" />
              {s}
            </span>
          ))}
        </figcaption>
      )}
      <div ref={box} className="relative">
        <svg width={W} height={H} role="img" aria-label={`${series.join("・")} の推移`} className="block" onMouseLeave={() => setHover(null)}>
          {ys.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} className="stroke-grid" strokeWidth={1} />
              <text x={M.left - rem(0.5)} y={y(v)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine tabular-nums">
                {fmt(v)}
              </text>
            </g>
          ))}
          {chart.rows.map(
            (r, i) =>
              (i % every === 0 || i === n - 1) && (
                <text key={i} x={x(i)} y={H - M.bottom + rem(1.25)} textAnchor="middle" className="fill-faint text-fine tabular-nums">
                  {r.at}
                </text>
              ),
          )}
          {chart.events.map((e, k) => {
            const i = at(e.at)
            if (i < 0) return null
            const row = evRows.get(k) ?? 0
            const ty = M.top - rem(0.625) - (extra && row === 0 ? rem(1.375) : 0)
            return (
              <g key={e.at + e.label}>
                <line x1={x(i)} x2={x(i)} y1={ty + 4} y2={H - M.bottom} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="2 3" />
                <text x={x(i) + rem(0.25)} y={ty} className="fill-ink text-sm font-medium">
                  {e.label}
                </text>
              </g>
            )
          })}
          {chart.limits.map((l) => (
            <g key={l.value + l.label}>
              <line x1={M.left} x2={W - M.right} y1={y(l.value)} y2={y(l.value)} className="stroke-err" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={W - M.right} y={y(l.value) - rem(0.375)} textAnchor="end" className="fill-err text-sm font-medium">
                {l.label || fmt(l.value)}
              </text>
            </g>
          ))}
          {series.map((s, i) => (
            <path key={s} d={line(i)} fill="none" stroke={SERIES[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {series.length > 1 && <EndLabels names={series} ends={series.map((_, i) => lastY(chart, i, y))} x={W - M.right + rem(0.5)} />}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={H - M.bottom} className="stroke-line-2" strokeWidth={1} />
              {series.map((s, i) => {
                const v = chart.rows[hover].values[i]
                return v === null ? null : <circle key={s} cx={x(hover)} cy={y(v)} r={4.5} fill={SERIES[i]} className="stroke-panel" strokeWidth={2} />
              })}
            </g>
          )}
          {/* マウスの当たり判定は、時刻ごとの縦の帯(線より太く) */}
          {chart.rows.map((_, i) => (
            <rect key={i} x={x(i) - (W - M.left - M.right) / Math.max(1, n - 1) / 2} y={M.top} width={(W - M.left - M.right) / Math.max(1, n - 1)} height={H - M.top - M.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-md bg-tip px-2.5 py-1.5 text-xs whitespace-nowrap text-tip-ink shadow-pop"
            style={{ left: `${(x(hover) / W) * 100}%` }}
          >
            <div className="mb-0.5 font-medium tabular-nums">{chart.rows[hover].at}</div>
            {series.map((s, i) => (
              <div key={s} className="flex items-center gap-1.5 tabular-nums">
                <span className="size-2 rounded-full" style={{ background: SERIES[i] }} aria-hidden="true" />
                {s}: {chart.rows[hover].values[i] ?? "–"}
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}

/**
 * トレースのウォーターフォール(```trace)。1つのリクエストの区間を、時間の軸の上の横棒で並べる(入れ子は字下げ)。
 * slow の区間は赤くし、どこで時間を使っているかを一目で見せる。長さの数字は棒の右に出す
 */
export function Trace({ spans }: { spans: Span[] }) {
  const end = Math.max(...spans.map((s) => s.start + s.ms), 1)
  const ts = ticks(0, end).filter((t) => t <= end * 1.0001)
  // 右端の棒の長さの数字が切れないよう、時間の軸の右に余白を取る
  const pct = (v: number) => `${(v / (end * 1.12)) * 100}%`
  return (
    <figure className="overflow-x-auto rounded-xl border border-line bg-panel px-4 py-3">
      <div className="grid min-w-[560px] grid-cols-[minmax(10rem,max-content)_minmax(0,1fr)] gap-x-4 text-sm">
        <div />
        <div className="relative mb-1 h-5 text-fine text-faint tabular-nums">
          {ts.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 last:-translate-x-full" style={{ left: pct(t) }}>
              {fmt(t)}ms
            </span>
          ))}
        </div>
        {spans.map((s, i) => (
          <div key={i} data-span className="contents">
            <div className={cn("flex h-8 items-center whitespace-nowrap", s.slow ? "font-medium text-err" : "text-ink")} style={{ paddingLeft: `${s.depth * 1.25}rem` }}>
              {s.depth > 0 && <span aria-hidden="true" className="mr-1.5 text-faint">└</span>}
              {s.name}
            </div>
            <div className="relative h-8">
              {ts.map((t) => (
                <span key={t} aria-hidden="true" className="absolute inset-y-0 w-px bg-grid" style={{ left: pct(t) }} />
              ))}
              <div className="absolute inset-y-0 flex items-center" style={{ left: pct(s.start), width: pct(Math.max(s.ms, end / 400)) }}>
                <span className={cn("h-3.5 w-full rounded-sm", s.slow ? "bg-err" : "bg-[var(--color-series-1)]")} />
              </div>
              <span className={cn("absolute top-1/2 ml-2 -translate-y-1/2 text-xs whitespace-nowrap tabular-nums", s.slow ? "font-medium text-err" : "text-muted-foreground")} style={{ left: pct(s.start + s.ms) }}>
                {fmt(s.ms)}ms
              </span>
            </div>
          </div>
        ))}
      </div>
    </figure>
  )
}

/** 系列の最後の値の高さ(なければ null) */
function lastY(chart: Chart, s: number, y: (v: number) => number) {
  for (let i = chart.rows.length - 1; i >= 0; i--) {
    const v = chart.rows[i].values[s]
    if (v !== null) return y(v)
  }
  return null
}

/** 線の右端の名前。色だけに頼らず、どの線が何かを読ませる。重ならないよう上下に 14px ずつ離す */
function EndLabels({ names, ends, x }: { names: string[]; ends: (number | null)[]; x: number }) {
  const items = names.map((name, i) => ({ name, i, y: ends[i] })).filter((d): d is { name: string; i: number; y: number } => d.y !== null).sort((a, b) => a.y - b.y)
  for (let k = 1; k < items.length; k++) items[k].y = Math.max(items[k].y, items[k - 1].y + rem(1.125))
  return (
    <g>
      {items.map((d) => (
        <g key={d.name}>
          <circle cx={x} cy={d.y} r={3.5} fill={SERIES[d.i]} />
          <text x={x + 8} y={d.y} dominantBaseline="central" className="fill-ink text-sm font-medium">
            {d.name}
          </text>
        </g>
      ))}
    </g>
  )
}
