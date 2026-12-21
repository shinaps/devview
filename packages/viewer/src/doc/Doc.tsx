import { Sections } from "../guide/Manual"
import { Deck, Directory } from "./Collection"
import { AnswerSession, AnswerBox, Choice, useQuestionVisible } from "./Answers"
import { Live } from "./Live"
import { Trace } from "./Trace"
import { isFigurePart, partTitle } from "../lib/figures"
import { shown } from "../lib/only"
import { itemRefs, firstFigure, planDoc, planEmbed, noPlan, type DocPlan, type Plan, type StoryPlan } from "../lib/docPlan"
import {
  archView,
  liveFence,
  QUADRANT_GONE,
  parentIds,
  FIGURE_LABEL,
  LIST_KINDS,
  visibleMetrics,
  parseDoc,
  parseInlineSpec,
  type Span,
  type DocBlock,
  type DocHeading,
  type ListKind,
  type Question,
  type Spec,
  type Story,
  type View,
  viewTables,
} from "@shinaps/devview-schema"
import { ArrowLeft } from "lucide-react"
import { flushSync } from "react-dom"
import { createContext, Fragment, useCallback, useContext, useId, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Card, Checks, chipsClass, CodeBlock, ColumnLink, HScroll, DocumentItem, RefChip, STATES_COLUMN_ATTR } from "../components/parts"
import { CodeFence } from "../components/CodeFence"
import { assumptionsEnd, ASSUMPTIONS_HEAD, autoSections, docText, QUESTIONS_HEAD } from "../lib/doc"
import { cn } from "@/lib/utils"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Heading, Markdown, Prose } from "../components/Markdown"
import { ImageNotes } from "../components/ImageNotes"
import { ExpandOverlay, FigureTools } from "../components/Expand"
import { NoTools } from "../components/PartTools"
import { useCaptureStage } from "../components/CaptureStage"
import { ViewHost } from "../components/ViewModal"
import { PickMenu } from "../components/PickMenu"
import { onChoose, onReveal } from "../lib/select"
import { ScopedSpec, useSpecData, useUI } from "../lib/store"
import type { Model } from "../lib/model"
import { keepTop, useKeepCenter } from "../lib/keepCenter"
import { OrientKeyCtx, StagedCtx } from "../lib/overlay"
import { ExpandCtx, onLeaveOverlays, type OpenIntent } from "../lib/overlay"
import { BucketCard, CardGroupProvider, SharedAccess, sharedAccess, TableCard } from "./Data"
import { ArchCanvas, type DrillSpec } from "./ArchCanvas"
import { Compare, FileTree, Stats } from "./Blocks"
import { StateDiagram } from "./States"
import { ErDiagram } from "./Er"
import { ChartBlock, chartLabel } from "./Charts"
import { Timeline } from "./Timeline"
import { Calendar, type CalendarData } from "./Calendar"
import { Gantt } from "./Gantt"
import { Journey } from "./Journey"
import { Progress } from "./Progress"
import { GitGraph } from "./GitGraph"
import { Figure } from "./figures"
import { ImpactCard } from "./Impacts"
import { FocusCard, ReviewList, ReviewSummary } from "./Review"
import { EndpointCard, EndpointGroup } from "./Api"
import { FlowBlock } from "./Flow"
import { CopyMenu } from "../components/CopyMenu"
import { BoxDiagram } from "./BoxDiagrams"

/**
 * 画面そのもの。エージェントが人に見せたいことを読む順に書いた Markdown を上から描き、間に部品(API・テーブル・影響・レビューの注目点・
 * ストーリーと手順図・構成図・差分・一覧・タイムライン・状態遷移図・ファイルツリー・指標のカード・前後の比較)を埋め込む。部品は詳しい中身を最初から全部出し、押して開く所は作らない(文書だけで全部わかるように)。
 * 文は読みやすい幅で折り返し、部品は幅いっぱいに広げる。どちらも同じ左端から始める
 */
const DocPlanCtx = createContext<DocPlan>({ planOf: noPlan })

/** 前に描いたカードへのチップの行。カードの間と同じだけ下をあける */
function DrawnChips({ ids }: { ids: string[] }) {
  if (!ids.length) return null
  return (
    <p data-drawn-again className={cn(chipsClass, "mb-5")}>
      {[...new Set(ids)].map((id) => (
        <RefChip key={id} id={id} />
      ))}
    </p>
  )
}

type ExampleSelection = { stack: boolean; heading: string; initial?: string; pick: (name: string) => void }

/** ガイドでも本文と同じブロック・カードの配置と操作を使う。文書が自動で足す節は見本に混ぜない。 */
export function DocExample({ source, thumbnail = false, selection }: { source: string; thumbnail?: boolean; selection?: ExampleSelection }) {
  const { model } = useSpecData()
  const blocks = useMemo(() => parseDoc(source), [source])
  const plan = useMemo(() => planDoc(model, blocks), [blocks, model])
  return (
    <OrientKeyCtx value="devview:orient:guide">
      <AnswerSession example key={source}>
        <article data-doc-id={model.spec.feature.id} className="min-w-0 text-base leading-[1.8] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
          <DocPlanCtx value={plan}>
            {blocks.map((block, i) =>
              blocks.length === 1 && block.type === "select" && selection && !block.presentation ? (
                selection.stack ? (
                  block.items.map((item, j) => (
                    <section key={j} data-example={item.name} className="mt-10 border-t border-line pt-7 first:border-0 first:pt-0 [&>:last-child]:mb-0">
                      <h2 className="mb-4 text-lg font-semibold">{item.name}</h2>
                      {item.parts.map((part, k) => (
                        <Block key={k} block={part} />
                      ))}
                    </section>
                  ))
                ) : (
                  <SelectBlock key={i} block={block} selection={selection} />
                )
              ) : (
                <Block key={i} block={block} />
              ),
            )}
          </DocPlanCtx>
        </article>
        {!thumbnail && <ViewHost body={(v) => <ViewBody view={v} />} />}
      </AnswerSession>
    </OrientKeyCtx>
  )
}

export function Doc({ heads, children }: { heads: DocHeading[]; children?: ReactNode }) {
  const { model } = useSpecData()
  const f = model.spec.feature
  const sub = model.page ? model.pages.find((p) => p.id === model.page) : undefined
  // タブの題は文書の題にする(どの文書でも「devview」だと、複数の文書を開いたときに区別できない)
  useEffect(() => {
    if (!children) document.title = `${sub ? `${sub.title} — ${f.title}` : f.title} — devview`
  }, [f.title, sub, children])
  return (
    // 大きく見る画面で選んだ図の向きは、文書ごとに覚える
    <OrientKeyCtx value={`devview:orient:${f.id}`}>
      <div className="@container/doc">
        <div data-doc-grid className="grid px-10 pt-9 pb-24 max-md:px-4 max-md:pt-5 max-md:pb-12 print:p-0">
          <Column>{children ?? <DocContent heads={heads} />}</Column>
        </div>
        {!children && <ViewHost body={(v) => <ViewBody view={v} />} />}
      </div>
    </OrientKeyCtx>
  )
}

