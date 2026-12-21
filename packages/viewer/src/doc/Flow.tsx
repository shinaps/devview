import { DiagramTable } from "./DiagramTable"
import { useSpecData } from "../lib/store"
import { flowScenes, stepNumber, type Flow } from "@shinaps/devview-schema"
import { NoTools, PartTools } from "@/components/PartTools"
import { Workflow } from "lucide-react"
import { ImpactOf, ReviewOf } from "../components/parts"
import { FlowSteps } from "../components/FlowSteps"

/** 手順図の見出しと図 */
export function FlowBlock({ flow }: { flow: Flow }) {
  const { model } = useSpecData()
  const { nums } = flowScenes(flow.steps)
  const name = (id: string) => model.components.get(id)?.name ?? id
  return (
    <section data-ref={flow.id} className="@container/flow">
      <div className="flex flex-wrap items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-sm">
        <Workflow strokeWidth={1.75} aria-hidden="true" className="flex-none text-faint" />
        <span className="min-w-0 flex-1 font-medium wrap-anywhere @max-[18rem]/flow:order-last @max-[18rem]/flow:basis-full">{flow.title}</span>
        {/* 長い題が折り返しても、右の札と図の操作のボタンは見出しの1行目にそろえる */}
        <span className="ml-auto flex items-center gap-2 self-start">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
          {/* 図の操作のボタンは見出しの行の右端に置く。中の構成図には置かない(NoTools) */}
          <PartTools />
        </span>
      </div>

      <DiagramTable
        label={flow.title}
        rows={flow.steps}
        columns={[
          { label: "#", cell: (_, i) => stepNumber(nums[i]) },
          { label: "送信元", cell: (s) => name(s.from) },
          { label: "送信先", cell: (s) => name(s.to) },
          { label: "処理", cell: (s) => [s.when, s.timer, s.label, s.end ? "終了" : ""].filter(Boolean).join(" ・ ") },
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
