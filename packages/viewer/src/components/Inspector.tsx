import type { Spec } from "@specview/schema"
import { ArrowLeft, ArrowLeftRight, ArrowRight, CircleHelp, Lightbulb, MousePointerClick, X } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import type { Model, Ref, RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Change, Checks, chipsClass, IconButton, KindGlyph, KindIcon, Method, RefChip } from "./parts"

const groupClass = "mt-6 border-t border-line pt-4"
const groupHeadClass = "mb-2.5 text-xs font-medium text-faint"
const h2Class = "text-lg font-semibold tracking-[-0.01em]"
const idLineClass = "mb-2 font-mono text-xs text-faint"
const descClass = "mt-3 text-sm text-muted-foreground"
const metaClass = "mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground"
const connClass = "-mx-1.5 box-border flex min-h-8 w-[calc(100%+12px)] cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-hover"
const connLabelClass = "ml-auto pl-2 text-xs whitespace-nowrap text-muted-foreground"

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
  const { select } = useUI()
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
              <button key={key} type="button" className={connClass} onClick={() => select(other)}>
                <Icon size={13} aria-hidden="true" className="flex-none text-faint" />
                {oc && <KindGlyph kind={oc.kind} />}
                <span className="min-w-0 truncate">{oc?.name ?? other}</span>
                <span className={connLabelClass}>{label}</span>
              </button>
            )
          })}
        </Group>
      )}
      <Related model={model} ids={back} kinds={["endpoint", "table", "flow"]} />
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
      <Group title="実現するもの">
        <Chips ids={st.refs} />
      </Group>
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
          {decisions.map((d) => (
            <button key={d} type="button" className={connClass} onClick={() => select(d)}>
              <Lightbulb size={14} aria-hidden="true" className="flex-none text-faint" />
              <span className="min-w-0 truncate">{model.refs.get(d)?.title}</span>
            </button>
          ))}
        </Group>
      )}
      {qs.length > 0 && <Questions qs={qs} />}
    </div>
  )
}

function Questions({ qs }: { qs: Spec["questions"] }) {
  const { select } = useUI()
  return (
    <Group title="未決事項">
      {qs.map((q) => (
        <button key={q.id} type="button" className={cn(connClass, "items-start")} onClick={() => select(q.id)}>
          <CircleHelp size={14} aria-hidden="true" className="mt-0.75 flex-none text-mod" />
          <span>{q.text}</span>
        </button>
      ))}
    </Group>
  )
}

const RELATED_LABEL: Partial<Record<RefKind, string>> = { endpoint: "API", table: "データ", flow: "フロー", story: "ストーリー" }

function Related({ model, ids, kinds }: { model: Model; ids: string[]; kinds: RefKind[] }) {
  return (
    <>
      {kinds.map((k) => {
        const xs = ids.filter((i) => model.refs.get(i)?.kind === k)
        return xs.length ? (
          <Group key={k} title={RELATED_LABEL[k]!}>
            <Chips ids={xs} />
          </Group>
        ) : null
      })}
    </>
  )
}