export function DocContent({ heads }: { heads: DocHeading[] }) {
  const staged = useContext(StagedCtx) !== null
  const { model, guide } = useSpecData()
  const sectionPage = guide?.pages.find((p) => p.key === model.page)
  const f = model.spec.feature
  // 構成図に渡す強調の配列を、描き直しのたびに作り直さない(作り直すと配置し直しになる)
  const blocks = useMemo(() => parseDoc(docText(model.spec)), [model.spec])
  const plan = useMemo(() => planDoc(model, blocks), [blocks, model])
  // ビューアが足す節(見出しより前の未決事項・終わりの前提)。本文に見出しを出し、目次は outline が同じ規則で項目にする。終わりの前提は最初のページだけ
  const auto = useMemo(() => autoSections(model.spec, blocks, assumptionsEnd(model)), [model, blocks])
  // 見出しの id は目次と同じ outline で文書全体を通して決め、ブロックごとに渡す(同じ見出しが別のブロックにあっても一意になる)
  const idsOf = (block: number | "end") => heads.filter((h) => h.block === block).map((h) => h.id)
  // ほかのページでは、題はそのページの題(文書の題はページの木の頭に出る)
  const sub = model.page ? model.pages.find((p) => p.id === model.page) : undefined
  return (
    <>
      {" "}
      <header className="mb-6">
        {!staged && <BackButton />}
        <h1 className="text-xl font-semibold tracking-[-0.02em]">{sub?.title ?? f.title}</h1>
        {!sub && f.summary && <p className="mt-1.5 text-base text-muted-foreground">{f.summary}</p>}
        {/* 照合の件数は要約の後に置く(題と、題を説明する1行の間に挟むと、2つが離れる) */}
        {!sub && <ReviewSummary />}
      </header>
      {/* data-doc-id は部品の画像のファイル名に使う(lib/capture)。ページを替えたら本文を作り直す(前のページの図の状態を引きずらない) */}
      <article key={model.page} data-doc-id={f.id} data-page={model.page} className="text-base leading-[1.8]">
        <DocPlanCtx value={plan}>
          {blocks.map((b, i) => (
            <Fragment key={i}>
              {i === auto.questions && (
                <Heading level={2} toc id={idsOf(i)[0]} data-toc="questions">
                  {QUESTIONS_HEAD}
                </Heading>
              )}
              <Block block={b} headIds={idsOf(i)} />
            </Fragment>
          ))}
        </DocPlanCtx>
        {/* 書き手が前提の置き場所(```devview assumptions)を選ばなかったときも、終わりに必ず出す(数字や判断の前提が読み手に見えないままにならないように) */}
        {auto.end && <Assumptions end id={idsOf("end")[0]} />}
        {guide && sectionPage?.sections && (
          <div className="@container mt-7 space-y-7">
            <Sections key={model.page} page={sectionPage} guide={guide} example={new URL(location.href).searchParams.get("example") ?? undefined} />
          </div>
        )}
      </article>
    </>
  )
}

/**
 * 履歴を積めない枠(サンドボックスのアーティファクト)でページを移ってきたときの、来たページへ戻るボタン。
 * 履歴を積める所ではブラウザの「戻る」で戻れるので出さない
 */
function BackButton() {
  const { back, goBack } = useUI()
  if (!back) return null
  return (
    <button
      type="button"
      data-page-back
      onClick={goBack}
      className="mb-2 inline-flex cursor-pointer items-center gap-1 rounded-md py-0.5 pr-1.5 text-sm text-muted-foreground outline-none hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {back}
    </button>
  )
}

/**
 * データに書いた前提。```devview assumptions を置いた所か、置かなければ文書の終わりに出す
 * (「Node 22 が要る」のような手順より前に要る前提は、終わりに回すと手順を始めてから気づくことになる)。
 * 終わりに出すときは文書の1つの節なので、書き手の ## と同じ見出しにして目次にも載せる(outline が同じ規則で項目にする)。
 * 置いた所に出すときは節の途中のまとまりなので、見出しではなく小見出しの字にする(目次に載せると、節の途中のまとまりが節に見える)
 */
function Assumptions({ end, id }: { end?: boolean; id?: string }) {
  const { model } = useSpecData()
  if (!model.spec.assumptions.length) return null
  const list = <Markdown text={model.spec.assumptions.map((a) => `- ${a}`).join("\n")} />
  if (end)
    return (
      <section data-assumptions>
        <Heading level={2} toc wrapped id={id}>
          {ASSUMPTIONS_HEAD}
        </Heading>
        {list}
      </section>
    )
  return (
    // 枠は付けない(前提のまとまりは小見出しと箇条書きで分かる。枠で囲むと、本文の部品の枠と同じ重さに見える)
    <section data-assumptions className="my-6">
      <p className="text-sm font-semibold text-muted-foreground">{ASSUMPTIONS_HEAD}</p>
      <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">{list}</div>
    </section>
  )
}

