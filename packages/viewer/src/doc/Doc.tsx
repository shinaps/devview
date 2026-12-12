import {
  allBlocks,
  archView,
  QUADRANT_GONE,
  embedGroups,
  parentIds,
  FIGURE_LABEL,
  LIST_KINDS,
  parseDoc,
  parseInlineSpec,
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
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Card, Checks, chipsClass, CodeBlock, ColumnLink, HScroll, ItemHead, itemBody, RefChip, RowId, STATES_COLUMN_ATTR } from "../components/parts"
import { CodeFence } from "../components/CodeFence"
import { Toc } from "../components/Shell"
import { assumptionsEnd, ASSUMPTIONS_HEAD, autoSections, docText, outline, QUESTIONS_HEAD } from "../lib/doc"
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
import { COLUMN_REM, REM } from "../lib/measure"
import { keepTop, useKeepCenter } from "../lib/keepCenter"
import { storage } from "../lib/storage"
import { OrientKeyCtx } from "../lib/overlay"
import { ExpandCtx, onLeaveOverlays, type OpenIntent } from "../lib/overlay"
import { BucketCard, CardGroupProvider, SharedAccess, sharedAccess, TableCard } from "./Data"
import { ArchCanvas, type DrillSpec } from "./ArchCanvas"
import { Compare, FileTree, Replies, Stats } from "./Blocks"
import { StateDiagram } from "./States"
import { ErDiagram } from "./Er"
import { ChartBlock, chartLabel, Trace } from "./Charts"
import { Timeline } from "./Timeline"
import { Gantt } from "./Gantt"
import { Journey } from "./Journey"
import { GitGraph } from "./GitGraph"
import { Figure } from "./figures"
import { ImpactCard } from "./Impacts"
import { FocusCard, ReviewList, ReviewSummary } from "./Review"
import { EndpointCard, EndpointGroup, RouteGraph, routeGraph } from "./Api"
import { FlowBlock } from "./Flow"
import { CopyMenu } from "../components/CopyMenu"
import { BoxDiagram } from "./BoxDiagrams"

/**
 * 画面そのもの。エージェントが人に見せたいことを読む順に書いた Markdown を上から描き、間に部品(API・テーブル・影響・レビューの注目点・
 * ストーリーと手順図・構成図・差分・一覧・タイムライン・状態遷移図・ファイルツリー・指標のカード・前後の比較)を埋め込む。部品は詳しい中身を最初から全部出し、押して開く所は作らない(文書だけで全部わかるように)。
 * 文は読みやすい幅で折り返し、部品は幅いっぱいに広げる。どちらも同じ左端から始める
 */
/**
 * 同じ要素のカード(ストーリー・手順図・API・テーブル・影響・判断・未決事項・レビューの注目点)は、文書の中で最初に出た所にだけ描き、2回目からはそこへのチップにする。
 * 同じカードが2回出ると文書が長くなり、読み手は2回目で前と何が違うのかを探してしまう(書き手は一覧を置いたとき、前に置いた要素を外さなくてよい)。
 * 値は、そのブロックより前に描いたカードの ID。ストーリーを描いたら、その手順図も描いたことにする(次のストーリーが同じ手順図を持っても描き直さない)。
 * 構成図・ER図・添付の図は、同じ要素を別の強調・別の時点で描く図なので数えない。大きく見る画面・添付の図のモーダルの中は文書の外なので空(全部描く)
 */
const NONE_DRAWN: ReadonlySet<string> = new Set()
const DrawnBefore = createContext(NONE_DRAWN)
const CARD_KINDS = new Set(["story", "flow", "endpoint", "table", "bucket", "impact", "decision", "question"])
/** カードとして描く要素か(レビューの注目点は refs にない) */
const isCard = (model: Model, id: string) => CARD_KINDS.has(model.refs.get(id)?.kind ?? "") || !!model.spec.review?.focus.some((f) => f.id === id)
/** その要素のカードを描くと、一緒に描かれる要素(ストーリーはその手順図も) */
const drawnWith = (model: Model, id: string) => (model.stories.has(id) ? [id, ...model.flowsOf(id).map((f) => f.id)] : [id])
/**
 * 並べた ID を、前に描いたカード(チップにする)と、ここで描くものに分ける。並べた中で同じ要素を2回書いたときも、2回目はチップにする。
 * 構成図・ER図にまとめる要素(カードでないもの)はいつも描く
 */
function splitDrawn(model: Model, before: ReadonlySet<string>, ids: string[]) {
  const seen = new Set(before)
  const again: string[] = []
  const fresh: string[] = []
  // 描く要素ごとの、それより前に描いたカード(ストーリーが、前のストーリーと同じ手順図をチップにするため)
  const beforeOf = new Map<string, ReadonlySet<string>>()
  for (const id of ids) {
    if (!isCard(model, id)) fresh.push(id)
    else if (seen.has(id)) again.push(id)
    else {
      fresh.push(id)
      beforeOf.set(id, new Set(seen))
      for (const x of drawnWith(model, id)) seen.add(x)
    }
  }
  return { again, fresh, seen, beforeOf }
}
/**
 * 並べた要素のうち、図を描く最初の要素の位置(図の操作のボタンはその要素の見出しの行に置く)。なければ -1(並べた部品を図として扱わない)。
 * ストーリーは手順図を描くときだけ図。手順図のないストーリーや、手順図を前に描いてチップにしたストーリーは、見出しと受け入れ条件の文だけになる
 */
