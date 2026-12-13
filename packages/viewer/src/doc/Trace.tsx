import { seriesColor } from "../lib/seriesColors"
import type { Span } from "@shinaps/devview-schema"
import { useMemo, useRef } from "react"
import { FigureBar, FIGURE_BAR } from "@/components/PartTools"
import { panelClass } from "@/components/parts"
import { Button } from "@/components/ui/button"
import { fmt, ticks } from "@shinaps/devview-schema/chart-scale"
import { traceTiming } from "@/lib/trace"
import { useBoxWidth, cssWidth, FONT, rem } from "@/lib/measure"
import { cn } from "@/lib/utils"

const unitFor = (ms: number) =>
  ms >= 120000 ? { label: "min", scale: 60000 } : ms >= 2000 ? { label: "s", scale: 1000 } : ms > 0 && ms < 1 ? { label: "µs", scale: 0.001 } : { label: "ms", scale: 1 }

function duration(ms: number) {
  const unit = unitFor(Math.abs(ms))
  const value = +(ms / unit.scale).toFixed(unit.scale > 1 ? 2 : 3)
  return value === 0 && ms > 0 ? "<0.001µs" : `${fmt(value)}${unit.label}`
}

function share(ms: number, total: number) {
  if (!total) return "—"
  const ratio = (ms / total) * 100
  if (ratio > 0 && ratio < 0.1) return "<0.1%"
  return fmt(Math.round(ratio * 10) / 10) + "%"
}

type Timing = ReturnType<typeof traceTiming>

function Axis({ start, elapsed }: Pick<Timing, "start" | "elapsed">) {
  const axis = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(axis)
  const unit = unitFor(elapsed)
  const marks = ticks(0, elapsed / unit.scale).filter((t) => t * unit.scale <= elapsed)
  const label = (t: number) => fmt(start / unit.scale + t) + unit.label
  // 端の目盛りは枠内に揃え、横幅が足りない場合は中間の目盛りだけ間引く。
  const labels = []
  let right = -Infinity
  for (const t of marks) {
    const value = label(t)
    const w = cssWidth(value, FONT.fine, 400, true)
    const pos = (t * unit.scale) / elapsed
    const x = Math.max(0, Math.min(width - w, width * pos - w / 2))
    if (x < right + rem(0.5)) continue
    right = x + w
    labels.push(
      <span key={t} className="absolute whitespace-nowrap" style={{ left: `clamp(0px,calc(${100 * pos}% - ${w / 2}px),calc(100% - ${w}px))` }}>
        {value}
      </span>,
    )
  }
  return (
    <div ref={axis} data-trace-axis className="relative h-5 @max-[35rem]/trace:col-span-full">
      {labels}
    </div>
  )
}

