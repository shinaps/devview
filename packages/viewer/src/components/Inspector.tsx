import type { Spec } from "@specview/schema"
import { ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpFromLine, ArrowUpRight, ChevronRight, CircleHelp, Lightbulb, MousePointerClick, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import type { Model, Ref, RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Change, Checks, chipsClass, Collapse, IconButton, KindGlyph, KindIcon, Method, MiniFields, RefChip } from "./parts"

const groupClass = "mt-6 border-t border-line pt-4"
const groupHeadClass = "mb-2.5 text-xs font-medium text-faint"
const h2Class = "text-lg font-semibold tracking-[-0.01em]"
const idLineClass = "mb-2 font-mono text-xs text-faint"
const descClass = "mt-3 text-sm text-muted-foreground"
const metaClass = "mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground"
const subClass = "mt-0.5 text-xs text-muted-foreground"

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={groupClass}>
      <h3 className={groupHeadClass}>{title}</h3>
      {children}
    </section>
  )
}

function Chips({ ids }: { ids: string[] }) {
  return (
    <div className={chipsClass}>
      {ids.map((id) => (
        <RefChip key={id} id={id} />
      ))}
    </div>
  )
}

/** その要素へ移動するボタン。行そのものは押しても移動せず、中身をその場で見せる */
function Jump({ id }: { id: string }) {
  const { model } = useSpecData()
  const { go } = useUI()
  return (
    <IconButton label={`${model.refs.get(id)?.label ?? id} へ移動`} onClick={() => go(id)}>
      <ArrowUpRight size={14} aria-hidden="true" />
    </IconButton>
  )
}

/**
 * 関連の1件。要点はその場で読めるように出し、詳しい中身(more)があれば行を押して開く。
 * 移動は右端のボタンだけで行う。
 */
