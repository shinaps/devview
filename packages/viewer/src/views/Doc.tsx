import { LIST_KINDS, parseDoc, type DocBlock, type ListKind } from "@shinaps/devview-schema"
import { useMemo } from "react"
import { Card, CardHead, Change, CodeBlock, ImpactOf, List, ReviewOf, Row, RowId, RowSide } from "../components/parts"
import { Toc } from "../components/Shell"
import { docText } from "../lib/doc"
import { refTitle } from "../lib/model"
import { cn } from "@/lib/utils"
import { Markdown } from "../components/Markdown"
import { useSpecData, useUI } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"
import { BucketCard, TableCard } from "./Data"
import { ImpactCard } from "./Impacts"
import { FocusCard, ReviewList } from "./Review"
import { Endpoints, FlowBlock } from "./Flow"

/**
 * 画面そのもの。エージェントが人に見せたいことを読む順に書いた Markdown を上から描き、間に部品(API・テーブル・影響・見るべき所・
 * ストーリーとフロー・構成図・差分・一覧・時系列)を埋め込む。部品を押すと、詳しい中身をインスペクタに出す。
 * 文は読みやすい幅で折り返し、部品は幅いっぱいに広げる。どちらも同じ左端から始める
 */
export function Doc() {
  const { model } = useSpecData()
  const f = model.spec.feature
  // 構成図に渡す強調の配列を、描き直しのたびに作り直さない(作り直すと配置し直しになる)
  const blocks = useMemo(() => parseDoc(docText(model.spec)), [model.spec])
  return (
    // 目次は本文の右に並べ、スクロールしても見えるように留める。インスペクタを開いて本文が狭くなったら目次は畳む(本文の幅を優先する)
    <div className="@container/doc">
      <div className="grid max-w-[1760px] animate-page-in gap-x-12 px-10 pt-9 pb-24 motion-reduce:animate-none max-md:px-4 max-md:pt-5 max-md:pb-12 @min-[1100px]/doc:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0">
          <header className="mb-6">
            <h1 className="text-xl font-semibold tracking-[-0.02em]">{f.title}</h1>
            {f.summary && <p className="mt-1.5 max-w-[70ch] text-base text-muted-foreground">{f.summary}</p>}
          </header>
          <article className="text-[15px] leading-[1.8]">
            {blocks.map((b, i) => (
              <Block key={i} block={b} />
            ))}
          </article>
        </div>
        <Toc />
      </div>
    </div>
  )
}

function Block({ block: b }: { block: DocBlock }) {
  const { model } = useSpecData()
  switch (b.type) {
    case "md":
      return (
        <div className="max-w-[72ch]">
          <Markdown text={b.text} />
        </div>
      )
    case "arch":
      return (
        <div data-block="arch" className="my-6 text-sm leading-normal">
          <ArchCanvas highlight={b.ids} compact />
        </div>
      )
    case "diff":
      return (
        <div data-block="diff" className="my-6 leading-normal">
          <CodeBlock code={b.code} />
        </div>
      )
    case "code":
      return (
        <pre className="my-6 overflow-x-auto rounded-lg border border-line bg-soft px-4 py-3 font-mono text-xs leading-5">
          <code>{b.text}</code>
        </pre>
      )
    case "list":
      return (
        <div data-block="list" className="my-6 text-sm leading-normal">
          <ListBlock what={b.what as ListKind} />
        </div>
      )
    case "timeline":
      return (
        <ol data-block="timeline" className="my-6 grid max-w-[80ch] grid-cols-[max-content_1rem_minmax(0,1fr)] gap-x-3 text-sm leading-normal">
          {b.items.map((x, i) => (
            // 時刻の列を全行でそろえ(行は contents にして ol の列に載せる)、点と縦線でつなぐ。障害の振り返りや作業の記録を、上から時間の順に読む
            <li key={i} className="contents">
              <span className="py-1.5 text-right font-mono text-xs text-muted-foreground tabular-nums">{x.at}</span>
              <span className="relative flex justify-center">
                <span className={cn("absolute w-px bg-line", i === 0 ? "top-3" : "top-0", i === b.items.length - 1 ? "h-3" : "bottom-0")} />
                <span className="relative mt-2.5 size-2.5 rounded-full border-2 border-primary bg-panel" />
              </span>
              <span className="py-1.5">
                <Markdown text={x.text} inline />
              </span>
            </li>
          ))}
        </ol>
      )
    case "embed":
      return (
        <div data-block="embed" className="my-6 text-sm leading-normal [&>*:last-child]:mb-0">
          {groupEndpoints(b.ids, (id) => model.endpoints.has(id)).map((g) => (typeof g === "string" ? <Embed key={g} id={g} /> : <EndpointList key={g.join()} ids={g} />))}
        </div>
      )
  }
}