export function Trace({ spans, showBreakdown, setBreakdown }: { spans: Span[]; showBreakdown: boolean; setBreakdown: (value: boolean) => void }) {
  const timing = useMemo(() => traceTiming(spans), [spans])
  const { rows, nested, start } = timing
  const elapsed = timing.elapsed || 1
  const controls = rows.length > 1 && !timing.invalid
  const breakdown = controls && showBreakdown
  const ordered = breakdown ? rows.filter((row) => !nested || row.parent || row.self > 0 || !row.total).toSorted((a, b) => (nested ? a.root - b.root : 0) || b.self - a.self) : rows
  return (
    <figure data-trace data-capture-live={breakdown || undefined} className={cn(panelClass, "@container/trace px-4 py-3")}>
      <FigureBar className={FIGURE_BAR}>
        {controls && (
          <div data-capture-hide role="group" aria-label="トレースの表示" className="inline-flex flex-wrap gap-1 rounded-lg bg-soft p-0.5 print:hidden">
            {["時間軸", "内訳"].map((label, i) => (
              <Button
                key={label}
                variant="ghost"
                size="sm"
                aria-pressed={breakdown === (i === 1)}
                className="text-xs text-muted-foreground aria-pressed:bg-panel aria-pressed:text-ink"
                onClick={() => setBreakdown(i === 1)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
      </FigureBar>
      <div className="grid grid-cols-[fit-content(38%)_minmax(0,1fr)_max-content_max-content] items-center gap-x-4 text-sm tabular-nums @max-[35rem]/trace:grid-cols-[minmax(0,1fr)_max-content_max-content] @max-[35rem]/trace:gap-x-2">
        <div className="contents text-fine text-muted-foreground">
          <span className="@max-[35rem]/trace:hidden">処理</span>
          {breakdown ? <span className="@max-[35rem]/trace:col-span-full">長い順{nested && "（子区間を除く）"}</span> : <Axis start={start} elapsed={elapsed} />}
          <span className="text-right @max-[35rem]/trace:hidden">{breakdown && nested ? "自己時間" : "所要時間"}</span>
          <span className="text-right @max-[35rem]/trace:hidden">割合</span>
        </div>
        {ordered.map(({ span: s, i, self, total, root, parent }, k) => {
          const ms = breakdown ? self : s.ms
          const interval = `開始 ${duration(s.start)}、終了 ${duration(s.start + s.ms)}`
          const scale = breakdown ? total : elapsed
          const offset = breakdown ? 0 : (s.start - start) / elapsed
          const width = scale ? ms / scale : 0
          const newRoot = breakdown && nested && (k === 0 || root !== ordered[k - 1].root)
          return (
            <div key={i} data-span className="col-span-full grid grid-cols-subgrid items-center" title={interval}>
              {newRoot && (
                <div className="col-span-full mt-2 flex items-baseline justify-between gap-2 border-b border-line py-2 font-semibold">
                  <span className="wrap-anywhere">{spans[root].name}</span>
                  <span>{duration(total)}</span>
                </div>
              )}
              <div data-span-name className={cn("flex min-w-0 items-start py-2 leading-snug wrap-anywhere", !breakdown && nested && !parent && "font-semibold")}>
                {parent && !breakdown && (
                  <span aria-hidden="true" className="mr-1.5 shrink-0 text-faint" style={{ marginLeft: `${Math.min(s.depth, 4) * 0.75}rem` }}>
                    └
                  </span>
                )}
                <span className="min-w-0 text-pretty">
                  {breakdown && nested && !parent ? "その他" : s.name}
                  <span className="sr-only">
                    {s.slow ? "（遅い区間）" : ""}
                    {interval}
                  </span>
                </span>
              </div>
              <div className="relative flex min-h-8 items-center self-stretch @max-[35rem]/trace:order-last @max-[35rem]/trace:col-span-full @max-[35rem]/trace:min-h-3 @max-[35rem]/trace:pb-2">
                <div className="relative h-3 w-full rounded-sm bg-soft">
                  <div
                    data-span-bar
                    className={cn("absolute inset-y-0 rounded-sm", s.slow ? "bg-err" : "bg-ink/70")}
                    style={{ backgroundColor: s.color && seriesColor[s.color], left: `min(${offset * 100}%,100% - 1px)`, width: `${width * 100}%`, minWidth: ms > 0 ? 1 : 0 }}
                  />
                </div>
              </div>
              <span data-span-ms className={cn("text-right text-xs whitespace-nowrap", s.slow ? "font-semibold text-err" : "font-medium")}>
                {duration(ms)}
              </span>
              <span className="text-right text-xs text-muted-foreground">{timing.invalid ? "—" : share(ms, total)}</span>
            </div>
          )
        })}
      </div>
      {timing.invalid && <p className="mt-2 text-xs text-err">親区間の範囲を超える処理があります。</p>}
      {breakdown && timing.parallel && <p className="mt-2 text-xs text-muted-foreground">並行する時間は各処理に含めています。</p>}
    </figure>
  )
}