function Column({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useKeepCenter(box)
  // 長い差分とコードだけ、本文の左右に実際に残った余白まで広げられる。左の目次は常に枠の外。
  useLayoutEffect(() => {
    const column = box.current!
    const grid = column.parentElement!
    const measure = () => {
      const style = getComputedStyle(column)
      const left = parseFloat(style.marginLeft) || 0
      const right = parseFloat(style.marginRight) || 0
      // 差分を左右に分けても、片側に識別子一つ分の幅が増える場合だけ広げる。
      const room = left + right >= 240
      column.style.setProperty("--wide-l", (room ? left : 0) + "px")
      column.style.setProperty("--wide-r", (room ? right : 0) + "px")
      column.style.setProperty("--wide-justify", left === 0 ? "flex-start" : "center")
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(grid)
    ro.observe(column)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} data-column className="relative mx-auto w-full min-w-0 max-w-(--reading-width) lg:ml-(--reading-left,auto) print:mx-0! print:max-w-none!">
      {children}
    </div>
  )
}

/**
 * データの構成図(```devview components・```devview <コンポーネント>)。親(parent)のあるデータでは、全体の図は子を親の箱に畳み、
 * ```devview <親> の1つだけを置いた図はその親の中身(子と外の相手)を描く(archView)。畳んだ親の箱には、中身の図を置いたページがあれば「降りる」印を付ける。
 * 中身の図には data-drill を付ける(降りる印から着く先)
 */
const archSpecs = new WeakMap<Spec, Map<string, { spec: DrillSpec; highlight: string[]; drill?: string } | null>>()
function archSpec(model: Model, ids: string[]) {
  const bySpec = archSpecs.get(model.spec) ?? new Map()
  archSpecs.set(model.spec, bySpec)
  const key = ids.join(" ")
  if (bySpec.has(key)) return bySpec.get(key)!
  const v = archView(model.spec, ids)
  const parents = parentIds(model.spec)
  const out = v && {
    spec: {
      ...model.spec,
      pages: undefined,
      components: v.components,
      connections: v.connections,
      zones: v.zones,
      drillable: v.components.filter((c) => parents.has(c.id) && model.drills.has(c.id)).map((c) => c.id),
    },
    highlight: v.highlight,
    drill: v.drill,
  }
  bySpec.set(key, out ?? null)
  return out ?? null
}
function DataArch({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  const scoped = archSpec(model, ids)
  const part = (
    <Part name="arch" label="構成図" id={ids.join(" ")} className="text-sm leading-normal">
      {scoped ? (
        <ScopedSpec spec={scoped.spec}>
          <ArchCanvas highlight={scoped.highlight} />
        </ScopedSpec>
      ) : (
        <ArchCanvas highlight={ids} />
      )}
    </Part>
  )
  return scoped?.drill ? <div data-drill={scoped.drill}>{part}</div> : part
}

/**
 * 文書の中にその場で書いた図(読めない中身は check が知らせ、ここでは描かない)。構成図はデータの構成図とは別の1枚として描く。
 * flows のある囲みは手順図だけを描き(parseInlineSpec)、データの手順図を ```devview F-1 で置いたときと同じ部品(枠・図の操作・大きく見る・画像)にする。
 * ストーリーの見出しは付けない(その場の手順図はデータのストーリーに属さない)
 */
function InlineFigure({ text, ids }: { text: string; ids: string[] }) {
  const { model } = useSpecData()
  const r = useMemo(() => parseInlineSpec(text, model.spec), [text, model.spec])
  // コンポーネント・手順に添付した図(attach)の題は文書のデータの views から引くので、その場の図にも渡す。
  // 題名は文書のもの(右クリックでコピーする会話の書き出しが、どの文書の図かを言えるように)
  const spec = useMemo(() => ("error" in r ? undefined : { ...r.spec, feature: model.spec.feature, views: model.spec.views }), [r, model.spec.feature, model.spec.views])
  if (!spec || "error" in r) return null
  if (r.kind === "flow") {
    // ```devview の後ろに手順図の ID を書いたら、その手順図だけを描く
    const flows = ids.length ? spec.flows.filter((f) => ids.includes(f.id)) : spec.flows
    const shown = flows.map((f) => f.id)
    return (
      <ScopedSpec spec={spec}>
        {/* 右クリックのコピーのメニューは、図の中身(その場のデータ)で要素を引く。外の文書のデータには、その場の図の要素がない */}
        <CopyMenu>
          <Part name="embed" id={shown.join(" ")} items={shown} className="text-sm leading-normal [&>*:last-child]:mb-0">
            {/* 図の操作のボタンは、データの手順図を並べたときと同じく最初の手順図の見出しの行にだけ置く */}
            {flows.map((f, i) => (
              <Card key={f.id} className="mb-5">
                {i > 0 ? (
                  <NoTools>
                    <FlowBlock flow={f} />
                  </NoTools>
                ) : (
                  <FlowBlock flow={f} />
                )}
              </Card>
            ))}
          </Part>
        </CopyMenu>
      </ScopedSpec>
    )
  }
  return (
    <ScopedSpec spec={spec}>
      <CopyMenu>
        <Part name="arch" label="構成図" id={ids.join(" ")} className="text-sm leading-normal">
          <ArchCanvas highlight={ids} />
        </Part>
      </CopyMenu>
    </ScopedSpec>
  )
}

/** 中の差分・コードを列の外へ広げない枠(比べる表の片側は、枠の外へはみ出すと隣の側や枠の外に重なる) */
const NO_WIDE = "[--wide-l:0px] [--wide-r:0px]"

/** 列の幅(外の箱から空きを除いた幅)。Wide の中身の列の幅のときの幅と、入るかを測るときの幅 */
const COLUMN_W = "calc(100% - var(--wide-l, 0px) - var(--wide-r, 0px))"

/**
 * 列の外の空き(Column の --wide-l・--wide-r)へ広げる差分・コード。幅は2つだけ: 列の幅で行が入れば列の幅、入らなければ空きの全部
 *(行の長さで幅を変えると、続けて並ぶ差分の左の端が1つずつずれ、揃っていない理由が読み手に分からない)。
 * 目次があれば右の端は列に揃えたまま左へ、なければ左右へ同じだけ広げる。比べる表の中では、その枠が空きを 0 にして枠の幅に収める(NO_WIDE)。
 * 入るかは、いつも列の幅に置いて横にあふれるかで測る(広げた幅で測ると、広げる → 入る → 戻す → あふれる を繰り返す)。
 * 測るのは描く前(useLayoutEffect)で、測る間だけ列の幅にしてすぐ戻すので、画面には出ない。測り直すのは外の箱の幅(画面の幅・列の幅・空き)と、中身の大きさや描き替え(折り返すの切り替えなど)があったとき。
 * 画像の写し台(列の外に描く)では列の幅のまま。
 */
function Wide({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const el = inner.current
    if (!el || !outer.current) return
    const measure = () => {
      const was = el.style.width
      el.style.width = COLUMN_W
      // 横に送る枠(差分の片側・コードの pre)のどれかがあふれるか。全部の要素を見ると、長い差分では字のトークンの数だけ計算し直す
      const over = [...el.querySelectorAll<HTMLElement>("[data-diff-pane], pre")].some(
        (e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1,
      )
      el.style.width = was
      setWide(over)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(outer.current)
    ro.observe(el)
    // 中身の描き替え(差分の「折り返す」の切り替えなど)。広げた幅のままだと大きさが変わらず、ResizeObserver が知らせないことがある
    const mo = new MutationObserver(measure)
    mo.observe(el, { childList: true, subtree: true })
    // 等幅の字の読み込みで行の幅が変わる
    void document.fonts?.ready.then(measure)
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [])
  return (
    // 紙は画面の空きと関係がないので、列の幅で刷る
    <div ref={outer} data-wide className="-mr-(--wide-r,0px) -ml-(--wide-l,0px) pointer-events-none flex [justify-content:var(--wide-justify,center)] print:mx-0">
      <div ref={inner} data-wide-on={wide || undefined} className="pointer-events-auto relative z-[1] max-w-full print:w-full!" style={{ width: wide ? "100%" : COLUMN_W }}>
        {children}
      </div>
    </div>
  )
}

/**
 * 文書のブロック。headIds がないのは、比較の左右の中に入れ子で描くブロック。
 * 入れ子の文の見出しは目次の項目ではない(outline は文書の一番上の段の見出しだけを数える)ので、目次の送り先の印を付けない
 */
function SiteCard({ block: b }: { block: Extract<DocBlock, { type: "preview" }> }) {
  const meta = useSpecData().previews?.[b.url]
  const url = URL.parse(b.url)
  if (!url || url.protocol !== "https:" || url.username || url.password) return <p>サイトのURLを確認してください</p>
  const description = b.description || meta?.description
  return (
    <a
      data-block="preview"
      href={url.href}
      target="_blank"
      rel="noreferrer"
      className="my-6 flex flex-wrap items-center gap-4 rounded-xl border border-line bg-panel p-4 wrap-anywhere hover:border-line-2"
    >
      {meta?.image && /^data:image\/(png|jpeg|webp);base64,/.test(meta.image) && <img src={meta.image} alt="" className="w-72 max-w-full rounded-lg object-contain" />}
      <div className="grid min-w-0 flex-1 basis-52 gap-1">
        <strong>{b.title || meta?.title || url.hostname}</strong>
        {description && <span className="text-sm">{description}</span>}
        <span className="text-xs text-muted-foreground">{url.host} ↗</span>
      </div>
    </a>
  )
}
// 図になる部品(Part)を足す・包み方を変えるときは、描かずに図を求める lib/figures の figureParts も同じ対応に直す(devview image の図の一覧と番号)
export function Block({ block: b, headIds }: { block: DocBlock; headIds?: string[] }) {
  const { planOf, assumptions } = useContext(DocPlanCtx)
  const nested = (x: DocBlock) => <Block block={x} />
  switch (b.type) {
    case "md":
      return headIds ? <Markdown text={b.text} doc headIds={headIds} /> : <Markdown text={b.text} />
    case "arch":
      return b.inline !== undefined ? <InlineFigure text={b.inline} ids={b.ids} /> : <DataArch ids={b.ids} />
    case "chart":
      return (
        <Part name="chart" label={chartLabel(b.chart)} className="leading-normal">
          <ChartBlock chart={b.chart} />
        </Part>
      )
    case "trace":
      return <TracePart spans={b.spans} />
    case "figure":
      return (
        <Part name={b.figure.kind} label={FIGURE_LABEL[b.figure.kind]} className="leading-normal">
          <Figure figure={b.figure} />
        </Part>
      )
    case "er":
      return <ErBlock ids={b.ids} />
    case "diff":
      return (
        <Part name="diff" label="差分" className="leading-normal">
          <Wide>
            <CodeBlock code={b.code} />
          </Wide>
        </Part>
      )
    case "code":
      // なくした象限図は、以前の文書を開いても図の代わりに案内の文だけを出す(点の位置は書き手が決めた 0〜1 で、表にしても読み手の材料にならない)
      if (liveFence(b.lang)) return <Live lang={b.lang} text={b.text} />
      if (b.lang === "quadrant") return <Markdown text={`> [!NOTE]\n> ${QUADRANT_GONE}`} />
      return (
        <Part name="code" label="コードブロック">
          <Wide>
            <CodeFence lang={b.lang} text={b.text} highlight={b.highlight} />
          </Wide>
        </Part>
      )
    case "list":
      return <ListPart what={b.what} plan={planOf(b)} />
    case "timeline":
      return (
        <Part name="timeline" label="タイムライン">
          <Timeline items={b.items} />
        </Part>
      )
    case "states": {
      const part = (
        <Part name="states" label="状態遷移図" className="leading-normal">
          {/* 結んだ列(column:)のチップは、図の題として枠の左上に置く。押すとその列のテーブルへ移る(列の札から図へ移るのと対になる) */}
          <StateDiagram
            edges={b.edges}
            corner={
              b.column && (
                <div data-states-column-chip className="flex">
                  <ColumnLink id={b.column} />
                </div>
              )
            }
          />
        </Part>
      )
      return b.column ? <div {...{ [STATES_COLUMN_ATTR]: b.column }}>{part}</div> : part
    }
    case "tree":
      return (
        <Part name="tree" label="ファイルツリー">
          <FileTree items={b.items} />
        </Part>
      )
    case "stats":
      return (
        <Part name="stats" label="指標のカード" className="leading-normal">
          <Stats items={b.items} />
        </Part>
      )
    case "compare":
      return (
        <Part name="compare" label="前後の比較" className={cn("@container/compare", NO_WIDE)}>
          <p className="mb-3 text-sm font-medium">{b.condition}</p>
          <Compare heads={b.heads} parts={b.parts} block={nested} />
        </Part>
      )
    case "image-notes":
      return <ImageNotes alt={b.alt} path={b.path} notes={b.notes} />
    case "select":
      return <SelectBlock block={b} />
    case "preview":
      return <SiteCard block={b} />
    case "calendar":
      return <CalendarBlock key={JSON.stringify(b)} data={b} />
    case "progress":
      return (
        <Part name="progress" label="進捗ボード" className="leading-normal">
          <Progress board={b} />
        </Part>
      )
    case "gantt":
      return (
        <Part name="gantt" label="ガントチャート" className="leading-normal">
          <Gantt gantt={b.gantt} />
        </Part>
      )
    case "journey":
      return (
        <Part name="journey" label="ユーザージャーニー" className="leading-normal">
          <Journey journey={b.journey} />
        </Part>
      )
    case "gitgraph":
      return (
        <Part name="gitgraph" label="ブランチ図" className="leading-normal">
          <GitGraph git={b.git} />
        </Part>
      )
    case "embed":
      return <Embeds plan={planOf(b)} />
    case "assumptions":
      // 前提は最初の置き場所にだけ出す(2つ目からは同じ前提が重なるだけ。check が知らせる)
      return b === assumptions ? <Assumptions /> : null
  }
}

// 画像の写し台と拡大画面でも本文で選んだ期間を使う。
function CalendarBlock({ data }: { data: CalendarData }) {
  const [view, setView] = useState({ mode: data.mode, focus: data.focus })
  return (
    <Part name="calendar" label="カレンダー" className="leading-normal">
      <Calendar data={data} {...view} change={(mode, focus) => setView({ mode, focus })} />
    </Part>
  )
}

/**
 * 選んで見る(```select 題)。同じ部品の変わり種や案A・案Bを同じ場所に置き、上のボタンで選んだ項目だけを描く
 * (選ばれていない項目は描かないので、図の配置は選んだときに初めて計算する)。
 * ボタンは上のバーの文書の切り替えと同じ部品(PickMenu)。通常の文書は最初の項目から、ガイドでは URL で指定した見本から開く。
 * 枠は付けない: 項目の中の部品がそれぞれの枠と図の操作(画像のコピー・保存・大きく見る)を持ち、操作は今選んでいる項目の部品に効く
 */
function SelectBlock({ block: b, selection }: { block: Extract<DocBlock, { type: "select" }>; selection?: ExampleSelection }) {
  const { model } = useSpecData()
  const [k, setK] = useState(() =>
    Math.max(
      0,
      b.items.findIndex((item) => item.name === selection?.initial),
    ),
  )
  const { planOf } = useContext(DocPlanCtx)
  const [reset, refresh] = useState(0)
  const refs = useMemo(() => b.items.map((x) => itemRefs(model, x.parts, planOf)), [b, model, planOf])
  const staged = useContext(StagedCtx) !== null
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // 画面外の写しが移動先を引き受けると、表示中の文書でページが切り替わらない。
    if (staged) return
    return onReveal((id) => {
      const at = refs.findIndex((r) => r.has(id))
      if (at < 0) return false
      // 移る側がすぐ行き先を探せるよう、同期で描き直す
      flushSync(() => {
        setK(at)
        refresh((n) => n + 1)
      })
      return true
    })
  }, [refs, staged])
  useEffect(() => {
    if (staged) return
    return onChoose(
      () => root.current,
      (i) =>
        flushSync(() => {
          setK(i)
          refresh((n) => n + 1)
        }),
    )
  }, [staged])
  const item = b.items[k] ?? b.items[0]
  if (!item) return null
  if (b.presentation) {
    const View = b.presentation === "deck" ? Deck : Directory
    return (
      <div ref={root} data-block={b.presentation} data-select-item={item.name} data-select-count={b.items.length} data-select-index={b.items.indexOf(item)} className="mt-7 mb-6">
        <View
          key={reset}
          // 一覧は初期表示だけ。文中リンクや画像保存でページを指定されたら、その1枚を描く。
          data={reset && b.overview ? { ...b, overview: false } : b}
          index={b.items.indexOf(item)}
          pick={(i) => {
            keepTop(root.current)
            setK(i)
          }}
          render={(x) => <Block block={x} />}
        />
      </div>
    )
  }
  return (
    // data-select-count・data-select-index は、devview image が項目を順に選んで図を集めるのに使う(lib/capture)
    <div ref={root} data-block="select" data-select-item={item.name} data-select-count={b.items.length} data-select-index={k} className="mt-7 mb-6">
      {/* ghost のボタンの文字を本文の左端にそろえる(ボタンの内側の余白の分だけ左へ出す) */}
      <div className="-ml-2.5 flex">
        <PickMenu
          label={b.title ? `${b.title}を選ぶ` : "見る項目を選ぶ"}
          prefix={selection?.heading === b.title ? undefined : b.title || undefined}
          value={String(k)}
          options={b.items.map((x, i) => ({ id: String(i), label: x.name }))}
          onPick={(id) => {
            if (Number(id) === k) return
            keepTop(root.current)
            setK(Number(id))
            selection?.pick(b.items[Number(id)].name)
          }}
        />
      </div>
      <div key={k} className="[&>:first-child]:mt-2 [&>:last-child]:mb-0">
        {item.parts.map((x, i) => (
          <Block key={i} block={x} />
        ))}
      </div>
    </div>
  )
}

/** 埋め込みと一覧は、手順のまとめ方・同じ表の見出し・図の操作の置き方を共有する。 */
function Cards({ ids, stories, at }: { ids: string[]; stories: Plan["stories"]; at: number }) {
  return (
    <EndpointGroup ids={ids}>
      <CardGroupProvider ids={ids}>
        {ids.map((id, k) => {
          const card = <Embed id={id} story={stories.get(id)} />
          return k === at ? <Fragment key={id}>{card}</Fragment> : <NoTools key={id}>{card}</NoTools>
        })}
      </CardGroupProvider>
    </EndpointGroup>
  )
}

function EmbedGroup({ ids, stories }: { ids: string[]; stories: Plan["stories"] }) {
  const { model } = useSpecData()
  const at = firstFigure(model, ids, stories)
  return (
    <Part name="embed" id={ids.join(" ")} items={at < 0 ? [] : ids} className="text-sm leading-normal [&>*:last-child]:mb-0">
      <Cards ids={ids} stories={stories} at={at} />
    </Part>
  )
}

function Embeds({ plan }: { plan: Plan }) {
  const { groups, stories, again } = plan
  return (
    <>
      <DrawnChips ids={again} />
      {groups.map((g) =>
        g.kind === "arch" ? (
          <DataArch key={g.ids.join(" ")} ids={g.ids} />
        ) : g.kind === "er" ? (
          <ErBlock key={g.ids.join(" ")} ids={g.ids} />
        ) : (
          <EmbedGroup key={g.ids.join(" ")} ids={g.ids} stories={stories} />
        ),
      )}
    </>
  )
}

/** ID の種類に合わせた部品。どれも詳しい中身を最初から全部出す(押して開く所は作らない) */
function Embed({ id, story }: { id: string; story?: StoryPlan }) {
  const { model } = useSpecData()
  const s = model.spec
  const focus = s.review?.focus.find((x) => x.id === id)
  if (focus) return <FocusCard f={focus} />
  const ref = model.refs.get(id)
  if (!ref) return null
  switch (ref.kind) {
    case "endpoint":
      return <EndpointCard e={model.endpoints.get(id)!} />
    case "table":
      return <TableCard t={s.data.tables.find((t) => t.name === id)!} />
    case "bucket":
      return <BucketCard b={s.data.buckets.find((b) => b.name === id)!} />
    case "impact":
      return <ImpactCard impact={model.impacts.get(id)!} />
    case "story":
    case "flow":
      return <StoryFlow id={id} story={story} />
    case "view":
      return (
        <div className="mb-5">
          <ViewBody view={s.views.find((v) => v.id === id)!} />
        </div>
      )
    case "decision":
      return <DecisionCard id={id} />
    case "question":
      return <QuestionCard id={id} />
    case "model":
      return <BoxDiagram id={id} />
  }
}

/**
 * スナップショットの図(view)を描くデータ。前の図を元に差だけを書いた図(base)は、元の図に差を重ねたテーブルにする。
 * 文書のデータと図ごとに1つだけ作る(モーダルや縮図の吹き出しは開くたびに描き直すが、同じデータなら構成図の配置を使い回せるように。ArchCanvas の layoutOnce)
 */
const viewSpecs = new WeakMap<Spec, WeakMap<View, { tables: ReturnType<typeof viewTables>; scoped?: DrillSpec }>>()
function viewSpec(model: Model, view: View) {
  const s = model.spec
  const byView = viewSpecs.get(s) ?? new WeakMap()
  viewSpecs.set(s, byView)
  const hit = byView.get(view)
  if (hit) return hit
  const tables = view.ids ? [] : viewTables(s, view)
  let scoped: DrillSpec | undefined
  if (!view.ids) {
    const comps = view.components ?? []
    const own = new Set(comps.map((c) => c.id))
    // ストアの名前とアイコンは、この図のコンポーネントになければデータのコンポーネントから引く
    const components = [...comps, ...s.components.filter((c) => !own.has(c.id) && tables.some((t) => t.store === c.id))]
    const zoneIds = new Set(view.zones?.map((z) => z.id))
    const zones = [...(view.zones ?? []), ...s.zones.filter((z) => !zoneIds.has(z.id) && comps.some((c) => c.zone === z.id))]
    scoped = { ...s, zones, components, connections: view.connections ?? [], data: { tables, buckets: [] } }
    // 子(parent)のある段階の図も、全体の図と同じく子を親の箱に畳む(archView)。降りる先は文書の親の中身の図
    const folded = archView(scoped, [])
    if (folded) {
      const parents = parentIds(scoped)
      scoped = {
        ...scoped,
        components: folded.components,
        connections: folded.connections,
        zones: folded.zones,
        drillable: folded.components.filter((c) => parents.has(c.id) && model.drills.has(c.id)).map((c) => c.id),
      }
    }
  }
  const out = { tables, scoped }
  byView.set(view, out)
  return out
}

/**
 * 段階に添付した図(view)の中身。モーダルと、```devview V-1 で文書に置いたときに描く。
 * ID の並びなら文書に置いたときと同じ部品で、スナップショットならその時点のテーブル(ER図)と構成(構成図)を、データとは別の1枚として描く。
 * テーブルは change・before をそのまま渡すので、変更前後の色は文書の ER図と同じになる
 */
function ViewBody({ view }: { view: View }) {
  const { model } = useSpecData()
  const { tables, scoped } = viewSpec(model, view)
  // 添付の図はその時点の1枚なので、文書の前に出た要素もチップにせず描く
  const plan = useMemo(() => planEmbed(model, view.ids ?? []), [model, view.ids])
  if (!scoped) return <Embeds plan={plan} />
  const archIds = (view.components ?? []).map((c) => c.id)
  return (
    <ScopedSpec spec={scoped}>
      {archIds.length > 0 && (
        <div data-block="arch" className="mb-6">
          <ArchCanvas highlight={[]} />
        </div>
      )}
      {tables.length > 0 && (
        <div data-block="er">
          {archIds.length > 0 ? (
            <NoTools>
              <ErDiagram tables={tables} />
            </NoTools>
          ) : (
            <ErDiagram tables={tables} />
          )}
        </div>
      )}
    </ScopedSpec>
  )
}

/** 判断。何を選んだか・なぜ・見送った案 */
function DecisionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const d = model.decisions.get(id)!
  return (
    <DocumentItem id={id} title={d.title}>
      <div className="grid max-w-prose gap-2 text-sm">
        {d.why && (
          <p className="text-base leading-relaxed">
            <Prose text={d.why} />
          </p>
        )}
        {/* 見送った案は、未決事項の「案1」と同じく小さな字の札を頭に置いて並べる(太字のラベルとコロンは、本文より強く見えて選んだ案と取り違える) */}
        {d.alt && (
          <p data-alt className="flex items-baseline gap-2 text-muted-foreground">
            <span className="flex-none text-fine text-faint">見送った案</span>
            <span>
              <Prose text={d.alt} />
            </span>
          </p>
        )}
      </div>
    </DocumentItem>
  )
}

function QuestionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const group = useId()
  const q = model.questions.get(id)!
  if (!useQuestionVisible(q)) return null
  // 推す案の番号が案の数を超える(check が知らせる)ときは、推す案はないものとして理由だけを出す
  const rec = q.recommend && q.recommend <= q.options.length ? q.recommend : undefined
  const metrics = visibleMetrics(q)
  const table = metrics.length > 0 && q.options.length > 0
  return (
    <DocumentItem id={id} tone="warn" title={<Prose text={q.text} />}>
      <div className="grid min-w-0 gap-4">
        {/* 推す案の1文は案を並べた後に置く(先に「案1 を推す」と読んでも、案1 が何かはまだ読んでいない) */}
        {table ? (
          <OptionTable group={group} q={q} metrics={metrics} />
        ) : (
          q.options.length > 0 && (
            <ol className="grid gap-4">
              {q.options.map((o, i) => (
                <li key={i} data-option={rec === i + 1 ? "recommend" : ""} className="grid content-start gap-y-1 text-sm">
                  <Choice group={group} q={q} index={i}>
                    <span className="flex items-baseline gap-2 text-base">
                      <OptionNo n={i + 1} />
                      <OptionName>{o.title}</OptionName>
                    </span>
                  </Choice>
                  <ProsCons pros={o.pros} cons={o.cons} />
                </li>
              ))}
            </ol>
          )
        )}
        {(rec || q.reason) && (
          <p data-reason className="text-base leading-relaxed">
            {rec && <>案{rec} を推す。</>}
            {q.reason && <Prose text={q.reason} />}
          </p>
        )}
        {(q.owner || q.due) && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {q.owner && (
              <span data-owner>
                <span className="text-muted-foreground">{q.survey ? "回答者" : "決める人"}</span> {q.owner}
              </span>
            )}
            {q.due && (
              <span data-due>
                <span className="text-muted-foreground">期限</span> {q.due}
              </span>
            )}
          </p>
        )}
        <AnswerBox q={q} />
      </div>
    </DocumentItem>
  )
}

