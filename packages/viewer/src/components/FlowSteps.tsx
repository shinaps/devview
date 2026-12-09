import type { Flow } from "@shinaps/devview-schema"
import { ArrowRight, CornerDownLeft } from "lucide-react"
import { useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { useSpecData } from "../lib/store"
import { ArchCanvas } from "../views/ArchCanvas"
import { CompName, Pill } from "./parts"

/**
 * フローの手順図。シーケンス図は参加者の縦線を目で追い、矢印の行き先の列を探さないと読めないので、
 * 手順を上から「誰が → 誰に: 何をする」の1行ずつで読ませ、横の構成図で、たどる線に ①②③ と番号を振って光らせる。
 * 手順にマウスを乗せるとその手順のやりとりだけを、押すとそれを固定して光らせる。
 * story を渡すと、ほかのストーリーの手順を薄くする(同じフローを複数のストーリーで共有するとき)
 */
export function FlowSteps({ flow, story }: { flow: Flow; story?: string }) {
  const { model } = useSpecData()
  const [hover, setHover] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)
  const active = hover ?? pinned
  const route = useMemo(() => ({ steps: flow.steps, active: active ?? undefined }), [flow.steps, active])
  // 複数のストーリーにまたがるフローは、ストーリーが変わる所に小さな見出しを入れる
  const multi = new Set(flow.steps.map((s) => s.story).filter(Boolean)).size > 1
  return (
    <div className="@container px-4.5 pt-1 pb-4">
      <div className="grid gap-5 @min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <ol className="grid content-start gap-px" onMouseLeave={() => setHover(null)}>
          {flow.steps.map((s, i) => {
            const back = s.type === "return"
            const dim = story && s.story && s.story !== story
            const head = multi && s.story && s.story !== flow.steps[i - 1]?.story
            return (
              <li key={i} className="grid">
                {head && (
                  <span className={cn("mt-2 mb-0.5 pl-9 text-xs text-muted-foreground", dim && "opacity-55")}>
                    {s.story} {model.spec.stories.find((x) => x.id === s.story)?.want}
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={pinned === i}
                  className={cn(
                    "grid cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-hover",
                    active === i && "bg-[color-mix(in_srgb,var(--color-primary)_8%,transparent)]",
                    dim && "opacity-55",
                  )}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => setPinned((p) => (p === i ? null : i))}
                >
                  {/* 返す手順は番号を白抜きにし、頼む手順と見分ける */}
                  <span className={cn("grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums", back ? "border border-line text-muted-foreground" : "bg-primary text-white")}>{i + 1}</span>
                  <span className="grid min-w-0 gap-0.5 pt-0.5">
                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <CompName model={model} id={s.from} />
                      {back ? <CornerDownLeft size={13} className="text-faint" aria-label="に返す" /> : <ArrowRight size={13} className="text-faint" aria-label="へ" />}
                      <CompName model={model} id={s.to} />
                      <span className="text-faint">:</span>
                      <span className={cn(back ? "text-muted-foreground" : "font-semibold", s.change === "removed" && "text-err line-through")}>{s.label}</span>
                      {s.type === "async" && <span className="rounded border border-line px-1 text-2xs text-muted-foreground">待たない</span>}
                      {s.change && <Pill change={s.change} />}
                    </span>
                    {s.note && <span className="text-xs text-muted-foreground">{s.note}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="text-sm leading-normal">
          <div className="@min-[760px]:sticky @min-[760px]:top-6">
            <ArchCanvas compact route={route} />
          </div>
        </div>
      </div>
    </div>
  )
}
