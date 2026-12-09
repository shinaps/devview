import { parseDoc, type DocBlock } from "@shinaps/devview-schema"
import { useMemo, useState } from "react"
import { Card, CardHead, CodeBlock, Page, RowId } from "../components/parts"
import { Markdown } from "../components/Markdown"
import { useSpecData, useUI } from "../lib/store"
import { EndpointCard } from "./Api"
import { ArchCanvas } from "./ArchCanvas"
import { BucketCard, TableCard } from "./Data"
import { ImpactCard } from "./Impacts"
import { FocusCard } from "./Review"
import { FlowBlock, StoryCard } from "./Stories"

/**
 * 文書のビュー。エージェントが人に読ませる順に書いた Markdown を上から描き、間に部品(API・テーブル・影響・見るべき所・
 * フロー・構成図・差分)を埋め込む。部品はほかのビューと同じものなので、選ぶ・右クリックでコピー・コメントがそのまま効く。
 * 文は読みやすい幅で折り返し、部品は幅いっぱいに広げる。どちらも同じ左端から始める
 */
export function Doc() {
  const { model } = useSpecData()
  const f = model.spec.feature
  // 構成図に渡す強調の配列を、描き直しのたびに作り直さない(作り直すと配置し直しになる)
  const blocks = useMemo(() => parseDoc(model.spec.doc ?? ""), [model.spec.doc])
  return (
    <Page title={f.title} sub={f.summary}>
      <article className="text-[15px] leading-[1.8]">
        {blocks.map((b, i) => (
          <Block key={i} block={b} />
        ))}
      </article>
    </Page>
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
    case "endpoint":
      // API のカードは API のビューでは一覧の下の詳細なので、選ぶための目印(data-ref)は外側に付ける
      return (
        <div data-ref={id} className="mb-5 [&>*]:mb-0" onClick={(e) => !(e.target as Element).closest("button, a") && select(id)}>
          <EndpointCard e={model.endpoints.get(id)!} className={selected === id ? "border-primary shadow-selected" : undefined} />
        </div>
      )
    case "table":
      return <TableCard t={s.data.tables.find((t) => t.name === id)!} />
    case "bucket":
      return <BucketCard b={s.data.buckets.find((b) => b.name === id)!} />
    case "impact":
      return <ImpactCard impact={model.impacts.get(id)!} selected={selected === id} onSelect={() => select(id)} />
    case "story":
      return <EmbeddedStory id={id} />
    case "flow":
      return (
        <Card>
          <FlowBlock flow={model.flows.get(id)!} first anchor />
        </Card>
      )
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

/** ストーリーは開いた状態で出し、そのストーリーのフローも中に描く */
function EmbeddedStory({ id }: { id: string }) {
  const { model } = useSpecData()
  const [open, setOpen] = useState(true)
  const st = model.spec.stories.find((x) => x.id === id)!
  const flows = model.flowsOf(id)
  const home = useMemo(() => new Map(flows.map((f) => [f.id, id])), [flows, id])
  return <StoryCard story={st} flows={flows} home={home} open={open} onToggle={() => setOpen((o) => !o)} />
}
