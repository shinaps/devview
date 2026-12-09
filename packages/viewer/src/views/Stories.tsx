import { unlinkedEndpoints, type Endpoint, type Flow, type Story } from "@specview/schema"
import { ChevronDown, TriangleAlert, Workflow } from "lucide-react"
import { useState } from "react"
import { cn } from "@/lib/utils"
import { Card, Checks, chipsClass, Collapse, LeavesView, Method, Page, RefChip, ImpactOf, ReviewOf, RowId, ScrollX } from "../components/parts"
import { Sequence } from "../components/Sequence"
import { useSpecData, useUI } from "../lib/store"

/**
 * ストーリーごとに、受け入れ条件と、それを実現するフロー(シーケンス図)・API・部品を並べて見せる。
 * フローは独立したビューにせず、関わるストーリーの中に出す(どのストーリーにも属さないフローは下にまとめる)
 */
export function Stories() {
  const { model } = useSpecData()
  const { selected } = useUI()
  const s = model.spec
  const owned = s.stories.map((st) => [st, model.flowsOf(st.id)] as const)
  // 同じフローが複数のストーリーに出るときは、最初の出現だけを選んだときのスクロール先(data-ref)にする
  const home = new Map<string, string>()
  for (const [st, fs] of owned) for (const f of fs) if (!home.has(f.id)) home.set(f.id, st.id)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  // 畳んだストーリーの中のフローを選んだとき(#F-1 のリンクや検索から来たとき)は、そのストーリーを開く。
  // 表示ではなく開閉の状態を変えるので、開閉のボタンと見た目が食い違わず、選択を外しても開いたままになる
  const [seen, setSeen] = useState(selected)
  if (seen !== selected) {
    setSeen(selected)
    const st = selected && home.get(selected)
    if (st && closed.has(st)) setClosed(new Set([...closed].filter((x) => x !== st)))
  }
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const looseFlows = s.flows.filter((f) => !home.has(f.id))
  const orphans = unlinkedEndpoints(s).map((e) => e.id)
  return (
    <Page title="ストーリー">
      {owned.map(([st, flows]) => (
        <StoryCard key={st.id} story={st} flows={flows} home={home} open={!closed.has(st.id)} onToggle={() => toggle(st.id)} />
      ))}
      {looseFlows.length > 0 && (
        <section className={s.stories.length ? "mt-10" : undefined}>
          {s.stories.length > 0 && <h2 className="mb-3 text-sm font-semibold text-muted-foreground">どのストーリーにも属さないフロー</h2>}
          {looseFlows.map((f) => (
            <Card key={f.id} className="mb-6">
              <FlowBlock flow={f} first anchor />
            </Card>
          ))}
        </section>
      )}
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

function StoryCard({ story: st, flows, home, open, onToggle }: { story: Story; flows: Flow[]; home: Map<string, string>; open: boolean; onToggle: () => void }) {
  const { model } = useSpecData()
  const { select, selected } = useUI()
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
            <FlowBlock key={f.id} flow={f} story={st.id} anchor={home.get(f.id) === st.id} />
          ))}
        </div>
      </Collapse>
    </Card>
  )
}

function Endpoints({ items }: { items: Endpoint[] }) {
  const { go } = useUI()
  return (
    // 列(メソッド・パス・説明・移る印)は一覧で1度だけ決め、行はそれに乗る(行ごとに決めると、パスの長さで説明の始まりがずれる)
    <ul data-cols className="-mx-2 grid grid-cols-[max-content_fit-content(20rem)_minmax(0,1fr)_max-content] gap-y-px max-md:grid-cols-[max-content_minmax(0,1fr)_max-content]">
      {items.map((e) => (
        <li key={e.id} className="col-span-full grid grid-cols-subgrid">
          <button type="button" data-row className="group/leave col-span-full grid cursor-pointer grid-cols-subgrid items-center gap-x-2.5 rounded-md px-2 py-1.25 text-left text-sm hover:bg-hover" onClick={() => go(e.id)} title={e.summary || undefined}>
            <Method method={e.method} />
            <code className="min-w-0 truncate" title={e.path}>
              {e.path}
            </code>
            <span className="min-w-0 truncate text-muted-foreground max-md:hidden">{e.summary}</span>
            <LeavesView id={e.id} />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** フローの見出しとシーケンス図。同じフローが複数のストーリーに出るときも、選択と影響・実装の印はどこでも同じに出す */
function FlowBlock({ flow, story, first, anchor }: { flow: Flow; story?: string; first?: boolean; anchor: boolean }) {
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
        <span className={cn("min-w-0 truncate font-medium", current && "text-primary")}>{flow.title}</span>
        <span className="ml-auto flex items-center gap-2">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
        </span>
      </button>
      <ScrollX className="px-1 pb-2">
        <Sequence flow={flow} emphasis={story} />
      </ScrollX>
    </section>
  )
}
