import type { Endpoint, Flow } from "@shinaps/devview-schema"
import { Workflow } from "lucide-react"
import { cn } from "@/lib/utils"
import { Change, Method, ImpactOf, ReviewOf, RowId } from "../components/parts"
import { FlowSteps } from "../components/FlowSteps"
import { useUI } from "../lib/store"

export function Endpoints({ items }: { items: Endpoint[] }) {
  const { go, selected } = useUI()
  return (
    // 列(メソッド・パス・説明・新規/変更と印)は一覧で1度だけ決め、行はそれに乗る(行ごとに決めると、パスの長さで説明の始まりがずれる)
    <ul data-cols className="-mx-2 grid grid-cols-[max-content_fit-content(20rem)_minmax(0,1fr)_max-content] gap-y-px max-md:grid-cols-[max-content_minmax(0,1fr)_max-content]">
      {items.map((e) => (
        <li key={e.id} className="col-span-full grid grid-cols-subgrid">
          <button type="button" data-row data-ref={e.id} className={cn("group/leave col-span-full grid cursor-pointer grid-cols-subgrid items-center gap-x-2.5 rounded-md px-2 py-1.25 text-left text-sm hover:bg-hover", selected === e.id && "bg-primary-soft hover:bg-primary-soft")} onClick={() => go(e.id)} title={e.summary || undefined}>
            <Method method={e.method} />
            <code className="min-w-0 wrap-anywhere">{e.path}</code>
            <span className="min-w-0 text-muted-foreground max-md:hidden">{e.summary}</span>
            <span className="flex items-center justify-end gap-1.5">
              <Change quiet change={e.change} />
              <ImpactOf id={e.id} />
              <ReviewOf id={e.id} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** フローの見出しと手順図。同じフローが複数のストーリーに出るときも、選択と影響・実装の印はどこでも同じに出す */
export function FlowBlock({ flow, story, first, anchor }: { flow: Flow; story?: string; first?: boolean; anchor: boolean }) {
  const { select, selected } = useUI()
  const current = selected === flow.id
  return (
    <section {...(anchor ? { "data-ref": flow.id } : { "data-copy": flow.id })} className={cn(!first && "border-t border-line", current && "bg-[color-mix(in_srgb,var(--color-primary)_5%,transparent)]")}>
      <button
        type="button"
        aria-current={current || undefined}
        className="flex w-full cursor-pointer items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-left text-sm hover:text-ink focus-visible:-outline-offset-2"
        onClick={() => select(flow.id)}
      >
        <Workflow size={14} strokeWidth={1.75} aria-hidden="true" className="text-faint" />
        <RowId>{flow.id}</RowId>
        <span className={cn("min-w-0 font-medium", current && "text-primary")}>{flow.title}</span>
        <span className="ml-auto flex items-center gap-2">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
        </span>
      </button>
      <FlowSteps flow={flow} story={story} />
    </section>
  )
}
