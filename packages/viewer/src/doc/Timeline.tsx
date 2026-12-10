import { timelineTimes, type TimelineItem } from "@shinaps/devview-schema"
import { Markdown } from "../components/Markdown"
import { PhaseTag } from "../components/parts"
import { cn } from "@/lib/utils"
import { REM } from "../lib/measure"

/** 一番短い間隔の何倍まで、行の間を間隔に比例させるか。これより長い空きは、この倍の高さに縮めて省略の印を付ける(11日の空きで画面を埋めない) */
const CAP = 4
/** 一番短い間隔の1倍ぶんの、行の間に足す高さ(rem)。一番短い間隔の行どうしは足さない(最小の行の高さのまま) */
const STEP = 1.25

/** 空きの長さを読める単位で。時:分だけの行は秒、日付の行はミリ秒で数になっている */
function gapText(d: number, clock: boolean) {
  const min = clock ? d / 60 : d / 60000
  if (min < 120) return `${Math.round(min)}分`
  if (min < 48 * 60) return `${Math.round(min / 60)}時間`
  return `${Math.round(min / 1440)}日`
}

/**
 * 時系列(```timeline)。時刻の列を全行でそろえ、点と縦線でつなぐ。障害の振り返りや作業の記録を、上から時間の順に読む。
 * 時刻が全部読めて時間の順に並ぶときは、行の間を時間の間隔に比例させる(1日の間と11日の間が同じ幅だと、間の詰まり方が読めない)。
 * 一番短い間隔の行どうしは最小の行の高さのまま、長い間隔ほど間を足す。CAP 倍を超える空きは CAP 倍の高さに縮め、縦線を波線にして空きの長さを添える
 */
export function Timeline({ items }: { items: TimelineItem[] }) {
  const read = timelineTimes(items)
  const times = read?.values
  const clock = !!read?.clock
  const gaps = times ? times.slice(1).map((t, i) => t - times[i]) : []
  const unit = Math.min(...gaps.filter((g) => g > 0))
  return (
    <ol className="grid grid-cols-[max-content_1rem_minmax(0,1fr)] gap-x-3 text-sm leading-normal">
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
                    <span className="absolute top-0 h-[calc(50%-0.5rem)] w-px bg-line" />
                    <svg viewBox="0 0 8 16" className="absolute top-1/2 h-4 w-2 -translate-y-1/2 overflow-visible">
                      <path d="M4 0 L1 4 L7 8 L1 12 L4 16" fill="none" className="stroke-faint" strokeWidth={1.25} strokeLinejoin="round" />
                    </svg>
                    <span className="absolute bottom-0 h-[calc(50%-0.5rem)] w-px bg-line" />
                  </>
                ) : (
                  <span className="absolute inset-y-0 w-px bg-line" />
                )}
              </span>
              <span />
            </li>
          ),
          // 行は contents にして ol の列に載せる(時刻の列を全行でそろえる)
          <li key={i} data-timeline-item className="contents">
            <span className="py-1.5 text-right font-mono text-xs text-muted-foreground tabular-nums">{x.at}</span>
            <span className="relative flex justify-center">
              <span className={cn("absolute w-px bg-line", i === 0 ? "top-3" : "top-0", i === items.length - 1 ? "h-3" : "bottom-0")} />
              <span data-timeline-dot className="relative mt-2.5 size-2.5 rounded-full border-2 border-primary bg-panel" />
            </span>
            <span className="py-1.5">
              {x.phase && <PhaseTag phase={x.phase} />}
              <Markdown text={x.text} inline />
            </span>
          </li>,
        ]
      })}
    </ol>
  )
}