function firstFigure(model: Model, ids: string[], beforeOf: Map<string, ReadonlySet<string>>) {
  return ids.findIndex(
    (id) => FIGURES.has(model.refs.get(id)?.kind ?? "") && (!model.stories.has(id) || model.flowsOf(id).some((f) => !(beforeOf.get(id) ?? NONE_DRAWN).has(f.id))),
  )
}
/** 並べた ID のうち、構成図・ER図にまとめる要素を除いたもの(図は数えない。つながったテーブルは前にカードで描いていても ER図に描く) */
function cardIds(model: Model, ids: string[]) {
  const inFigure = new Set(embedGroups(model.spec, ids).flatMap((g) => (g.kind === "arch" || g.kind === "er" ? g.ids : [])))
  return ids.filter((id) => !inFigure.has(id))
}
/** 一覧のブロックが並べる要素(ListPart と同じ)。ストーリーに属する手順図は、ストーリーと一緒に描くので外す */
function listIds(model: Model, what: ListKind) {
  if (what === "review") return []
  const inStory = new Set(model.spec.stories.flatMap((st) => model.flowsOf(st.id).map((f) => f.id)))
  return LIST_KINDS[what].ids(model.spec).filter((id) => model.refs.has(id) && !inStory.has(id))
}
/**
 * 並べるブロック(embed・一覧)ごとの、チップにする要素(again)・描く要素(fresh)・要素ごとのそれより前に描いたカード(beforeOf)と、
 * ブロックより前に描いたカード(before)。何をチップにし何を描くかは、ここで1度だけ決める(描く部品の側で決め直さない)
 */
type Plan = { before: ReadonlySet<string>; again: string[]; fresh: string[]; beforeOf: Map<string, ReadonlySet<string>> }
const planEmbed = (model: Model, before: ReadonlySet<string>, ids: string[]) => ({ before, ...splitDrawn(model, before, cardIds(model, ids)) })
const planList = (model: Model, before: ReadonlySet<string>, what: ListKind) => ({ before, ...splitDrawn(model, before, listIds(model, what)) })
/**
 * 文書全体の並べ方。ブロックを描く順(比較の左右・レビューへの対応の指摘と答えの中まで)にたどり、並べるブロックごとの Plan を決める。
 * 入れ子の中も数えないと、同じカードが対応の中で2回描かれる。
 * 前提を描くブロックは、上の段の最初の ```devview assumptions だけ(schema の autoSections と同じく上の段しか見ない。
 * 比較・対応の中の前提を数えると、終わりに足す前提の節と2回出たり、上の段の前提が入れ子の中の前提に負けて消えたりする)。
 * planOf は Doc が作ったブロックの Plan を返す。Plan のないブロックは Doc の外で描いたもので、黙って空の並びにせず落とす
 */
type DocPlan = { planOf: (b: DocBlock) => Plan; assumptions?: DocBlock }
function planDoc(model: Model, blocks: DocBlock[]): DocPlan {
  const plans = new Map<DocBlock, Plan>()
  let seen: ReadonlySet<string> = new Set()
  const walk = (b: DocBlock) => {
    if (b.type === "compare") b.parts.flat().forEach(walk)
    else if (b.type === "select") {
      // 項目はどれか1つだけを描く(並びではなく選ぶもの)。どの項目も select の前までに描いたカードから数え始め、
      // 項目どうしではチップにしない(前の項目のカードは、その項目を選んでいないときは描かれていない)。select の後ろは、どれかの項目で描いたカードを描いたことにする
      const start = seen
      const after = new Set(seen)
      for (const x of b.items) {
        seen = start
        x.parts.forEach(walk)
        seen.forEach((id) => after.add(id))
      }
      seen = after
    } else if (b.type === "replies") b.items.forEach((x) => [...x.quote, ...x.parts].forEach(walk))
    else if (b.type === "embed" || b.type === "list") {
      const plan = b.type === "embed" ? planEmbed(model, seen, b.ids) : planList(model, seen, b.what)
      plans.set(b, plan)
      seen = plan.seen
    }
  }
  blocks.forEach(walk)
  return { planOf: (b) => plans.get(b) ?? noPlan(), assumptions: blocks.find((b) => b.type === "assumptions") }
}
const noPlan = (): never => {
  throw new Error("並べるブロックの Plan がありません(文書の外で描いた)")
}
const DocPlanCtx = createContext<DocPlan>({ planOf: noPlan })

/** 前に描いたカードへのチップの行。カードの間と同じだけ下をあける */
function DrawnChips({ ids }: { ids: string[] }) {
  if (!ids.length) return null
  return (
    <p data-drawn-again className={cn(chipsClass, "mb-5")}>
      {ids.map((id) => (
        <RefChip key={id} id={id} />
      ))}
    </p>
  )
}

