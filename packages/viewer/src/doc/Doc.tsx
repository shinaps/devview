import { fencePath, LIST_KINDS, parseDoc, type DocBlock, type ListKind, type Story } from "@shinaps/devview-schema"
import { useMemo, type ReactNode } from "react"
import { Card, CardHead, Checks, chipsClass, CodeBlock, CodeLine, KindIcon, RefChip, RowId } from "../components/parts"
import { Toc } from "../components/Shell"
import { docText } from "../lib/doc"
import { cn } from "@/lib/utils"
import { Markdown } from "../components/Markdown"
import { useSpecData } from "../lib/store"
import { highlightLines } from "../lib/highlight"
import { ArchCanvas } from "./ArchCanvas"
import { Compare, FileTree, Stats } from "./Blocks"
import { StateDiagram } from "./States"
import { ErDiagram } from "./Er"
import { LineChart, Trace } from "./Charts"
import { BucketCard, TableCard } from "./Data"
import { ImpactCard } from "./Impacts"
import { FocusCard, ReviewList } from "./Review"
import { EndpointCard, FlowBlock } from "./Flow"

/**
 * 画面そのもの。エージェントが人に見せたいことを読む順に書いた Markdown を上から描き、間に部品(API・テーブル・影響・見るべき所・
 * ストーリーとフロー・構成図・差分・一覧・時系列・状態遷移・ファイルツリー・数値・左右の比較)を埋め込む。部品は詳しい中身を最初から全部出し、押して開く所は作らない(文書だけで全部わかるように)。
 * 文は読みやすい幅で折り返し、部品は幅いっぱいに広げる。どちらも同じ左端から始める
 */
export function Doc() {
  const { model } = useSpecData()
  const f = model.spec.feature
  // 構成図に渡す強調の配列を、描き直しのたびに作り直さない(作り直すと配置し直しになる)
  const blocks = useMemo(() => parseDoc(docText(model.spec)), [model.spec])
  return (
    // 目次は画面の右端の列に置き、スクロールしても見えるように留める。画面が狭いときは目次は畳む(本文の幅を優先する)。
    // 幅の上限は付けない: 広い画面では、図・表・差分などの部品が使える幅いっぱいまで広がる(文は下の Block で読みやすい行長に折り返す)
    <div className="@container/doc">
      <div className="grid animate-page-in gap-x-12 px-10 pt-9 pb-24 motion-reduce:animate-none max-md:px-4 max-md:pt-5 max-md:pb-12 @min-[1100px]/doc:grid-cols-[minmax(0,1fr)_13rem]">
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
          <ArchCanvas highlight={b.ids} />
          <CompLegend ids={b.ids} />
        </div>
      )
    case "chart":
      return (
        <div data-block="chart" className="my-6 leading-normal">
          <LineChart chart={b.chart} />
        </div>
      )
    case "trace":
      return (
        <div data-block="trace" className="my-6 leading-normal">
          <Trace spans={b.spans} />
        </div>
      )
    case "er":
      return <ErBlock ids={b.ids} />
    case "diff":
      return (
        <div data-block="diff" className="my-6 leading-normal">
          <CodeBlock code={b.code} />
        </div>
      )
    case "code":
      return (
        <pre className="my-6 overflow-x-auto rounded-lg border border-line bg-soft px-4 py-3 font-mono text-xs leading-5">
          <code className="grid">
            {highlightLines(b.text, fencePath(b.lang)).map((t, k) => (
              <CodeLine key={k} tokens={t} />
            ))}
          </code>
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
    case "states":
      return (
        <div data-block="states" className="my-6 leading-normal">
          <StateDiagram edges={b.edges} />
        </div>
      )
    case "tree":
      return (
        <div data-block="tree" className="my-6">
          <FileTree items={b.items} />
        </div>
      )
    case "stats":
      return (
        <div data-block="stats" className="my-6 leading-normal">
          <Stats items={b.items} />
        </div>
      )
    case "compare":
      return (
        <div data-block="compare" className="my-6">
          <Compare heads={b.heads} sides={b.sides} />
        </div>
      )
    case "embed":
      return (
        <div data-block="embed" className="my-6 text-sm leading-normal [&>*:last-child]:mb-0">
          {b.ids.map((id) => (
            <Embed key={id} id={id} />
          ))}
        </div>
      )
  }
}

/** ID の種類に合わせた部品。どれも詳しい中身を最初から全部出す(押して開く所は作らない) */
function Embed({ id }: { id: string }) {
  const { model } = useSpecData()
  const s = model.spec
  const focus = s.review?.focus.find((x) => x.id === id)
  if (focus) return <FocusCard f={focus} />
  const ref = model.refs.get(id)
  if (!ref) return null
  switch (ref.kind) {
    case "endpoint":
      return (
        <Text>
          <EndpointCard e={model.endpoints.get(id)!} />
        </Text>
      )
    case "table":
      return (
        <Text>
          <TableCard t={s.data.tables.find((t) => t.name === id)!} />
        </Text>
      )
    case "bucket":
      return (
        <Text>
          <BucketCard b={s.data.buckets.find((b) => b.name === id)!} />
        </Text>
      )
    case "impact":
      return (
        <Text>
          <ImpactCard impact={model.impacts.get(id)!} />
        </Text>
      )
    case "story":
    case "flow":
      return <StoryFlow id={id} />
    case "component":
    case "zone":
      return <ArchCanvas highlight={[id]} />
    case "decision":
      return (
        <Text>
          <DecisionCard id={id} />
        </Text>
      )
    case "question":
      return (
        <Text>
          <QuestionCard id={id} />
        </Text>
      )
  }
}

