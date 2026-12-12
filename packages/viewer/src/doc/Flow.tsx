import { type Flow } from "@shinaps/devview-schema"
import { NoTools, PartTools } from "@/components/PartTools"
import { Workflow } from "lucide-react"
import { ImpactOf, ReviewOf, RowId } from "../components/parts"
import { FlowSteps } from "../components/FlowSteps"

/** 手順図の見出しと図 */
export function FlowBlock({ flow }: { flow: Flow }) {
  return (
    <section data-ref={flow.id} className="@container/flow">
      <div className="flex flex-wrap items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-sm">
        <Workflow strokeWidth={1.75} aria-hidden="true" className="flex-none text-faint" />
        <RowId className="flex-none whitespace-nowrap">{flow.id}</RowId>
        <span className="min-w-0 flex-1 font-medium wrap-anywhere @max-[18rem]/flow:order-last @max-[18rem]/flow:basis-full">{flow.title}</span>
        {/* 長い題が折り返しても、右の札と図の操作のボタンは見出しの1行目にそろえる */}
        <span className="ml-auto flex items-center gap-2 self-start">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
          {/* 図の操作のボタンは見出しの行の右端に置く。中の構成図には置かない(NoTools) */}
          <PartTools />
        </span>
      </div>
      {/* 見落とすと困る手順(must)は、図の線のラベルに印と要点の文で出る(図の下に注意の箱を並べると、吹き出しの文の繰り返しになる) */}
      <NoTools>
        <FlowSteps flow={flow} />
      </NoTools>
    </section>
  )
}
