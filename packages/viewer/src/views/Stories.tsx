import type { Endpoint, Flow, Story } from "@specview/schema"
import { ChevronDown, TriangleAlert, Workflow } from "lucide-react"
import { useState } from "react"
import { cn } from "@/lib/utils"
import { Card, Checks, chipsClass, Collapse, LeavesView, Method, Page, RefChip, ImpactOf, ReviewOf, RowId, ScrollX } from "../components/parts"
import { Sequence } from "../components/Sequence"
import { useSpecData, useUI } from "../lib/store"

/** ストーリーごとに、受け入れ条件と、それを実現するフロー(シーケンス図)・API・部品を並べて見せる */
export function Stories() {
  const { model } = useSpecData()
  const s = model.spec
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const linked = new Set(s.stories.flatMap((st) => st.refs))
  const orphans = [...s.flows.map((f) => f.id), ...s.endpoints.map((e) => e.id)].filter((id) => !linked.has(id))
  return (
    <Page title="ストーリー">
      {s.stories.map((st) => (
        <StoryCard key={st.id} story={st} open={!closed.has(st.id)} onToggle={() => toggle(st.id)} />
      ))}
      {orphans.length > 0 && (
        <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 text-mod">
            <TriangleAlert size={14} aria-hidden="true" />
            どのストーリーにも紐づかない
          </span>
          <div className={chipsClass}>
            {orphans.map((id) => (
              <RefChip key={id} id={id} />
            ))}
          </div>
        </div>
      )}
    </Page>
  )
}

function StoryCard({ story: st, open, onToggle }: { story: Story; open: boolean; onToggle: () => void }) {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const flows = st.refs.flatMap((r) => model.flows.get(r) ?? [])
  const endpoints = st.refs.flatMap((r) => model.endpoints.get(r) ?? [])
  // 部品は直接の参照と API の持ち主。フローの参加者は図に出ているので重ねない
  const inFlows = new Set(flows.flatMap((f) => f.participants))
  const components = [...new Set([...st.refs.filter((r) => model.components.has(r)), ...endpoints.map((e) => e.component)])].filter((c) => !inFlows.has(c) || st.refs.includes(c))
  const others = st.refs.filter((r) => !model.flows.has(r) && !model.endpoints.has(r) && !model.components.has(r))
  const chips = [...components, ...others]
  const current = selected === st.id
  const bodyId = `story-${st.id}`
  return (
    <Card data-ref={st.id} current={current} className="mb-6">
      <div className="flex items-start gap-1 pr-2 hover:bg-hover">
        <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-3 px-4.5 py-3.5 text-left focus-visible:-outline-offset-2" aria-current={current || undefined} onClick={() => select(st.id)}>
          <RowId className="w-11 flex-none">{st.id}</RowId>
          <span className="min-w-0">
            <span className="block text-base font-semibold">{st.want}</span>
            {st.why && <span className="mt-1 block text-sm text-muted-foreground">{st.why}</span>}
          </span>
          <span className="ml-auto flex items-center gap-2 self-center">
            <ImpactOf id={st.id} />
            <ReviewOf id={st.id} label />
          </span>
        </button>
        <button
          type="button"
          className="mt-2.5 grid size-8 flex-none cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-active hover:text-ink"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={open ? "閉じる" : "開く"}
          onClick={onToggle}
        >
          <ChevronDown size={16} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
        </button>
      </div>
      <Collapse open={open} id={bodyId}>
        {/* 区切り線は畳む中身の側に置き、閉じる動きと一緒に消えるようにする */}
        <div className="border-t border-line">
          {(st.acceptance.length > 0 || endpoints.length > 0 || chips.length > 0) && (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5 px-4.5 py-4 max-lg:grid-cols-1">
              <Checks items={st.acceptance} className="content-start gap-1.5 pl-14 max-md:pl-0" />
              {(endpoints.length > 0 || chips.length > 0) && (
                <div className="grid content-start gap-3 max-lg:pl-14 max-md:pl-0">
                  {endpoints.length > 0 && <Endpoints items={endpoints} />}
                  {chips.length > 0 && (
                    <div className={chipsClass}>
                      {chips.map((r) => (
                        <RefChip key={r} id={r} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {flows.map((f) => (
            <FlowBlock key={f.id} flow={f} story={st.id} />
          ))}
        </div>
      </Collapse>
    </Card>
  )
}

function Endpoints({ items }: { items: Endpoint[] }) {
  const { go } = useUI()
  return (
    <ul className="-mx-2 grid gap-px">
      {items.map((e) => (
        <li key={e.id}>
          <button type="button" className="group/leave flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.25 text-left text-sm hover:bg-hover" onClick={() => go(e.id)} title={e.summary || undefined}>
            <Method method={e.method} />
            <code className="min-w-0 flex-none truncate max-md:flex-1" title={e.path}>
              {e.path}
            </code>
            {e.summary && <span className="min-w-0 flex-1 truncate text-muted-foreground max-md:hidden">{e.summary}</span>}
            <LeavesView id={e.id} className="ml-auto" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function FlowBlock({ flow, story }: { flow: Flow; story: string }) {
  const { go } = useUI()
  return (
    <section className="border-t border-line">
      <button type="button" className="group/leave flex w-full cursor-pointer items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-left text-sm hover:text-ink" onClick={() => go(flow.id)}>
        <Workflow size={14} strokeWidth={1.75} aria-hidden="true" className="text-faint" />
        <RowId>{flow.id}</RowId>
        <span className="min-w-0 truncate font-medium">{flow.title}</span>
        <LeavesView id={flow.id} />
      </button>
      <ScrollX className="px-1 pb-2">
        <Sequence flow={flow} emphasis={story} />
      </ScrollX>
    </section>
  )
}