/**
 * 文と項目が主のカードの幅の上限。広い画面で幅いっぱいにすると、行が長すぎたり左右の列が離れすぎたりして読みにくい。
 * 図・差分・グラフなど、広いほど見やすい部品には付けない
 */
function Text({ children }: { children: ReactNode }) {
  return <div className="max-w-[1440px]">{children}</div>
}

/** 判断。何を選んだか・なぜ・見送った案・対象 */
function DecisionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const d = model.decisions.get(id)!
  return (
    <Card data-ref={id}>
      <CardHead>
        <RowId className="w-8 flex-none">{id}</RowId>
        <span className="min-w-0 flex-1 text-base font-semibold">{d.title}</span>
      </CardHead>
      <div className="grid gap-2.5 pt-3.5 pr-4.5 pb-4.5 pl-[62px] text-sm max-md:pl-4.5">
        {d.why && <p className="text-[15px] leading-relaxed">{d.why}</p>}
        {d.alt && (
          <p className="text-muted-foreground">
            <span className="font-medium text-ink">見送った案</span>: {d.alt}
          </p>
        )}
        <Targets ids={d.targets} />
      </div>
    </Card>
  )
}

/** 未決事項。決めてほしいことと、その対象 */
function QuestionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const q = model.questions.get(id)!
  return (
    <Card data-ref={id}>
      <CardHead>
        <RowId tone="warn" className="w-8 flex-none">
          {id}
        </RowId>
        <span className="min-w-0 flex-1 text-base font-semibold">{q.text}</span>
      </CardHead>
      <div className="pt-3.5 pr-4.5 pb-4 pl-[62px] max-md:pl-4.5">
        <Targets ids={[q.target]} />
      </div>
    </Card>
  )
}

function Targets({ ids }: { ids: string[] }) {
  if (!ids.length) return null
  return (
    <div className={chipsClass}>
      {ids.map((t) => (
        <RefChip key={t} id={t} />
      ))}
    </div>
  )
}

/** ストーリーの見出し(誰が・何をしたいか・なぜ)と受け入れ条件 */
function StoryHead({ st }: { st: Story }) {
  return (
    <div className="flex items-baseline gap-3 px-4.5 py-3.5">
      <RowId className="w-11 flex-none">{st.id}</RowId>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-xs text-muted-foreground">{st.who}</span>
        <span className="text-base font-semibold">{st.want}</span>
        {st.why && <span className="text-sm text-muted-foreground">{st.why}</span>}
        {st.acceptance.length > 0 && <Checks items={st.acceptance} className="mt-2" />}
      </span>
    </div>
  )
}

/**
 * ストーリーとフローは文書では1つの部品にする。上に誰が・何をしたいか・なぜと受け入れ条件、下に手順図。
 * ストーリーの ID ならそのフローをすべて、フローの ID ならそのフローだけを描く。どのストーリーにも属さないフローは図だけ
 */
function StoryFlow({ id }: { id: string }) {
  const { model } = useSpecData()
  const flow = model.flows.get(id)
  const st = flow ? model.spec.stories.find((s) => model.flowsOf(s.id).some((f) => f.id === id)) : model.spec.stories.find((s) => s.id === id)
  const flows = flow ? [flow] : st ? model.flowsOf(st.id) : []
  return (
    <Card className="mb-5" {...(st ? { "data-ref": st.id } : {})}>
      {st && <StoryHead st={st} />}
      {flows.map((f, i) => (
        <div key={f.id} className={cn((st || i > 0) && "border-t border-line")}>
          <FlowBlock flow={f} first anchor />
        </div>
      ))}
    </Card>
  )
}

/**
 * 一覧(```devview list <種類>)。その種類の要素を、文書に埋め込んだときと同じ詳しい部品で全部並べる。実装レビューは結果の一覧。
 * ストーリーは手順図ごと出す(どのストーリーにも属さないフローは単独で)
 */
function ListBlock({ what }: { what: ListKind }) {
  const { model } = useSpecData()
  if (what === "review")
    return (
      <Text>
        <ReviewList />
      </Text>
    )
  const inStory = new Set(model.spec.stories.flatMap((st) => model.flowsOf(st.id).map((f) => f.id)))
  const ids = LIST_KINDS[what].ids(model.spec).filter((id) => model.refs.has(id) && !inStory.has(id))
  return (
    <div>
      {ids.map((id) => (
        <Embed key={id} id={id} />
      ))}
    </div>
  )
}

/** ER図。テーブル名を書けばそのテーブルだけ、なければすべて */
function ErBlock({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  const all = model.spec.data.tables
  const tables = ids.length ? all.filter((t) => ids.includes(t.name)) : all
  return (
    <div data-block="er" className="my-6 text-sm leading-normal">
      <ErDiagram tables={tables} />
    </div>
  )
}

/**
 * 構成図の下に、部品ごとの役割(desc)を並べる。図の箱には名前と技術しか入らないので、何をする部品かは指を置かなくても読めるようにここで出す。
 * 部品を書いた構成図ならその部品(ゾーンならその中の部品)、何も書かなければすべて。説明のない部品は出さない
 */
function CompLegend({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  const comps = [...model.components.values()].filter((c) => c.desc && (!ids.length || ids.includes(c.id) || (c.zone && ids.includes(c.zone))))
  if (!comps.length) return null
  return (
    <dl data-legend className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-6 gap-y-2.5">
      {comps.map((c) => (
        <div key={c.id} className="flex items-start gap-2.5">
          <KindIcon kind={c.kind} size="sm" />
          <div className="min-w-0">
            <dt className={cn("font-medium", c.change === "removed" && "text-muted-foreground line-through")}>{c.name}</dt>
            <dd className="text-muted-foreground">{c.desc}</dd>
          </div>
        </div>
      ))}
    </dl>
  )
}
