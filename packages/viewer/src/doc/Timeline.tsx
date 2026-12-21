import { timelineTimes, type TimelineItem } from "@shinaps/devview-schema"
import { Markdown } from "../components/Markdown"
import { PhaseTag } from "../components/parts"
import { cn } from "@/lib/utils"
import { FigureBar } from "@/components/PartTools"
import { REM } from "../lib/measure"

/** 一番短い間隔の何倍まで、行の間を間隔に比例させるか。これより長い空きは、この倍の高さに縮めて省略の印を付ける(11日の空きで画面を埋めない) */
const CAP = 4
/** 一番短い間隔の1倍ぶんの、行の間に足す高さ(rem)。一番短い間隔の行どうしは足さない(最小の行の高さのまま) */
const STEP = 1.25

/** 日付と時刻を書いた時刻(2026-12-09 09:41) */
const DATED = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?)$/

/** 空きの長さを読める単位で。時:分だけの行は秒、日付の行はミリ秒で数になっている */
function gapText(d: number, clock: boolean) {
  const min = clock ? d / 60 : d / 60000
  if (min < 120) return `${Math.round(min)}分`
  if (min < 48 * 60) return `${Math.round(min / 60)}時間`
  return `${Math.round(min / 1440)}日`
}

/**
 * タイムライン(```timeline)。時刻の列を全行でそろえ、点と縦線でつなぐ。障害の振り返りや作業の記録を、上から時間の順に読む。
 * 時刻が全部読めて時間の順に並ぶときは、行の間を時間の間隔に比例させる(1日の間と11日の間が同じ幅だと、間の詰まり方が読めない)。
 * 一番短い間隔の行どうしは最小の行の高さのまま、長い間隔ほど間を足す。CAP 倍を超える空きは CAP 倍の高さに縮め、縦線を波線にして空きの長さを添える
 */
export function Timeline({ items }: { items: TimelineItem[] }) {
  const read = timelineTimes(items)
  const times = read?.values
  const clock = !!read?.clock
  const gaps = times ? times.slice(1).map((t, i) => t - times[i]) : []
  const unit = Math.min(...gaps.filter((g) => g > 0))
  // 段階の札は本文の前の列にそろえる(札のない行の本文が札の位置から始まり、行ごとに本文の始まりがずれないように)
  const phased = items.some((x) => x.phase)
  // 日時と時刻だけの記録を同じ時刻列で読む。最初の日付より前の時刻は、その日付の日とみなす。
  const dated = items.map((x) => DATED.exec(x.at))
  const grouped = dated.some(Boolean) && items.every((item, i) => dated[i] || /^\d{1,2}:\d{2}(?::\d{2})?$/.test(item.at))
  const firstDay = dated.find((d) => d)?.[1]
  const days: (string | undefined)[] = []
  for (const d of dated) days.push(d?.[1] ?? days.at(-1) ?? firstDay)
  const dayHead = (i: number) => (i === 0 || days[i] !== days[i - 1] ? days[i] : undefined)
  return (
    <div className="@container/timeline">
      {/* 枠のない図なので、図の操作のボタンは部品の一番上の行の右に置く(本文の行に重ねない) */}
      <FigureBar className="mb-1" />
      <ol
        className={cn(
          "grid gap-x-3 text-base leading-normal",
          phased
            ? "grid-cols-[max-content_1rem_max-content_minmax(0,1fr)] @max-[21rem]/timeline:grid-cols-[max-content_1rem_minmax(0,1fr)]"
            : "grid-cols-[max-content_1rem_minmax(0,1fr)]",
        )}
      >
        {items.map((x, i) => {
          const g = i > 0 && times ? gaps[i - 1] : 0
          const ratio = g > 0 && Number.isFinite(unit) ? g / unit : 0
          const cut = ratio > CAP
          const extra = Math.max(0, Math.min(ratio, CAP) - 1) * STEP
          return [
            extra > 0 && (
              // 行の間の空き。縦線は切らずに続け、縮めた空きは波線と空きの長さで示す(「…」は文の省略と取り違えるので使わない)
              <li key={`g${i}`} aria-hidden="true" data-timeline-gap={Math.round(extra * REM)} data-timeline-cut={cut || undefined} className="contents">
                <span className="flex items-center justify-end font-mono text-xs text-faint tabular-nums" style={{ height: `${extra}rem` }}>
                  {cut && gapText(g, clock)}
                </span>
                <span className="relative flex justify-center">
                  {cut ? (
                    <>
                      <span className="absolute top-0 h-[calc(50%-0.5rem)] w-px bg-line-2" />
                      <svg viewBox="0 0 8 16" className="absolute top-1/2 h-4 w-2 -translate-y-1/2 overflow-visible">
                        <path d="M4 0 L1 4 L7 8 L1 12 L4 16" fill="none" className="stroke-faint" strokeWidth={1.25} strokeLinejoin="round" />
                      </svg>
                      <span className="absolute bottom-0 h-[calc(50%-0.5rem)] w-px bg-line-2" />
                    </>
                  ) : (
                    <span className="absolute inset-y-0 w-px bg-line-2" />
                  )}
                </span>
                <span />
                {phased && <span className="@max-[21rem]/timeline:hidden" />}
              </li>
            ),
            // 行は contents にして ol の列に載せる(時刻の列を全行でそろえる)
            <li key={i} data-timeline-item className="contents">
              {grouped && dayHead(i) && (
                <time
                  data-timeline-date
                  dateTime={days[i]}
                  className="col-span-full flex items-center gap-3 py-2 text-sm font-medium tabular-nums text-muted-foreground after:h-px after:flex-1 after:bg-line"
                >
                  {days[i]}
                </time>
              )}
              <span data-at={x.at} className="py-3 text-right font-mono text-sm font-medium text-ink tabular-nums">
                {grouped ? (dated[i]?.[2] ?? x.at) : x.at}
              </span>
              <span className="relative flex justify-center">
                <span
                  className={cn(
                    "absolute w-px bg-line-2",
                    i === 0 || (grouped && dayHead(i)) ? "top-6" : "top-0",
                    i === items.length - 1 ? "bottom-[calc(100%-1.5rem)]" : "bottom-0",
                  )}
                />
                <span data-timeline-dot className="relative mt-[1.25rem] size-2 rounded-full bg-faint ring-4 ring-bg" />
              </span>
              <span className="contents @max-[21rem]/timeline:block @max-[21rem]/timeline:py-3">
                {phased && <span className="py-3 @min-[21rem]/timeline:[&>[data-phase]]:mr-0">{x.phase && <PhaseTag phase={x.phase} />}</span>}
                <span data-timeline-text className="py-3">
                  <Markdown text={x.text} inline />
                </span>
              </span>
            </li>,
          ]
        })}
      </ol>
    </div>
  )
}
