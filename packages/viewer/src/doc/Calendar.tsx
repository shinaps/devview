import type { CalendarEvent, CalendarMode, DocBlock } from "@shinaps/devview-schema"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { PartTools } from "@/components/PartTools"
import { Markdown } from "@/components/Markdown"
import { Button } from "@/components/ui/button"
import { panelClass } from "@/components/parts"
import { seriesColor } from "@/lib/seriesColors"
import { cn } from "@/lib/utils"

const DAY = 86400000
const days = ["月", "火", "水", "木", "金", "土", "日"]
const modes = { month: "月", week: "週", heatmap: "ヒートマップ" }
const monday = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY
const month = (t: number, offset = 0) => {
  const d = new Date(t)
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + offset)
  return d.getTime()
}
const dayLabel = (t: number) => new Date(t).getUTCDate()
const label = (t: number) => `${new Date(t).getUTCMonth() + 1}/${dayLabel(t)}`
const shortDate = (t: number) => label(t).replace("/", "月") + "日"
const full = (t: number) => `${new Date(t).getUTCFullYear()}年${shortDate(t)}`
const colorOf = (e: CalendarEvent) => seriesColor[e.color ?? "blue"]
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`
const onDay = (events: CalendarEvent[], day: number) => events.filter((e) => e.start <= day && e.end >= day)
const range = (e: CalendarEvent) => (e.start === e.end ? e.time : `${label(e.start)}–${label(e.end)}`)

export type CalendarData = Extract<DocBlock, { type: "calendar" }>

// 同じ週で重なる予定は別の段に置く。列をまたぐ帯も日付ボタンの上に重ね、押した日を選べるようにする。
function bands(events: CalendarEvent[], start: number, firstDay: number, lastDay: number) {
  const ends: number[] = []
  return events
    .filter((e) => e.start < start + 7 * DAY && e.end >= start)
    .map((event) => {
      let lane = ends.findIndex((end) => end < event.start)
      if (lane < 0) lane = ends.length
      ends[lane] = event.end
      return { event, lane, from: Math.max(0, (Math.max(firstDay, event.start) - start) / DAY), to: Math.min(6, (Math.min(lastDay, event.end) - start) / DAY) }
    })
}

function EventTitle({ event: e }: { event: CalendarEvent }) {
  return e.href ? <Markdown inline text={"[" + e.title + "](" + e.href + ")"} /> : e.title
}
function Agenda({ events }: { events: CalendarEvent[] }) {
  return (
    <div className="min-w-0 space-y-1.5 text-sm">
      {events.map((e, i) => (
        <div key={i} className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(e) }} />
          {range(e) && <span className="text-xs text-muted-foreground tabular-nums">{range(e)}</span>}
          <span className="min-w-0 flex-auto">
            <EventTitle event={e} />
          </span>
        </div>
      ))}
    </div>
  )
}

export function Calendar({ data, mode, focus, change }: { data: CalendarData; mode: CalendarMode; focus: number; change: (mode: CalendarMode, focus: number) => void }) {
  const { events, unit } = data
  if (!events.length) return <p>日付と内容を確認してください。</p>
  const weekly = mode === "week"
  const heat = mode === "heatmap"
  const start = weekly ? monday(focus) : month(focus)
  const end = weekly ? start + 6 * DAY : month(start, 1) - DAY
  const first = monday(start)
  const weeks = Array.from({ length: (monday(end) - first) / (7 * DAY) + 1 }, (_, i) => first + i * 7 * DAY)
  const previous = weekly ? start - 7 * DAY : month(start, -1)
  const next = end + DAY
  const title = weekly
    ? `${full(start)} – ${new Date(start).getUTCFullYear() === new Date(end).getUTCFullYear() ? shortDate(end) : full(end)}`
    : `${new Date(start).getUTCFullYear()}年${new Date(start).getUTCMonth() + 1}月`
  const period = weekly ? "週" : "月"
  const visible = events.filter((e) => e.start <= end && e.end >= start)
  const value = (items: CalendarEvent[]) => (unit ? items[0]?.value : items.length || undefined)
  const peak = heat ? Math.max(0, ...weeks.flatMap((w) => days.map((_, i) => value(onDay(visible, w + i * DAY)) ?? 0))) : 0
  const selected = onDay(visible, focus)
  function move(to: number, until: number) {
    const event = events.find((e) => e.start <= until && e.end >= to)
    change(mode, event ? Math.max(event.start, to) : to)
  }
  return (
    <section data-calendar={mode} className={cn(panelClass, "@container min-w-0")}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <div className="flex w-full items-center justify-between gap-1 @2xl:w-auto">
          <Button
            variant="ghost"
            size="icon-sm"
            data-capture-hide
            aria-label={"前の" + period}
            disabled={!events.some((e) => e.start < start) && data.focus >= start}
            onClick={() => move(previous, start - DAY)}
          >
            <ChevronLeft size={16} />
          </Button>
          <strong className="min-w-0 text-center text-sm tabular-nums @2xl:min-w-24" aria-live="polite">
            {title}
          </strong>
          <Button
            variant="ghost"
            size="icon-sm"
            data-capture-hide
            aria-label={"次の" + period}
            disabled={!events.some((e) => e.end > end) && data.focus <= end}
            onClick={() => move(next, weekly ? next + 6 * DAY : month(next, 1) - DAY)}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
        <div data-capture-hide className="flex max-w-full gap-0.5 rounded-lg border border-line p-0.5 @2xl:ml-auto">
          {(Object.keys(modes) as CalendarMode[]).map((m) => (
            <Button key={m} variant="ghost" size="xs" className="px-1 @sm:px-2" aria-pressed={mode === m} onClick={() => change(m, focus)}>
              {modes[m]}
            </Button>
          ))}
        </div>
        <PartTools className="@2xl:ml-1" />
      </div>
      {weekly ? (
        weeks.flatMap((w) =>
          days.map((name, i) => {
            const day = w + i * DAY
            const entries = onDay(visible, day)
            return (
              <div key={day} className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-2 border-t border-line p-3 text-sm">
                <button className="cursor-pointer text-left tabular-nums hover:underline" aria-label={full(day) + "を月表示で開く"} onClick={() => change("month", day)}>
                  {label(day)} <span className="text-muted-foreground">{name}</span>
                </button>
                {entries.length ? <Agenda events={entries} /> : <span className="text-muted-foreground">—</span>}
              </div>
            )
          }),
        )
      ) : (
        <>
          <div className="grid grid-cols-7 pb-2 text-center text-xs text-muted-foreground">
            {days.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          {weeks.map((w) => {
            const rows = heat ? [] : bands(visible, w, start, end)
            const lanes = rows.reduce((n, r) => Math.max(n, r.lane + 1), 0)
            return (
              <div key={w} className="grid grid-cols-7 border-t border-line" style={{ gridTemplateRows: "auto " + (lanes ? `repeat(${lanes}, auto)` : "") + " 1fr" }}>
                {days.map((_, i) => {
                  const day = w + i * DAY
                  const active = day === focus
                  const live = day >= start && day <= end
                  const entries = live ? onDay(visible, day) : []
                  const amount = value(entries)
                  const amountText = amount === undefined ? "" : amount + (unit || "件")
                  return (
                    <button
                      key={day}
                      disabled={!live}
                      aria-label={full(day) + " " + (amountText || (unit ? "記録なし" : "予定なし"))}
                      aria-pressed={active}
                      onClick={() => change(mode, day)}
                      style={{
                        gridColumn: i + 1,
                        gridRow: "1 / -1",
                        backgroundColor: heat && amount !== undefined ? tint(seriesColor.teal, peak ? 8 + 38 * (amount / peak) : 8) : undefined,
                      }}
                      className={cn(
                        "flex min-w-0 flex-col items-center gap-1 border-line py-1.5 text-xs tabular-nums enabled:cursor-pointer enabled:hover:bg-accent disabled:text-muted-foreground/50 focus-visible:z-10",
                        i && "border-l",
                        heat ? "min-h-16 justify-between @2xl:items-start @2xl:px-2" : "min-h-12 @2xl:min-h-20 @2xl:items-start @2xl:px-2",
                        active && "bg-accent/50",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-full max-w-6 items-center justify-center rounded-full",
                          heat && !active && "text-muted-foreground",
                          active && "bg-foreground text-background",
                        )}
                      >
                        {dayLabel(day)}
                      </span>
                      {heat ? (
                        <span className="max-w-full font-semibold [overflow-wrap:anywhere] @2xl:self-end @2xl:text-sm">{amountText}</span>
                      ) : (
                        <span className="flex flex-wrap justify-center gap-0.5 @2xl:hidden">
                          {entries.map((e, j) => (
                            <span key={j} className="size-1.5 rounded-full" style={{ backgroundColor: colorOf(e) }} />
                          ))}
                        </span>
                      )}
                    </button>
                  )
                })}
                {!heat && <div aria-hidden className="pointer-events-none hidden h-9 @2xl:block" style={{ gridRow: 1, gridColumn: 1 }} />}
                {rows.map(({ event: e, lane, from, to }, i) => (
                  <div
                    key={i}
                    className="pointer-events-none relative mx-1 mb-1 hidden rounded px-1.5 py-1 text-xs [overflow-wrap:anywhere] @2xl:block"
                    style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane + 2, backgroundColor: tint(colorOf(e), 15) }}
                  >
                    {e.start < Math.max(start, w) && <span aria-label="前から継続">← </span>}
                    {e.time && <span className="mr-1 inline-block text-muted-foreground tabular-nums">{e.time}</span>}
                    <span className={cn("inline-block max-w-full", e.href && "pointer-events-auto")}>
                      <EventTitle event={e} />
                    </span>
                    {e.end > Math.min(end, w + 6 * DAY) && <span aria-label="次に継続"> →</span>}
                  </div>
                ))}
              </div>
            )
          })}
          <div aria-live="polite" className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-sm">
            <strong>
              {label(focus)}（{days[(focus - monday(focus)) / DAY]}）
            </strong>
            {selected.length ? <Agenda events={selected} /> : <span className="text-muted-foreground">{unit ? "記録なし" : "予定なし"}</span>}
            {heat && peak > 0 && (
              <span className="ml-auto text-xs text-muted-foreground">
                {unit ? "月内最大" : "1日の予定数　月内最大"} {peak}
                {unit || "件"}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
