import type { Spec } from "@specview/schema"
import { ArrowLeft, ArrowLeftRight, ArrowRight, CircleHelp, Lightbulb, MousePointerClick, Send, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { postComment } from "../lib/load"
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

export function Inspector() {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  const ref: Ref | undefined = selected ? model.refs.get(selected) : undefined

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
      <Comments target={id} />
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

const COMMENT_KIND = { question: "質問", ok: "OK", change: "修正依頼" } as const

function Comments({ target }: { target: string }) {
  const { comments, source, currentId, reload } = useSpecData()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const mine = comments.filter((c) => c.target === target)
  // コメントは serve で開いているときだけ書ける。書けず、既存もなければ節ごと出さない
  if (source !== "api" && mine.length === 0) return null
  return (
    <section className={groupClass}>
      <h3 className={groupHeadClass}>
        コメント {mine.length > 0 && <span className="text-muted-foreground">{mine.length}</span>}
      </h3>
      {mine.map((c) => (
        <div key={c.id} className={cn("mb-2 rounded-lg border border-line bg-panel px-3 py-2", c.status === "resolved" && "opacity-60")}>
          <div className="flex justify-between text-2xs text-muted-foreground">
            <span>{COMMENT_KIND[c.kind as keyof typeof COMMENT_KIND] ?? c.kind}</span>
            {c.status === "resolved" && <span>反映済み</span>}
          </div>
          <p className="mt-0.5 text-sm">{c.body}</p>
        </div>
      ))}
      {source === "api" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!text.trim()) return
            setBusy(true)
            setErr("")
            try {
              await postComment(currentId, { target, body: text.trim(), kind: "change" })
              setText("")
              await reload()
            } catch (x) {
              setErr(`送れませんでした(${(x as Error).message})`)
            } finally {
              setBusy(false)
            }
          }}
        >
          <Textarea
            id={`comment-${target}`}
            aria-label="コメント"
            placeholder="気になる点を書くと、Claude Code が読んで直します"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
            }}
            rows={3}
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            {err && <span className="text-xs text-mod">{err}</span>}
            <Button type="submit" size="sm" className="px-3" disabled={busy || !text.trim()}>
              <Send size={13} aria-hidden="true" /> 送信
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
