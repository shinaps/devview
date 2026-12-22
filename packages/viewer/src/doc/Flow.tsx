import { useContext, useEffect, useRef } from "react"
import { ExpandCtx } from "@/lib/overlay"
import { Button } from "@/components/ui/button"
import { DiagramTable } from "./DiagramTable"
import { useSpecData } from "../lib/store"
import { flowScenes, stepNumber, type Flow } from "@shinaps/devview-schema"
import { NoTools, PartTools } from "@/components/PartTools"
import { Play, Workflow } from "lucide-react"
import { FlowSteps } from "../components/FlowSteps"
import { Pill, STRUCK } from "../components/parts"
import { stepParts } from "../lib/flowPlayback"
import { cn } from "../lib/utils"

const STEP_EVENT = "devview:step"
export const selectStep = (card: Element, scene: number) => card.dispatchEvent(new CustomEvent(STEP_EVENT, { detail: scene }))

/** 手順図の見出しと図 */
export function FlowBlock({ flow }: { flow: Flow }) {
  const { model } = useSpecData()
  const open = useContext(ExpandCtx)
  // 表だけを表示中も、検索で選んだ手順をここから拡大できる。同じ図が複数あれば検索の移動先だけが受ける。
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = card.current
    if (!open || !el) return
    const onStep = (e: Event) => open({ flow: flow.id, scene: (e as CustomEvent<number>).detail })
    el.addEventListener(STEP_EVENT, onStep)
    return () => el.removeEventListener(STEP_EVENT, onStep)
  }, [open, flow.id])
  const { nums } = flowScenes(flow.steps)
  // 参加者のうち実際に手順に登場する箱だけを、表から図に戻れる参照先にする。
  const name = (id: string) => <span data-diagram-ref={id}>{model.components.get(id)?.name ?? id}</span>
  return (
    <section ref={card} data-flow-block data-ref={flow.id}>
      <DiagramTable
        header={(controls) => (
          <div className="mb-3 flex flex-wrap items-center gap-2.5 text-sm">
            <Workflow strokeWidth={1.75} aria-hidden="true" className="flex-none text-code-fn" />
            <span className="min-w-0 font-semibold wrap-anywhere">{flow.title}</span>
            {controls && (
              <span data-pos className="text-xs text-muted-foreground tabular-nums">
                {flow.steps.length}手順
              </span>
            )}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {controls && open && (
                <Button variant="outline" size="sm" data-play-open className="print:hidden" onClick={() => open({ flow: flow.id, play: true })}>
                  <Play aria-hidden="true" />
                  再生
                </Button>
              )}
              {controls}
              <PartTools />
            </div>
          </div>
        )}
        preview
        label={flow.title}
        rows={flow.steps}
        columns={[
          { label: "#", cell: (_, i) => stepNumber(nums[i]) },
          { label: "送信元", cell: (s) => name(s.from) },
          { label: "送信先", cell: (s) => name(s.to) },
          {
            label: "処理",
            cell: (s) => {
              const { prefix, action } = stepParts(s)
              return (
                <>
                  <span className={cn(s.must && "font-semibold", s.change === "removed" && STRUCK)}>
                    {prefix && <span className="font-semibold">{prefix}</span>}
                    {action}
                  </span>
                  {s.change && <Pill change={s.change} className="ml-1.5" />}
                </>
              )
            },
          },
        ]}
        diagram={(i) => (
          <NoTools>
            <FlowSteps flow={flow} highlight={i === undefined ? undefined : [i]} />
          </NoTools>
        )}
      />
    </section>
  )
}