/** ID の種類に合わせて、ほかのビューと同じ部品を出す */
function Embed({ id }: { id: string }) {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  const s = model.spec
  const focus = s.review?.focus.find((x) => x.id === id)
  if (focus) return <FocusCard f={focus} />
  const ref = model.refs.get(id)
  if (!ref) return null
  switch (ref.kind) {
    case "table":
      return <TableCard t={s.data.tables.find((t) => t.name === id)!} />
    case "bucket":
      return <BucketCard b={s.data.buckets.find((b) => b.name === id)!} />
    case "impact":
      return <ImpactCard impact={model.impacts.get(id)!} selected={selected === id} onSelect={() => select(id)} />
    case "story":
    case "flow":
      return <StoryFlow id={id} />
    case "component":
    case "zone":
      return <ArchCanvas highlight={[id]} compact />
    default:
      // 判断・未決事項は、題と中身の文だけの小さなカードにする
      return (
        <Card data-ref={id} current={selected === id}>
          <CardHead onClick={() => select(id)} selected={selected === id}>
            <RowId tone={ref.kind === "question" ? "warn" : undefined}>{id}</RowId>
            <span className="min-w-0 font-medium">{ref.title || ref.label}</span>
          </CardHead>
        </Card>
      )
  }
}

/**
 * API は文書の中では要点(メソッド・パス・説明)だけの一覧にする。詳しいカードは構成図まで入って縦に長く、文の流れを切るため。
 * 行を押すと API のビューのそのカードへ移る。続けて書いた API は1つの一覧にまとめる
 */
function EndpointList({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  return (
    <Card className="mb-5 px-4.5 py-2.5">
      <Endpoints items={ids.map((id) => model.endpoints.get(id)!)} />
    </Card>
  )
}

function groupEndpoints(ids: string[], isEndpoint: (id: string) => boolean): (string | string[])[] {
  const out: (string | string[])[] = []
  for (const id of ids) {
    const last = out.at(-1)
    if (!isEndpoint(id)) out.push(id)
    else if (Array.isArray(last)) last.push(id)
    else out.push([id])
  }
  return out
}

/**
 * ストーリーとフローは文書では1つの部品にする。上に誰が・何をしたいか・なぜ、下に手順図(手順の一覧と、光る構成図)。
 * ストーリーの ID ならそのフローをすべて、フローの ID ならそのフローだけを描く。どのストーリーにも属さないフローは図だけ
 */
function StoryFlow({ id }: { id: string }) {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  const flow = model.flows.get(id)
  const st = flow ? model.spec.stories.find((s) => model.flowsOf(s.id).some((f) => f.id === id)) : model.spec.stories.find((s) => s.id === id)
  const flows = flow ? [flow] : st ? model.flowsOf(st.id) : []
  return (
    <Card className="mb-5" {...(st ? { "data-ref": st.id, current: selected === st.id } : {})}>
      {st && (
        <button type="button" className="flex w-full cursor-pointer items-baseline gap-3 px-4.5 py-3.5 text-left hover:bg-hover focus-visible:-outline-offset-2" aria-current={selected === st.id || undefined} onClick={() => select(st.id)}>
          <RowId className="w-11 flex-none">{st.id}</RowId>
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">{st.who}</span>
            <span className="block text-base font-semibold">{st.want}</span>
            {st.why && <span className="mt-0.5 block text-sm text-muted-foreground">{st.why}</span>}
          </span>
        </button>
      )}
      {flows.map((f, i) => (
        <div key={f.id} className={cn((st || i > 0) && "border-t border-line")}>
          <FlowBlock flow={f} story={st?.id} first anchor />
        </div>
      ))}
    </Card>
  )
}

/** 一覧(```devview list <種類>)。API はメソッドとパスの一覧、実装レビューは結果の一覧、ほかは ID と題の行。行を押すと詳しい中身をインスペクタに出す */
function ListBlock({ what }: { what: ListKind }) {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  if (what === "review") return <ReviewList />
  if (what === "api") return <EndpointList ids={model.spec.endpoints.map((e) => e.id)} />
  const ids = LIST_KINDS[what].ids(model.spec).filter((id) => model.refs.has(id))
  return (
    <List>
      {ids.map((id) => {
        const ref = model.refs.get(id)!
        return (
          <Row key={id} data-ref={id} selected={selected === id} onClick={() => select(id)}>
            <RowId tone={ref.kind === "question" ? "warn" : undefined}>{id}</RowId>
            {/* テーブルやバケットは ID が名前なので、名前の代わりに説明を出す */}
            <span className="min-w-0">{ref.kind === "table" || ref.kind === "bucket" ? (model.raw.get(id) as { desc?: string } | undefined)?.desc : refTitle(model, id)}</span>
            <RowSide>
              <Change quiet change={(model.raw.get(id) as { change?: never } | undefined)?.change} />
              <ImpactOf id={id} />
              <ReviewOf id={id} />
            </RowSide>
          </Row>
        )
      })}
    </List>
  )
}