/** 案の番号。推す案の1文や本文から「案2」と指すための名前 */
function OptionNo({ n }: { n: number }) {
  return <span className="flex-none text-muted-foreground">案{n}</span>
}

/** 案の名前。推す案かどうかで見た目を変えない(推す案は未決事項の文の下の1文で言う) */
function OptionName({ children }: { children: string }) {
  // 案の名前は語の切れ目で折る(1文字ずつ折れる日本語は「オンデマンドのま/ま」のように語の途中で切れる)
  return (
    <span data-option-name className="font-medium [word-break:auto-phrase]">
      {children}
    </span>
  )
}

/**
 * 案の長所(＋)と短所(−)。記号の形で見分けられ、色は補助。
 * 読み上げでは記号を読ませず「長所」「短所」の言葉を見えない文字で添える(role のない span の aria-label は読まれない)
 */
function ProsCons({ pros, cons }: { pros?: string; cons?: string }) {
  // 記号は同じ幅の列に置き、＋と−の幅の違いで文の頭がずれないようにする(折り返した行も文の頭に揃う)。
  const line = (mark: string, tone: string, label: string, text?: string) =>
    text ? (
      <span className="grid grid-cols-[1em_minmax(0,1fr)] items-baseline gap-x-1.5">
        <span aria-hidden="true" className={cn("text-center", tone)}>
          {mark}
        </span>
        <span>
          <span className="sr-only">{label}</span>
          <Prose text={text} />
        </span>
      </span>
    ) : null
  return (
    <>
      {line("＋", "text-new", "長所", pros)}
      {line("−", "text-err", "短所", cons)}
    </>
  )
}