export function Doc() {
  const { model } = useSpecData()
  const f = model.spec.feature
  // 構成図に渡す強調の配列を、描き直しのたびに作り直さない(作り直すと配置し直しになる)
  const blocks = useMemo(() => parseDoc(docText(model.spec)), [model.spec])
  const plan = useMemo(() => planDoc(model, blocks), [blocks, model])
  // ビューアが足す節(見出しより前の未決事項・終わりの前提)。本文に見出しを出し、目次は outline が同じ規則で項目にする。終わりの前提は最初のページだけ
  const auto = useMemo(() => autoSections(model.spec, blocks, assumptionsEnd(model)), [model, blocks])
  // 見出しの id は目次と同じ outline で文書全体を通して決め、ブロックごとに渡す(同じ見出しが別のブロックにあっても一意になる)
  const heads = useMemo(() => outline(model), [model])
  const idsOf = (block: number | "end") => heads.filter((h) => h.block === block).map((h) => h.id)
  // ほかのページでは、題はそのページの題(文書の題はページの木の頭に出る)
  const sub = model.page ? model.pages.find((p) => p.id === model.page) : undefined
  // タブの題は文書の題にする(どの文書でも「devview」だと、複数の文書を開いたときに区別できない)
  useEffect(() => {
    document.title = `${sub ? `${sub.title} — ${f.title}` : f.title} — devview`
  }, [f.title, sub])
  // 本文の列を目次と並べて入らない幅まで広げたときは、目次の列を畳み、本文を画面の幅いっぱいまで使わせる
  const [folded, setFolded] = useState(false)
  return (
    // 目次は本文の列の右の縁のすぐ外に置き、列と一緒に動く(Column)。画面が狭いときと、本文の列を広げきったときは目次を畳む。
    // 大きく見る画面で選んだ図の向きは、文書ごとに覚える
    <OrientKeyCtx value={`devview:orient:${f.id}`}>
      <div className="@container/doc">
        <div data-doc-grid className="grid animate-page-in px-10 pt-9 pb-24 motion-reduce:animate-none max-md:px-4 max-md:pt-5 max-md:pb-12 print:p-0">
          <Column folded={folded} onFolded={setFolded} heads={heads}>
            <header className="mb-6">
              <BackButton />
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
            </article>
          </Column>
        </div>
        <ViewHost body={(v) => <ViewBody view={v} />} />
      </div>
    </OrientKeyCtx>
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

/** 本文の列の既定の幅(rem) */
const COL_DEFAULT = COLUMN_REM
const COL_MIN = 26
/** キーで本文の幅を変える1回の量(rem)。左右対称に広がるので、片側ずつ 1rem */
const COL_STEP = 2
const COL_KEY = "devview:column"
/**
 * 保存した幅(rem)。保存がないときと既定の幅のときは null(読み手が幅を選んでいない)。
 * 既定の幅は画面が狭いと目次の横に入らないが、選んでいない幅で目次を畳むと、誰も広げていないのに目次が消えるので、選んだ幅とは分ける
 */
const savedColumn = () => {
  const v = Number(storage.getItem(COL_KEY))
  return v >= COL_MIN && v !== COL_DEFAULT ? v : null
}
/** 本文の列の右の縁から目次までの間(rem)。列の幅の取っ手(縁の外 0.5〜1.5rem)が収まり、目次が列の続きに見える近さ */
const TOC_GAP = 2
/**
 * 目次の幅の下限(rem)。本文の列の右にこれだけ空かなければ目次を畳む(これより細いと、ふつうの見出しも何度も折り返して読めない)。
 * 目次の幅は、全部の項目が1行に入る幅まで右の空きを使って広げる
 */
const TOC_MIN = 13
/** 目次を出すときに本文の列の横で少なくとも使う幅(rem) */
const TOC_SPACE = TOC_MIN + TOC_GAP
/** 目次を出せる文書の枠の幅(px)。これより狭い枠では本文の列だけを見せる */
const TOC_DOC_MIN = 1100
/**
 * ドラッグで目次を畳む・出す境目の余裕(rem)。目次の横に入る幅をこれだけ越えたら畳み、これだけ下回ったら出す。
 * 境目ちょうどで指を止めると、畳むたびに枠が広がって境目を越え直し、目次が出入りを繰り返すため
 */
const FOLD_SLACK = 4
/**
 * 差分・コード(Wide)を本文の列の外へ広げるのに要る、列を中央に置いたときの片側の余白(rem)。余白がこれより狭い画面(既定の列で幅 1390px ほどまで)では列の幅のまま出す。
 * 目次のある文書は左にだけ広げ、差分はその分を左右で半分ずつ分けるので、これより狭いと差分の片側に増える字が長い識別子1つ(16字ほど)にも届かず、
 * 部品の端が文の端からずれる分だけ読みにくくなる。目次の幅や有無ではなく画面の余白で決める(文書によって、同じ画面で広がったり広がらなかったりしないように)
 */
const WIDE_MIN = 15

/**
 * 本文の枠の全幅(目次を畳んだときの列の上限)・目次を出せる広さか・目次の横に入る列の幅(px)。目次を出せない狭い枠と、目次のない文書では fits が null。
 * 畳むと列の親が広がるので、親の幅ではなく、グリッドの幅から目次の分を引いて出す(畳む前も後も同じ値になる)
 */
function measureArea(el: HTMLElement | null, hasToc: boolean) {
  const grid = el?.closest<HTMLElement>("[data-doc-grid]")
  if (!grid?.parentElement) return null
  const s = getComputedStyle(grid)
  const full = grid.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
  const wide = grid.parentElement.clientWidth >= TOC_DOC_MIN
  return { full, wide, fits: wide && hasToc ? full - TOC_SPACE * REM : null }
}

/**
 * 本文の列。文も図・表などの部品も、左右の端をこの幅に揃える(はみ出す部品が混ざると端がばらばらで読みにくい)。広く見たいときは列ごと広げる。
 * 差分とコードだけは、列の幅で行が入らず、列の外に使っていない空きがあれば、その空きの全部へ広げる(Wide)。行を折り返さず横に送るので、列の幅では行末が切れて、
 * 肝心の識別子が読めない。文は列の幅のままにする(行が長いと読みにくい)。
 * 列の左右の端をドラッグすると左右対称に幅が変わり(読み手が好みの行の長さにできる)、ダブルクリックで既定の幅に戻る。幅は次に開いたときも使う。
 * 目次の横に入らない幅まで広げると目次を畳み、本文は画面の幅いっぱい(左右の余白を除く)まで広がる。狭めて目次の横に入れば目次が戻る。
 * 開いたとき・画面の幅が変わったときも、保存した幅が目次の横に入るかで畳むかを決める(入らない幅は、その画面に入る最大で見せる)
 */
function Column({ children, folded, onFolded, heads }: { children: ReactNode; folded: boolean; onFolded: (folded: boolean) => void; heads: DocHeading[] }) {
  const [col, setColState] = useState(savedColumn)
  // 最新の幅。ドラッグの終わりに保存する値は、終わりの知らせを受けたときの描画が持つ col ではなくこれを読む
  //(最後の pointermove の幅がまだ描かれていないうちに離すと、1つ前の幅を保存してしまう)
  const latest = useRef(col)
  const setCol = (v: number | null) => {
    latest.current = v
    setColState(v)
  }
  const [dragging, setDragging] = useState(false)
  // 目次の全部の項目を1行で出したときの幅(px。目次がなければ 0)と、本文の枠の全幅(px)・目次を出せる広さか
  const [natural, setNatural] = useState(0)
  const [area, setArea] = useState<{ full: number; wide: boolean }>()
  // 取っ手の読み上げの幅の上限(rem)。目次を畳んで本文の枠いっぱいまで広げた幅
  const [maxCol, setMaxCol] = useState<number>()
  const box = useRef<HTMLDivElement>(null)
  // 幅を変えても、読んでいた所(画面の真ん中)を動かさない
  useKeepCenter(box)
  // ドラッグを始めたときの指の位置と列の幅。動かした分の2倍だけ幅を変える(左右対称に広がるので)
  const start = useRef<{ x: number; px: number } | null>(null)
  const measure = () => measureArea(box.current, natural > 0)
  // 指を離している間は、保存した幅が目次の横に入るかだけで決める(開き直したときと同じ結果になるように)。
  // 目次の横に入る幅で止めた列は境目ちょうどの値になるので、1px は入るとみなす
  useLayoutEffect(() => {
    if (dragging) return
    const doc = box.current?.closest("[data-doc-grid]")?.parentElement
    const settle = () => {
      const m = measureArea(box.current, natural > 0)
      onFolded(!!m && m.fits !== null && col !== null && col * REM > m.fits + 1)
      if (m) setMaxCol(Math.round(m.full / REM))
      setArea(m ? { full: m.full, wide: m.wide } : undefined)
    }
    settle()
    if (!doc) return
    const ro = new ResizeObserver(settle)
    ro.observe(doc)
    return () => ro.disconnect()
  }, [col, dragging, onFolded, natural])
  // 既定の幅に戻したときも既定の値を書く(読むときに「選んでいない」とみなす)
  const save = (v: number | null) => {
    try {
      storage.setItem(COL_KEY, String(v ?? COL_DEFAULT))
    } catch {
      // 保存先がいっぱいなどで保存できなくても、今の表示の幅は変わる
    }
  }
  // ドラッグの終わり。指を離したときも、取り消された(pointercancel)・指を奪われた(lostpointercapture)ときも同じに終える
  //(終わりを受け損ねると dragging が残り、目次を畳むかの決め直しが止まったままになる)
  const finish = () => {
    if (!start.current) return
    start.current = null
    setDragging(false)
    save(latest.current)
  }
  // キーで幅を変える。取っ手が動く向き(右の取っ手の → と左の取っ手の ← は広げる)で、1回に STEP ずつ。
  // 目次を畳むかは、指を離しているときと同じく保存した幅で決める(settle)
  const nudge = (side: "left" | "right", key: string) => {
    const m = measure()
    // 元にするのは選んだ幅(描いた幅ではない)。狭い画面で既定より狭く描かれている列で「広げる」を押したとき、
    // 描いた幅 + STEP(既定より狭い)を保存すると、広い画面で開き直したときに狭い列になる。
    // 枠の全幅で切るのは広げるときだけで、すでに全幅を超えている幅は狭めない(押して狭い値を保存しない)
    const now = col ?? COL_DEFAULT
    const full = m ? m.full / REM : Infinity
    const wider = (key === "ArrowRight") === (side === "right")
    const next = wider ? Math.max(now, Math.min(full, now + COL_STEP)) : Math.max(COL_MIN, Math.min(now, full) - COL_STEP)
    setCol(next)
    save(next)
  }
  const handle = (side: "left" | "right") => (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="本文の幅を変える(左右の矢印キーで幅、Enter かダブルクリックで元の幅)"
      // 読み上げる値は描いた幅(狭い枠では選んだ幅より狭く描かれ、aria-valuemax を超えないように)
      aria-valuenow={Math.round(Math.min(col ?? COL_DEFAULT, maxCol ?? Infinity))}
      aria-valuemin={COL_MIN}
      aria-valuemax={maxCol}
      data-col-handle={side}
      className={cn("group absolute inset-y-0 z-0 w-4 cursor-col-resize touch-none outline-none max-md:hidden", side === "left" ? "-left-6" : "-right-6")}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault()
          nudge(side, e.key)
        } else if (e.key === "Enter") {
          e.preventDefault()
          setCol(null)
          save(null)
        }
      }}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, px: box.current?.getBoundingClientRect().width ?? (col ?? COL_DEFAULT) * REM }
        setDragging(true)
      }}
      onPointerMove={(e) => {
        const st = start.current
        const m = measure()
        if (!st || !m) return
        const dx = (e.clientX - st.x) * (side === "right" ? 1 : -1)
        // 指が望む幅。見せる幅は今の枠で頭打ちにするが、畳むかはこの幅で決める(頭打ちの幅では境目を越えられない)
        const want = st.px + 2 * dx
        const fold = m.fits !== null && (folded ? want > m.fits - FOLD_SLACK * REM : want > m.fits + FOLD_SLACK * REM)
        if (fold !== folded) onFolded(fold)
        const room = fold || m.fits === null ? m.full : m.fits
        setCol(Math.max(COL_MIN, Math.min(room, want) / REM))
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => {
        setCol(null)
        save(null)
      }}
    >
      {/* キーボードで選んだときは、押している間と同じ色の線で示す(取っ手は細い線なので、輪で囲むと本文の端に重なる) */}
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent transition-colors group-hover:bg-line-2 group-focus-visible:bg-primary group-active:bg-primary" />
    </div>
  )
  // 目次を出すときの置き方。本文の列は目次を畳んだときと同じく画面の中央に置き(目次を出し入れしても列が動かない)、
  // 目次は列の右の縁から TOC_GAP の所に、全部の項目が1行に入る幅(右の空きが足りなければ空きの分)で置く。
  // 列の右の空きが目次に足りないときだけ、足りる所まで列を左へ寄せる(目次を画面の右端に離して置くと、広い画面で読んでいる所と目次が遠くなる)。
  // 列の幅は読み手が選んだ幅を優先し、目次の下限の幅も残らないときだけ細くする
  const toc = (() => {
    if (folded || !area?.wide || natural <= 0) return null
    const c = Math.min((col ?? COL_DEFAULT) * REM, area.full - TOC_SPACE * REM)
    const width = Math.min(natural, area.full - c - TOC_GAP * REM)
    const side = (area.full - c) / 2
    return { c, width, left: side >= TOC_GAP * REM + width ? side : Math.max(0, area.full - c - TOC_GAP * REM - width) }
  })()
  // 差分・コード(Wide)が列の外で使える空き(px)。目次があれば右は目次の手前までで空きがないので左だけ、目次がなければ左右の余白。
  // 列を中央に置いたときの片側の余白が WIDE_MIN に満たなければ広げない
  const room = (() => {
    if (!area) return null
    const side = Math.max(0, (area.full - (toc?.c ?? (col ?? COL_DEFAULT) * REM)) / 2)
    if (side < WIDE_MIN * REM) return null
    return toc ? { l: toc.left, r: 0 } : { l: side, r: side }
  })()
  const wide = room && { "--wide-l": `${room.l}px`, "--wide-r": `${room.r}px`, "--wide-justify": room.r ? "center" : "flex-end" }
  return (
    <div className="min-w-0">
      {/* 印刷では、画面で決めた幅と位置(style)を捨てて紙の幅いっぱいに置く(画面の幅のままだと右が紙の外に切れる) */}
      <div
        ref={box}
        data-column
        className={cn("relative w-full print:ml-0! print:w-auto! print:max-w-none!", !toc && "mx-auto")}
        style={{ ...(toc ? { width: toc.c, marginLeft: toc.left } : { maxWidth: `${col ?? COL_DEFAULT}rem` }), ...wide }}
      >
        {/* 目次は本文より前に置く(キーボードで Tab を進めたとき、長い本文を抜けた最後ではなく、本文の前に目次に届くように)。見た目の位置は列の右 */}
        <div data-toc-box className="absolute inset-y-0 left-full" style={{ marginLeft: `${TOC_GAP}rem`, width: toc?.width ?? 0 }}>
          <Toc visible={!!toc} heads={heads} onWidth={setNatural} />
        </div>
        {handle("left")}
        {handle("right")}
        {children}
      </div>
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

/** 中の差分・コードを列の外へ広げない枠(比べる表の片側・レビューへの対応の行は、枠の外へはみ出すと隣の側や枠の外に重なる) */
const NO_WIDE = "[--wide-l:0px] [--wide-r:0px]"

/** 列の幅(外の箱から空きを除いた幅)。Wide の中身の列の幅のときの幅と、入るかを測るときの幅 */
const COLUMN_W = "calc(100% - var(--wide-l, 0px) - var(--wide-r, 0px))"

/**
 * 列の外の空き(Column の --wide-l・--wide-r)へ広げる差分・コード。幅は2つだけ: 列の幅で行が入れば列の幅、入らなければ空きの全部
 *(行の長さで幅を変えると、続けて並ぶ差分の左の端が1つずつずれ、揃っていない理由が読み手に分からない)。
 * 目次があれば右の端は列に揃えたまま左へ、なければ左右へ同じだけ広げる。比べる表・レビューへの対応の中では、その枠が空きを 0 にして枠の幅に収める(NO_WIDE)。
 * 入るかは、いつも列の幅に置いて横にあふれるかで測る(広げた幅で測ると、広げる → 入る → 戻す → あふれる を繰り返す)。
 * 測るのは描く前(useLayoutEffect)で、測る間だけ列の幅にしてすぐ戻すので、画面には出ない。測り直すのは外の箱の幅(画面の幅・列の幅・空き)と、中身の大きさや描き替え(折り返すの切り替えなど)があったとき。
 * 空きの値は列にだけあるので、画像の写し台(列の外に描く)では列の幅のまま。中身は列の幅の取っ手(列の縁の外)より上に重ね、取っ手は広げた中身のない行でだけ掴める
 *(重ねないと、コードの上に取っ手の帯がかぶり、そこで字を選べない)。外の箱は空きいっぱいに広がるので、指を通す(行の短い差分の横で取っ手を掴めるように)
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
 * 文書のブロック。headIds がないのは、比較の左右・レビューへの対応の中に入れ子で描くブロック。
 * 入れ子の文の見出しは目次の項目ではない(outline は文書の一番上の段の見出しだけを数える)ので、目次の送り先の印を付けない
 */
function Block({ block: b, headIds }: { block: DocBlock; headIds?: string[] }) {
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
      return (
        <Part name="trace" label="トレース" className="leading-normal">
          <Trace spans={b.spans} />
        </Part>
      )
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
      if (b.lang === "quadrant") return <Markdown text={`> [!NOTE]\n> ${QUADRANT_GONE}`} />
      return (
        <Part name="code" label="コードブロック">
          <Wide>
            <CodeFence lang={b.lang} text={b.text} />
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
          <Compare heads={b.heads} parts={b.parts} block={nested} />
        </Part>
      )
    case "image-notes":
      return <ImageNotes alt={b.alt} path={b.path} notes={b.notes} />
    case "select":
      return <SelectBlock block={b} />
    case "replies":
      return (
        <Part name="replies" label="レビューへの対応" className={cn("leading-normal", NO_WIDE)}>
          <Replies items={b.items} block={nested} />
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
      return <Embeds ids={b.ids} plan={planOf(b)} />
    case "assumptions":
      // 前提は最初の置き場所にだけ出す(2つ目からは同じ前提が重なるだけ。check が知らせる)
      return b === assumptions ? <Assumptions /> : null
  }
}

/**
 * 項目の中で描く要素の ID(チップ・URL の # で移る先)。カードと一覧の要素、ストーリーの手順図、構成図のコンポーネント。
 * 選ばれていない項目は描かないので、移る先がどの項目にあるかをここで決めておき、移るときにその項目へ切り替える
 */
function itemRefs(model: Model, parts: DocBlock[]): Set<string> {
  return new Set(
    allBlocks(parts).flatMap((b) =>
      b.type === "embed"
        ? b.ids.flatMap((id) => drawnWith(model, id))
        : b.type === "list"
          ? listIds(model, b.what).flatMap((id) => drawnWith(model, id))
          : b.type === "arch" && b.inline === undefined
            ? b.ids.length
              ? b.ids
              : model.spec.components.map((c) => c.id)
            : [],
    ),
  )
}

/**
 * 選んで見る(```select 題)。同じ部品の変わり種や案A・案Bを同じ場所に置き、上のボタンで選んだ項目だけを描く
 * (選ばれていない項目は描かないので、図の配置は選んだときに初めて計算する)。
 * ボタンは上のバーの文書の切り替えと同じ部品(PickMenu)。選んだ項目は覚えない(開き直すと最初の項目)。
 * 枠は付けない: 項目の中の部品がそれぞれの枠と図の操作(画像のコピー・保存・大きく見る)を持ち、操作は今選んでいる項目の部品に効く
 */
function SelectBlock({ block: b }: { block: Extract<DocBlock, { type: "select" }> }) {
  const { model } = useSpecData()
  const [k, setK] = useState(0)
  const refs = useMemo(() => b.items.map((x) => itemRefs(model, x.parts)), [b, model])
  useEffect(
    () =>
      onReveal((id) => {
        const at = refs.findIndex((r) => r.has(id))
        if (at < 0) return false
        // 移る側がすぐ行き先を探せるよう、同期で描き直す
        if (at !== k) flushSync(() => setK(at))
        return true
      }),
    [refs, k],
  )
  const root = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onChoose(
        () => root.current,
        (i) => flushSync(() => setK(i)),
      ),
    [],
  )
  const item = b.items[k] ?? b.items[0]
  if (!item) return null
  return (
    // data-select-count・data-select-index は、devview image が項目を順に選んで図を集めるのに使う(lib/capture)
    <div ref={root} data-block="select" data-select-item={item.name} data-select-count={b.items.length} data-select-index={k} className="mt-7 mb-6">
      {/* ghost のボタンの文字を本文の左端にそろえる(ボタンの内側の余白の分だけ左へ出す) */}
      <div className="-ml-2.5 flex">
        <PickMenu
          label={b.title ? `${b.title}を選ぶ` : "見る項目を選ぶ"}
          prefix={b.title || undefined}
          value={String(k)}
          options={b.items.map((x, i) => ({ id: String(i), label: x.name }))}
          onPick={(id) => {
            if (Number(id) === k) return
            keepTop(root.current)
            setK(Number(id))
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

/** 種類ごとにまとめたカードの部品。操作のボタンは1つの部品に1組で、図を描く最初の要素の見出しの行に置く(firstFigure) */
function EmbedGroup({ ids, beforeOf, before }: { ids: string[]; beforeOf: Map<string, ReadonlySet<string>>; before: ReadonlySet<string> }) {
  const { model } = useSpecData()
  const at = firstFigure(model, ids, beforeOf)
  return (
    <Part name="embed" id={ids.join(" ")} items={at < 0 ? [] : ids} className="text-sm leading-normal [&>*:last-child]:mb-0">
      <RouteGraph.Provider value={routeGraph(ids.map((id) => model.endpoints.get(id)))}>
        <EndpointGroup ids={ids}>
          <CardGroupProvider ids={ids}>
            {ids.map((id, k) => (
              <DrawnBefore key={id} value={beforeOf.get(id) ?? before}>
                {k !== at ? (
                  <NoTools>
                    <Embed id={id} />
                  </NoTools>
                ) : (
                  <Embed id={id} />
                )}
              </DrawnBefore>
            ))}
          </CardGroupProvider>
        </EndpointGroup>
      </RouteGraph.Provider>
    </Part>
  )
}

/** 並べた ID を、種類ごとの部品にして出す(コンポーネント・ゾーンは構成図、つながったテーブルは ER図、ほかはカード) */
function Embeds({ ids, plan }: { ids: string[]; plan: Plan }) {
  const { model } = useSpecData()
  const { before, again, fresh, beforeOf } = plan
  // 図(構成図・ER図)は並べた全部でまとめ、カードは描くもの(fresh)だけを残す
  const drawn = new Set(fresh)
  const groups = embedGroups(model.spec, ids)
    .map((g) => (g.kind === "arch" || g.kind === "er" ? g : { ...g, ids: [...new Set(g.ids.filter((id) => drawn.has(id)))] }))
    .filter((g) => g.ids.length > 0)
  return (
    <>
      <DrawnChips ids={again} />
      {groups.map((g) =>
        g.kind === "arch" ? (
          <DataArch key={g.ids.join(" ")} ids={g.ids} />
        ) : g.kind === "er" ? (
          <ErBlock key={g.ids.join(" ")} ids={g.ids} />
        ) : (
          <EmbedGroup key={g.ids.join(" ")} ids={g.ids} beforeOf={beforeOf} before={before} />
        ),
      )}
    </>
  )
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
      return <EndpointCard e={model.endpoints.get(id)!} />
    case "table":
      return <TableCard t={s.data.tables.find((t) => t.name === id)!} />
    case "bucket":
      return <BucketCard b={s.data.buckets.find((b) => b.name === id)!} />
    case "impact":
      return <ImpactCard impact={model.impacts.get(id)!} />
    case "story":
    case "flow":
      return <StoryFlow id={id} />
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
  const plan = useMemo(() => planEmbed(model, NONE_DRAWN, view.ids ?? []), [model, view.ids])
  if (!scoped) return <Embeds ids={view.ids ?? []} plan={plan} />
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

/** 判断。何を選んだか・なぜ・見送った案・対象 */
function DecisionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const d = model.decisions.get(id)!
  return (
    <Card data-ref={id}>
      <ItemHead id={id}>{d.title}</ItemHead>
      <div className={cn(itemBody, "grid gap-2.5 text-sm")}>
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
        <Targets ids={d.targets} />
      </div>
    </Card>
  )
}

/**
 * 未決事項。決めてほしいこと・誰がいつまでに決めるか・推す案とその理由・案(数で比べるなら表)・対象。
 * 推す案は、未決事項の文のすぐ下の1文「案n を推す。理由」だけで示す。案の名前を太くしたり「推す案」の字を添えたりしない
 * (同じ1つの事実を3か所で言うと、案の一覧がカードでいちばん強い所になり、未決事項の文より先に目に入る。
 * 案の比較の表では、太字は「その列でいちばん良い値」の意味だけにする)。案の名前は1文の中で繰り返さない
 */
function QuestionCard({ id }: { id: string }) {
  const { model } = useSpecData()
  const q = model.questions.get(id)!
  // 推す案の番号が案の数を超える(check が知らせる)ときは、推す案はないものとして理由だけを出す
  const rec = q.recommend && q.recommend <= q.options.length ? q.recommend : undefined
  // どの案にも値のない項目は列ごと出さない(「—」だけの列は比べる材料にならない。check が知らせる)。
  // 値のある項目が1つもなければ、表ではなく案の一覧で出す
  const metrics = q.metrics.filter((m) => q.options.some((o) => o.values?.[m.name] !== undefined))
  const table = metrics.length > 0 && q.options.length > 0
  return (
    <Card data-ref={id} className="@container/question">
      {/* 決めてほしいことの ID だけオレンジにする(系全体で、オレンジは「決めてほしいこと」の色) */}
      <ItemHead id={id} tone="warn">
        <Prose text={q.text} />
      </ItemHead>
      <div className={cn(itemBody, "grid gap-3")}>
        {/* 誰が・いつまでに決めるかは、未決事項の文のすぐ下に字で出す(本文に散らすと、頼まれた人が自分の番だと気づけない。小さなアイコンでは何の値か読み取りにくい) */}
        {(q.owner || q.due) && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {q.owner && (
              <span data-owner>
                <span className="text-muted-foreground">決める人</span> {q.owner}
              </span>
            )}
            {q.due && (
              <span data-due>
                <span className="text-muted-foreground">期限</span> {q.due}
              </span>
            )}
          </p>
        )}
        {/* 推す案の1文は案を並べた後に置く(先に「案1 を推す」と読んでも、案1 が何かはまだ読んでいない) */}
        {table ? (
          <OptionTable q={q} metrics={metrics} />
        ) : (
          q.options.length > 0 && (
            // 案が2〜3つで列に入るなら横に並べ、長所どうし・短所どうしを同じ高さで見比べられるようにする(縦に積むと、比べる行が離れる)。
            // 行の高さは subgrid で案の間で揃える。4つ以上や狭い列では縦に積む。案どうしは余白で区切る(案ごとに枠で囲むと、カードの枠の中に枠が並ぶ)
            <ol
              data-options={q.options.length >= 2 && q.options.length <= 3 ? "side" : "stack"}
              style={{ "--n": q.options.length } as CSSProperties}
              className={cn("grid gap-x-8 gap-y-4", q.options.length >= 2 && q.options.length <= 3 && "@xl/question:grid-cols-[repeat(var(--n),minmax(0,1fr))]")}
            >
              {q.options.map((o, i) => (
                <li key={i} data-option={rec === i + 1 ? "recommend" : ""} className="row-span-3 grid grid-rows-subgrid content-start gap-y-1 text-sm">
                  <span className="flex items-baseline gap-2">
                    <OptionNo n={i + 1} />
                    <OptionName>{o.title}</OptionName>
                  </span>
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
        {q.target && <Targets ids={[q.target]} />}
      </div>
    </Card>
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
  // 長所・短所のない案でも行を空けて置き、横に並べた案の間で長所どうし・短所どうしの高さを揃える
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
    ) : (
      <span />
    )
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
function OptionTable({ q, metrics }: { q: Question; metrics: Question["metrics"] }) {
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
                <span className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2">
                  <OptionNo n={i + 1} />
                  <span className="grid justify-items-start gap-0.5">
                    <OptionName>{o.title}</OptionName>
                    <ProsCons pros={o.pros} cons={o.cons} />
                  </span>
                </span>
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
    <div data-story-head className="flex items-baseline gap-3 px-4.5 py-3.5">
      <RowId className="w-11 flex-none">{st.id}</RowId>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-xs text-muted-foreground">{st.who}</span>
        <span className="text-base font-semibold">{st.want}</span>
        {st.why && (
          <span className="text-sm text-muted-foreground">
            <Prose text={st.why} />
          </span>
        )}
        {/* 受け入れ条件には小さな見出しを付ける(見出しがないと、すぐ上の「なぜ」の続きの文に読める)。印は点のまま(Checks の理由) */}
        {st.acceptance.length > 0 && (
          <span data-acceptance className="mt-2 grid gap-1">
            <span className="text-xs font-medium text-muted-foreground">受け入れ条件</span>
            <Checks items={st.acceptance} />
          </span>
        )}
      </span>
    </div>
  )
}

/**
 * ストーリーと手順図は文書では1つの部品にする。上に誰が・何をしたいか・なぜと受け入れ条件、下に手順図。
 * ストーリーの ID ならその手順図をすべて、手順図の ID ならその手順図だけを描く。どのストーリーにも属さない手順図は、ストーリーの見出しなしで図だけ
 */
function StoryFlow({ id }: { id: string }) {
  const { model } = useSpecData()
  const before = useContext(DrawnBefore)
  const flow = model.flows.get(id)
  // 手順図の ID なら、書き手が置きたいのはその手順図だけ(ストーリーの見出しは付けない)
  const st = flow ? undefined : model.stories.get(id)
  const flows = flow ? [flow] : st ? model.flowsOf(st.id) : []
  // 前に描いた手順図は描き直さず、そこへのチップにする(DrawnBefore)
  const chips = flows.filter((f) => !flow && before.has(f.id))
  const fresh = flows.filter((f) => !chips.includes(f))
  return (
    <Card className="mb-5" {...(st ? { "data-ref": st.id } : {})}>
      {st && <StoryHead st={st} />}
      {chips.length > 0 && (
        <div className={cn(chipsClass, "border-t border-line px-4.5 py-3")}>
          {chips.map((f) => (
            <RefChip key={f.id} id={f.id} />
          ))}
        </div>
      )}
      {/* 操作のボタンは図にだけ付けるので、最初に描く手順図の見出しの行に置く(ストーリーの見出しは文なので付けない。手順図を描かないストーリーには出さない) */}
      {fresh.map((f, i) => (
        <div key={f.id} className={cn((st || i > 0 || chips.length > 0) && "border-t border-line")}>
          {i > 0 ? (
            <NoTools>
              <FlowBlock flow={f} />
            </NoTools>
          ) : (
            <FlowBlock flow={f} />
          )}
        </div>
      ))}
    </Card>
  )
}

/**
 * 一覧(```devview <種類>)。その種類の要素を、文書に埋め込んだときと同じ詳しい部品で全部並べる。実装レビューは結果の一覧。
 * ストーリーは手順図ごと出す(どのストーリーにも属さない手順図は単独で)
 */
function ListBlock({ what, ids, beforeOf, at }: { what: ListKind; ids: string[]; beforeOf: Map<string, ReadonlySet<string>>; at: number }) {
  const { model } = useSpecData()
  const shared = useMemo(() => sharedAccess(ids.flatMap((id) => model.spec.data.tables.filter((t) => t.name === id))), [ids, model.spec.data.tables])
  if (what === "review") return <ReviewList />
  return (
    <RouteGraph.Provider value={routeGraph(ids.map((id) => model.endpoints.get(id)))}>
      <div>
        {shared && (
          <p data-shared-access className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className="text-xs text-muted-foreground">どのテーブルも読み書きするコンポーネント</span>
            {shared.map((a) => (
              <RefChip key={a} id={a} />
            ))}
          </p>
        )}
        {/* 操作のボタンは1つの部品に1組。図を描く最初の要素の見出しの行に置く(firstFigure) */}
        <SharedAccess value={shared}>
          <EndpointGroup ids={ids}>
            <CardGroupProvider ids={ids}>
              {ids.map((id, k) => (
                <DrawnBefore key={id} value={beforeOf.get(id) ?? NONE_DRAWN}>
                  {k !== at ? (
                    <NoTools>
                      <Embed id={id} />
                    </NoTools>
                  ) : (
                    <Embed id={id} />
                  )}
                </DrawnBefore>
              ))}
            </CardGroupProvider>
          </EndpointGroup>
        </SharedAccess>
      </div>
    </RouteGraph.Provider>
  )
}

/** 一覧の部品。並べる要素(ids)が図(ストーリー・手順図など)だけなら、図の操作のボタンを付ける(Part の items) */
function ListPart({ what, plan }: { what: ListKind; plan: Plan }) {
  const { model } = useSpecData()
  // 前に描いた要素はチップにして、残りを一覧の部品にする(planDoc)
  const { again, fresh: ids, beforeOf } = plan
  const at = firstFigure(model, ids, beforeOf)
  return (
    <>
      <DrawnChips ids={again} />
      {(what === "review" || ids.length > 0) && (
        <Part name="list" label={LIST_KINDS[what]?.label ?? "一覧"} items={at < 0 ? [] : ids} className="text-sm leading-normal">
          <ListBlock what={what} ids={ids} beforeOf={beforeOf} at={at} />
        </Part>
      )}
    </>
  )
}

/**
 * 図の操作のボタン(画像をコピー・画像で保存・大きく見る)を付ける部品。図と言えるもの(配置を持つ図とグラフ)だけにする。
 * コードブロック・差分・表・注記・チェックリスト・API やイベントのカード・文章の部品・指標のカードには付けない(画像や大きく見る画面にしても、本文と同じものが並ぶだけ)。
 * スクリーンショットは押すと大きく見る画面で開くので、ボタンは付けない。
 * 部品の名前(Part の name)と、並べた要素(embed・一覧)の要素の種類を、この1つの一覧で決める
 */
const FIGURES = new Set([
  // 配置を持つ図
  "arch",
  "er",
  "states",
  "trace",
  "gantt",
  "journey",
  "gitgraph",
  "timeline",
  // グラフ
  "chart",
  "pie",
  "sankey",
  // 並べた要素(embed)のうち図になるもの: ストーリー・手順図・クラス図・添付の図・構成図のコンポーネント
  "story",
  "flow",
  "model",
  "view",
  "component",
  "zone",
])

/**
 * 埋め込んだ部品の包み。図(FIGURES)には、枠の内側の右上に操作のボタンを付ける(FigureTools。ボタンは図が自分の一番上の行に置く)。
 * className は文書の中とオーバーレイの中の両方の中身に効く。id は部品に書いた要素の ID(devview image で部品を選ぶのに使う)。
 * 要素の題(図の題・判断の題・部品の名前など)は data-part-title に入れ、画像のファイル名と、label を省いた部品のボタンの名前にする(内部の ID を見せない)。
 * 本文の図は縮図なので、縮図を押したとき(と手順図の再生・検索で手順を選んだとき)も大きく見る画面を開く(ExpandCtx。開くときの頼みは intent)。
 * 印刷では部品の途中でページを切らない(図が2ページに割れると全体が見えない。1ページより長い部品はブラウザが切る)
 */
function Part({ name, label, id, items, className, children }: { name: string; label?: string; id?: string; items?: string[]; className?: string; children: ReactNode }) {
  const { model } = useSpecData()
  const root = useRef<HTMLDivElement>(null)
  const partEl = useCallback(() => root.current, [])
  const title = id ? partTitle(model.refs, id) : undefined
  // 要素を並べる部品(embed・一覧)は、並べた要素の種類がどれも図なら図
  const kinds = items ?? (name === "embed" ? (id?.split(/\s+/).filter(Boolean) ?? []) : null)
  const figure = kinds ? kinds.length > 0 && kinds.every((i) => FIGURES.has(model.refs.get(i)?.kind ?? "")) : FIGURES.has(name)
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

/**
 * 並べた要素の題を「・」でつなぐ。コンポーネント・ゾーン・API は名前、ほかは題(なければ ID)。どれも ID のままなら題なし。
 * short はボタンの読み上げの名前用: 文のように長い題(未決事項の文など)は ID にする。「…を大きく見る」「…の画像をコピー」の前に未決事項の文が丸ごと読まれると、
 * どのボタンかを聞き取るまでが長すぎる(ID はカードに書いてあるので、画面と読み上げが対応する)
 */
function partTitle(refs: ReturnType<typeof useSpecData>["model"]["refs"], id: string, short = false): string | undefined {
  const ids = id.split(/\s+/).filter(Boolean)
  const names = ids.map((i) => {
    const r = refs.get(i)
    const name = (r && (r.kind === "component" || r.kind === "zone" || r.kind === "endpoint" ? r.label : r.title)) || i
    return short && name.length > SHORT_TITLE ? i : name
  })
  return names.some((n, k) => n !== ids[k]) ? names.join("・") : undefined
}

/** ボタンの読み上げの名前に、要素の題をそのまま使う長さの上限(文字数)。これより長い題は ID で読む */
const SHORT_TITLE = 16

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
