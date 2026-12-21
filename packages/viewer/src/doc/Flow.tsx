import { useContext } from "react"
import { ExpandCtx } from "@/lib/overlay"
import { Button } from "@/components/ui/button"
import { DiagramTable } from "./DiagramTable"
import { useSpecData } from "../lib/store"
import { flowScenes, stepNumber, type Flow } from "@shinaps/devview-schema"
import { NoTools, PartTools } from "@/components/PartTools"
import { Play, Workflow } from "lucide-react"
import { ImpactOf, ReviewOf } from "../components/parts"
import { FlowSteps } from "../components/FlowSteps"

/** 手順図の見出しと図 */
export function FlowBlock({ flow }: { flow: Flow }) {
  const { model } = useSpecData()
  const open = useContext(ExpandCtx)
  const { nums, par } = flowScenes(flow.steps)
  const name = (id: string) => model.components.get(id)?.name ?? id
  return (
    <section data-ref={flow.id}>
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
            <ImpactOf id={flow.id} />
            <ReviewOf id={flow.id} label />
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
          { label: "処理", cell: (s, i) => [par[i] ? "並列" : s.when, s.timer, s.label, s.end ? "終了" : ""].filter(Boolean).join(" ・ ") },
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