/**
 * 案を数で比べる表。行が案、列が項目(案が増えても行が増えるだけで、推す案が画面の外に出ない。案の長所・短所も行の名前の下に入り、案の情報が1か所にまとまる)。
 * 数は右揃え・桁区切り・等幅の数字で桁をそろえる(差の大きさは桁で読める)。良し悪しは数の太さだけで示す(良い向き better、既定は小さいほど良い。並んだら全部)。
 * 数の下に大きさの棒を置かない(小さいほど良い列では、いちばん長い棒がいちばん悪い値になり、棒の長さと良し悪しの向きが列ごとに逆に読める)。
 * 緑は文書全体で「新規」の意味なので使わない。良い向きは、既定と違う「多いほど良い」の列だけ見出しに書く
 * (全部の列に書くと、同じ言葉が並んで見出しの高さの半分を占める。月額・工数・遅延のように、比べる数の多くは少ないほど良い)
 */
function OptionTable({ group, q, metrics }: { group: string; q: Question; metrics: Question["metrics"] }) {
  const cols = metrics.map((m) => {
    const nums = q.options.map((o) => o.values?.[m.name]).filter((v): v is number => v !== undefined)
    // 向きを書かなければ小さいほど良い(コンポーネントの量と同じ。月額・工数・遅延など、比べる数の多くがそうなので)
    const best = new Set(nums).size > 1 ? ((m.better ?? "lower") === "lower" ? Math.min(...nums) : Math.max(...nums)) : undefined
    return { best }
  })
  return (
    // 項目が多くて列に入らないときだけ横に送る(続きがあることは HScroll の送るボタンで示す)
    <HScroll>
      <table data-option-table className="w-full text-sm">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-0">
              <span className="sr-only">案</span>
            </TableHead>
            {metrics.map((m) => (
              <TableHead key={m.name} data-metric-head={m.name} className="px-2 text-right align-bottom font-normal whitespace-normal [word-break:auto-phrase] last:pr-0">
                <span className="block text-sm font-medium text-ink">{m.name}</span>
                {m.unit && <span className="block text-fine">{m.unit}</span>}
                {m.better === "higher" && <span className="block text-fine whitespace-nowrap">多いほど良い</span>}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.options.map((o, i) => (
            <TableRow key={i} data-option-row={i + 1}>
              {/* 案の列は 16rem を取り、残りを数の列で分ける(取らないと、入らない分を案の列が全部引き受けて、名前と長所・短所が文節ごとに折れる)。
                入らなければ表ごと横に送る */}
              <TableCell className="min-w-[16rem] pl-0 text-sm [word-break:auto-phrase]">
                <Choice group={group} q={q} index={i}>
                  <span className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2">
                    <OptionNo n={i + 1} />
                    <span className="grid justify-items-start gap-0.5">
                      <OptionName>{o.title}</OptionName>
                      <ProsCons pros={o.pros} cons={o.cons} />
                    </span>
                  </span>
                </Choice>
              </TableCell>
              {metrics.map((m, k) => {
                const v = o.values?.[m.name]
                const best = v !== undefined && v === cols[k].best
                return (
                  <TableCell key={m.name} data-metric-cell={m.name} data-best={best ? "" : undefined} className="px-2 last:pr-0">
                    {v === undefined ? (
                      <span data-num className="block text-right text-faint">
                        —
                      </span>
                    ) : (
                      <span data-num className={cn("block text-right text-base whitespace-nowrap tabular-nums", best && "font-bold")}>
                        {v.toLocaleString("ja-JP")}
                      </span>
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </table>
    </HScroll>
  )
}

/** ストーリーの見出し(誰が・何をしたいか・なぜ)と受け入れ条件 */
function StoryHead({ st }: { st: Story }) {
  return (
    <DocumentItem id={st.id} title={st.want}>
      <div data-story-head className="grid gap-3 text-sm">
        <p className="text-muted-foreground">{st.who}</p>
        {st.why && (
          <p>
            <Prose text={st.why} />
          </p>
        )}
        {st.acceptance.length > 0 && (
          <div data-acceptance className="grid gap-1">
            <span className="font-medium">受け入れ条件</span>
            <Checks items={st.acceptance} />
          </div>
        )}
      </div>
    </DocumentItem>
  )
}

/**
 * 受け入れ条件までを本文として読み切れるようにし、手順図は単独で置いたときと同じ枠に分ける。
 * ストーリーの ID ならその手順図をすべて、手順図の ID ならその手順図だけを描く。どのストーリーにも属さない手順図は、ストーリーの見出しなしで図だけ
 */
function StoryFlow({ id, story }: { id: string; story?: StoryPlan }) {
  const { model } = useSpecData()
  const st = model.stories.get(id)
  const { chips, fresh } = story ?? { chips: [], fresh: [model.flows.get(id)!] }
  return (
    <>
      {st && <StoryHead st={st} />}
      {chips.length > 0 && (
        <div className={cn(chipsClass, "mb-5")}>
          {chips.map((f) => (
            <RefChip key={f.id} id={f.id} />
          ))}
        </div>
      )}
      {/* 操作のボタンは図にだけ付けるので、最初に描く手順図の見出しの行に置く(ストーリーの見出しは文なので付けない。手順図を描かないストーリーには出さない) */}
      {fresh.map((f, i) => (
        <Card key={f.id}>
          {i > 0 ? (
            <NoTools>
              <FlowBlock flow={f} />
            </NoTools>
          ) : (
            <FlowBlock flow={f} />
          )}
        </Card>
      ))}
    </>
  )
}

/**
 * 一覧(```devview <種類>)。その種類の要素を、文書に埋め込んだときと同じ詳しい部品で全部並べる。実装レビューは結果の一覧。
 * ストーリーは手順図ごと出す(どのストーリーにも属さない手順図は単独で)
 */
function ListBlock({ what, ids, stories, at }: { what: ListKind; ids: string[]; stories: Plan["stories"]; at: number }) {
  const { model } = useSpecData()
  const shared = useMemo(() => sharedAccess(ids.flatMap((id) => model.spec.data.tables.filter((t) => t.name === id))), [ids, model.spec.data.tables])
  if (what === "review") return <ReviewList />
  return (
    <div>
      {shared && (
        <p data-shared-access className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="text-xs text-muted-foreground">全テーブルを読み書き</span>
          {shared.map((a) => (
            <RefChip key={a} id={a} />
          ))}
        </p>
      )}
      {/* 操作のボタンは1つの部品に1組。図を描く最初の要素の見出しの行に置く(firstFigure) */}
      <SharedAccess value={shared}>
        <Cards ids={ids} stories={stories} at={at} />
      </SharedAccess>
    </div>
  )
}

/** 一覧の部品。並べる要素(ids)が図(ストーリー・手順図など)だけなら、図の操作のボタンを付ける(Part の items) */
function ListPart({ what, plan }: { what: ListKind; plan: Plan }) {
  const { model } = useSpecData()
  // 前に描いた要素はチップにして、残りを一覧の部品にする(planDoc)
  const { again, groups, stories } = plan
  const ids = groups[0]?.ids ?? []
  const at = firstFigure(model, ids, stories)
  return (
    <>
      <DrawnChips ids={again} />
      {(what === "review" || ids.length > 0) && (
        <Part name="list" label={LIST_KINDS[what]?.label ?? "一覧"} items={at < 0 ? [] : ids} className="text-sm leading-normal">
          <ListBlock what={what} ids={ids} stories={stories} at={at} />
        </Part>
      )}
    </>
  )
}

// 拡大と画像保存では Part の中身を別に描画するため、表示の選択は外で共有する。
function TracePart({ spans }: { spans: Span[] }) {
  const [showBreakdown, setBreakdown] = useState(false)
  return (
    <Part name="trace" label="トレース" className="leading-normal">
      <Trace spans={spans} showBreakdown={showBreakdown} setBreakdown={setBreakdown} />
    </Part>
  )
}

/**
 * 埋め込んだ部品の包み。図(FIGURES)には、枠の内側の右上に操作のボタンを付ける(FigureTools。ボタンは図が自分の一番上の行に置く)。
 * className は文書の中とオーバーレイの中の両方の中身に効く。id は部品に書いた要素の ID(devview image で部品を選ぶのに使う)。
 * 要素の題(図の題・判断の題・部品の名前など)は data-part-title に入れ、画像のファイル名と、label を省いた部品のボタンの名前にする(内部の ID を見せない)。
 * 本文の図は縮図なので、縮図を押したとき(と手順図の再生・検索で手順を選んだとき)も大きく見る画面を開く(ExpandCtx。開くときの頼みは intent)。
 * 印刷では部品の途中でページを切らない(図が2ページに割れると全体が見えない。1ページより長い部品はブラウザが切る)
 */
/** 図1点の書き出し(lib/only)で、書き出す部品の中か。中の部品(添付の図の中の構成図など)は、当たらなくても書き出す図の一部なので描く */
const InsideShown = createContext(false)

function Part(props: { name: string; label?: string; id?: string; items?: string[]; className?: string; children: ReactNode }) {
  const inside = useContext(InsideShown)
  if (!inside && !shown(props.name, props.id)) return <PartShell {...props} />
  return (
    <InsideShown value>
      <FullPart {...props} />
    </InsideShown>
  )
}

/**
 * 図1点の書き出し(lib/only)で、書き出さない部品の空の包み。図の一覧と名前が変わらないよう、Part と同じ印と余白だけを持つ。
 * data-capture-shell は、書き出す図がこの中に入っていて描かれなかったことを CLI が知るため(そのときは文書全体を開き直す)
 */
function PartShell({ name, id, items, className }: { name: string; id?: string; items?: string[]; className?: string }) {
  const { model } = useSpecData()
  return (
    <div
      data-block={name}
      data-figure-part={isFigurePart(model, name, id, items) || undefined}
      data-part-id={id || undefined}
      data-part-title={id ? partTitle(model.refs, id) : undefined}
      data-capture-shell=""
      className={cn("relative mt-7 mb-6", className)}
    />
  )
}

function FullPart({ name, label, id, items, className, children }: { name: string; label?: string; id?: string; items?: string[]; className?: string; children: ReactNode }) {
  const { model } = useSpecData()
  const root = useRef<HTMLDivElement>(null)
  const partEl = useCallback(() => root.current, [])
  const title = id ? partTitle(model.refs, id) : undefined
  const figure = isFigurePart(model, name, id, items)
  const heading = label ?? (id && partTitle(model.refs, id, true)) ?? id ?? name
  // 開いているときの頼み(null なら閉じている)
  const [intent, setIntent] = useState<OpenIntent | null>(null)
  const open = useCallback((i?: OpenIntent) => setIntent(i ?? {}), [])
  // 大きく見る画面の中から文書のほかの所へ移るときは閉じる(leaveOverlays)
  useEffect(() => onLeaveOverlays(() => setIntent(null)), [])
  // 写し台(画像のための描き直し)。図の画像と、ページ全体の画像(図でない部品も、見ている画面の幅によらない決まった幅で描き直す)に使う
  const stage = useCaptureStage(root, children, className)
  return (
    <div
      ref={root}
      data-block={name}
      data-figure-part={figure || undefined}
      data-part-id={id || undefined}
      data-part-title={title}
      className={cn("relative mt-7 mb-6 print:break-inside-avoid", className)}
    >
      {stage}
      {/* 図でない部品の中の縮図(API やイベントを並べた中の手順図など)も、押すと大きく見る画面で開く */}
      <ExpandCtx value={open}>
        {figure ? (
          <FigureTools label={heading} part={root} onExpand={open}>
            {children}
          </FigureTools>
        ) : (
          // 図でない部品の中の図には、外の部品のボタンを置かない
          <NoTools>{children}</NoTools>
        )}
      </ExpandCtx>
      <ExpandOverlay label={heading} className={className} open={intent !== null} onOpenChange={(o) => setIntent(o ? {} : null)} intent={intent} part={figure ? partEl : undefined}>
        {children}
      </ExpandOverlay>
    </div>
  )
}

/** ER図。テーブル名を書けばそのテーブルだけ、なければすべて */
function ErBlock({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  const all = model.spec.data.tables
  const tables = ids.length ? all.filter((t) => ids.includes(t.name)) : all
  return (
    <Part name="er" label="ER図" id={ids.join(" ")} className="text-sm leading-normal">
      <ErDiagram tables={tables} />
    </Part>
  )
}
