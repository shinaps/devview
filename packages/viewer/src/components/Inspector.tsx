import type { CodeRef, Spec } from "@shinaps/devview-schema"
import { ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpFromLine, Check, ChevronDown, ChevronRight, SquareArrowOutUpRight, CircleHelp, Lightbulb, MousePointerClick, X, Zap } from "lucide-react"
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn, isTyping } from "@/lib/utils"
import { absPath, EDITORS, useEditor, type EditorId } from "../lib/editor"
import { addedLines, highlightLines } from "../lib/highlight"
import { CODE_PREFIX, codeText, KIND, type Model, type Ref, type RefKind } from "../lib/model"
import { copyTarget } from "../lib/copy"
import { useSpecData, useUI } from "../lib/store"
import { Change, Checks, chipsClass, CodeBlock, CodeLine, CodeLocations, CompName, CopyButton, Collapse, IconButton, KindGlyph, KindIcon, Method, MiniFields, RefChip, ReviewMark, ImpactFacts } from "./parts"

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

/**
 * 関連の1件。要点はその場で読めるように出し、行を押すとその要素へ移ってフォーカスする。
 * 詳しい中身(more)があれば、左の矢印でその場に開ける。
 */
function Item({ id, icon, more, children }: { id: string; icon?: ReactNode; more?: ReactNode; children: ReactNode }) {
  const { go } = useUI()
  const [open, setOpen] = useState(false)
  return (
    <div className="-mx-2 rounded-md hover:bg-hover">
      <div className="flex items-start">
        {more ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "畳む" : "中身を開く"}
            onClick={() => setOpen((o) => !o)}
            className="mt-1 ml-1 grid size-6 flex-none cursor-pointer place-items-center rounded-sm text-faint hover:bg-active hover:text-ink"
          >
            <ChevronRight size={13} strokeWidth={2} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          </button>
        ) : (
          icon && <span className="mt-1 ml-1 grid size-6 flex-none place-items-center">{icon}</span>
        )}
        <button type="button" onClick={() => go(id)} className={cn("group/leave flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-1.5 pr-2 text-left text-sm", more || icon ? "pl-1" : "pl-2")}>
          <span className="min-w-0 flex-1">{children}</span>
        </button>
      </div>
      {more && (
        <Collapse open={open}>
          <div className="pr-2 pb-2.5 pl-8">{more}</div>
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
      <h2 className={cn(h2Class, "mr-(--head)")}>{children}</h2>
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
      <div className="flex items-center gap-3 pr-(--head)">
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
              <Item key={key} id={other} icon={<Icon size={13} aria-hidden="true" className="text-faint" />}>
                <span className="flex items-center gap-1.5">
                  {oc && <KindGlyph kind={oc.kind} />}
                  <span className="min-w-0">{oc?.name ?? other}</span>
                  {label && <span className="ml-auto pl-2 text-xs whitespace-nowrap text-muted-foreground">{label}</span>}
                </span>
              </Item>
            )
          })}
        </Group>
      )}
      <Related model={model} ids={back} kinds={["endpoint", "table", "bucket", "flow"]} focus={id} />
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
      <Related model={model} ids={st.refs} kinds={["flow", "endpoint", "component", "table", "bucket"]} />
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
      <h2 className={cn(h2Class, "mr-(--head) flex flex-wrap items-center gap-2 font-mono text-base")}>
        <Method method={e.method} />
        <span className="wrap-anywhere">{e.path}</span>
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
      {e.errors.length > 0 && (
        <Group title="エラー">
          <ul className="grid gap-1.5 text-sm">
            {e.errors.map((x) => (
              <li key={`${x.status}${x.code}`} className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-2.5">
                <code className="text-err">{x.status}</code>
                <span>
                  <code className="text-xs">{x.code}</code>
                  {x.desc && <span className="block text-xs text-muted-foreground">{x.desc}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {e.cache && (
        <Group title="キャッシュ">
          <p className="text-sm">{e.cache}</p>
        </Group>
      )}
      {/* 処理がたどる部品の順。構成図ではこの API を選ぶと同じ部品が浮かぶ */}
      {e.calls.length > 0 && (
        <Group title="たどる部品">
          <ol className="grid gap-1 text-sm">
            {e.calls.map((k, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-1.5">
                <CompName model={model} id={k.from ?? e.component} />
                <ArrowRight size={12} className="text-faint" aria-label="へ" />
                <CompName model={model} id={k.to} />
                <span className="text-muted-foreground">{k.label}</span>
              </li>
            ))}
          </ol>
        </Group>
      )}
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

function ImpactDetail({ model, id }: DetailProps) {
  const x = model.impacts.get(id)!
  return (
    <>
      <Title id={x.id} tone="warn">
        {x.when}
      </Title>
      <Group title="起きること">
        <p className="text-sm">{x.then}</p>
        <ImpactFacts impact={x} className="mt-2" />
      </Group>
      {x.why && (
        <Group title="理由">
          <p className="text-sm text-muted-foreground">{x.why}</p>
        </Group>
      )}
      <Group title="対象">
        <Chips ids={x.targets} />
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
  bucket: TableDetail,
  decision: DecisionDetail,
  impact: ImpactDetail,
  question: QuestionDetail,
}

/** shown を渡すと、選択ではなくその要素を出す(閉じる動きの間、直前の中身を残すため) */
export function Inspector({ shown }: { shown?: string | null }) {
  const { model } = useSpecData()
  const { selected, select, go } = useUI()
  const target = shown !== undefined ? shown : selected
  // 選んできた順の履歴。関連の行をたどったあと、直前に見ていた要素へ戻れるようにする
  const [history, setHistory] = useState<string[]>([])
  // 選択が変わったら、描画の中で履歴に積む(戻る操作で変わったときは積まない)
  const [seen, setSeen] = useState(selected)
  const [goingBack, setGoingBack] = useState(false)
  if (seen !== selected) {
    setSeen(selected)
    if (selected === null) setHistory([])
    else if (seen && !goingBack) setHistory((h) => [...h, seen].slice(-30))
    setGoingBack(false)
  }
  const previous = history.at(-1)
  const goBack = () => {
    if (!previous) return
    setGoingBack(true)
    setHistory((h) => h.slice(0, -1))
    // コードの場所は文書の中に場所を持たないので、選び直すだけにする
    if (previous.startsWith(CODE_PREFIX)) select(previous)
    else go(previous)
  }
  const onBackKey = useEffectEvent(goBack)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowLeft" && !isTyping(e)) {
        e.preventDefault()
        onBackKey()
      }
    }
    addEventListener("keydown", on)
    return () => removeEventListener("keydown", on)
  }, [])
  const ref: Ref | undefined = target ? model.refs.get(target) : undefined
  const code = target ? model.code.get(target) : undefined
  const label = (k: string) => model.refs.get(k)?.label ?? k.replace(CODE_PREFIX, "")
  // 貼ってすぐ会話を始められる書き出し。右クリックのメニューと同じ文を、ここからも1回でコピーできるようにする
  const chat = target ? copyTarget(model, target)?.items.find((i) => i.chat) : undefined
  // 右上のボタンの数だけ、見出しの右に余白を空ける
  const frame = (key: string, body: ReactNode) => (
    <div
      className="relative animate-page-in px-6 pt-6 pb-12 motion-reduce:animate-none"
      key={key}
      // 右クリックのコピー(CopyMenu)で、インスペクタのどこからでも表示中の要素を指せるようにする
      data-copy={key}
      style={{ "--head": `${(1 + Number(!!chat) + Number(!!previous)) * 2}rem` } as CSSProperties}
    >
      <div className="absolute top-3 right-3 flex gap-0.5">
        {chat && <CopyButton text={chat.text} label={chat.label} />}
        {previous && (
          <IconButton label={`${label(previous)} に戻る`} shortcut="⌥←" onClick={goBack}>
            <ArrowLeft size={14} aria-hidden="true" />
          </IconButton>
        )}
        <IconButton label="閉じる" shortcut="Esc" onClick={() => select(null)}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
      {body}
    </div>
  )

  if (code && target) return frame(target, <CodeDetail code={code} source={model.sources[code.path]} root={model.root} />)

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
  const impacts = ref.kind === "impact" ? [] : model.impactsFor(id)
  const Detail = DETAIL[ref.kind]
  const review = model.review.get(id)
  const replacedBy = model.raw.get(id)?.replacedBy

  return frame(
    id,
    <>
      <Detail model={model} id={id} back={back} />
      {/* 影響は、要素の詳細のすぐ下に出す(関連の一覧に埋もれさせない) */}
      {impacts.length > 0 && (
        <Group title="影響">
          {impacts.map((x) => (
            <Item key={x.id} id={x.id} icon={<Zap size={14} aria-hidden="true" className="text-mod" />}>
              <div className="font-medium">{x.when}</div>
              <p className={subClass}>→ {x.then}</p>
              <ImpactFacts impact={x} className="mt-1" />
            </Item>
          ))}
        </Group>
      )}
      {replacedBy && (
        <Group title="置き換え先">
          <Item id={replacedBy} icon={<ArrowRight size={13} aria-hidden="true" className="text-faint" />}>
            {model.refs.get(replacedBy)?.label ?? replacedBy}
          </Item>
        </Group>
      )}
      {review && (
        <Group title="実装">
          <ReviewMark status={review.status} label />
          {review.note && <p className="mt-1 text-sm">{review.note}</p>}
          <CodeLocations code={review.code} />
        </Group>
      )}
      {decisions.length > 0 && ref.kind !== "decision" && (
        <Group title="判断">
          {decisions.map((d) => {
            const dd = model.decisions.get(d)!
            return (
              <Item key={d} id={d} icon={<Lightbulb size={14} aria-hidden="true" className="text-faint" />}>
                <div>{dd.title}</div>
                {dd.why && <p className={subClass}>{dd.why}</p>}
              </Item>
            )
          })}
        </Group>
      )}
      {qs.length > 0 && <Questions qs={qs} />}
    </>,
  )
}

/**
 * 実装レビューが指すコード。書き出しに埋め込んだファイル全体を出し、指している行へ寄せる。
 * 差分で足された行には印を付け、前後の流れの中で変更を読めるようにする。
 * 中身がない(serve でファイルが読めない、ルートの外など)ときは差分だけを出す。
 */
function CodeDetail({ code, source, root }: { code: CodeRef; source?: string; root?: string }) {
  const added = addedLines(code.diff)
  const target = code.line ?? Math.min(...added)
  const lines = source === undefined ? [] : highlightLines(source.replace(/\n$/, ""), code.path)
  const hit = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // コードの枠の中だけをスクロールして寄せる(パネルごと動かすと、ファイル名と閉じるボタンが見えなくなる)
  useEffect(() => {
    const b = box.current
    const h = hit.current
    if (b && h) b.scrollTop = h.offsetTop - b.clientHeight / 2
  }, [])
  const name = code.path.split("/").pop()
  return (
    <>
      <div className={idLineClass}>コード</div>
      <h2 className={cn(h2Class, "wrap-anywhere pr-(--head) font-mono")}>{name}</h2>
      <p className={cn(subClass, "font-mono wrap-anywhere")}>
        {codeText(code)}
      </p>
      {root && <OpenInEditor path={absPath(root, code.path)} line={Number.isFinite(target) ? target : 1} />}
      {source === undefined ? (
        <div className="mt-4 grid gap-2">
          <CodeBlock code={code} />
          <p className="text-xs text-faint">このファイルの中身は書き出しに含まれていません。</p>
        </div>
      ) : (
        <div ref={box} className="relative -mx-6 mt-4 max-h-[calc(100dvh-8.5rem)] overflow-auto border-y border-line bg-panel">
          <pre className="min-w-max py-2 font-mono text-xs leading-5 [font-variant-ligatures:none]">
            {lines.map((tokens, i) => {
              const n = i + 1
              return (
                <div
                  key={n}
                  ref={n === target ? hit : undefined}
                  className={cn("flex pr-4", added.has(n) && "bg-new/10", n === target && "bg-primary-soft")}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "w-12 flex-none border-l-2 border-transparent pr-3 text-right text-faint tabular-nums select-none",
                      added.has(n) && "border-new",
                      n === target && "border-primary text-ink",
                    )}
                  >
                    {n}
                  </span>
                  <CodeLine tokens={tokens} />
                </div>
              )
            })}
          </pre>
        </div>
      )}
    </>
  )
}

function Questions({ qs }: { qs: Spec["questions"] }) {
  return (
    <Group title="未決事項">
      {qs.map((q) => (
        <Item key={q.id} id={q.id} icon={<CircleHelp size={14} aria-hidden="true" className="text-mod" />}>
          {q.text}
        </Item>
      ))}
    </Group>
  )
}

/** フローのステップ。focus を渡すと、その部品が関わるステップだけを出す */
function Steps({ model, flowId, focus }: { model: Model; flowId: string; focus?: string }) {
  const f = model.flows.get(flowId)!
  const name = (p: string) => <CompName model={model} id={p} />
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
          <Group key={k} title={KIND[k].label}>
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
            <code className="min-w-0 wrap-anywhere">{e.path}</code>
          </span>
          {e.summary && <p className={subClass}>{e.summary}</p>}
        </Item>
      )
    }
    case "table":
    case "bucket": {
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
        <Item id={id} icon={<KindGlyph kind={c.kind} />}>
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

/**
 * 手元のエディタで開く。初めは使うエディタを選んでもらい、以後はそのエディタのボタンを出す(右の矢印で選び直せる)。
 * エディタの URL スキームで開くので、書き出したリポジトリがある手元のマシンでだけ働く。
 */
function OpenInEditor({ path, line }: { path: string; line: number }) {
  const [editor, setEditor] = useEditor()
  const choose = (id: EditorId) => {
    setEditor(id)
    location.assign(EDITORS.find((e) => e.id === id)!.url(path, line))
  }
  const menu = (
    <DropdownMenuContent align="start">
      <DropdownMenuGroup>
        <DropdownMenuLabel>使っているエディタ</DropdownMenuLabel>
        {EDITORS.map((e) => (
          <DropdownMenuItem key={e.id} onClick={() => choose(e.id)}>
            {e.label}
            {editor?.id === e.id && <Check size={14} aria-hidden="true" className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </DropdownMenuContent>
  )
  // 埋め込みの枠(claude.ai のアーティファクトなど)では、エディタを起動するリンクがブロックされる。
  // そこではパスと行をコピーして、エディタのファイルを開く操作(VS Code の ⌘P、JetBrains の ⇧⌘O など)に貼ってもらう
  const framed = window.self !== window.top
  const copy = <CopyButton text={`${path}:${line}`} label="パスと行をコピー" />
  if (framed)
    return (
      <div className="mt-3 flex items-center gap-1.5 text-xs text-faint">
        {copy}
        エディタのファイルを開く操作(⌘P など)に貼ると、この行を開けます
      </div>
    )
  return (
    <div className="mt-3 flex items-center gap-1.5">
      {editor ? (
        <ButtonGroup>
          <Button variant="outline" size="sm" nativeButton={false} render={<a href={editor.url(path, line)} />}>
            <SquareArrowOutUpRight size={14} aria-hidden="true" />
            {editor.label} で開く
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon-sm" aria-label="エディタを選び直す" />}>
              <ChevronDown size={14} aria-hidden="true" />
            </DropdownMenuTrigger>
            {menu}
          </DropdownMenu>
        </ButtonGroup>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <SquareArrowOutUpRight size={14} aria-hidden="true" />
            エディタで開く
            <ChevronDown size={14} aria-hidden="true" />
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      )}
      {copy}
    </div>
  )
}
