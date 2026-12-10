import type { Journey as JourneyData } from "@shinaps/devview-schema"
import { Angry, Frown, Laugh, Meh, Smile, UserRound } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Markdown } from "../components/Markdown"
import { rem } from "../lib/measure"
import { cn } from "../lib/utils"
import { LANE_COLORS } from "./laneKit"
import { LaneAttach } from "./LaneAttach"

/** 満足度の顔。色だけでなく顔の形で 1〜5 を見分ける */
const FACE = {
  5: { icon: Laugh, text: "text-new", label: "とても満足" },
  4: { icon: Smile, text: "text-new", label: "満足" },
  3: { icon: Meh, text: "text-muted-foreground", label: "ふつう" },
  2: { icon: Frown, text: "text-mod", label: "不満" },
  1: { icon: Angry, text: "text-err", label: "とても不満" },
} as const
/** 満足度の線を描く帯の高さと、上下の余白(顔が帯の縁で切れないように) */
const TRACK = rem(9)
const PAD = rem(1.25)
const yOf = (score: number) => PAD + ((5 - score) / 4) * (TRACK - 2 * PAD)
/** 1つの行動の列の幅の下限。これより狭くなる数の行動は、縮めずに横にスクロールさせる */
const COL_MIN = "8rem"

/**
 * ユーザージャーニー(```journey)。行動を左から右へ時間の順に並べ、段階(section)ごとに上に帯を付ける。
 * 満足度は顔の印と、それをつなぐ線で見せる(どこで気持ちが落ちるかを線の谷で読む)。行動の下に、関わる人を札で出す
 */
export function Journey({ journey }: { journey: JourneyData }) {
  const steps = journey.steps
  const n = steps.length
  // 段階ごとに、続いている行動の列の範囲
  const sections: { name: string; from: number; to: number }[] = []
  steps.forEach((s, i) => {
    const last = sections.at(-1)
    if (last && last.name === s.section) last.to = i + 1
    else sections.push({ name: s.section, from: i, to: i + 1 })
  })
  const cols = { gridTemplateColumns: `repeat(${n}, minmax(${COL_MIN}, 1fr))` }
  return (
    <figure data-journey className="overflow-x-auto rounded-xl border border-line bg-panel px-4 py-3">
      <div className="grid gap-x-2 text-sm" style={cols}>
        {sections.map((s, k) => (
          <div key={k} data-journey-section className="rounded-md border-l-4 bg-soft px-2.5 py-1 font-semibold text-ink" style={{ gridColumn: `${s.from + 1} / ${s.to + 1}`, borderColor: LANE_COLORS[k % LANE_COLORS.length] }}>
            {s.name || " "}
          </div>
        ))}
        <div className="relative" style={{ gridColumn: `1 / ${n + 1}`, height: TRACK }}>
          {/* 1〜5 の目盛りの線(3 は真ん中なので少し濃く) */}
          {[5, 4, 3, 2, 1].map((v) => (
            <span key={v} aria-hidden="true" className={cn("absolute inset-x-0 h-px", v === 3 ? "bg-line-2" : "bg-grid")} style={{ top: yOf(v) }} />
          ))}
          <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${n} ${TRACK}`} preserveAspectRatio="none">
            <polyline data-journey-line points={steps.map((s, i) => `${i + 0.5},${yOf(s.score)}`).join(" ")} fill="none" stroke="var(--color-primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          {steps.map((s, i) => {
            const f = FACE[s.score as keyof typeof FACE]
            const Icon = f.icon
            return (
              <span key={i} data-journey-face={s.score} className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-panel pr-1.5" style={{ left: `${((i + 0.5) / n) * 100}%`, top: yOf(s.score) }} title={f.label}>
                <Icon className={cn("size-6", f.text)} strokeWidth={2.25} aria-label={f.label} />
                <span className="font-semibold tabular-nums text-ink">{s.score}</span>
              </span>
            )
          })}
        </div>
        {steps.map((s, i) => (
          <div key={i} data-journey-step className="border-t border-line pt-2 leading-snug" style={{ gridColumn: i + 1 }}>
            <Markdown text={s.text} inline />
            <LaneAttach ids={s.attach} />
            {s.actors.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {s.actors.map((a) => (
                  <Badge key={a} variant="outline" className="gap-0.5 font-medium">
                    <UserRound aria-hidden="true" />
                    {a}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </figure>
  )
}