function Item({ id, icon, more, children }: { id: string; icon?: ReactNode; more?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const head = (
    <>
      {more ? (
        <ChevronRight size={13} strokeWidth={2} aria-hidden="true" className={cn("mt-1 flex-none text-faint transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      ) : (
        icon
      )}
      <div className="min-w-0 flex-1 text-sm">{children}</div>
    </>
  )
  return (
    <div className="group/item -mx-2 rounded-md hover:bg-hover">
      <div className="flex items-start gap-1">
        {more ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-1.5 pl-2 text-left">
            {head}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-start gap-2 py-1.5 pl-2">{head}</div>
        )}
        <div className="pt-0.5 pr-0.5 opacity-60 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
          <Jump id={id} />
        </div>
      </div>
      {more && (
        <Collapse open={open}>
          <div className="pr-2 pb-2.5 pl-7">{more}</div>
        </Collapse>
      )}
    </div>
  )
}

function Fields({ request, response, status }: { request: Spec["endpoints"][number]["request"]; response: Spec["endpoints"][number]["response"]["fields"]; status: string }) {
  return (
    <div className="grid gap-2.5">
      {request.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-2xs text-faint">
            <ArrowDownToLine size={12} aria-hidden="true" />
          </div>
          <MiniFields fields={request} />
        </div>
      )}
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-2xs text-faint">
          <ArrowUpFromLine size={12} aria-hidden="true" />
          <code>{status}</code>
        </div>
        {response.length > 0 && <MiniFields fields={response} />}
      </div>
    </div>
  )
}

/** 見出しの上の ID 行と見出し */
function Title({ id, tone, children }: { id?: string; tone?: "warn"; children: ReactNode }) {
  return (
    <>
      {id && <div className={cn(idLineClass, tone === "warn" && "text-mod")}>{id}</div>}
      <h2 className={cn(h2Class, "mr-8")}>{children}</h2>
    </>
  )
}

type DetailProps = { model: Model; id: string; back: string[] }

function ComponentDetail({ model, id, back }: DetailProps) {
  const s = model.spec
  const c = model.components.get(id)!
  const conns = s.connections
    .map((k, i) => ({ k, key: `${k.from}>${k.to}:${i}` }))
    .filter(({ k }) => k.from === id || k.to === id)
    .map(({ k, key }) => {
      const other = k.from === id ? k.to : k.from
      const Icon = k.both ? ArrowLeftRight : k.from === id ? ArrowRight : ArrowLeft
      return { key, other, Icon, label: k.label, outgoing: k.from === id || k.both }
    })
    .sort((a, b) => Number(b.outgoing) - Number(a.outgoing))
  return (
    <>
      <div className="flex items-center gap-3 pr-8">
        <KindIcon kind={c.kind} size="lg" />
        <h2 className={h2Class}>{c.name}</h2>
      </div>
      <div className={metaClass}>
        <Change change={c.change} quiet />
        <code>{c.tech}</code>
        {c.zone && <span>{model.zones.get(c.zone)?.name ?? c.zone}</span>}
      </div>
      {c.desc && <p className={descClass}>{c.desc}</p>}
      {conns.length > 0 && (
        <Group title="接続">
          {conns.map(({ key, other, Icon, label }) => {
            const oc = model.components.get(other)
            return (
              <Item key={key} id={other} icon={<Icon size={13} aria-hidden="true" className="mt-1 flex-none text-faint" />}>
                <span className="flex items-center gap-1.5">
                  {oc && <KindGlyph kind={oc.kind} />}
                  <span className="min-w-0 truncate">{oc?.name ?? other}</span>
                  {label && <span className="ml-auto pl-2 text-xs whitespace-nowrap text-muted-foreground">{label}</span>}
                </span>
              </Item>
            )
          })}
        </Group>
      )}
      <Related model={model} ids={back} kinds={["endpoint", "table", "flow"]} focus={id} />
    </>
  )
}

function StoryDetail({ model, id }: DetailProps) {
  const st = model.stories.get(id)!
  return (
    <>
      <Title id={st.id}>{st.want}</Title>
      <p className={descClass}>
        {st.who}として。{st.why}
      </p>
      <Group title="受け入れ条件">
        <Checks items={st.acceptance} />
      </Group>
      <Related model={model} ids={st.refs} kinds={["flow", "endpoint", "component", "table"]} />
    </>
  )
}

function FlowDetail({ model, id, back }: DetailProps) {
  const f = model.flows.get(id)!
  return (
    <>
      <Title id={f.id}>{f.title}</Title>
      <Group title="登場する部品">
        <Chips ids={f.participants} />
      </Group>
      <Group title="ステップ">
        <Steps model={model} flowId={f.id} />
      </Group>
      <Related model={model} ids={back} kinds={["story"]} />
    </>
  )
}

function EndpointDetail({ model, id, back }: DetailProps) {
  const e = model.endpoints.get(id)!
  return (
    <>
      <div className={idLineClass}>{e.id}</div>
      <h2 className={cn(h2Class, "mr-8 flex flex-wrap items-center gap-2 font-mono text-base")}>
        <Method method={e.method} />
        <span className="break-all">{e.path}</span>
      </h2>
      <div className={metaClass}>
        <Change change={e.change} quiet />
        {e.auth && <span>{e.auth}</span>}
      </div>
      <p className={descClass}>{e.summary}</p>
      <div className={cn(chipsClass, "mt-3")}>
        <RefChip id={e.component} />
      </div>
      <section className={groupClass}>
        <Fields request={e.request} response={e.response.fields} status={e.response.status} />
      </section>
      <Related model={model} ids={back} kinds={["story"]} />
    </>
  )
}

function TableDetail({ model, id }: DetailProps) {
  const t = model.tables.get(id)!
  return (
    <>
      <Title>{t.name}</Title>
      <div className={metaClass}>
        <Change change={t.change} quiet />
        {"file" in t && t.file && <code>{t.file}</code>}
      </div>
      {"columns" in t && t.columns.length > 0 && (
        <section className={groupClass}>
          <MiniFields fields={t.columns} />
        </section>
      )}
      {"accessedBy" in t && t.accessedBy.length > 0 && (
        <Group title="使う部品">
          <Chips ids={t.accessedBy} />
        </Group>
      )}
    </>
  )
}

function DecisionDetail({ model, id }: DetailProps) {
  const d = model.decisions.get(id)!
  return (
    <>
      <Title id={d.id}>{d.title}</Title>
      <p className={descClass}>{d.why}</p>
      {d.alt && (
        <Group title="見送った案">
          <p className="text-sm text-muted-foreground">{d.alt}</p>
        </Group>
      )}
      <Group title="対象">
        <Chips ids={d.targets} />
      </Group>
    </>
  )
}

function QuestionDetail({ model, id }: DetailProps) {
  const q = model.questions.get(id)!
  return (
    <>
      <Title id={q.id} tone="warn">
        {q.text}
      </Title>
      <Group title="対象">
        <Chips ids={[q.target]} />
      </Group>
    </>
  )
}

const DETAIL: Record<Exclude<RefKind, "zone">, (p: DetailProps) => ReactNode> = {
  component: ComponentDetail,
  story: StoryDetail,
  flow: FlowDetail,
  endpoint: EndpointDetail,
  table: TableDetail,
  decision: DecisionDetail,
  question: QuestionDetail,
}

/** shown を渡すと、選択ではなくその要素を出す(閉じる動きの間、直前の中身を残すため) */
export function Inspector({ shown }: { shown?: string | null }) {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  const target = shown !== undefined ? shown : selected
  const ref: Ref | undefined = target ? model.refs.get(target) : undefined

  if (!ref || ref.kind === "zone")
    return (
      <div className="grid h-full min-h-50 place-content-center justify-items-center gap-2 p-6 text-center text-sm text-faint">
        <MousePointerClick size={20} strokeWidth={1.5} aria-hidden="true" />
        <p className="max-w-[22em]">要素を選ぶと、ここに詳細と関連が出ます。</p>
      </div>
    )

  const id = ref.id
  const back = [...(model.backlinks.get(id) ?? [])]
  const qs = model.questionsFor(id)
  const decisions = back.filter((b) => model.refs.get(b)?.kind === "decision")
  const Detail = DETAIL[ref.kind]

  return (
    <div className="relative animate-page-in px-6 pt-6 pb-12 motion-reduce:animate-none" key={id}>
      <div className="absolute top-3 right-3">
        <IconButton label="閉じる" shortcut="Esc" onClick={() => select(null)}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
      <Detail model={model} id={id} back={back} />
      {decisions.length > 0 && ref.kind !== "decision" && (
        <Group title="判断">
          {decisions.map((d) => {
            const dd = model.decisions.get(d)!
            return (
              <Item key={d} id={d} icon={<Lightbulb size={14} aria-hidden="true" className="mt-0.5 flex-none text-faint" />}>
                <div>{dd.title}</div>
                {dd.why && <p className={subClass}>{dd.why}</p>}
              </Item>
            )
          })}
        </Group>
      )}
      {qs.length > 0 && <Questions qs={qs} />}
    </div>
  )
}

function Questions({ qs }: { qs: Spec["questions"] }) {
  return (
    <Group title="未決事項">
      {qs.map((q) => (
        <Item key={q.id} id={q.id} icon={<CircleHelp size={14} aria-hidden="true" className="mt-0.5 flex-none text-mod" />}>
          {q.text}
        </Item>
      ))}
    </Group>
  )
}

const RELATED_LABEL: Partial<Record<RefKind, string>> = { endpoint: "API", table: "データ", flow: "フロー", story: "ストーリー", component: "部品" }

/** フローのステップ。focus を渡すと、その部品が関わるステップだけを出す */
function Steps({ model, flowId, focus }: { model: Model; flowId: string; focus?: string }) {
  const f = model.flows.get(flowId)!
  const name = (p: string) => {
    const c = model.components.get(p)
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {c && <KindGlyph kind={c.kind} size={12} />}
        {c?.name ?? p}
      </span>
    )
  }
  const steps = f.steps.map((st, i) => ({ st, n: i + 1 })).filter(({ st }) => !focus || st.from === focus || st.to === focus)
  return (
    <ol className="grid gap-1">
      {steps.map(({ st, n }) => (
        <li key={n} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline text-xs">
          <span className="font-mono text-2xs text-faint">{n}</span>
          <span className="min-w-0">
            <span className="text-ink">{st.label}</span>
            <span className="ml-2 inline-flex flex-wrap items-center gap-1 text-muted-foreground">
              {focus ? (
                st.from === st.to ? null : st.from === focus ? (
                  <>
                    <ArrowRight size={11} aria-hidden="true" />
                    {name(st.to)}
                  </>
                ) : (
                  <>
                    <ArrowLeft size={11} aria-hidden="true" />
                    {name(st.from)}
                  </>
                )
              ) : (
                <>
                  {name(st.from)}
                  <ArrowRight size={11} aria-hidden="true" />
                  {name(st.to)}
                </>
              )}
            </span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/** 関連する要素を種類ごとに、要点が読める行で並べる。focus は今見ている部品(フローのステップを絞る) */
function Related({ model, ids, kinds, focus }: { model: Model; ids: string[]; kinds: RefKind[]; focus?: string }) {
  return (
    <>
      {kinds.map((k) => {
        const xs = ids.filter((i) => model.refs.get(i)?.kind === k)
        return xs.length ? (
          <Group key={k} title={RELATED_LABEL[k]!}>
            {xs.map((x) => (
              <RelatedItem key={x} model={model} id={x} focus={focus} />
            ))}
          </Group>
        ) : null
      })}
    </>
  )
}

function RelatedItem({ model, id, focus }: { model: Model; id: string; focus?: string }) {
  const ref = model.refs.get(id)!
  switch (ref.kind) {
    case "endpoint": {
      const e = model.endpoints.get(id)!
      return (
        <Item id={id} more={<Fields request={e.request} response={e.response.fields} status={e.response.status} />}>
          <span className="flex items-center gap-2">
            <Method method={e.method} />
            <code className="min-w-0 truncate">{e.path}</code>
          </span>
          {e.summary && <p className={subClass}>{e.summary}</p>}
        </Item>
      )
    }
    case "table": {
      const t = model.tables.get(id)!
      const cols = "columns" in t ? t.columns : []
      return (
        <Item id={id} more={cols.length > 0 ? <MiniFields fields={cols} /> : undefined}>
          <div>{t.name}</div>
          {cols.length > 0 && <p className={cn(subClass, "font-mono")}>{cols.map((c) => c.name).join(" · ")}</p>}
        </Item>
      )
    }
    case "flow": {
      const f = model.flows.get(id)!
      return (
        <Item id={id} more={<Steps model={model} flowId={id} focus={focus} />}>
          <span className="mr-1.5 font-mono text-2xs text-faint">{f.id}</span>
          {f.title}
        </Item>
      )
    }
    case "story": {
      const st = model.stories.get(id)!
      return (
        <Item id={id} more={st.acceptance.length > 0 ? <Checks items={st.acceptance} className="*:text-xs" /> : undefined}>
          <span className="mr-1.5 font-mono text-2xs text-faint">{st.id}</span>
          {st.want}
        </Item>
      )
    }
    case "component": {
      const c = model.components.get(id)!
      return (
        <Item id={id} icon={<KindGlyph kind={c.kind} className="mt-0.75" />}>
          <div>{c.name}</div>
          {c.desc && <p className={subClass}>{c.desc}</p>}
        </Item>
      )
    }
    default:
      return (
        <Item id={id}>
          <div>{ref.title ?? ref.label}</div>
        </Item>
      )
  }
}
