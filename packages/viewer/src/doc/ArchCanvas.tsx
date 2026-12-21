import { IntentCtx, leaveOverlays, useOrient, useZoomFrameHeight } from "@/lib/overlay"
import {
  attachIds,
  CHANGE_LABEL,
  metricTrend,
  PROVIDERS,
  serviceProvider,
  STATUS_LABEL,
  type ChangeKind,
  type ComponentKind,
  type ComponentStatus,
  type Provider,
  type ReviewStatusKind,
  type Spec,
  stepNumber,
  zonesOf,
} from "@shinaps/devview-schema"
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  useViewportStore,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk-api"
import { elkLayout } from "../lib/elk"
import { IterationCw, SquareArrowDownRight, Zap } from "lucide-react"
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react"
import { cn, scrollBehavior } from "@/lib/utils"
import { land, mark } from "../lib/land"
import { zoneIcon } from "@/lib/cloudIcons"
import { Bubble, CHANGE_BORDER, HAS_TIP, KindIcon, panelClass, Pill, ProviderTag, RefContent, ReviewMark, StatusPill, STRUCK, TimerTag, timerTagWidth } from "../components/parts"
import { overlap, segRects, type Pt, type Rect } from "../lib/geom"
import type { Obstacles } from "../lib/place"
import { LayoutProgress, Thumb, useFocusFollow, ZoomBand, ZoomButtons } from "../components/ZoomPane"
import { chooseFit, crossings, type Fit, landscape, landscapeAll, landscapeRead, largest, placeAxis, readCost, seenMid, wideEnough, wireCost } from "../lib/fit"
import { badgeWidth, FONT, rem, textWidth } from "../lib/measure"
import { roundedPath, sectionPoints } from "../lib/path"
import { drillTo, goImpactAt, goTo, useChanged, useSpecData } from "../lib/store"
import { usedIn } from "../lib/refIndex"
import { REVIEW_LABEL } from "../lib/model"
import { AttachMark, PeekTrigger, viewTitle } from "../components/ViewModal"
import { backEdges, layerPlan, type Order } from "../lib/layering"
import { foldHubs, type HubLink } from "../lib/hubs"
import { bendCount, chainEdges, closeGaps, fewerBends, headParts, rerouteRim, nudgeLabels, PARALLEL_GAP, routeSide, spreadParallel, zoneEdges, type Plan } from "../lib/archLayout"

/** コンポーネントの箱の大きさ(rem から取る)。ELK・React Flow・ノードの見た目はすべてこの値を使う */
const NW = rem(16)
const NH = rem(4.75)
/** 箱の上下の余白(枠線を含む)と、種類のアイコンの高さ(KindIcon の md の size-8) */
const BOX_PAD = 1 + rem(0.75)
const ICON = rem(2)
/** コンポーネントの箱の最大の幅。名前・技術がこれより長ければ折り返して箱を縦に伸ばす(文字は切らない) */
const MAXW = rem(22)

/** 英数字の区切り: 記号の後で区切る(パスやドメインは「/」「.」の後で折ると、どこで切れたかが読める) */
const ASCII_CHUNK = /[^/.\-_:,;=&?+]*[/.\-_:,;=&?+]+|[^/.\-_:,;=&?+]+/g
/** 行頭に来てはいけない文字(閉じ括弧・句読点・長音)と、行末に来てはいけない文字(開き括弧) */
const NO_START = /^[)\]}）」』】〕、。,.!?！？ー・:;]/u
const NO_END = /[([{（「『【〔]$/u
let segmenter: Intl.Segmenter | null = null
/**
 * 文節の途中か(前の区切りに付けるか)。数字に続く助数詞(「1つ」「20件」)と、ひらがなで始まる区切り(送り仮名・助詞・活用。「引く」「上限内なら」「増えません」)は前に付ける。
 * ひらがなだけが長く続く文は、前が PHRASE_MAX 字を超えたら区切ってよい(1つの区切りが枠より長くなり、文字の間で割れるのを避ける)
 */
const PHRASE_MAX = 10
const PHRASE_TAIL = (prev: string, c: string) =>
  (/[0-9]$/.test(prev) && /^[\u0080-\uffff]/.test(c)) ||
  (/^[\u3041-\u309f]/.test(c) && /[\u3041-\u30ff\u4e00-\u9fff々A-Za-z0-9]$/.test(prev) && !(/[\u3041-\u309f]$/.test(prev) && [...prev].length >= PHRASE_MAX))

/**
 * 文字を折り返してよい位置で区切る。区切りの中では折らない。
 * 英数字は空白と「/」「.」「-」などの後だけ、日本語は語の切れ目(Intl.Segmenter)で区切る(1文字ずつ折ると「クライアン / ト」のように語が割れる)
 */
function chunks(text: string): string[] {
  segmenter ??= typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null
  const raw: string[] = []
  for (const run of text.match(/\s+|[\x21-\x7e]+|[^\s\x21-\x7e]+/gu) ?? []) {
    if (/^\s/.test(run)) raw.push(run)
    else if (/^[\x21-\x7e]/.test(run)) raw.push(...(run.match(ASCII_CHUNK) ?? [run]))
    else raw.push(...(segmenter ? [...segmenter.segment(run)].map((s) => s.segment) : [...run]))
  }
  const out: string[] = []
  let glue = false
  for (const [i, c] of raw.entries()) {
    const prev = out[out.length - 1]
    // 数と、空白をはさんで続く単位・語(「0 未満」「300 ms 以内」の「0 未満」)は折らない。数だけが行末に残ると、次の行の頭から読めない
    if (glue) {
      out[out.length - 1] = prev + c
      glue = false
      continue
    }
    if (prev !== undefined && /^[ \t]+$/.test(c) && /[0-9]$/.test(prev) && raw[i + 1] !== undefined && /^[^\s\x21-\x7e]/.test(raw[i + 1])) {
      out[out.length - 1] = prev + c
      glue = true
      continue
    }
    // 空白をはさまない閉じ括弧・句読点は前に、開き括弧の後ろは次に付ける。
    // 文節の途中でも折らない: 数字と続く助数詞(「1つ」「20件」)、漢字・カタカナ・英数字に続くひらがな(送り仮名・助詞。「引く」「上限内なら」)は前に付ける
    // (語の切れ目だけで折ると「バケットに1 / つ満ちる」「引 / く」のように読みの途中で割れる)
    if (prev !== undefined && !/^\s/.test(c) && !/\s$/.test(prev) && (NO_START.test(c) || NO_END.test(prev) || PHRASE_TAIL(prev, c))) out[out.length - 1] = prev + c
    else out.push(c)
  }
  return out
}

/**
 * 文字を幅 avail に収まる行に分ける。配置(箱の大きさ)と描画の両方がこの行を使う(別々に折ると、測った行数と描いた行数がずれる)。
 * 行は区切り(chunks)の切れ目でだけ分け、枠より長い1つの区切りだけは、やむを得ず文字の間で分ける。
 * 行末の空白は行に残す(描画では行末の空白は見えず、textContent が元の文字のまま残る)
 */
function wrapLines(text: string, size: number, weight: number, avail: number): string[] {
  const lines: string[] = []
  let cur = ""
  const fits = (s: string) => textWidth(s.trimEnd(), size, weight) <= avail
  for (const c of chunks(text)) {
    if (/^\s+$/.test(c)) {
      cur += c
      continue
    }
    if (cur.trim() && !fits(cur + c)) {
      lines.push(cur)
      cur = ""
    }
    cur += c
    if (fits(cur)) continue
    // 1つの区切りが枠より長い: 文字の間で分ける
    let part = ""
    for (const ch of cur) {
      if (part.trim() && !fits(part + ch)) {
        lines.push(part)
        part = ""
      }
      part += ch
    }
    cur = part
  }
  if (cur.trim()) lines.push(cur)
  else if (cur && lines.length) lines[lines.length - 1] += cur
  return lines
}

/**
 * 箱に出す影響の ID の並び。区切りの印をはさむ(「I-1I-3」のように続けて読めないように)。
 * 測る(marksWidth)のと描く(CompNode)のとで同じ文字にする(違うと箱の幅と描いた幅がずれる)
 */
const impactText = (impacts: string[]) => impacts.join(" · ")

/** コンポーネントの箱の右の印の幅。影響(⚡ と影響の ID)・レビューの印・降りる印。描画(CompNode)の並び(間は gap-1.5)と同じ大きさで測る */
function marksWidth(impacts: string[], review: boolean, drill = false): number {
  const items = [impacts.length ? rem(1) + rem(0.25) + textWidth(impactText(impacts), FONT.sm, 600) : 0, review ? rem(1.25) : 0, drill ? rem(1.25) : 0].filter((w) => w > 0)
  if (!items.length) return 0
  return rem(0.75) + items.reduce((a, b) => a + b, 0) + (items.length - 1) * rem(0.375)
}

/**
 * 子を畳んだ親の箱に「降りる」印を付けるコンポーネント。親(parent)のある構成図を描くとき、文書の部品(Doc の DataArch)が
 * 図に渡すデータに書き足す(印の行き先 ```devview <親> がどこかのページにある親だけ)
 */
export type DrillSpec = Spec & { drillable?: string[] }
const drillable = (spec: Spec) => new Set((spec as DrillSpec).drillable ?? [])

/** コンポーネントの箱の大きさと、箱の中に描く名前・技術・置き換え先の行(配置と描画で同じ行を使う) */
type CompBox = {
  w: number
  h: number
  pad: [number, number]
  name: string[]
  tech: string[]
  impacts: string[]
  replaced: string[]
  loops: LoopLines[]
  metric?: MetricLines
  attach: Attached[]
  hubs: HubRows
  pill?: ChangeKind
}
/** 添付した図(view)の印。コンポーネントの箱の行と、自分自身への手順の行に、1つずつ1行で出す */
type Attached = { id: string; title: string }
/** コンポーネントの量の行(配置で分けた行)。after は後の値が文字の何文字目から始まるか(そこから良し悪しの色にする。行をまたいでもよい) */
type MetricLines = { lines: string[]; after: number; end: number; trend: 1 | -1 | 0 }
type Metric = NonNullable<Spec["components"][number]["metric"]>

/**
 * 量の行の文字「月額 ¥320k → ¥120k」と、後の値の始まり。片方だけなら矢印なしでその値だけ(新しく足す・なくすコンポーネント)。
 * 測る(compSize)のと描く(MetricRow)のとで同じ文字にする
 */
function metricText(m: Metric): { text: string; after: number; end: number } {
  const head = m.label ? `${m.label} ` : ""
  const b = m.before === undefined ? "" : String(m.before)
  const a = m.after === undefined ? "" : String(m.after)
  const base = b && a ? `${head}${b} → ${a}` : `${head}${b || a}`
  // 良くなったか悪くなったかは、後の値の色ではなく後ろの語で言う(緑・赤は同じ図の新規・削除の色で、緑の数字が「新しい物」に読めた)
  const word = TREND_WORD[metricTrend(m)]
  return { text: word ? `${base} ${word}` : base, after: b && a ? base.length - a.length : base.length, end: base.length }
}
const TREND_WORD = { 1: "改善", [-1]: "悪化", 0: "" } as const
/**
 * ハブ(lib/hubs.ts)へまとめた線の札。出る側のコンポーネントには行き先(「→ 監視(メトリクス)」)、ハブには入ってくるコンポーネント(「← BFF」)。
 * to は押したときに移るコンポーネント。札は箱の幅いっぱいの行に左から詰めて並べ、入らなければ次の行へ送る(行は配置のときに決める。
 * ブラウザに折り返させると、測った行と描いた行がずれる)。1つの札が箱の幅に入らなければ札の中で折り返す
 */
type HubChip = { to: string; lines: string[]; change?: ChangeKind }
type HubRows = { out: HubChip[][]; into: HubChip[][] }
/** 札にする線。text は札の文字 */
type HubTag = { to: string; text: string; change?: ChangeKind }
/** 札の枠線と左右の余白(border・px-1.5)、札の間(gap-1.5)、行の間(gap-1) */
const CHIP_CHROME = 2 + rem(0.75)
const CHIP_GAP = rem(0.375)
const CHIP_ROW_GAP = rem(0.25)
const chipText = (t: HubTag) => textWidth(t.text, FONT.sm, 500)
/**
 * 札を幅 avail の行に詰める。pack(ハブの箱に並べる、入ってくるコンポーネントの札)は、書いた順ではなく幅の広い札から入る行に詰め(first fit decreasing)、行の数を減らす。
 * 書いた順に詰めると、長い札の後に1つだけの行が続き、札が1つずつの行が縦に並んで箱が背高になるため。行の中と行の順は書いた順を保つ
 */
function chipRows(tags: HubTag[], avail: number, pack = false): HubChip[][] {
  const width = (t: HubTag) => Math.min(avail, chipText(t) + CHIP_CHROME)
  const order = tags.map((t, i) => ({ t, i, w: width(t) }))
  if (pack) order.sort((a, b) => b.w - a.w || a.i - b.i)
  const rows: { used: number; items: typeof order }[] = []
  for (const x of order) {
    const row = pack ? rows.find((r) => r.used + CHIP_GAP + x.w <= avail) : rows.at(-1) && rows.at(-1)!.used + CHIP_GAP + x.w <= avail ? rows.at(-1) : undefined
    if (row) {
      row.items.push(x)
      row.used += CHIP_GAP + x.w
    } else rows.push({ used: x.w, items: [x] })
  }
  return rows
    .map((r) => r.items.sort((a, b) => a.i - b.i))
    .sort((a, b) => a[0].i - b[0].i)
    .map((items) => items.map(({ t }) => ({ to: t.to, change: t.change, lines: chipLines(t.text, avail - CHIP_CHROME) })))
}
/**
 * 札の文字を折る。入らないときは、まず括弧の前(行き先の名前と線のラベルの間)で折る。語の切れ目だけで折ると、
 * 「→ 地図サービス(候補と登録 / 情報)」のように複合語の途中で割れ、ラベルの続きが次の行の頭から読めないため
 */
function chipLines(text: string, avail: number): string[] {
  const at = text.lastIndexOf("(")
  if (at <= 0 || textWidth(text, FONT.sm, 500) <= avail) return wrapLines(text, FONT.sm, 500, avail)
  return [...wrapLines(text.slice(0, at).trimEnd(), FONT.sm, 500, avail), ...wrapLines(text.slice(at), FONT.sm, 500, avail)]
}
/** 入ってくるコンポーネントの札を2つずつの行に並べられる幅(広い札と狭い札を組にする)。ハブの箱をこの幅まで広げ、札が1つずつの行が縦に並ばないようにする */
function pairWidth(tags: HubTag[]): number {
  const ws = tags.map((t) => chipText(t) + CHIP_CHROME).sort((a, b) => b - a)
  let w = ws[0] ?? 0
  for (let i = 0, j = ws.length - 1; i < j; i++, j--) w = Math.max(w, ws[i] + CHIP_GAP + ws[j])
  return w
}
// 札は枠線(上下 1px ずつ)の分だけ文字の行より高い
const rowsHeight = (rows: HubChip[][]) =>
  rows.length ? rem(0.25) + rows.reduce((n, r) => n + Math.max(...r.map((c) => c.lines.length)) * LINE + 2, 0) + (rows.length - 1) * CHIP_ROW_GAP : 0

/** 自分自身への手順の行(配置で分けた行): 条件の札・番号とラベルの行。must は要点の手順(太字で測って描く) */
type LoopLines = { head: string; cond?: string; timer?: string; change?: ChangeKind; end?: boolean; must?: boolean; lines: string[]; attach?: Attached[] }

/** 削除したコンポーネントの置き換え先の行の文字。測る(compSize)のと描く(ReplacedRow)のとで同じ文字にする */
const replacedLine = (name: string) => `→ ${name}${REPLACED_TAIL}`
const REPLACED_TAIL = " に置き換え"
/**
 * 置き換え先の行を幅 avail に分ける。「に置き換え」は1つの塊として扱う(語の切れ目で分けると「置き / 換え」と割れる)。
 * 入らなければ置き換え先の名前の行の次の行に送る
 */
function replacedLines(name: string, avail: number): string[] {
  const lines = wrapLines(`→ ${name}`, FONT.sm, 500, avail)
  const last = lines[lines.length - 1] ?? ""
  if (textWidth(last + REPLACED_TAIL, FONT.sm, 500) <= avail) lines[lines.length - 1] = last + REPLACED_TAIL
  else lines.push(REPLACED_TAIL.trimStart())
  return lines
}

/**
 * コンポーネントの札(新規・変更・削除・クラウド・障害・劣化)。添えるコンポーネントは、そのクラウドのゾーンの中にあればクラウドの札を付けない(ゾーンの題に出ているので繰り返さない)。
 * 札があるかで箱の高さが変わる(compSize)ので、配置と描画で同じ決め方にする
 */
function ownProvider(spec: Spec, c: Spec["components"][number]): Provider | undefined {
  const p = serviceProvider(c.service)
  return p && !zonesOf(spec, c.zone).some((z) => spec.zones.find((x) => x.id === z)?.provider === p) ? p : undefined
}
/** 箱の角に置く札の数(新規・変更のピル、障害・劣化の札、クラウドの札) */
const tagCount = (spec: Spec, c: Spec["components"][number], pill?: ChangeKind) => [pill, c.status, ownProvider(spec, c)].filter(Boolean).length

/**
 * 変更の区分(新規・変更・削除)の見せ方を図ごとに決める。手順図(flow)は今までどおり箱ごとのピルと縁の色。
 * - 障害の図(どれかのコンポーネントに status がある): 変更は札にも縁の色にもせず、技術の行の後ろに文字で添える(quiet)。
 *   劣化の琥珀と変更の琥珀が同じ箱に重なり、琥珀が2つの意味を持っていた。障害の図で読み手が探すのは止まった所なので、変更は主役にしない
 * - コンポーネントの過半(3つ以上の図で半分を超える数)が同じ区分: その区分(plain)は縁の色だけにし、ピルは少数の区分だけに付ける。
 *   全部の箱に「新規」が付くと何も見分けず、変わった所(少数の区分)が埋もれる。縁の色の意味は凡例で言う。2つまでの図は凡例よりピルのほうが近い
 */
function changeMarks(spec: Spec, flow: boolean): { quiet: boolean; plain?: ChangeKind } {
  if (flow) return { quiet: false }
  if (spec.components.some((c) => c.status)) return { quiet: true }
  const n = spec.components.length
  const plain = n >= 3 ? (["new", "modified", "removed"] as const).find((k) => 2 * spec.components.filter((c) => c.change === k).length > n) : undefined
  return { quiet: false, plain }
}
/** 障害の図(quiet)で、技術の行の後ろに添える変更の文字 */
const QUIET_CHANGE: Record<ChangeKind, string> = { new: "新規", modified: "変更あり", removed: "削除" }
const changePill = (m: { quiet: boolean; plain?: ChangeKind }, c: { change?: ChangeKind }) => (m.quiet || c.change === m.plain ? undefined : c.change)
const changeBorder = (m: { quiet: boolean }, c: { change?: ChangeKind }) => (m.quiet ? undefined : c.change)
const techText = (m: { quiet: boolean }, c: { tech?: string; change?: ChangeKind }) => (m.quiet && c.change ? [c.tech, QUIET_CHANGE[c.change]].filter(Boolean).join("・") : c.tech)

/**
 * コンポーネントの箱の大きさ。名前と技術の文字を実際のフォントで測り、入る幅にする(最小 NW・最大 MAXW)。
 * 入らない分は語の切れ目で折り返して縦に伸ばす。図の文字は省略しない(… で切ると、何のコンポーネントか読めない)。
 * 幅は文字全体が入る幅(上限 MAXW)なので、いちばん長い区切りも上限までは必ず1行に入る
 */
function compSize(
  c: Spec["components"][number] & { drill?: boolean },
  impacts: string[],
  review: boolean,
  loops: Loop[] = [],
  tags = 0,
  replacedBy?: string,
  attach: Attached[] = [],
  hubTags: { out: HubTag[]; into: HubTag[] } = { out: [], into: [] },
): CompBox {
  const met = c.metric && metricText(c.metric)
  // 枠線・左右の余白・アイコンと間・右の印(影響・レビュー・降りる)の分
  const chrome = 2 + rem(1.5) + rem(2) + rem(0.75) + marksWidth(impacts, review, c.drill)
  const nameW = textWidth(c.name, FONT.sm, 600)
  const techW = c.tech ? textWidth(c.tech, FONT.sm, 400) : 0
  const loopText = loops.map(loopLine)
  // 要点の手順(must)の行は太字(600)で描くので、太字で測る
  const loopWeight = (l: Loop) => (l.must ? 600 : 500)
  // 丸数字は本文と別のフォントで描かれることがあり、測った幅より少し広くなる。その分の余りを見て、1行に入るはずの行が折り返さないようにする
  // 自分自身への手順の行は、名前の列ではなく箱の幅いっぱい(アイコンと右の印の下も)に書く。名前の列の幅では要点の文が1行に数語ずつの細い柱になり、箱が縦に膨らむ
  const loopChrome = 2 + rem(1.5) + LOOP_ICON + 4
  const loopW = Math.max(0, ...loopText.map((t, i) => textWidth(t, FONT.sm, loopWeight(loops[i])) + rem(0.5)))
  const repText = replacedBy ? replacedLine(replacedBy) : ""
  const repW = repText ? textWidth(repText, FONT.sm, 500) : 0
  // 後の値は太字(600)で描くので、その分の幅も足す
  const metW = met?.text
    ? textWidth(met.text, FONT.sm, 500) + textWidth(met.text.slice(met.after, met.end), FONT.sm, 600) - textWidth(met.text.slice(met.after, met.end), FONT.sm, 500)
    : 0
  const attachW = Math.max(0, ...attach.map((a) => attachWidth(a.title, FONT.sm)), ...loops.flatMap((l) => (l.attach ?? []).map((a) => LOOP_ICON + attachWidth(a.title, FONT.sm))))
  // 札の行は箱の幅いっぱい(アイコンの下も)に並べる。いちばん長い札が1行に入る幅までは箱を広げる
  const chipChrome = 2 + rem(1.5) + 4
  const chipW = Math.max(0, ...hubTags.out.map((t) => chipText(t) + CHIP_CHROME), pairWidth(hubTags.into))
  const w = Math.ceil(
    Math.min(
      MAXW,
      Math.max(NW, chrome + Math.max(nameW, techW, repW, metW) + 4, loopW ? loopChrome + loopW : 0, attachW ? 2 + rem(1.5) + attachW + 4 : 0, chipW ? chipChrome + chipW : 0),
    ),
  )
  const avail = w - chrome - 4
  const name = wrapLines(c.name, FONT.sm, 600, avail)
  const tech = wrapLines(c.tech ?? "", FONT.sm, 400, avail)
  const loopLines: LoopLines[] = loops.map((l, i) => ({
    head: l.head,
    cond: l.cond,
    timer: l.timer,
    change: l.change,
    end: l.end,
    must: l.must,
    attach: l.attach,
    lines: wrapLines(loopText[i], FONT.sm, loopWeight(l), w - loopChrome),
  }))
  const loopH = loopLines.reduce((n, l) => n + rem(0.25) + (l.cond || l.timer || l.change || l.end ? LINE : 0) + l.lines.length * LINE + (l.attach?.length ?? 0) * LINE, 0)
  const attachH = attach.length ? rem(0.25) + attach.length * LINE : 0
  const replaced = replacedBy ? replacedLines(replacedBy, avail) : []
  const repH = replaced.length ? rem(0.25) + replaced.length * LINE : 0
  // 量の行は箱の幅(上限 MAXW)に入らなければ折り返して箱を縦に伸ばす(… で切ると、どれだけ変わるかが読めない)
  const metric: MetricLines | undefined = met?.text ? { lines: wrapLines(met.text, FONT.sm, 500, avail), after: met.after, end: met.end, trend: metricTrend(c.metric!) } : undefined
  const metH = metric ? rem(0.25) + metric.lines.length * LINE : 0
  // 札は箱の内側の角に置くので、札のある箱は札の帯の分を空ける。札が2つまでなら上の2つの角に置き(tagCorners)、帯は上だけに取る
  // (上下の両方に取ると、札のない下の帯が中身の下の空きになって、箱が縦に間延びしていた)。3つなら下の角も使うので上下に取る
  const pad: [number, number] = [tags ? TAG_BAND : BOX_PAD, tags > 2 ? TAG_BAND : BOX_PAD]
  const hubs: HubRows = { out: chipRows(hubTags.out, w - chipChrome), into: chipRows(hubTags.into, w - chipChrome, true) }
  // 名前の行はアイコンと名前の列を上下の真ん中で揃えるので、アイコンより低い1行の名前でも行の高さはアイコンの高さ。
  // 箱の高さは中身に要る分だけにする(下限を決めて伸ばすと、1行の名前の箱の上下が空いて見えた)
  const row = Math.max(ICON, (name.length + tech.length) * LINE + repH + metH)
  const h = pad[0] + pad[1] + row + loopH + attachH + rowsHeight(hubs.out) + rowsHeight(hubs.into)
  return { w, h: Math.ceil(h), pad, name, tech, impacts, replaced, loops: loopLines, metric, attach, hubs }
}
/**
 * 図の中の文字の1行の高さ(text-sm の --text-sm--line-height)。図の中の読む文字は、箱の名前も線のラベルも text-sm(1rem)の1つの大きさにする。
 * 大きさが違うと、並んだ字の高さが違って見えるため(区別は太さと地の色で付ける)
 */
const LINE = rem(1.5)
/** 自分自身への手順の行の文字(番号・ラベル)と、その前のループの矢印の幅(アイコンと間)。番号は描く形(stepNumber の数字)で測る */
const loopLine = (l: Loop) => `${stepNumber(l.head)} ${l.label}`
/**
 * 見落とすと困る手順(must)の行の印。手順図が番号の後ろに入れ、描画がその行を太字にして、文字の後ろに薄い注意の色(MUST_BG)を敷く。
 * 再生しなくても、どの手順が要点か図で分かるように。アイコン(⚠)と色の両方で示すと同じことを二重に言うので、印は色と太さだけにする。
 * 理由の文(say)は図に常に出さず、ほかの手順の説明と同じく、指を置いたときと再生で選んだときに吹き出しで出す(常に出すと、図の上に文の箱が重なる)
 */
export const MUST_MARK = "\uE00A"
/** 要点の手順の文字の後ろに敷く地。進みバーの要点の場面の印にも同じ色を使い、図と見比べて同じ意味と読めるようにする */
export const MUST_BG = "bg-mod/20"
/**
 * 入れ子 depth 段のゾーンの中の図の地の色。ゾーンの地(ZoneNode の bg-soft/60)を段の数だけ重ねた色。
 * 手順図の枠のないラベルの文字の後ろに塗る(白い矩形がゾーンの地の上に浮いて、枠のない札に見えないように)
 */
const groundColor = (depth: number) => `color-mix(in srgb, var(--color-soft) ${Math.round((1 - 0.4 ** depth) * 1000) / 10}%, var(--color-panel))`
const LOOP_ICON = rem(1.25)
type Sizes = Map<string, CompBox>
/** 線のラベルの1行の高さと左右の余白。字は text-sm で、行は text-sm の行高より 2px 高くし、同じ線の手順を重ねたかたまりの行の間を空ける */
const LABEL_H = LINE + 2
/** 左右の余白は片側 0.625rem(描画の pl-2.5)。字の大きさ(1rem)に合わせ、下を通る線を字の端から離す */
const LABEL_PAD_X = rem(1.25)

type CompData = {
  drill?: boolean
  w: number
  h: number
  pad?: [number, number]
  id: string
  name: string
  tech: string
  kind: ComponentKind
  icon?: string
  provider?: Provider
  change?: ChangeKind
  pill?: ChangeKind
  status?: ComponentStatus
  review?: ReviewStatusKind
  desc?: string
  state: "rel" | "dim" | "idle"
  flash: boolean
  impacts: string[]
  nameLines: string[]
  techLines: string[]
  loops?: LoopLines[]
  loopsOn?: string[]
  replacedBy?: string
  replacedLines?: string[]
  metric?: MetricLines
  bubble?: ReactNode
  tags: Tags
  attach?: Attached[]
  hubs?: HubRows
  uses?: string[]
}
/**
 * 送り手と受け手が同じコンポーネントの手順(自分自身への手順)。線が引けないので、そのコンポーネントの箱の中に、ループの矢印と番号と手順のラベルの行で描く。
 * 箱の外に出すとコンポーネントや線のラベルに重なるので、箱の大きさに含めて測る(compSize)
 */
/** change は手順の変更の区分(ピルで出す)、end は分岐の枝がこの手順で終わること(「終わり」の札) */
type Loop = { head: string; label: string; must?: boolean; cond?: string; timer?: string; change?: ChangeKind; end?: boolean; attach?: Attached[] }
type Loops = Map<string, Loop[]>
/** titleX: 見出し(名前とクラウドの札)の左端のゾーンの中での位置。線の通らない所に置く(placeTitle)。titleLines: 2行に折った見出しの名前(wrapTitle) */
type ZoneData = { name: string; provider?: Provider; icon?: string; titleX: number; titleLines?: string[] }
/**
 * 吹き出しが避けるもの。コンポーネントの位置(図全体の座標)・図の外枠・いま光っている線とその両端のコンポーネント・光っている線のラベル。
 * コンポーネントと線は React Flow の別々の要素なので、図を組み立てたときにまとめて渡す
 */
/** titles はゾーンの見出し、wires は図のすべての線(コンポーネントの説明の吹き出しが、光っていない線も軽く避けるため) */
/** around はコンポーネントごとの、そのコンポーネントに指を置いたときに光るもの(つながるコンポーネント・線のラベルと、光らないラベル)。説明の吹き出しの置き場所に使う */
/** texts は図のすべての線のラベル(番号の札も)。光っているかどうかによらず、吹き出しが決して重ならないもの */
type Scene = {
  rects: Map<string, Rect>
  bounds: Rect
  lit: Pt[][]
  litNodes: string[]
  litLabels: Rect[]
  marks: Rect[]
  titles: Rect[]
  wires: Pt[][]
  texts: Rect[]
  around?: Map<string, { nodes: string[]; labels: Rect[]; marks: Rect[] }>
}
const EMPTY_SCENE: Scene = { rects: new Map(), bounds: { x: 0, y: 0, w: 0, h: 0 }, lit: [], litNodes: [], litLabels: [], marks: [], titles: [], wires: [], texts: [] }
const SceneCtx = createContext<Scene>(EMPTY_SCENE)
/**
 * 吹き出しを図の中に置けないときの置き場所(大きく見る画面の図の枠の下。Bubble の dock)と、いま説明を出すコンポーネント。
 * コンポーネントの説明は図の中では CSS の指の出入りで出すので、枠の下に出すときはこの node で出し入れする
 */
const DockCtx = createContext<{ el: HTMLElement | null; node?: string }>({ el: null })

type Shape = { width: number; height: number }
/**
 * 本文の縮図で、続きの手順図(長い流れを区切った図)の向きを揃える口。図ごとに配置の候補の大きさ(LAYS の順)を report し、
 * 全部の図がそろったら pick(LAYS の位置)が決まる。図ごとに選ぶと、ある図は横・ある図は縦になり、図どうしでコンポーネントの並びを読み比べられない
 */
/** size は揃えた向きでの、図ごとの幅と高さのいちばん大きいもの。縮図の倍率をこれで決め、どの図も同じ倍率にする(largest) */
export const StagesCtx = createContext<{ report: (id: string, shape: Shape[] | null) => void; pick: number | null; size: Shape | null } | null>(null)

/** StagesCtx の値を作る(手順図の側)。count は続きの図の数 */
export function useStages(count: number) {
  const [shapes, setShapes] = useState<ReadonlyMap<string, Shape[]>>(new Map())
  const report = useCallback(
    (id: string, shape: Shape[] | null) =>
      setShapes((m) => {
        if (shape ? JSON.stringify(m.get(id)) === JSON.stringify(shape) : !m.has(id)) return m
        const n = new Map(m)
        if (shape) n.set(id, shape)
        else n.delete(id)
        return n
      }),
    [],
  )
  const groups = [...shapes.values()]
  const pick = shapes.size >= count ? landscapeAll(groups) : null
  const size = pick === null ? null : largest(groups, pick)
  const w = size?.width
  const h = size?.height
  return useMemo(() => ({ report, pick, size: w === undefined || h === undefined ? null : { width: w, height: h } }), [report, pick, w, h])
}
/** 図の中のコンポーネントへ移る(置き換え先の札を押したとき) */
const JumpCtx = createContext<(id: string) => void>(() => {})
const shift = (r: Rect, d: Pt): Rect => ({ ...r, x: r.x - d.x, y: r.y - d.y })
/**
 * 枠の中でいま見えている範囲(図の座標)。吹き出しはこの中に収める。
 * 図の外枠(配置の大きさ)で決めると、図の横の空いた所が使えず、狭い所でコンポーネントや線の上に乗ってしまう。拡大して見ているときは見えている所に収まる。
 * 枠の大きさがまだ測れていない間は、図の外枠を使う
 */
function useVisible(sc: Scene): Rect {
  const tx = useViewportStore((st) => st.transform[0])
  const ty = useViewportStore((st) => st.transform[1])
  const zoom = useViewportStore((st) => st.transform[2])
  const w = useViewportStore((st) => st.width)
  const h = useViewportStore((st) => st.height)
  // 枠の縁に接して置くと、枠の角の丸みと影で切れて見えるので、少し内側に収める
  const m = 12 / (zoom || 1)
  return w && h && zoom ? { x: -tx / zoom + m, y: -ty / zoom + m, w: w / zoom - 2 * m, h: h / zoom - 2 * m } : sc.bounds
}
/** 吹き出しが避けるものを、置く場所(origin)からの座標にする。own は指しているコンポーネント(ほかのコンポーネントから除く)。bounds は吹き出しを収める範囲(図の座標) */
function obstacles(sc: Scene, origin: Pt, own: string[], extra: string[], bounds: Rect): Obstacles {
  const keep = new Set([...sc.litNodes, ...extra].filter((id) => !own.includes(id)))
  return {
    avoid: [...keep].flatMap((id) => (sc.rects.has(id) ? [shift(sc.rects.get(id)!, origin)] : [])),
    lines: sc.lit.map((l) => l.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y }))),
    labels: sc.litLabels.map((r) => shift(r, origin)),
    marks: sc.marks.map((r) => shift(r, origin)),
    titles: sc.titles.map((r) => shift(r, origin)),
    // 図の中の文字はどれも隠さない: 線のラベル(光っていないものも)・箱(指しているものも)・ゾーンの見出し
    block: [...sc.texts, ...sc.rects.values(), ...sc.titles].map((r) => shift(r, origin)),
    others: [...sc.rects].filter(([id]) => !own.includes(id) && !keep.has(id)).map(([, r]) => shift(r, origin)),
    bounds: shift(bounds, origin),
  }
}
/**
 * コンポーネントの説明の吹き出しが避けるもの。ほかのコンポーネントはすべて隠してはいけないものにし、光っている線は軽く数える。
 * ほかのコンポーネントを軽く数えると、枠の縁に近いコンポーネントでは隣のコンポーネントを丸ごと隠す所を選んでいた。説明しているのはコンポーネントそのものなので、
 * 線は一部が隠れてもたどれるが、隣のコンポーネントは名前ごと読めなくなる。
 * 線は光っていないものも軽く数える(光っている線だけを数えると、隣のコンポーネントに入ってくる線の上に、遠く離れて置くことがあった)
 */
function tipObstacles(sc: Scene, origin: Pt, own: string, bounds: Rect): Obstacles {
  // 吹き出しはまず箱に接する所に置く。文字(ラベル・箱)に被らない所を選んだうえで、指を置いて光っている(つながる)コンポーネントがあれば、
  // それだけを隠してはいけないものにし、薄くなったコンポーネントはなるべく隠したくないもの(others)に下げる(光っているコンポーネントの角にかかるより、薄いコンポーネントにかかるほうがよい)
  // 置き場所は、いま光っているものではなく、そのコンポーネントに指を置いたときに光るもの(around)で決める。吹き出しはそのときにしか出ないので。
  // いまの光り方で決めると、指が箱から吹き出しへ移る途中で光り方が変わるたびに吹き出しが箱の反対側へ跳び、指の下から逃げて押せない
  const f = sc.around?.get(own)
  const at = f ? { ...sc, litNodes: f.nodes, litLabels: f.labels, marks: f.marks } : sc
  const o = obstacles(at, origin, [own], at.litNodes.length ? [] : [...sc.rects.keys()], bounds)
  // コンポーネントの説明は、尾とそのコンポーネントの間にほかのコンポーネントを挟まない(挟むと、挟まったコンポーネントの説明に見える)
  const across = [...sc.rects].flatMap(([id, r]) => (id === own ? [] : [{ x: r.x - origin.x, y: r.y - origin.y, w: r.w, h: r.h }]))
  return { ...o, lines: [], softLines: sc.wires.map((l) => l.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y }))), across, near: true }
}
/** heads: 手順図で、いま光らせる手順と見落とすと困る手順の番号(「③」)。ラベルの行のうち、その番号の手順の行(と要点の文の行)を光らせ・印の色にする */
type EdgeData = {
  points: Pt[]
  label: string
  labelBox?: Rect
  headBox?: Rect
  heads?: { on: string[]; must: string[]; tips: Record<string, string> }
  travel?: "forward" | "back"
  slot?: [number, number]
  async?: boolean
  removed?: boolean
  back?: boolean
  state: "on" | "dim" | "idle"
  bubble?: { content: ReactNode; ends: string[] }
  tipAt?: string
  depth?: number
  onHover: (on: boolean, step?: string) => void
}

/* ---------- ラベルの幅 ---------- */

/**
 * 分岐の枝の条件を、線のラベルの行の中に札として書く印。ラベルは文字だけで配置(大きさ)と描画に渡るので、札の所を私用の文字ではさむ。
 * 手順図が `condMark("上限内なら")` を番号の後ろに入れ、描画(LabelText)が札にする
 */
export const condMark = (text: string) => `\uE000${text}\uE001`
/** 手順の変更の区分(新規・変更・削除)のピルの印。手順図がラベルの後ろに入れる(新規の手順を、ほかの手順と同じ見た目にしないため) */
export const changeMark = (kind: ChangeKind) => `\uE002${kind}\uE003`
/** 分岐の枝がこの手順で終わる印。手順図がラベルの後ろに入れ、描画が「終わり」の札にする(その枝の後に続く手順がないと、図で読めるように) */
export const END_MARK = "\uE004"
/** 手順に添付した図(view)の印。手順図がラベルの後ろに入れ、描画が押せる印(AttachMark)にする。幅を測れるよう題も入れる */
export const attachMark = (id: string, title: string) => `\uE005${id}\uE007${title}\uE006`
/** 時刻・時間の条件(「5分たったら」)の印。手順図が番号の後ろに入れ、描画が時計の札(TimerTag)にする */
export const timerMark = (text: string) => `\uE008${text}\uE009`
const END_TEXT = "終わり"
const MARKS = /\uE000([^\uE001]*)\uE001|\uE002(new|modified|removed)\uE003|\uE005([^\uE007]*)\uE007([^\uE006]*)\uE006|\uE004|\uE008([^\uE009]*)\uE009|\uE00A/g
type Token =
  | { t: "head"; v: string }
  | { t: "text"; v: string }
  | { t: "cond"; v: string }
  | { t: "change"; v: ChangeKind }
  | { t: "end" }
  | { t: "attach"; id: string; v: string }
  | { t: "timer"; v: string }
/** ラベルの行を、文字と札(条件・変更の区分・終わり)に分ける。測る(lineWidth)のと描く(LabelText)のとで同じ分け方にする */
function tokens(given: string): Token[] {
  // 要点の印(MUST_MARK)は行の太さと地で描くので、字の並びからは外す(mustLine で見る)
  const text = given.replaceAll(MUST_MARK, "")
  const out: Token[] = []
  // 行の頭の手順の番号(「①」「⑤a」)は、数字の太字で描く(stepNumber)ので、字の並びと分けておく
  const head = text.match(STEP_HEAD)?.[0]
  if (head) out.push({ t: "head", v: head })
  let at = head?.length ?? 0
  for (const m of text.matchAll(MARKS)) {
    if (m.index > at) out.push({ t: "text", v: text.slice(at, m.index) })
    out.push(
      m[5] !== undefined
        ? { t: "timer", v: m[5] }
        : m[1] !== undefined
          ? { t: "cond", v: m[1] }
          : m[2]
            ? { t: "change", v: m[2] as ChangeKind }
            : m[3] !== undefined
              ? { t: "attach", id: m[3], v: m[4] }
              : { t: "end" },
    )
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ t: "text", v: text.slice(at) })
  return out
}
/** 読み上げ・コピー用に、札の印を文字にする(要点の印は太さと地だけで見せるので、読み上げでは「要点」と言う) */
const markText = (text: string) =>
  tokens(text.replaceAll(MUST_MARK, "要点 "))
    .map((k) =>
      k.t === "text" || k.t === "head"
        ? k.v
        : k.t === "cond"
          ? `(${k.v}) `
          : k.t === "change"
            ? ` (この手順は${CHANGE_LABEL[k.v]})`
            : k.t === "attach"
              ? ` (図: ${k.v})`
              : k.t === "timer"
                ? `(${k.v}) `
                : ` (${END_TEXT})`,
    )
    .join("")
/** 条件・時刻・終わりの字(枠なし)と、前後の語との間(mr-1・ml-1) */
const TAG_GAP = rem(0.25)
/** ラベルの後ろのピルの左右の余白(px-1)・前の間(ml-1)・縁(1px ずつ) */
const PILL_PAD = rem(0.75) + 2
/** 要点の手順(must)の行か。その行は太字で描くので、太字で測る */
const mustLine = (text: string) => text.includes(MUST_MARK)
/** 要点の手順の行の、文字の後ろに敷く地の左右のはみ出し(-mx-1 px-1 の片側) */
const MUST_PAD = rem(0.25)
/** 線のラベルの文字の幅(札は札の文字の太さと余白を足して測る。要点の行は太字と地のはみ出しの分も)。字はどれも text-sm で、変更の区分のピルだけ text-fine */
const lineWidth = (text: string) =>
  (mustLine(text) ? 2 * MUST_PAD : 0) +
  tokens(text).reduce(
    (n, k) =>
      n +
      (k.t === "head"
        ? textWidth(stepNumber(k.v), FONT.sm, 600)
        : k.t === "text"
          ? textWidth(k.v, FONT.sm, mustLine(text) ? 600 : 500)
          : k.t === "cond"
            ? textWidth(k.v, FONT.sm, 600) + TAG_GAP
            : k.t === "attach"
              ? attachWidth(k.v, FONT.sm) + rem(0.25)
              : k.t === "timer"
                ? timerTagWidth(k.v, FONT.sm) + TAG_GAP
                : k.t === "end"
                  ? textWidth(END_TEXT, FONT.sm, 600) + TAG_GAP
                  : textWidth(CHANGE_LABEL[k.v], FONT.fine, 600) + PILL_PAD),
    0,
  )
/**
 * 添付した図の印(AttachMark)の幅: 図のアイコンと間(gap-1)・題(枠のない下線の太字)。
 * size は描く字の大きさ(図の中は text-sm で、アイコンも字の高さの size-4。ほかの図の箱は AttachMark の既定の text-fine と size-3)
 */
export function attachWidth(title: string, size = FONT.fine) {
  return (size > FONT.fine ? rem(1) : rem(0.75)) + rem(0.25) + textWidth(title, size, 600)
}
/** 手順の番号で始まる行(手順図のラベルの1つの手順の始まり。分岐の枝は「⑤a」、並列のまとまりは「⑤-1」)。続く行はその手順の要点の文 */
const STEP_HEAD = /^(?:[\u2460-\u2473]|\(\d+\))(?:[a-z]|-\d+)?/
/**
 * 要点の文を折り返す最小の幅。手順のラベルが短くても、要点の文が細い柱になって語の途中で折れないように
 * (字が 13px だったときの 16rem では「0 / 未満」のように数と単位の間で折れた。字を 1rem にしたので、同じ約 21 字が入る 21rem にする)
 */
const NOTE_MIN = rem(21)
/**
 * 線のラベルの行。手順図は1本の線に載る手順を1行ずつ(番号で始まる行)、見落とすと困る手順はその下に要点の文の行を書いてくる(改行で区切る)。
 * 手順の行は折り返さない(番号とラベルを1つの読みにする)。
 * 要点の文は手順の行の幅(短ければ NOTE_MIN)で折り返す
 */
function labelLines(text: string): string[] {
  const lines = text.split("\n")
  const avail = Math.max(NOTE_MIN, ...lines.filter((l) => STEP_HEAD.test(l)).map(lineWidth))
  return lines.flatMap((l) => (STEP_HEAD.test(l) || lines.length === 1 ? [l] : wrapLines(l, FONT.sm, 500, avail)))
}
// 同じ接続を再び使う手順は、説明の折り返しと区別できるよう番号の間だけ空ける。
const STEP_GAP = rem(0.75)
function labelSize(text: string) {
  const lines = labelLines(text)
  const gaps = lines.filter((l, i) => i > 0 && STEP_HEAD.test(l)).length
  return { w: Math.max(...lines.map(lineWidth)) + LABEL_PAD_X, h: lines.length * LABEL_H + gaps * STEP_GAP }
}

/* ---------- 線の整形 ---------- */

const same = (a: number, b: number) => Math.abs(a - b) < 0.5

/** 同一直線上の点と重なった点を取り除く */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const q = out[out.length - 1]
    const r = out[out.length - 2]
    if (q && same(q.x, p.x) && same(q.y, p.y)) continue
    if (q && r && ((same(r.x, q.x) && same(q.x, p.x)) || (same(r.y, q.y) && same(q.y, p.y)))) out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

/**
 * 階層の境目で ELK が作る数pxの段差を消す。
 * 短い区間の前後どちらかの区間をずらして、段差のない1本の線にする。
 * 端点はコンポーネントの辺の上を縦にだけ動かせる(横に動かすと箱から離れる)。
 */
function straighten(input: Pt[]): Pt[] {
  let pts = simplify(input.map((p) => ({ ...p })))
  for (let guard = 0; guard < 20; guard++) {
    const last = pts.length - 1
    let fixed = false
    for (let i = 0; i < last; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len === 0 || len >= 10) continue
      if (same(a.x, b.x)) {
        // 縦の段差: 後ろの横区間を a の高さへ、だめなら前の横区間を b の高さへ
        if (i + 2 <= last) {
          pts[i + 1].y = a.y
          pts[i + 2].y = a.y
        } else if (i - 1 >= 0) {
          pts[i - 1].y = b.y
          a.y = b.y
        } else continue
      } else if (same(a.y, b.y)) {
        // 横の段差: 端点でない縦区間を寄せる
        if (i + 2 < last) {
          pts[i + 1].x = a.x
          pts[i + 2].x = a.x
        } else if (i - 1 >= 1) {
          pts[i - 1].x = b.x
          a.x = b.x
        } else continue
      } else continue
      pts = simplify(pts)
      fixed = true
      break
    }
    if (!fixed) break
  }
  // 1px 未満のずれ(ELK の端点の丸め)を揃え、斜めの線を残さない。
  // 始点側は前から、終点側は後ろから合わせる(端点そのものは動かさない)
  const last = pts.length - 1
  const near = (u: number, v: number) => u !== v && Math.abs(u - v) < 1.5
  for (let i = 0; i < last - 1; i++) for (const k of ["x", "y"] as const) if (near(pts[i][k], pts[i + 1][k])) pts[i + 1][k] = pts[i][k]
  for (let i = last; i > 1; i--) for (const k of ["x", "y"] as const) if (near(pts[i][k], pts[i - 1][k])) pts[i - 1][k] = pts[i][k]
  // 前後の合わせ方が食い違うと(3点の線で中の点が前に揃い、また後ろに戻る)斜めの区間が残り、
  // 縦横どちらでもない区間にはラベルを置けなくなる。残った区間は前から揃える。
  // 横のずれは終点をコンポーネントの辺に沿って縦に動かして消せる。縦のずれは中の点だけを動かす。
  for (let i = 0; i < last; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    if (near(a.y, b.y)) b.y = a.y
    else if (near(a.x, b.x)) {
      if (i + 1 < last) b.x = a.x
      else if (i > 0) a.x = b.x
    }
  }
  return simplify(pts)
}

/* ---------- ラベルの配置 ---------- */

type Seg = { a: Pt; b: Pt; edge: number }

const segBox = (s: { a: Pt; b: Pt }): Rect => ({ x: Math.min(s.a.x, s.b.x), y: Math.min(s.a.y, s.b.y), w: Math.abs(s.b.x - s.a.x), h: Math.abs(s.b.y - s.a.y) })
const segs = (pts: Pt[], edge: number): Seg[] => pts.slice(1).map((b, i) => ({ a: pts[i], b, edge }))

/** 区間のうち、他の線と重なっていない部分(幹を共有する部分を除く) */
function uniqueParts(s: Seg, others: Seg[]): Seg[] {
  const horiz = same(s.a.y, s.b.y)
  const lo = horiz ? Math.min(s.a.x, s.b.x) : Math.min(s.a.y, s.b.y)
  const hi = horiz ? Math.max(s.a.x, s.b.x) : Math.max(s.a.y, s.b.y)
  const covered = others
    .filter((o) => (horiz ? same(o.a.y, o.b.y) && same(o.a.y, s.a.y) : same(o.a.x, o.b.x) && same(o.a.x, s.a.x)))
    .map((o) => (horiz ? [Math.min(o.a.x, o.b.x), Math.max(o.a.x, o.b.x)] : [Math.min(o.a.y, o.b.y), Math.max(o.a.y, o.b.y)]))
    .sort((p, q) => p[0] - q[0])
  const free: [number, number][] = []
  let cur = lo
  for (const [c0, c1] of covered) {
    if (c1 <= cur || c0 >= hi) continue
    if (c0 > cur) free.push([cur, c0])
    cur = Math.max(cur, c1)
  }
  if (cur < hi) free.push([cur, hi])
  // 行き先側から順に並べる
  const towardB = horiz ? s.b.x > s.a.x : s.b.y > s.a.y
  if (towardB) free.reverse()
  return free.map(([p, q]) => {
    const [from, to] = towardB ? [p, q] : [q, p]
    return horiz ? { a: { x: from, y: s.a.y }, b: { x: to, y: s.a.y }, edge: s.edge } : { a: { x: s.a.x, y: from }, b: { x: s.a.x, y: to }, edge: s.edge }
  })
}

/** ラベルの箱とほかの線の間に空ける幅 */
const LINE_CLEAR = 3
/** ラベルの箱とコンポーネントの間に空ける幅。置き場所の評価と、配置を選び直すかの判定(clash)で同じ幅を使う */
const CLASH_GAP = 4

/**
 * ラベルの置き場所を決める。ELK に場所を取らせると層の間が広がるので、配置後に置く。
 * 置くのはその線だけが通る区間(幹は避ける)。行き先に近い区間から、線の上 → 線の脇の順に試し、
 * コンポーネント・他のラベル・他の線と重ならない最初の位置を使う。コンポーネントかほかのラベルに重なる位置しかない線は failed で返し、
 * layoutDir がその線だけ ELK に場所を取らせて配置し直す。
 * 図の外枠(bounds)からはみ出す位置も、コンポーネントに重なるのと同じに扱う。最初の見え方は外枠で決め(縮めない)、
 * 外枠を広げると図が列からはみ出すので、はみ出したラベルは枠の端で切れて読めない
 */
function placeLabels(
  paths: Pt[][],
  labels: (string | undefined)[],
  obstacles: Rect[],
  bounds: Rect,
  fromStart: (i: number) => boolean = () => false,
): { boxes: (Rect | undefined)[]; failed: number[] } {
  const all = paths.map((p, i) => segs(p, i))
  const flat = all.flat()
  const placed: Rect[] = []
  const result: (Rect | undefined)[] = paths.map(() => undefined)
  const failed: number[] = []
  // 置ける場所が少ない(短い)線から先に決める
  const order = paths.map((_, i) => i).filter((i) => labels[i] && paths[i].length >= 2)
  order.sort((p, q) => labelSize(labels[q]!).w - labelSize(labels[p]!).w)

  const penalty = (box: Rect, edge: number) => {
    let n = 0
    // コンポーネントとの間は、配置を選ぶときの判定(clash)と同じだけ空ける。狭いと、置けたはずのラベルがコンポーネントに接し、その配置ごと選ばれなくなる
    for (const o of obstacles) if (overlap(o, box, CLASH_GAP)) n += 100
    if (box.x < bounds.x || box.y < bounds.y || box.x + box.w > bounds.x + bounds.w || box.y + box.h > bounds.y + bounds.h) n += 100
    for (const o of placed) if (overlap(o, box, 2)) n += 100
    // ほかの線は、箱を横切るだけでなく縁に接するのも避ける(縁に沿って走る線は、ラベルの箱から線が出ているように見える)
    for (const s of flat) if (s.edge !== edge && overlap(segBox(s), box, LINE_CLEAR)) n += 10
    // ほかの線をまたぐしかないときは、線の曲がり角に載る所を避け、まっすぐな所でまたぐ(角に載ると、ラベルがその線の折れた先のラベルに読め、
    // 角のそばの矢じりや点も隠れる)。曲がり角は線の途中の点。端(コンポーネントの辺)は除く
    for (const [j, p] of paths.entries()) if (j !== edge) for (const q of p.slice(1, -1)) if (overlap({ ...q, w: 0, h: 0 }, box, LINE_CLEAR + 4)) n += 5
    return n
  }

  for (const i of order) {
    const { w, h } = labelSize(labels[i]!)
    const others = flat.filter((s) => s.edge !== i)
    const own = all[i]
    const target = own[own.length - 1].b
    // 手順のラベル(fromStart)は出発点に近い区間から試す。手順は「誰が → 誰に」の順に読むので、出発点のそばにあると、どのコンポーネントから出た線の手順か
    // すぐ追える(行き先のそばに置くと、行き先に集まる線のどれのラベルか分からない)。uniqueParts は区間の中を行き先側から並べるので、その順も逆にする
    const start = fromStart(i)
    const parts = start ? own.flatMap((s) => uniqueParts(s, others).reverse()) : [...own].reverse().flatMap((s) => uniqueParts(s, others))
    // 1行の手順は、線を左右に残して読める横区間の中央を優先する。
    // 曲がる前の縦線の脇に置くと、折れた先の長い横線がどの手順か追いにくい。
    const centered: Rect[] = []
    const onLine: Rect[] = []
    const beside: Rect[] = []
    // 手順のラベルは区間ごとに(線の上 → 脇の順で)試し、出発点に近い区間の脇を、遠い区間の線の上より先にする。線の上だけを先に全部試すと、
    // 出発点のそばの区間はほかの線が近くて載せられず、行き先の手前の短い区間に載っていた(部品カタログの F-9 の ⑤ URL)
    const byPart: Rect[][] = []
    for (const p of parts) {
      const [l0, b0] = [onLine.length, beside.length]
      const horiz = same(p.a.y, p.b.y)
      const len = horiz ? Math.abs(p.b.x - p.a.x) : Math.abs(p.b.y - p.a.y)
      // 行き先の矢印の手前は空ける
      const endGap = same(p.b.x, target.x) && same(p.b.y, target.y) ? 12 : 4
      const usable = len - endGap - 4
      const dir = horiz ? Math.sign(p.b.x - p.a.x) : Math.sign(p.b.y - p.a.y)
      const along = (t: number) => (horiz ? p.a.x + dir * (4 + usable * t) : p.a.y + dir * (4 + usable * t))
      const ts = start ? [0.15, 0.3, 0.5, 0.7, 0.85] : [0.5, 0.3, 0.7, 0.15, 0.85]
      if (horiz && usable >= w + 8) {
        if (start && h === LABEL_H && usable >= w + 24) centered.push({ x: (p.a.x + p.b.x - w) / 2, y: p.a.y - h / 2, w, h })
        for (const t of ts) {
          const cx = Math.min(Math.max(along(t), Math.min(p.a.x, p.b.x) + 4 + w / 2), Math.max(p.a.x, p.b.x) - endGap - w / 2)
          onLine.push({ x: cx - w / 2, y: p.a.y - h / 2, w, h })
        }
      }
      if (!horiz && usable >= h + 8) {
        for (const t of ts) onLine.push({ x: p.a.x - w / 2, y: along(t) - h / 2, w, h })
      }
      if (horiz && usable >= 24) {
        for (const t of ts) {
          const cx = along(t)
          for (const y of [p.a.y - h - 3, p.a.y + 3]) beside.push({ x: cx - w / 2, y, w, h })
        }
      }
      if (!horiz && usable >= h) {
        for (const t of ts) {
          const cy = along(t)
          for (const x of [p.a.x + 4, p.a.x - w - 4]) beside.push({ x, y: cy - h / 2, w, h })
        }
      }
      byPart.push(h >= 3 * LABEL_H ? [...beside.slice(b0), ...onLine.slice(l0)] : [...onLine.slice(l0), ...beside.slice(b0)])
    }
    // 隣り合うコンポーネントの間の短い線は、どの区間も短すぎて候補が出ない。ラベルを落とさないよう、
    // 一番長い区間の中央の上下に置く候補を足す(コンポーネントやほかのラベルとの重なりは penalty で避ける)
    if (!onLine.length && !beside.length && own.length) {
      const s = own.reduce((m, x) => (Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) > Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) ? x : m))
      const cx = (s.a.x + s.b.x) / 2
      const cy = (s.a.y + s.b.y) / 2
      for (const y of [cy - h - 3, cy + 3]) beside.push({ x: cx - w / 2, y, w, h })
    }
    let best: Rect | undefined
    let bestScore = Infinity
    // 3行以上のラベル(手順の要点の文つき)は線の脇を先に試す。線の上に載せると、自分の線が大きな箱を貫いて見える
    const cands = start && byPart.some((b) => b.length) ? [...centered, ...byPart.flat()] : h >= 3 * LABEL_H ? [...beside, ...onLine] : [...onLine, ...beside]
    for (const [k, c] of cands.entries()) {
      const score = penalty(c, i) * 1000 + k
      if (score < bestScore) {
        best = c
        bestScore = score
      }
      if (score < 1000) break
    }
    if (best) {
      placed.push(best)
      result[i] = best
    }
    // コンポーネントかほかのラベルに重なる位置しかなかった(線をまたぐだけなら読めるので失敗にしない)。
    // ただし2行以上のラベル(同じ線の手順を重ねたかたまり・手順の要点の文つき)は、ほかの線をまたぐなら失敗にする。かたまりの字の後ろは地の色で塗るので、
    // 下をくぐる線は途中で切れて見え、どこへ行く線か追えない(字を 1rem にしてかたまりが広くなり、1行の字の高さの見積もりでは置ける所が足りなくなった)
    if (!best || bestScore >= 100 * 1000 || (h >= 2 * LABEL_H && bestScore >= 10 * 1000)) failed.push(i)
  }
  return { boxes: result, failed }
}

/* ---------- レイアウト ---------- */

/** 間隔の設定。ELK はこれを子のグラフ(ゾーンの中)に引き継がないので、ゾーンにも同じものを渡す。
 *  渡さないとゾーンの中だけ層の間が既定の 20px に縮み、隣り合うコンポーネントの間の線にラベルが入らない */
const SPACING = {
  "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(3)),
  // 線とコンポーネントの間を広めに取り、行き先の手前の横区間にラベルを置けるようにする
  "elk.layered.spacing.edgeNodeBetweenLayers": String(rem(4)),
  // 平行に走る線の間は、どの線をたどっているか目で追える 24px を空ける(14px では隣の線と1本に見えた)
  "elk.layered.spacing.edgeEdgeBetweenLayers": String(PARALLEL_GAP),
  "elk.spacing.edgeEdge": String(PARALLEL_GAP),
  "elk.spacing.portPort": String(PARALLEL_GAP),
  "elk.spacing.nodeNode": String(rem(1.5)),
}

type Dir = "RIGHT" | "DOWN"
/**
 * 配置の候補。横に流す配置(RIGHT)と上から下へ流す配置(DOWN)。本文の縮図と画像は横長の枠にいちばん大きく入るほう(landscape)、
 * 大きく見る画面は枠に大きく入るほうか、読み手が選んだ向きを使う
 */
const KEYS = ["RIGHT", "DOWN"] as const
type Key = (typeof KEYS)[number]
/**
 * 本文の縮図と画像の候補。KEYS に、外のゾーンごとの塊を縦に組んで横に並べる配置(COLS。layoutDir の split)を足す。
 * 大きく見る画面は縦・横の切り替えと組み替えがあるので KEYS だけを使う
 */
const LAYS = [...KEYS, "COLS"] as const
/**
 * COLS は塊をまたぐ線を ELK でなく後から引く(routeSide)ので、またぐ線が多いと線が図の中を回り込み、並んで走る線や置けないラベルが増える。
 * ゾーンをまたぐ線がこの数までの図だけで組む(入れ子の構成図で、外のゾーンどうしが数本の線でつながる形を救うための候補)
 */
const COLS_MAX_CROSSING = 3
/**
 * COLS を候補に残すか。横・縦の配置で置けたラベルを1つでも置けないか、線の長さと曲がり(wireCost)が横・縦の短いほうの 1.25 倍を超えるなら、
 * 読みにくくなった分が大きく入る利点を上回るので外す(候補から外せば、縮図の選び方にも「ほかの配置」の確かめにも出ない)
 */
function colsReadable(spec: Spec, cols: Laid, plain: Laid[]): boolean {
  const lost = spec.connections.some((k, i) => k.label && !cols.labelBoxes[i] && plain.some((l) => l.labelBoxes[i]))
  // 線を比べる相手は、縮図に選ばれうる形(はっきり縦長でない)の横・縦の配置。はっきり縦長の配置は縮図には選ばれないので、線が短くても COLS を外す理由にならない
  // (縦に流す配置の線が素直になったぶん、縦長の配置とだけ比べて COLS を外し、細長い帯の横の配置で縮図を組んでいた)
  const rivals = plain.filter((l) => wideEnough({ width: l.ext.w, height: l.ext.h }))
  return !lost && wireCost(cols.paths) <= 1.25 * Math.min(...(rivals.length ? rivals : plain).map((l) => wireCost(l.paths)))
}
type Lay = (typeof LAYS)[number]

/** 本文の縮図(と画像)の配置。横長の枠にほぼ同じ大きさで入る配置の中で、線のいちばんたどりやすいもの(landscapeRead) */
const thumbLay = (all: Record<Lay, Laid>): Lay =>
  LAYS[
    landscapeRead(
      LAYS.map((k) => ({ width: all[k].ext.w, height: all[k].ext.h })),
      LAYS.map((k) => lineCost(all[k])),
    )
  ]
/**
 * 部品の辺に沿って走る線の区間の数。辺から HUG_GAP 未満の所を HUG_RUN 以上、辺と平行に走る区間(その線の両端の部品は除く)。
 * 沿って走る線は、その部品から出入りする線に見え、どの部品の線かを読み違える。長さは、幅の広い部品(MAXW まで)の辺のほぼ全部に沿う長さ
 * (短い辺の脇を通るだけの線は、どの配置にもあり、読み違えない)
 */
const HUG_GAP = 16
const HUG_RUN = 300
function hugs(l: Laid): number {
  const boxes = [...compBoxes(l.out).values()]
  const inside = (p: Pt, r: Rect) => p.x >= r.x - 2 && p.x <= r.x + r.w + 2 && p.y >= r.y - 2 && p.y <= r.y + r.h + 2
  let n = 0
  for (const ps of l.paths) {
    if (ps.length < 2) continue
    const others = boxes.filter((r) => !inside(ps[0], r) && !inside(ps.at(-1)!, r))
    // 同じ向きに続く点は1つの区間にまとめる
    for (let i = 0, j = 1; j < ps.length; i = j, j++) {
      const flat = Math.abs(ps[i].y - ps[j].y) < 0.5
      if (!flat && Math.abs(ps[i].x - ps[j].x) >= 0.5) continue
      while (j + 1 < ps.length && (flat ? Math.abs(ps[j + 1].y - ps[i].y) < 0.5 : Math.abs(ps[j + 1].x - ps[i].x) < 0.5)) j++
      const [a, b] = flat ? [ps[i].x, ps[j].x] : [ps[i].y, ps[j].y]
      const [lo, hi, at] = [Math.min(a, b), Math.max(a, b), flat ? ps[i].y : ps[i].x]
      for (const r of others) {
        const d = Math.min(...(flat ? [r.y, r.y + r.h] : [r.x, r.x + r.w]).map((v) => Math.abs(v - at)))
        const along = flat ? Math.min(hi, r.x + r.w) - Math.max(lo, r.x) : Math.min(hi, r.y + r.h) - Math.max(lo, r.y)
        if (d > 0.5 && d < HUG_GAP && along >= HUG_RUN) n++
      }
    }
  }
  return n
}
/**
 * 部品の辺に沿って走る線1つを、線のたどりやすさの目安に換算した量(px)。交わり60個ほどの重さで、沿って走る線のない配置がほかにあれば、それを選ぶ
 * (交わりは線をたどれば読み分けられるが、沿って走る線はどの部品の線かを取り違えさせる)
 */
const HUG = 10000
/**
 * 配置の線のたどりやすさ。ER図・クラス図と同じ目安(readCost。交わり・曲がり・長さ)に、部品の辺に沿って走る線(hugs)を足したもの。
 * 縮図・大きく見る画面・拡大縮小のあとの選び直しで何度も見るので、配置ごとに1度だけ測る
 */
const costs = new WeakMap<Laid, number>()
const lineCost = (l: Laid) => {
  // 同じ大きさで読めるなら、短さより表の順に上から追える専用の行を優先する。
  if (l.orderedLanes) return 0
  return costs.get(l) ?? costs.set(l, readCost(l.paths) + HUG * hugs(l) + BEND_MORE * l.paths.reduce((n, p) => n + bendCount(p), 0)).get(l)!
}
/**
 * 構成図・手順図で、折れ1つに readCost の曲がり(48px)へ足す重さ(px)。構成図は箱の数に比べて線が少なく、どの候補も長さはあまり変わらないので、
 * 曲がりが長さに埋もれ、折れを重ねる配置が選ばれていた。折れの少ない(素直な線の)配置を、少し長くても選ぶ。交わり(160px)よりは軽くする
 */
const BEND_MORE = 72
/**
 * 線の交わる配置のために作る、並びの探索の出発点を変えた並び(ELK の randomSeed)。ELK は段の中の並びを、出発点の並びから交わりを減らす向きに
 * 入れ替えて決めるので、ゾーンの入れ子で動ける並びが限られる構成図では、出発点によって行き着く並びが変わり、交わりの数が違う(既定の出発点がいちばん少ないとは限らない)。
 * 試した中で交わりの減ることが多かった2つにする(数を増やすと、交わる図の配置の時間がその数だけ延びる)
 */
const SEEDS = ["2", "3"]
/**
 * 線の交わる配置(base)に、出発点を変えた並びを足して、線のいちばんたどりやすいものを選ぶ(縮図と同じ選び方 landscapeRead。大きさがほぼ同じものの中から)。
 * 交わりがなければ作らない(並べ直して減らせるのは主に交わりで、どの図にも配置をやり直すと待つ時間が延びる)。
 * 続きの手順図(段の順や段の中の並びを流れ全体で決めた plan.layers・plan.pos)では作らない(図どうしでコンポーネントの並びを揃えて読み比べるため)
 */
async function untangle(base: Laid, plan: Plan, again: (tune: Record<string, string>) => Promise<Laid>): Promise<Laid> {
  if (plan.layers || plan.pos || !crossings(base.paths)) return base
  // 元の並びで置けた線のラベルを置けなくなった並びは外す(ラベルが消えると、手順の番号やつながりの意味が読めなくなる。COLS と同じ)
  const more = (await Promise.all(SEEDS.map((seed) => again({ "elk.randomSeed": seed })))).filter((l) => base.labelBoxes.every((b, i) => !b || l.labelBoxes[i]))
  const all = [base, ...more]
  return all[
    landscapeRead(
      all.map((l) => ({ width: l.ext.w, height: l.ext.h })),
      all.map(lineCost),
    )
  ]
}
/** tags: コンポーネントの札を置く角(tagCorners) */
/** ext: 中身(ゾーン・コンポーネント・線・ラベル)の範囲に余白を足した矩形。最初の見え方と枠の高さはこれで決める */
/** 2行以上のラベル(手順の説明など)とみなす高さ。これより低いラベルは線の脇に寄せて置けるので、線が接しても読み違えない */
const TALL_LABEL = 2 * LINE
/** 長い線のラベルを出発点の近くに写さない、線の集まるコンポーネント(ハブ)の線の本数。5本までのコンポーネントは写す(長い線を出発点で見分けられるように)。
 * 6本以上になると、ハブの周りが写しで埋まり、同じラベルが2つずつ並んで線の本数が倍に見える */
const HUB_DEGREE = 6
type Laid = {
  orderedLanes?: boolean
  out: ElkNode
  paths: Pt[][]
  labelBoxes: (Rect | undefined)[]
  headBoxes: (Rect | undefined)[]
  titles: Map<string, { x: number; w: number; h: number; lines?: string[] }>
  tags: Map<string, Tags>
  ext: Rect
}

/* ---------- コンポーネントの札の角 ---------- */

/** コンポーネントの箱の内側の角に置く札(新規・変更・削除のピル、クラウドの札、障害・劣化の札)の角 */
type Corner = "tl" | "tr" | "bl" | "br"
type Tags = { change?: Corner; provider?: Corner; status?: Corner }
/**
 * 札は箱の内側の角に、枠線から離して置く。縁をまたいで置くと、札が枠線や状態の輪(ring)に重なって読みにくく、
 * 隣の箱との間も狭くなるため
 */
const CORNER_CLASS: Record<Corner, string> = { tl: "top-1.5 left-1.5", tr: "top-1.5 right-1.5", bl: "bottom-1.5 left-1.5", br: "bottom-1.5 right-1.5" }
/** 札の高さ(Badge の h-5)と、箱の枠線からの位置(top-1.5・left-1.5 など) */
const TAG_H = rem(1.25)
const TAG_INSET = rem(0.375)
/** 札のある箱の上下に空ける帯。枠線からの間・札の高さ・中の文字との間 */
const TAG_BAND = TAG_INSET + TAG_H + rem(0.25)
/** 札の幅。text-fine の 600 と左右の余白(px-1.5)・枠線。障害・劣化の札はアイコン(size-3)と間(gap-1)の分を足す */
const tagWidth = (text: string, icon = false) => badgeWidth(text) + (icon ? rem(0.75) + rem(0.25) : 0)

/**
 * 札を置く角を、線の来ない角から選ぶ。札は箱の内側に置くが、線の入ってくる角のそばにあると矢じりと札が近く、
 * 矢印がどこを指しているかも、札の文字も読みにくくなるため。線の形は変えない(線の端は段差の除去や見出しの避け方で決まっていて、動かすとそちらと競う)。
 * 札ごとにいつもの角を先に試し(新規・変更は右上、障害・劣化は右下、クラウドは左上。札が2つまでの箱は上の角だけ)、線が通らず、ほかの札もない角を使う。
 * どの角にも線が来るときは、通る線がいちばん少ない角にする
 */
function tagCorners(spec: Spec, sizes: Sizes, boxById: Map<string, Rect>, paths: Pt[][]): Map<string, Tags> {
  const out = new Map<string, Tags>()
  const all = paths.flatMap(segRects)
  for (const c of spec.components) {
    const b = boxById.get(c.id)
    if (!b) continue
    const provider = ownProvider(spec, c)
    const want: [keyof Tags, number, Corner[]][] = []
    const pill = sizes.get(c.id)?.pill
    if (pill) want.push(["change", tagWidth(CHANGE_LABEL[pill]), ["tr", "tl", "br", "bl"]])
    if (c.status) want.push(["status", tagWidth(STATUS_LABEL[c.status], true), ["br", "bl", "tr", "tl"]])
    if (provider) want.push(["provider", tagWidth(PROVIDERS[provider]), ["tl", "tr", "bl", "br"]])
    if (!want.length) continue
    const used = new Set<Corner>()
    const tags: Tags = {}
    // 下の帯のない箱(札が2つまで。compSize)は上の角だけに置く(下の角は中身に重なる)
    const top = (sizes.get(c.id)?.pad[1] ?? 0) < TAG_BAND
    for (const [name, w, order] of want) {
      const prefs = top ? order.filter((k) => k[0] === "t") : order
      const rect = (k: Corner): Rect => ({
        x: k[1] === "l" ? b.x + TAG_INSET : b.x + b.w - TAG_INSET - w,
        y: k[0] === "t" ? b.y + TAG_INSET : b.y + b.h - TAG_INSET - TAG_H,
        w,
        h: TAG_H,
      })
      // 札から箱の角の外側までを見る。線は箱の辺で止まり、札は辺から TAG_INSET 内側にあるので、札の矩形だけを見ると、札の高さで辺に来る線
      // (矢じりが札に触れる)を数え落とす。矢じりは線の端から 10px ほど戻った所まで広がるので、周りにも少し余白を見る
      const reach = (k: Corner): Rect => {
        const r = rect(k)
        const x0 = k[1] === "l" ? b.x - 2 : r.x
        const x1 = k[1] === "r" ? b.x + b.w + 2 : r.x + r.w
        const y0 = k[0] === "t" ? b.y - 2 : r.y
        const y1 = k[0] === "b" ? b.y + b.h + 2 : r.y + r.h
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
      }
      const hits = (k: Corner) => all.filter((s) => overlap(s, reach(k), 6)).length
      const free = prefs.filter((k) => !used.has(k))
      const k = free.find((x) => !hits(x)) ?? free.reduce((m, x) => (hits(x) < hits(m) ? x : m))
      used.add(k)
      tags[name] = k
    }
    out.set(c.id, tags)
  }
  return out
}

/** ゾーンの見出しの位置(ゾーンの左上から)と高さ。ZoneNode の top-2.5・left-3.5 と、text-xs の行の高さ(札の h-5 より高い) */
const TITLE_X = rem(0.875)
const TITLE_Y = rem(0.625)
const TITLE_H = rem(1.5)
/** 見出しの幅。公式アイコン(size-4 と gap-2)、名前(text-xs の 600)と、間(gap-2)とクラウドの札(text-fine の 600・左右の余白 px-1.5・枠線) */
const titleWidth = (z: Spec["zones"][number]) => {
  const p = zoneProvider(z)
  return textWidth(z.name, FONT.sm, 600) + (zoneIcon(z) ? rem(1.5) : 0) + (p ? rem(0.5) + tagWidth(PROVIDERS[p]) : 0)
}
/**
 * 見出しに出すクラウドの札。名前が札と同じ(「Google Cloud」のゾーンに「Google Cloud」の札)なら出さない。同じ語が2つ並ぶだけで、何も足さないため。
 * 見出しのアイコンがそのクラウドのアカウントの公式アイコン(service を書かず provider から引いたもの)のときも出さない。アイコンが同じことを言い、
 * 札が新規・変更のピルと同じ高さに並んで、どちらもピルに見えるため
 */
function zoneProvider(z: Spec["zones"][number]): Provider | undefined {
  const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase()
  if (!z.provider || norm(z.name) === norm(PROVIDERS[z.provider])) return undefined
  return !z.service && zoneIcon(z) ? undefined : z.provider
}

/**
 * ゾーンの見出しを置く位置(ゾーンの左端から)。線が見出しの上を通ると文字が読めないので、見出しの帯を横切る線と
 * ELK が置いたラベルを避け、左から最初に入る所に置く(縦に流す配置では、線がゾーンの上の辺から入ってくるので、左端が空いているとは限らない)。
 * 帯のどこにも入らない(狭いゾーンの真ん中を線が縦に抜ける)ときは、見出しを左端に置き、横切る縦の区間を見出しの脇へずらす(nudge)。
 * ずらせない線が残るときだけ、重なるものがいちばん少ない位置にする
 */
function placeTitle(zone: Rect, w: number, paths: Pt[][], ctx: { labels: Rect[]; fixed: Set<number>; ends: [Rect?, Rect?][]; boxes: Rect[]; titles: Rect[] }, h = TITLE_H): number {
  const band = { x: zone.x, y: zone.y + TITLE_Y - 3, w: zone.w, h: h + 6 }
  const blocked = [...paths.flatMap(segRects), ...ctx.labels].filter((b) => overlap(b, band)).map((b) => [b.x - 6, b.x + b.w + 6] as const)
  const left = zone.x + TITLE_X
  const right = zone.x + zone.w - TITLE_X - w
  const hits = (x: number) => blocked.filter(([a, b]) => a < x + w && x < b).length
  const cands = [
    left,
    ...blocked
      .map(([, b]) => b)
      .filter((x) => x > left && x <= right)
      .sort((a, b) => a - b),
  ]
  const free = cands.find((c) => !hits(c))
  if (free !== undefined) return free - zone.x
  const title = { x: left - 6, y: band.y, w: w + 12, h: band.h }
  if (!ctx.labels.some((l) => overlap(l, title)) && nudge(title, paths, ctx)) return TITLE_X
  return cands.reduce((m, c) => (hits(c) < hits(m) ? c : m)) - zone.x
}

/**
 * 見出しの矩形 title を横切る縦の区間を、見出しの右か左へ平行にずらす。前後の横の区間が伸び縮みするだけで、線の形は変わらない。
 * 端の区間は、端点がコンポーネントの上か下の辺の上にあり、ずらした先もその辺の上に収まるときだけずらす。
 * ずらした線がコンポーネント・ほかの見出しに重なるならずらさない。全部ずらせたときだけ反映し、true を返す
 */
function nudge(title: Rect, paths: Pt[][], ctx: { fixed: Set<number>; ends: [Rect?, Rect?][]; boxes: Rect[]; titles: Rect[] }): boolean {
  const next = paths.map((p) => p.map((q) => ({ ...q })))
  for (const [i, pts] of next.entries()) {
    for (let k = 0; k < pts.length - 1; k++) {
      const [a, b] = [pts[k], pts[k + 1]]
      if (!overlap(segBox({ a, b }), title)) continue
      // 横の区間(帯に沿って走る線)と、ELK がラベルの場所を取った線はずらせない
      if (!same(a.x, b.x) || ctx.fixed.has(i)) return false
      const onSide = (p: Pt, n?: Rect) => !!n && (same(p.y, n.y) || same(p.y, n.y + n.h))
      // 矢じり(幅 7px ほど)が箱の角の丸み(8px)にかからない所まで
      const fits = (x: number, n?: Rect) => !!n && x >= n.x + 6 && x <= n.x + n.w - 6
      // 見出しの文字から 10px 離せる所を先に、入らなければ 4px の所を試す。コンポーネント1つの細いゾーンでは、長い見出しがゾーンの幅いっぱいになり、
      // 10px 離すと線の端がコンポーネントの箱から外れて、線が見出しを貫いたままになるため(title は文字の左右に 6px の余白を含む)
      const ok = [title.x + title.w + 4, title.x - 4, title.x + title.w - 2, title.x + 2].find(
        (x) => (k > 0 || (onSide(a, ctx.ends[i][0]) && fits(x, ctx.ends[i][0]))) && (k + 1 < pts.length - 1 || (onSide(b, ctx.ends[i][1]) && fits(x, ctx.ends[i][1]))),
      )
      if (ok === undefined) return false
      a.x = b.x = ok
      // ずらした区間と前後の区間が、コンポーネント(両端のコンポーネントの辺に接する所を除く)かほかの見出しに重ならない
      const moved = segRects(pts.slice(Math.max(0, k - 1), k + 3))
      const inner = (r: Rect) => ({ x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 })
      if (moved.some((m) => ctx.titles.some((t) => overlap(m, t, 2)) || ctx.boxes.some((r) => overlap(m, inner(r))))) return false
    }
  }
  next.forEach((p, i) => (paths[i] = p))
  return true
}

/**
 * 見出しの名前を2行に折る。上の辺から入る線の間の狭い隙間に見出しを置くため(1行の見出しが線の上に乗ると、文字が読めない)。
 * 2行にしても細くならない(1語の名前)なら折らない。w は折った見出しの幅(公式アイコンとクラウドの札を含む)
 */
function wrapTitle(z: Spec["zones"][number]): { lines: string[]; w: number } | undefined {
  const full = textWidth(z.name, FONT.sm, 600)
  for (let avail = Math.ceil(full / 2); avail < full; avail += 8) {
    const lines = wrapLines(z.name, FONT.sm, 600, avail)
    if (lines.length > 2) continue
    if (lines.length < 2) return undefined
    const name = Math.max(...lines.map((l) => textWidth(l.trimEnd(), FONT.sm, 600)))
    return { lines, w: titleWidth(z) - full + name }
  }
  return undefined
}

/** ゾーンの上の辺を dy だけ上げる(中のコンポーネント・ゾーンの図の上の位置は変えない) */
function raiseZone(n: ElkNode, id: string, dy: number): boolean {
  for (const c of n.children ?? []) {
    if (c.id === `zone:${id}`) {
      c.y = (c.y ?? 0) - dy
      c.height = (c.height ?? 0) + dy
      for (const k of c.children ?? []) k.y = (k.y ?? 0) + dy
      return true
    }
    if (c.id.startsWith("zone:") && raiseZone(c, id, dy)) return true
  }
  return false
}

/** ゾーンの内側の余白。上は見出し(TITLE_Y + TITLE_H)と通常の余白の分 */
const ZONE_PAD = rem(0.875)
const ZONE_TOP = rem(2.5)

/**
 * ゾーンの上下の辺を、中身(コンポーネントと内側のゾーン)に余白 ZONE_TOP・ZONE_PAD を足した所まで詰める。
 * ELK はゾーンの外から入る線の曲がる所をゾーンの内側に取るので、線の多いゾーンでは見出しから中のコンポーネントまで 150px ほど空き、
 * 見出しがどのコンポーネントの題か分からなくなる。線は図全体の座標(edgeCoords: ROOT)なので動かさず、曲がる所はゾーンの外に出るだけ。
 * 内側のゾーンを先に詰め、外側はその結果から詰める
 */
function tighten(n: ElkNode) {
  for (const z of n.children ?? []) {
    if (!z.id.startsWith("zone:") || !z.children?.length) continue
    tighten(z)
    const top = Math.min(...z.children.map((c) => c.y ?? 0))
    const bottom = Math.max(...z.children.map((c) => (c.y ?? 0) + (c.height ?? 0)))
    const dy = top - ZONE_TOP
    if (dy > 0) {
      z.y = (z.y ?? 0) + dy
      for (const c of z.children) c.y = (c.y ?? 0) - dy
    }
    z.height = Math.min(z.height ?? 0, bottom - Math.max(0, dy) + ZONE_PAD)
  }
}

/**
 * 塊を並べた配置(split)で、塊の間を gap まで広げる。ELK は離れた塊を詰めて並べ(間の設定は効かない)、塊をまたぐ線のラベルの置き場がなくなるため。
 * block はコンポーネントの ID から塊への対応。トップレベルの子(ゾーンかコンポーネント)と、塊の中の線(図全体の座標)を、左の塊から順に右へずらす
 */
function spreadBlocks(out: ElkNode, block: Map<string, string>, gap: number) {
  const kids = out.children ?? []
  const firstLeaf = (n: ElkNode): string | undefined => (n.id.startsWith("zone:") ? (n.children ?? []).map(firstLeaf).find(Boolean) : n.id)
  const of = new Map(kids.map((k) => [k, block.get(firstLeaf(k) ?? "") ?? k.id]))
  const span = new Map<string, { l: number; r: number }>()
  for (const k of kids) {
    const b = of.get(k)!
    const s = span.get(b) ?? { l: Infinity, r: -Infinity }
    span.set(b, { l: Math.min(s.l, k.x ?? 0), r: Math.max(s.r, (k.x ?? 0) + (k.width ?? 0)) })
  }
  const order = [...span].sort((a, b) => a[1].l - b[1].l)
  const shift = new Map<string, number>()
  let add = 0
  order.forEach(([b, s], i) => {
    if (i > 0) add += Math.max(0, gap - (s.l - order[i - 1][1].r))
    shift.set(b, add)
  })
  for (const k of kids) k.x = (k.x ?? 0) + shift.get(of.get(k)!)!
  const move = (e: ElkExtendedEdge) => {
    const dx = shift.get(block.get(e.sources[0]) ?? "") ?? 0
    if (!dx) return
    for (const sec of e.sections ?? []) {
      sec.startPoint.x += dx
      sec.endPoint.x += dx
      for (const p of sec.bendPoints ?? []) p.x += dx
    }
    for (const l of e.labels ?? []) l.x = (l.x ?? 0) + dx
  }
  const walk = (n: ElkNode) => {
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) move(e)
    n.children?.forEach(walk)
  }
  walk(out)
  out.width = (out.width ?? 0) + add
}

/**
 * 何もない横の帯を詰めて残す高さ(closeGaps)。ラベル(1行 22px ほど)を縦の線の上に2つ重ねずに置け、上下のコンポーネントから線の曲がりまでも空く高さ。
 * 段の間の通常の間(edgeNodeBetweenLayers の 64px)より広い帯だけを詰める
 */
const GAP_KEEP = rem(5)
/** 横の線の区間どうしの間に残す高さ(closeGaps)。1行のラベル(22px ほど)を間の縦の線に1つ置ける */
const LINE_KEEP = rem(2.5)
/** 中身の範囲の周りの余白。ELK の外側の余白(elk.padding)と同じ */
const EXT_PAD = rem(1.5)
/**
 * 中身の範囲。ELK の返す大きさ(out.width・height)は使わない: ゾーンを詰めたり(tighten)線を寄せたり(nudge)した後の中身と合わず、
 * 中身が片側に寄って見えたり、枠の高さが足りず上下のコンポーネントが枠の外に出たりするため
 */
function extent(rs: Rect[]): Rect {
  if (!rs.length) return { x: 0, y: 0, w: 0, h: 0 }
  const x0 = Math.min(...rs.map((r) => r.x))
  const y0 = Math.min(...rs.map((r) => r.y))
  const x1 = Math.max(...rs.map((r) => r.x + r.w))
  const y1 = Math.max(...rs.map((r) => r.y + r.h))
  return { x: x0 - EXT_PAD, y: y0 - EXT_PAD, w: x1 - x0 + 2 * EXT_PAD, h: y1 - y0 + 2 * EXT_PAD }
}

/** 縦に流す配置では x と y を入れ替えて、横に流す配置と同じ処理(段差の除去)を使う */
const swap = (p: Pt): Pt => ({ x: p.y, y: p.x })

/** 配置の結果から、コンポーネントの箱の絶対座標(ゾーンの中の座標は外側からの相対なので足しながらたどる) */
function compBoxes(out: ElkNode): Map<string, Rect> {
  const m = new Map<string, Rect>()
  const walk = (ns: ElkNode[], ox: number, oy: number) => {
    for (const n of ns) {
      if (n.id.startsWith("zone:")) walk(n.children ?? [], ox + n.x!, oy + n.y!)
      else m.set(n.id, { x: ox + n.x!, y: oy + n.y!, w: n.width ?? NW, h: n.height ?? NH })
    }
  }
  walk(out.children ?? [], 0, 0)
  return m
}

/**
 * 1つの向きで配置する。ラベルはまず配置後に空いた場所へ置き(層の間を広げないため)、
 * コンポーネントやほかのラベルに重なる位置しかなかった線だけ、ELK にラベルの場所を取らせて配置し直す。
 * これでラベルがコンポーネントの下に隠れたり、ラベルどうしが重なったりしない。
 */
/** 子の並びを塊の順(order。コンポーネントの ID かゾーンの ID)にする。順のないものは元の並びのまま後ろに */
function byOrder(ns: ElkNode[], order: string[]): ElkNode[] {
  if (!order.length) return ns
  const rank = (n: ElkNode) => {
    const k = order.indexOf(n.id.startsWith("zone:") ? n.id.slice(5) : n.id)
    return k < 0 ? order.length : k
  }
  return [...ns].sort((a, b) => rank(a) - rank(b))
}

/**
 * 塊(split)の分け方。線を順に見て、両端の塊をつなぐ。ただし外のゾーンを含む塊どうしはつながず、その線を塊をまたぐ線(side)にする。
 * 外のゾーンに入っていないコンポーネントは、つながる塊に入る(入口のコンポーネントがゾーンの上に付く)。塊の順は、流れの入口からの段の深さの浅い順
 */
function splitBlocks(spec: Spec, compIds: Set<string>, zoneIds: Set<string>, parent: Map<string, string | undefined>, plan: Plan) {
  const top = (id: string) => {
    let z = spec.components.find((c) => c.id === id)?.zone
    if (!z || !zoneIds.has(z)) return undefined
    for (let up = parent.get(z); up; up = parent.get(up)) z = up
    return z
  }
  const root = new Map<string, string>(spec.components.map((c) => [c.id, c.id]))
  const find = (id: string): string => (root.get(id) === id ? id : find(root.get(id)!))
  const zoned = new Map<string, string | undefined>(spec.components.map((c) => [c.id, top(c.id)]))
  // 同じ外のゾーンのコンポーネントは、線がなくても同じ塊
  for (const c of spec.components) {
    const z = zoned.get(c.id)
    const first = z ? spec.components.find((x) => zoned.get(x.id) === z) : undefined
    if (first && first.id !== c.id) root.set(find(c.id), find(first.id))
  }
  const side = new Set<number>()
  const zoneOf = (r: string) => zoned.get(r)
  spec.connections.forEach((k, i) => {
    if (!compIds.has(k.from) || !compIds.has(k.to) || k.from === k.to || plan.side.has(i)) return
    const [a, b] = [find(k.from), find(k.to)]
    if (a === b) return
    if (zoneOf(a) && zoneOf(b)) side.add(i)
    else {
      // ゾーンのある塊を根に残す(塊のゾーンを根で引けるように)
      if (zoneOf(a)) root.set(b, a)
      else root.set(a, b)
    }
  })
  const block = new Map(spec.components.map((c) => [c.id, find(c.id)]))
  // 段の深さ(入口からの最長の道。戻りの線は向きを戻して数える)
  const edges = spec.connections.flatMap((k, i) =>
    compIds.has(k.from) && compIds.has(k.to) && k.from !== k.to && !plan.side.has(i) ? [plan.back.has(i) ? [k.to, k.from] : [k.from, k.to]] : [],
  )
  const depth = new Map<string, number>()
  const deep = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const d = Math.max(0, ...edges.filter(([, b]) => b === id).map(([a]) => deep(a, seen) + 1))
    depth.set(id, d)
    return d
  }
  const rank = new Map<string, number>()
  for (const c of spec.components) {
    const r = block.get(c.id)!
    rank.set(r, Math.min(rank.get(r) ?? Infinity, deep(c.id)))
  }
  // 子の ID で順を返す: 塊の外のゾーン、ゾーンのない塊はそのコンポーネントたち
  const blocks = [...rank].sort((a, b) => a[1] - b[1]).map(([r]) => r)
  const order = blocks.flatMap((r) => {
    const z = zoneOf(r)
    return z
      ? [z, ...spec.components.filter((c) => block.get(c.id) === r && !zoned.get(c.id)).map((c) => c.id)]
      : spec.components.filter((c) => block.get(c.id) === r).map((c) => c.id)
  })
  return { side, block, order }
}

/**
 * split: 外のゾーン(トップレベルのゾーン)ごとの塊を、中は dir の向きに組み、塊どうしは流れの順に dir と直交する向きに並べる
 * (縦に流すなら塊を横に並べる)。入れ子のある構成図を1つの向きだけで組むと、ゾーンが流れの順に一列に積まれて縦か横に極端に長くなり、
 * 横長の枠(縮図・画像)に入れると文字が豆粒になるため。塊をまたぐ線は層の計算に渡さず、配置の後でコンポーネントを避けて引く(routeSide)
 */
/** 1つの向きの配置を組み直す回数の上限(layoutDir) */
const PASSES = 6
async function layoutDir(spec: Spec, sizes: Sizes, dir: Dir, plan: Plan, split = false, tune: Record<string, string> = {}): Promise<Laid> {
  const { back, pos } = plan
  // 流れ全体で決めた段の中の並び(続きの手順図)。ELK は段の中の順を位置(elk.position)から取り、ゾーンの中にも同じ設定が要る。
  // 位置は段の中の向きの座標だけが効くので、横に流す図にも縦に流す図にも効くよう x と y に同じ値を入れる
  const posOpts = (p: number): Record<string, string> => (pos ? { "elk.layered.crossingMinimization.semiInteractive": "true", "elk.position": `(${p * 100},${p * 100})` } : {})
  // 流れ全体で決めた段の順(続きの手順図)。段を図の段として、隣り合う段のコンポーネントどうしを見えない線でつなぐ。間の段のコンポーネントがない図でも上下の順が流れ全体と同じになる
  const rows = plan.layers ?? []
  const allHint = rows.slice(1).flatMap((ids, n) => rows[n].flatMap((a) => ids.map((b): [string, string] => [a, b])))
  // ELK に場所を取らせたラベル(reserved)は、隣り合う段の間の線では1段を取り、行き先のコンポーネントだけが1段下がる(同じ段のほかのコンポーネントとずれる)。
  // その段の間の見えない線にも大きさのないラベルを付けて同じだけ下げ、段のコンポーネントを揃える(文字が空のラベルには ELK が段を取らないので、空白1文字にする)
  const rowOf = new Map(rows.flatMap((ids, n) => ids.map((id) => [id, n] as const)))
  const labeledGap = (a: string) =>
    spec.connections.some((k, i) => {
      const [f, t] = [rowOf.get(k.from), rowOf.get(k.to)]
      return reserved.has(i) && f !== undefined && t !== undefined && Math.abs(f - t) === 1 && Math.min(f, t) === rowOf.get(a)
    })
  // 参照エラーのあるデータ(serve で編集中など)でも図を描けるよう、ない zone に属するコンポーネントはトップレベルに置き、
  // ないコンポーネントにつながる線は配置に渡さない(ELK は存在しない端点で失敗する)
  const zoneIds = new Set(spec.zones.map((z) => z.id))
  const compIds = new Set(spec.components.map((c) => c.id))
  const inZone = new Set(spec.components.filter((c) => c.zone && zoneIds.has(c.zone)).map((c) => c.id))
  // ゾーンの入れ子(クラウド > リージョン > VPC など)。外側がない・輪になったゾーンはトップレベルに置く
  const parent = new Map(
    spec.zones.map((z) => {
      const up = zonesOf(spec, z.id)[1]
      return [z.id, up && !zonesOf(spec, up).includes(z.id) ? up : undefined]
    }),
  )
  const filled = (id: string): boolean => spec.components.some((c) => c.zone === id) || spec.zones.some((z) => parent.get(z.id) === id && filled(z.id))
  const cut = split ? splitBlocks(spec, compIds, zoneIds, parent, plan) : { side: new Set<number>(), block: new Map<string, string>(), order: [] as string[] }
  const side = split ? new Set([...plan.side, ...cut.side]) : plan.side
  // 塊をまたぐ見えない線(続きの手順図の段の順・ハブの段)も渡さない(渡すと塊がつながり、一列に積まれる)
  const sameBlock = ([a, b]: [string, string]) => !split || cut.block.get(a) === cut.block.get(b)
  const zoneNode = (z: Spec["zones"][number]): ElkNode => ({
    id: `zone:${z.id}`,
    layoutOptions: {
      ...SPACING,
      "elk.padding": `[top=${ZONE_TOP},left=${ZONE_PAD},bottom=${ZONE_PAD},right=${ZONE_PAD}]`,
      ...posOpts(Math.min(...spec.components.filter((c) => zonesOf(spec, c.zone).includes(z.id)).map((c) => pos?.get(c.id) ?? 0))),
    },
    children: [...spec.zones.filter((x) => parent.get(x.id) === z.id && filled(x.id)).map(zoneNode), ...spec.components.filter((c) => c.zone === z.id).map((c) => leaf(c.id))],
  })
  const leaf = (id: string): ElkNode => ({ id, width: sizes.get(id)?.w ?? NW, height: sizes.get(id)?.h ?? NH, ...(pos ? { layoutOptions: posOpts(pos.get(id) ?? 0) } : {}) })
  const labels = spec.connections.map((k) => k.label || undefined)
  // 塊の間は、塊をまたぐ線のラベルが横に入る幅だけ空ける(狭いとラベルの置き場がなく、手順の番号とラベルが消える)
  const cutGap = Math.max(rem(3), ...[...cut.side].map((i) => (labels[i] ? labelSize(labels[i]!).w + rem(3) : 0)))
  // 層の計算に渡す線(向きは渡す向き)
  const real = spec.connections.flatMap((k, i) =>
    compIds.has(k.from) && compIds.has(k.to) && !side.has(i) && k.from !== k.to ? [(back.has(i) ? [k.to, k.from] : [k.from, k.to]) as [string, string]] : [],
  )
  // ハブの箱(線をまとめた行き先)を、同じゾーンの中の出る側のコンポーネントより下の段に置く見えない線(描かない)。まとめた線は描かないので、
  // ハブは線のないコンポーネントになり、段の途中(ゾーンの真ん中)に置かれる。札の並ぶ背の高い箱がコンポーネントの間に挟まり、ほかの線がその脇を回るため。
  // 見えない線も ELK は通り道を空けて引くので、ハブごとに1本、出る側のうち段のいちばん深いコンポーネント(入口からの最長の道)からだけ引く。輪になる組はつながない
  const hint = allHint.filter(sameBlock)
  const flow = [...real, ...hint]
  const depth = new Map<string, number>()
  const deep = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const d = Math.max(0, ...flow.filter(([, b]) => b === id).map(([a]) => deep(a, seen) + 1))
    depth.set(id, d)
    return d
  }
  const pairs = spec.components.flatMap((c) => {
    const from = [...new Set((sizes.get(c.id)?.hubs.into ?? []).flat().map((h) => h.to))].filter((f) => spec.components.find((x) => x.id === f)?.zone === c.zone)
    return from.length ? [[from.reduce((m, f) => (deep(f) > deep(m) ? f : m)), c.id]] : []
  })
  const sinks = (pairs.length ? chainEdges(pairs, flow) : []).filter(sameBlock)
  const reserved = new Set<number>()
  let result: Laid | undefined
  // 縁を走る線を引き直すと(rerouteRim)出発点の近くに写しを置けなくなったか、写しがハブのそばに来たとき、引き直さずに組み直す
  let keep = false
  // 引き直すと、ほかの線のラベルの下をくぐった線(ラベルは線を引いた後に置くので、引き直した線が通る所しか空いていないことがある)と、
  // ELK が場所を取ったラベルを引き直した線に置けなかった線。組み直すときは引き直さない(fewerBends)
  const asIs = new Set<number>()
  let elkLast: { key: string; out: ElkNode } | undefined
  // ELK に場所を取らせた線が増えると配置が変わり、別の線が置けなくなることがある。数回で収まる。
  // 引き直した線を元に戻して組み直す回(asIs)は ELK を呼び直さない(ELK に渡すものが同じ)ので、その分を足しておく
  for (let pass = 0; pass < PASSES; pass++) {
    const graph: ElkNode = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": dir,
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.json.edgeCoords": "ROOT",
        "elk.json.shapeCoords": "PARENT",
        "elk.edgeLabels.placement": "CENTER",
        ...SPACING,
        "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
        // 線は1本ずつ別の経路にする。幹にまとめると、どの線がどこへ行くか追えず、ラベルも幹の脇に積み重なる。
        // まとめないときにできる細かい段差は straighten() で消す
        "elk.layered.mergeEdges": "false",
        // 交差を減らす探索を増やす。コンポーネントは多くても数十なので、計算時間は問題にならない
        "elk.layered.thoroughness": "100",
        // 段の中でコンポーネントの脇を通る線とコンポーネントの間。既定の 10px では、線がコンポーネントの辺に沿って走り、箱の枠と見分けにくい(横に流す配置で、隣の段のコンポーネントへ回り込む線)。
        // ゾーンの中には渡さない(ゾーンの中でコンポーネントの並びが変わり、続きの手順図どうしでコンポーネントの並びが揃わなくなった)
        "elk.spacing.edgeNode": String(rem(1.125)),
        "elk.padding": `[top=${rem(1.5)},left=${rem(1.5)},bottom=${rem(1.5)},right=${rem(1.5)}]`,
        ...(pos ? { "elk.layered.crossingMinimization.semiInteractive": "true" } : {}),
        // 塊は流れの順(cut.order)に並べる。ELK は離れた塊を子の順に並べる
        // (塊の順を効かせるには、段の中の並べ方にも子の順を考える設定が要る。線の交差を減らすほうを先にする PREFER_EDGES にする)
        ...(split ? { "elk.layered.considerModelOrder.components": "MODEL_ORDER", "elk.layered.considerModelOrder.strategy": "PREFER_EDGES", "elk.aspectRatio": "100" } : {}),
        ...tune,
      },
      children: byOrder(
        [...spec.zones.filter((z) => !parent.get(z.id) && filled(z.id)).map(zoneNode), ...spec.components.filter((c) => !inZone.has(c.id)).map((c) => leaf(c.id))],
        cut.order,
      ),
      edges: spec.connections
        .flatMap((k, i) =>
          compIds.has(k.from) && compIds.has(k.to) && !side.has(i)
            ? // 戻る向きの線(backEdges)は向きを入れ替えて渡し、層の計算で呼び出し元が先(上・左)に来るようにする。描く点の並びはあとで戻す
              [
                {
                  id: `e${i}`,
                  sources: [back.has(i) ? k.to : k.from],
                  targets: [back.has(i) ? k.from : k.to],
                  labels: reserved.has(i) ? [{ id: `l${i}`, text: labels[i], width: labelSize(labels[i]!).w, height: labelSize(labels[i]!).h }] : [],
                },
              ]
            : [],
        )
        .concat(
          [...hint, ...sinks].map(([a, b], n) => ({
            id: `x${n}`,
            sources: [a],
            targets: [b],
            labels: n < hint.length && labeledGap(a) ? [{ id: `xl${n}`, text: " ", width: 0, height: 0 }] : [],
          })),
        ),
    }
    // 引き直さずに組み直すとき(keep)は ELK に渡すものが同じなので、前の結果の写しを使う(後の処理が座標を書き換えるので写しにする)
    const key = [...reserved].join(",")
    if (elkLast?.key !== key) elkLast = { key, out: structuredClone(await elkLayout(graph)) }
    const out = structuredClone(elkLast.out)
    tighten(out)
    if (split) spreadBlocks(out, cut.block, cutGap)
    const raw: ElkExtendedEdge[] = []
    const walk = (n: ElkNode) => {
      raw.push(...((n.edges ?? []) as ElkExtendedEdge[]))
      n.children?.forEach(walk)
    }
    walk(out)

    // コンポーネントの絶対座標(ラベルの障害物とノードの配置に使う)
    const boxes: Rect[] = []
    const boxById = new Map<string, Rect>()
    const zoneBoxes = new Map<string, Rect>()
    // ゾーンの中の座標は外側からの相対なので、外側の位置を足しながらたどる
    const place = (ns: ElkNode[], ox: number, oy: number) => {
      for (const n of ns) {
        if (n.id.startsWith("zone:")) {
          zoneBoxes.set(n.id.slice(5), { x: ox + n.x!, y: oy + n.y!, w: n.width ?? 0, h: n.height ?? 0 })
          place(n.children ?? [], ox + n.x!, oy + n.y!)
        } else {
          const b = { x: ox + n.x!, y: oy + n.y!, w: n.width ?? NW, h: n.height ?? NH }
          boxes.push(b)
          boxById.set(n.id, b)
        }
      }
    }
    place(out.children ?? [], 0, 0)

    const byIndex = new Map(raw.filter((e) => e.id.startsWith("e")).map((e) => [Number(e.id.slice(1)), e]))
    const paths = spec.connections.map((_, i) => {
      const sec = byIndex.get(i)?.sections?.[0]
      if (!sec) return []
      const pts = sectionPoints(sec)
      if (back.has(i)) pts.reverse()
      return dir === "RIGHT" ? straighten(pts) : straighten(pts.map(swap)).map(swap)
    })
    // 層の計算に渡さなかった線(layerPlan の side)は、配置の後でコンポーネントを避けて引く
    // 塊を並べた配置では塊をまたぐ線が多いので、ゾーンの見出しの帯を避け、コンポーネントの辺から平行な線の間(PARALLEL_GAP)だけ離して引く
    routeSide(
      spec.connections,
      side,
      boxById,
      paths,
      { x: 0, y: 0, w: out.width ?? 0, h: out.height ?? 0 },
      split ? { obstacles: [...zoneBoxes.values()].map((z) => ({ x: z.x, y: z.y, w: z.w, h: ZONE_TOP - rem(0.5) })), inset: TAG_BAND, clear: PARALLEL_GAP - 4 } : {},
    )
    // 縦に流す配置では、図の縁を長く走る線をコンポーネントの間の通り道へ引き直す(rerouteRim)
    // ELK がラベルの場所を取った線も引き直してよい。引き直した線のラベルは、ほかの線と同じく後で置く(置けなければ引き直さずに組み直す)
    const moved =
      dir === "DOWN" && !keep
        ? rerouteRim(
            paths,
            boxes,
            spec.connections.map((k) => (k.change === "removed" ? "removed" : k.async ? "async" : "")),
          )
        : []
    spreadParallel(paths, boxes, [...zoneBoxes.values()])
    // 真っすぐ引ける線は直線に、3回以上折れて回り込む線は折れの少ない線に引き直す。ELK がラベルの場所を取った線も引き直してよく、そのラベルは引き直した線に置き直す
    // (rerouteRim と同じ。置けなければ、その線は引き直さずに組み直す)
    const fewer = fewerBends(paths, boxes, [...zoneBoxes.values()], (i) => asIs.has(i))
    const relaid = new Set([...moved, ...fewer])
    // 引き直した線の近くに並ぶ線を離す(折れ3つ以上の線どうしを引き直すときは、近く並ぶのを許しているため)
    if (fewer.length) spreadParallel(paths, boxes, [...zoneBoxes.values()])
    // ELK が場所を取ったラベルはその位置に置き、残りのラベルの障害物にする
    const elkBoxes = spec.connections.map((_, i) => {
      const l = reserved.has(i) && !relaid.has(i) ? byIndex.get(i)?.labels?.[0] : undefined
      return l ? { x: l.x!, y: l.y!, w: l.width!, h: l.height! } : undefined
    })
    // 縦に流す配置では、ゾーンの間などに残る何もない横の帯を詰める(closeGaps)。流れ全体の段に従わせる続きの手順図(pos)も同じに詰める
    // (詰めるのは y の向きを保つ写し方なので、コンポーネントの上下・左右の並びは変わらず、続きの図どうしの並びも揃ったまま。詰めないと Web と API の間に 300px ほどの空きが残っていた)
    if (dir === "DOWN") {
      const flat = paths.flatMap((p) => p.slice(1).flatMap((b, k) => (Math.abs(b.y - p[k].y) < 0.5 ? [{ lo: b.y, hi: b.y, pad: LINE_KEEP / 2 }] : [])))
      const f = closeGaps(
        [
          ...boxes.map((b) => ({ lo: b.y, hi: b.y + b.h })),
          ...[...zoneBoxes.values()].flatMap((z) => [
            { lo: z.y, hi: z.y },
            { lo: z.y + z.h, hi: z.y + z.h },
          ]),
          ...flat,
          ...elkBoxes.flatMap((b) => (b ? [{ lo: b.y, hi: b.y + b.h }] : [])),
        ],
        GAP_KEEP,
      )
      if (f) {
        const walk = (ns: ElkNode[], was: number, now: number) => {
          for (const n of ns) {
            const top = was + n.y!
            const y = f(top)
            if (n.id.startsWith("zone:")) {
              const h = f(top + (n.height ?? 0)) - y
              walk(n.children ?? [], top, y)
              n.height = h
            }
            n.y = y - now
          }
        }
        walk(out.children ?? [], 0, 0)
        out.height = f(out.height ?? 0)
        for (const b of boxes) b.y = f(b.y)
        for (const z of zoneBoxes.values()) [z.y, z.h] = [f(z.y), f(z.y + z.h) - f(z.y)]
        paths.forEach((p, i) => (paths[i] = p.map((q) => ({ ...q, y: f(q.y) }))))
        for (const b of elkBoxes) if (b) b.y = f(b.y)
      }
    }
    // 見出し(題とクラウドの札)は線を避けて置き、残りのラベルの障害物にする
    const titles = new Map<string, { x: number; w: number; h: number; lines?: string[] }>()
    const zoneTitles: Rect[] = []
    const crosses = (t: Rect) => paths.some((p) => segRects(p).some((g) => overlap(g, { x: t.x + 1, y: t.y + 1, w: t.w - 2, h: t.h - 2 })))
    for (const z of spec.zones) {
      let zb = zoneBoxes.get(z.id)
      if (!zb) continue
      const ctx = {
        labels: elkBoxes.filter((b) => !!b),
        fixed: reserved,
        ends: spec.connections.map((k) => [boxById.get(k.from), boxById.get(k.to)] as [Rect?, Rect?]),
        boxes,
        titles: zoneTitles,
      }
      const w = titleWidth(z)
      let x = placeTitle(zb, w, paths, ctx)
      let title: Rect = { x: zb.x + x, y: zb.y + TITLE_Y, w, h: TITLE_H }
      let lines: string[] | undefined
      // 上の辺から入る線が多く、1行の見出しを置く隙間がない: ゾーンの上の辺を1行分上げて置けるか試す。まず1行のまま(見出しの帯の中で
      // 線が曲がって横に走るとき、上げた帯にはその横の区間がない)、だめなら名前を2行に折って細くして試す
      // (線は動かさない。上げた所にコンポーネントやほかのゾーンがあれば上げない)
      if (crosses(title)) {
        const wrapped = wrapTitle(z)
        const up = { ...zb, y: zb.y - TITLE_H, h: zb.h + TITLE_H }
        const strip = { x: zb.x, y: up.y, w: zb.w, h: TITLE_H }
        const outer = zonesOf(spec, z.id)[1]
        const ob = outer ? zoneBoxes.get(outer) : undefined
        const others = [
          ...boxes,
          ...zoneTitles,
          ...[...zoneBoxes].filter(([id]) => id !== z.id && !zonesOf(spec, z.id).includes(id) && !zonesOf(spec, id).includes(z.id)).map(([, r]) => r),
        ]
        if (!others.some((r) => overlap(r, strip, 2)) && (!ob || up.y >= ob.y + ZONE_TOP)) {
          for (const t of [{ w, h: TITLE_H, lines: undefined }, ...(wrapped ? [{ w: wrapped.w, h: 2 * TITLE_H, lines: wrapped.lines }] : [])]) {
            const wx = placeTitle(up, t.w, paths, ctx, t.h)
            const t2 = { x: up.x + wx, y: up.y + TITLE_Y, w: t.w, h: t.h }
            if (crosses(t2)) continue
            raiseZone(out, z.id, TITLE_H)
            zoneBoxes.set(z.id, up)
            zb = up
            x = wx
            title = t2
            lines = t.lines
            break
          }
        }
      }
      titles.set(z.id, { x, w: title.w, h: title.h, lines })
      zoneTitles.push(title)
    }
    const rest = labels.map((l, i) => (reserved.has(i) && !relaid.has(i) ? undefined : l))
    const placed = placeLabels(
      paths,
      rest,
      [...boxes, ...zoneTitles, ...zoneEdges([...zoneBoxes.values()]), ...elkBoxes.filter((b) => !!b)],
      { x: 0, y: 0, w: out.width ?? 0, h: out.height ?? 0 },
      (i) => !!labels[i] && STEP_HEAD.test(labels[i]!),
    )
    const labelBoxes = elkBoxes.map((b, i) => b ?? placed.boxes[i])
    nudgeLabels(labelBoxes, paths, [...boxes, ...zoneTitles, ...zoneEdges([...zoneBoxes.values()])], TALL_LABEL, (i) => !!labels[i] && STEP_HEAD.test(labels[i]!))
    const under = fewer.filter((i) => labelBoxes.some((b, j) => b && j !== i && segRects(paths[i]).some((s) => overlap(s, { x: b.x + 1.5, y: b.y + 1.5, w: b.w - 3, h: b.h - 3 }))))
    if (under.length && pass < PASSES - 1) {
      under.forEach((i) => asIs.add(i))
      continue
    }
    // 長い線は、出発点の近くにも同じラベルを置く(headParts)。手順のラベル(番号つき)は手順ごとの箱なので写さない。
    // 写しはコンポーネントとゾーンの範囲の中に置く(写しのために図の範囲が片側へ広がると、コンポーネントが枠の真ん中からずれる)
    const nodeExt = extent([...boxes, ...zoneBoxes.values()])
    const within = { x: nodeExt.x + EXT_PAD, y: nodeExt.y + EXT_PAD, w: nodeExt.w - 2 * EXT_PAD, h: nodeExt.h - 2 * EXT_PAD }
    // 多くの線が集まるコンポーネント(ハブ)から出る線は写さない。ハブの周りに写しが並ぶと、同じラベルが2つずつ出て線の本数が倍に見え、
    // ハブのそばの限られた場所を写しが埋めて、行き先の手前のラベルまで押し出す
    const degree = new Map<string, number>()
    for (const k of spec.connections) for (const id of new Set([k.from, k.to])) degree.set(id, (degree.get(id) ?? 0) + 1)
    const startOf = (p: Pt[]) => [...boxById].find(([, b]) => p[0] && p[0].x >= b.x - 2 && p[0].x <= b.x + b.w + 2 && p[0].y >= b.y - 2 && p[0].y <= b.y + b.h + 2)?.[0]
    const atHub = (i: number) => (degree.get(startOf(paths[i]) ?? "") ?? 0) >= HUB_DEGREE
    const heads = headParts(
      paths,
      labelBoxes.map((b, i) => (labels[i] && !STEP_HEAD.test(labels[i]!) && !atHub(i) ? b : undefined)),
    )
    const headPlaced = placeLabels(
      paths.map((p, i) => heads[i] ?? p),
      heads.map((h, i) => (h ? labels[i] : undefined)),
      [...boxes, ...zoneTitles, ...zoneEdges([...zoneBoxes.values()]), ...labelBoxes.filter((b) => !!b)],
      within,
    )
    // ゾーンの枠の間の狭い隙間を通る線(ゾーンを回り込む線)は、枠を避けると置けない。そのときは枠の破線に重ねてでも置く(写しがないと、出発点で線を見分けられない)
    const retry = headPlaced.failed.filter((i) => heads[i])
    const headRetry = retry.length
      ? placeLabels(
          paths.map((p, i) => heads[i] ?? p),
          labels.map((l, i) => (retry.includes(i) ? l : undefined)),
          [...boxes, ...zoneTitles, ...labelBoxes.filter((b) => !!b), ...headPlaced.boxes.filter((b, i): b is Rect => !!b && !!heads[i] && !headPlaced.failed.includes(i))],
          within,
        )
      : undefined
    const placedHeads = headPlaced.boxes.map((b, i) =>
      !headPlaced.failed.includes(i) ? b : headRetry && retry.includes(i) && !headRetry.failed.includes(i) ? headRetry.boxes[i] : undefined,
    )
    const gap = (r: Rect, q: Rect) => Math.hypot(Math.max(0, q.x - (r.x + r.w), r.x - (q.x + q.w)), Math.max(0, q.y - (r.y + r.h), r.y - (q.y + q.h)))
    const byHub = (r: Rect) => (degree.get([...boxById].reduce((m, x) => (gap(r, x[1]) < gap(r, m[1]) ? x : m))[0]) ?? 0) >= HUB_DEGREE
    // ハブから出る線でなくても、写しがいちばん近いコンポーネントがハブなら置かない(ハブのそばに写しが並ぶと、線の本数が倍に見える。
    // 横に流す配置では、ハブの隣のコンポーネントから出る線の写しがハブの脇に来る)
    const headBoxes = placedHeads.map((b) => (b && !byHub(b) ? b : undefined))
    // 少しの余白を見て判定する(ぎりぎりで接するラベルは、拡大したときにコンポーネントと重なって見える)。
    // 配置を選ぶときの縁の減点(rim)は図の高さの4分の1より長い区間だけを数える。短い区間まで数えると、続きの手順図ごとに選ぶ配置が変わり、共通のコンポーネントの並びがずれる
    result = {
      out,
      paths,
      labelBoxes,
      headBoxes,
      titles,
      tags: tagCorners(spec, sizes, boxById, paths),
      ext: extent([...boxes, ...zoneBoxes.values(), ...labelBoxes.filter((b) => !!b), ...headBoxes.filter((b) => !!b), ...paths.flat().map((p) => ({ ...p, w: 0, h: 0 }))]),
    }
    // ELK が場所を取ったラベルを、引き直した線に置けなかったら、その線は引き直さずに組み直す
    // (場所を取っていないラベルを置けないときは、ほかの線と同じく次の回で ELK に場所を取らせる)
    const lost = fewer.filter((i) => labels[i] && reserved.has(i) && placed.failed.includes(i))
    if (lost.length && pass < PASSES - 1) {
      lost.forEach((i) => asIs.add(i))
      continue
    }
    if (moved.some((i) => (heads[i] && (!placedHeads[i] || byHub(placedHeads[i]!))) || (labels[i] && placed.failed.includes(i)))) {
      keep = true
      continue
    }
    if (!placed.failed.length) break
    placed.failed.forEach((i) => reserved.add(i))
  }
  return result!
}

/** 一つの送信元から複数の相手に送るときは、相手を登場順に一列に置く。
 * 折れ曲がる区間と文字を置く区間を分け、往復にもそれぞれ専用の高さを取る。 */
function spokeLayout(spec: Spec, sizes: Sizes): Laid | undefined {
  const edges = spec.connections
  const root = edges[0]?.from
  const center = sizes.get(root)
  if (!center || spec.zones.length || sizes.size < 3) return
  const peers = new Map<string, number[]>()
  for (const [i, e] of edges.entries()) {
    if (e.from !== root && e.to !== root) return
    const id = e.from === root ? e.to : e.from
    if (id === root || !sizes.has(id)) return
    const list = peers.get(id) ?? []
    list.push(i)
    peers.set(id, list)
  }
  if (peers.size !== sizes.size - 1) return
  const labels = edges.map((e) => labelSize(e.label ?? ""))
  // 角から10px空け、戻りの矢じり（通常約11px、強調時約14px）が隣の線に触れない間隔で収まる場合だけ使う。
  const pitch = Math.min(rem(1.5), (center.h - 20) / (edges.length - 1))
  if (pitch < 16) return
  const gap = rem(1)
  const track = gap * (2 + edges.length)
  const width = Math.max(...labels.map((l) => l.w))
  const x = center.w + track + width + 2 * gap
  const boxes = new Map<string, Rect>()
  const lanes: { index: number; y: number }[] = []
  let top = 0
  for (const [id, indices] of peers) {
    const { w, h } = sizes.get(id)!
    const block = indices.reduce((sum, i) => sum + labels[i].h + gap, 0)
    const mid = top + Math.max(block, h) / 2
    let y = mid - block / 2
    boxes.set(id, { x, y: mid - h / 2, w, h })
    for (const index of indices) {
      const height = labels[index].h + gap
      const target = y + height / 2
      if (Math.abs(target - mid) > h / 2 - rem(0.5)) return
      lanes.push({ index, y: target })
      y += height
    }
    top += Math.max(block, h) + gap
  }
  const mid = (top - gap) / 2
  boxes.set(root, { x: 0, y: mid - center.h / 2, w: center.w, h: center.h })
  const paths: Pt[][] = []
  const labelBoxes: Rect[] = []
  // 上へ行く線は上から、下へ行く線は下から先に曲げる。箱の高さが違っても内側の線を横切らない。
  lanes.forEach(({ index, y }, j) => {
    const start = mid + (j - (edges.length - 1) / 2) * pitch
    const bend = center.w + gap * (1.5 + (y < start ? j : lanes.length - 1 - j))
    const line = simplify([
      { x: center.w, y: start },
      { x: bend, y: start },
      { x: bend, y },
      { x, y },
    ])
    paths[index] = edges[index].from === root ? line : line.reverse()
    const { w, h } = labels[index]
    labelBoxes[index] = { x: x - 2 * gap - (width + w) / 2, y: y - h / 2, w, h }
  })
  const children = Array.from(boxes, ([id, b]) => ({ id, x: b.x, y: b.y, width: b.w, height: b.h }))
  return {
    orderedLanes: lanes.every(({ index }, j) => index === j),
    out: { id: "root", children },
    paths,
    labelBoxes,
    headBoxes: edges.map(() => undefined),
    titles: new Map(),
    tags: tagCorners(spec, sizes, boxes, paths),
    ext: extent([...boxes.values(), ...labelBoxes]),
  }
}

/**
 * fold: ハブへまとめた線の札を箱に出すか。手順図(線をまとめない)では出さない(線と札が二重になる)。
 * 実装レビューの照合の印も、構成図(fold)だけに出す。手順図では手順を読むのに使わず、ガントの「済み」と同じ緑のチェックに読める
 */
/**
 * 配置の結果を、同じ中身(描く箱・線・大きさを決めるデータ)と同じ手順・並び(key)なら使い回す。添付の図のモーダルや縮図の吹き出しは開くたびに図を描き直し、
 * ページを移るとそのページの中身(spec の別のもの)で描き直すが、ELK の配置は重く、そのたびに待たされる(中身が同じなら結果も同じ)。
 * そのため spec のものではなく中身から鍵を作る。ページごとに違うのは文書(doc・pages)だけなので、それを除いた spec を鍵にする
 * (配置が読む項目を拾い出すと、読む項目を足したときに古い配置を使い回す)。serve で保存してデータが変われば鍵も変わる。
 * 鍵は spec ごとに1度だけ作り、覚える配置は直近の LAID_KEEP 個まで(serve で保存を重ねても溜めない)
 */
const LAID_KEEP = 32
type Layout = Awaited<ReturnType<typeof layout>>
// 再訪時は最初の描画から完成した配置を使い、配置前の仮の高さに戻さない。
type LayoutEntry = { pending: Promise<Layout>; ready?: Layout }
const laidCache = new Map<string, LayoutEntry>()
const contentKeys = new WeakMap<Spec, string>()
const contentKey = (spec: Spec) => {
  let k = contentKeys.get(spec)
  if (k === undefined) contentKeys.set(spec, (k = JSON.stringify({ ...spec, doc: undefined, pages: undefined })))
  return k
}
function layoutOnce(spec: Spec, loops: Loops, plan: Plan, fold: boolean, k: string) {
  const p = laidCache.get(k)
  if (p) {
    // 使った配置を新しい側へ(古い側から捨てる)
    laidCache.delete(k)
    laidCache.set(k, p)
    return p.pending
  }
  const entry: LayoutEntry = { pending: layout(spec, loops, plan, fold) }
  // smoke が、ページを移って同じ図を描くときに配置をやり直していないか(この数が増えないか)を確かめる
  ;(globalThis as { __devviewLayouts?: number }).__devviewLayouts = ((globalThis as { __devviewLayouts?: number }).__devviewLayouts ?? 0) + 1
  laidCache.set(k, entry)
  if (laidCache.size > LAID_KEEP) laidCache.delete(laidCache.keys().next().value!)
  // 失敗した配置は覚えない(次に描くときにやり直す)
  entry.pending.then(
    (result) => {
      entry.ready = result
    },
    () => laidCache.get(k) === entry && laidCache.delete(k),
  )
  return entry.pending
}

async function layout(spec: Spec, loops: Loops, plan: Plan, fold = true) {
  // ラベルの幅を実際のフォントで測るため、フォントの読み込みを待つ
  await document.fonts?.ready
  // 横に流す配置と縦に流す配置の両方を作っておき、枠の幅に合わせて大きく見えるほうを使う
  const impacts = (id: string) => spec.impacts.filter((x) => x.targets.includes(id)).map((x) => x.id)
  const nameOf = (id?: string) => (id ? spec.components.find((x) => x.id === id)?.name : undefined)
  const attached = (c: Spec["components"][number]) => attachIds(c).map((id) => ({ id, title: viewTitle(spec.views ?? [], id) }))
  // ハブへまとめた線の札(foldHubs はまとめた後のデータからも同じものを返す)
  const { out, into } = fold ? foldHubs(spec) : { out: new Map<string, HubLink[]>(), into: new Map<string, HubLink[]>() }
  // ハブへ入る線のラベルが全部同じ(「鍵を読む」)なら、札の括弧を省く。どの札にも同じ語が付くだけで何も見分けられず、札が長くなって箱が背高になるため
  const uniform = (hub: string) => {
    const ls = into.get(hub) ?? []
    return ls.length > 1 && ls.every((l) => l.label === ls[0].label)
  }
  const hubTags = (id: string) => ({
    out: (out.get(id) ?? []).map((l) => ({ to: l.to, text: `→ ${nameOf(l.to) ?? l.to}${l.label && !uniform(l.to) ? `(${l.label})` : ""}`, change: l.change })),
    into: (into.get(id) ?? []).map((l) => ({ to: l.from, text: `← ${nameOf(l.from) ?? l.from}`, change: l.change })),
  })
  const marks = changeMarks(spec, !fold)
  const drills = drillable(spec)
  const sizes: Sizes = new Map(
    spec.components.map((c) => {
      const pill = changePill(marks, c)
      const box = compSize(
        { ...c, tech: techText(marks, c) ?? "", drill: drills.has(c.id) },
        impacts(c.id),
        fold && !!reviewMark(c, spec.review?.items.find((x) => x.target === c.id)?.status),
        loops.get(c.id),
        tagCount(spec, c, pill),
        c.change === "removed" ? nameOf(c.replacedBy) : undefined,
        attached(c),
        hubTags(c.id),
      )
      return [c.id, { ...box, pill }]
    }),
  )
  // 続きの図は全体の並びを優先する。拡大時に「縦」を選べるよう、専用配置は横の候補にだけ使う。
  const spokes = !fold && !plan.layers && spokeLayout(spec, sizes)
  // 段の間を詰める処理(postCompaction)は使わないので、ELK が失敗するのは壊れたデータ(serve で編集中など)だけ
  // 外のゾーンが2つ以上なければ、塊を並べる配置は縦の配置と同じなので組まない
  const topOf = (id: string) => zonesOf(spec, spec.components.find((c) => c.id === id)?.zone).at(-1)
  const tops = new Set(spec.components.map((c) => topOf(c.id)).filter((z) => z && spec.zones.some((x) => x.id === z)))
  const crossing = spec.connections.filter((k) => topOf(k.from) !== topOf(k.to)).length
  const [right, down, split] = await Promise.all([
    ...KEYS.map((k) => (k === "RIGHT" && spokes ? spokes : layoutDir(spec, sizes, k, plan))),
    tops.size > 1 && crossing <= COLS_MAX_CROSSING ? layoutDir(spec, sizes, "DOWN", plan, true) : undefined,
  ])
  // 横・縦は、線が交われば並びの探索の出発点を変えた並びも作り、線のたどりやすさで選ぶ(untangle)
  const [r, d] = await Promise.all(KEYS.map((k, i) => untangle([right, down][i]!, plan, (tune) => layoutDir(spec, sizes, k, plan, false, tune))))
  const cols = split && colsReadable(spec, split, [r, d]) ? split : undefined
  // 配置を計算したデータも返す。live reload で新しいデータが来ても、配置が追いつくまでは古い配置と古いデータの組で描く。
  // plain は並びの候補を足す前の配置(縮図の data-thumb-cross で、線で選んだ配置と交わりの数を比べる)
  return { spec, loops, sizes, marks, RIGHT: r, DOWN: d, COLS: cols ?? d, plain: { RIGHT: right!, DOWN: down!, COLS: cols ?? down! } } satisfies Record<Lay, Laid> &
    Record<string, unknown>
}

/**
 * コンポーネントの箱に出すレビューの印。削除するコンポーネントの「未実装」は出さない: 削除で未実装は「まだ消していない」のか「作っていない」のかが重なり、
 * 初見で意味が取れないため(check が注意する)。配置(箱の幅)と描画の両方がこれで決める
 */
const reviewMark = (c: Spec["components"][number], status?: ReviewStatusKind) => (status === "ok" || (c.change === "removed" && status === "missing") ? undefined : status)

/* ---------- ノードと線 ---------- */

const NODE_CHANGE = { ...CHANGE_BORDER, removed: `${CHANGE_BORDER.removed} bg-soft` }
/**
 * 障害の振り返りでのコンポーネントの状態。新規・変更の縁の色(border)とは別に、外側の太い輪(ring)で出す(両方付いても見分けられるように)。
 * ring は箱の大きさを変えないので、配置(compSize)はそのまま
 */
const NODE_STATUS = {
  down: "ring-2 ring-err",
  degraded: "ring-2 ring-series-4",
}
/** 線は React Flow のハンドルを使わず ELK の座標で引くので、ハンドルは見えない点にする */
const handleClass = "pointer-events-none size-px! min-w-0! border-0! opacity-0"

/** 線と矢印の色(選択に関わる線・削除する線・ふつうの線)。選択に関わる線は墨で、太さ(edgeStyle)でも見分ける */
const edgeColor = (state: EdgeData["state"], removed?: boolean) => (state === "on" ? "var(--color-primary)" : removed ? "var(--color-err)" : "var(--color-edge)")

/** 非同期の線(長い破線)と削除する線(細かい破線)。線と凡例の見本で同じものを使う */
const ASYNC_DASH = "5 4"
const REMOVED_DASH = "2 3"

/** React Flow の既定の線スタイルより優先させるため、インラインで渡す */
function edgeStyle(data: EdgeData) {
  return {
    stroke: edgeColor(data.state, data.removed),
    // 強調は墨の色と太さで示す(色相を持たないので、太さの差をはっきり付ける)
    strokeWidth: data.state === "on" ? 2.5 : STEP_HEAD.test(data.label) ? 2 : 1.5,
    // 削除するつながりは細かい破線で、非同期(長い破線)と見分ける
    strokeDasharray: data.removed ? REMOVED_DASH : data.async ? ASYNC_DASH : undefined,
    opacity: data.state === "dim" ? 0.35 : 1,
    transition: "stroke 120ms, opacity 160ms",
  }
}

/** 薄くした箱の札・印を隠す */
const dimHide = (data: CompData) => data.state === "dim" && "invisible"

// フォーカスは障害・劣化の輪(ring = box-shadow)と別の性質の輪郭線(outline)で、輪の外側に離して描く。
// 同じ ring で描くと、選んだ間だけ障害の赤い輪が消える
const CompNode = memo(function CompNode({ data }: NodeProps<Node<CompData>>) {
  // 本文の縮図では説明の吹き出しを出さない(CompTip)ので、選べる所にも「?」の形にもしない(縮図は押すと大きく見る画面で開く)
  const thumb = useZoomFrameHeight() === null
  return (
    <div
      aria-label={`${data.name}(${data.tech})`}
      aria-description={data.desc || undefined}
      // 大きく見る画面では、どのコンポーネントもキーボードで選べる。選ぶと、指を置いたときと同じくそのコンポーネントの線が強調され、説明のあるコンポーネントは吹き出しも出る
      tabIndex={thumb ? undefined : 0}
      role={thumb ? undefined : "group"}
      aria-roledescription={thumb ? undefined : "コンポーネント"}
      className={cn(
        "group/comp relative flex flex-col justify-center rounded-lg outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary border border-line-2 bg-raised px-3 text-left transition-[border-color,box-shadow,opacity] duration-[120ms,120ms,160ms] hover:border-faint",
        data.change && NODE_CHANGE[data.change],
        data.status && NODE_STATUS[data.status],
        data.state === "dim" && "opacity-45",
        data.flash && "animate-flash",
      )}
      style={{ width: data.w, height: data.h, paddingTop: data.pad ? data.pad[0] - 1 : undefined, paddingBottom: data.pad ? data.pad[1] - 1 : undefined }}
      data-ref={data.id}
      data-status={data.status}
      data-change={data.change}
      data-pill={data.pill}
    >
      <Handle type="target" position={Position.Left} className={handleClass} isConnectable={false} />
      {/* 札は箱の内側の角に置く(札の帯を空けてある。札が2つまでなら上だけ)。角はふだん新規・変更が右上、クラウドが左上、障害・劣化が右下(札が2つまでなら上の角)で、線の矢じりが来る角は避ける(tagCorners) */}
      {/* 新規・変更のピルは、図の中で少数の区分だけに付ける(changeMarks)。縁の色(data.change)は区分ごとに付く */}
      {/* 薄くした箱(強調・指を置いたコンポーネントの相手でないもの)では札や印を隠し、名前と枠だけにする。薄い色の小さな印が図じゅうに散らばり、
          話題のコンポーネントから目をそらしていた。場所は空けたままにする(箱の中身が動かないように) */}
      {data.pill && <Pill change={data.pill} className={cn("absolute", CORNER_CLASS[data.tags.change ?? "tr"], dimHide(data))} />}
      {data.provider && <ProviderTag provider={data.provider} className={cn("absolute", CORNER_CLASS[data.tags.provider ?? "tl"], dimHide(data))} />}
      {data.status && <StatusPill status={data.status} className={cn("absolute", CORNER_CLASS[data.tags.status ?? "br"], dimHide(data))} />}
      {/* 名前の行(アイコン・名前と技術・右の印)。自分自身への手順の行はその下に、箱の幅いっぱいに書く */}
      <span className="flex items-center gap-3">
        <KindIcon kind={data.kind} icon={data.icon} />
        <span className="flex min-w-0 flex-col">
          {/* 箱の大きさは文字を測って決めている(compSize)。入らない分は折り返す。英数字の語は途中で切らない */}
          {/* 説明の印(点線の下線)は大きく見る画面だけ。縮図では名前に指を置いても吹き出しは出ず、図全体が開くための押せる所なので、印の約束が守られない */}
          {/* 削除するコンポーネントも名前は普通に出す(取り消し線を引くと読みにくい。削除は右上の札と箱の色で分かる) */}
          {/* 行は配置のときに語の切れ目で分けてある(wrapLines)。ブラウザに折り返させると、測った行と描いた行がずれ、語の途中で折れる */}
          {/* 手順図・API のチップだけの吹き出し(説明のない箱)にも同じ印を付ける(吹き出しが出ることが分からないと、その箱から移れることにも気づけない) */}
          <span
            data-text="name"
            data-has-tip={data.desc || data.uses ? "" : undefined}
            className={cn("min-w-0 text-sm font-semibold", (data.desc || data.uses) && !thumb && HAS_TIP, thumb && "cursor-zoom-in")}
          >
            <Lines lines={data.nameLines} />
          </span>
          <span data-text="tech" className="min-w-0 text-sm text-muted-foreground">
            <Lines lines={data.techLines} />
          </span>
          {data.metric && <MetricRow metric={data.metric} />}
          {data.replacedBy && data.replacedLines?.length ? <ReplacedRow to={data.replacedBy} lines={data.replacedLines} /> : null}
        </span>
        {/* 右の印の列は、印があるときだけ置く(空でも行の間 gap-3 を取り、測った幅(marksWidth は印がなければ 0)より名前の列が狭くなる) */}
        {(data.impacts.length > 0 || data.review || data.drill) && (
          <span className={cn("ml-auto flex flex-none items-center gap-1.5", dimHide(data))}>
            {/* 影響があるコンポーネントは、図の上でも目に入るようにする。どの影響かを指を置かずに読めるよう、ID を横に出す */}
            {data.impacts.length > 0 && (
              // 押すとその影響のカードへ移るので、キーボードでも選べるボタンにする(名前で行き先を読み上げる)
              <button
                type="button"
                data-impacts
                aria-label={`影響 ${data.impacts.join("・")} へ移る`}
                onClick={goImpactAt}
                className="nodrag nopan pointer-events-auto flex cursor-pointer items-center gap-1 rounded-sm text-sm font-semibold whitespace-nowrap text-mod outline-none hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <Zap strokeWidth={2.25} className="size-4 flex-none" aria-hidden="true" />
                {impactText(data.impacts)}
              </button>
            )}
            {data.review && <ReviewMark status={data.review} />}
            {/* 子を畳んだ親の箱の「降りる」印。押すとその親の中身の図(```devview <親>)を置いた所へ移る。影響の札と同じく縮図でも押せる */}
            {data.drill && (
              <button
                type="button"
                data-drill-mark={data.id}
                aria-label={`${data.name} の中身へ降りる`}
                title="中身へ降りる"
                onClick={(e) => {
                  e.stopPropagation()
                  drillTo(data.id)
                }}
                className="nodrag nopan pointer-events-auto grid size-5 flex-none cursor-pointer place-items-center rounded-sm text-primary outline-none hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <SquareArrowDownRight strokeWidth={2} className="size-4" aria-hidden="true" />
              </button>
            )}
          </span>
        )}
      </span>
      {/* 添付した図の印。箱の幅いっぱいの行に1つずつ(compSize で1行ずつ測ってある) */}
      {data.attach && (
        <span data-attach-row className="mt-1 grid justify-items-start">
          {data.attach.map((a) => (
            <span key={a.id} className="flex h-6 items-center">
              <AttachMark id={a.id} title={a.title} seq={data.attach!.map((x) => x.id)} className={IN_LINE} />
            </span>
          ))}
        </span>
      )}
      {data.hubs && <HubTagRows rows={data.hubs.out} dir="out" owner={data.name} />}
      {data.hubs && <HubTagRows rows={data.hubs.into} dir="into" owner={data.name} />}
      {data.loops?.map((l) => (
        <LoopRow key={l.head} loop={l} on={!!data.loopsOn?.includes(l.head)} />
      ))}
      <Handle type="source" position={Position.Right} className={handleClass} isConnectable={false} />
      {(data.desc || data.uses) && <CompTip id={data.id} desc={data.desc} uses={data.uses} />}
      {data.bubble && <NodeBubble id={data.id}>{data.bubble}</NodeBubble>}
    </div>
  )
})

/** 配置のときに分けた行を1行ずつ描く。行の中では折り返さない */
function Lines({ lines, className }: { lines: string[]; className?: string }) {
  return lines.map((l, i) => (
    <span key={i} className={cn("block whitespace-nowrap", className)}>
      {l}
    </span>
  ))
}

/**
 * 自分自身への手順の行。ループの矢印・番号・手順のラベル。再生しなくても何をするかが読めるよう、ラベルは常に出す。
 * 大きさは compSize で測っている(アイコンと間が LOOP_ICON、文字は FONT.sm の 500)
 */
function LoopRow({ loop, on }: { loop: LoopLines; on: boolean }) {
  return (
    <span
      data-loop={loop.head}
      data-on={on || undefined}
      data-must={loop.must || undefined}
      data-cond={loop.cond || undefined}
      className={cn("mt-1 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-1 rounded-sm text-sm font-medium text-ink", on && "bg-primary-soft")}
    >
      {/* 分岐の枝の条件の札は、番号の行の上に1行で置く(compSize で1行分を足してある) */}
      {(loop.cond || loop.timer || loop.change || loop.end) && (
        // 札の字は行の字と同じ大きさ・同じベースラインに並べる(flex で縦の真ん中に揃えると、太字の字だけ上下にずれる)
        <span className="col-start-2 justify-self-start whitespace-nowrap">
          {loop.cond && <CondTag>{loop.cond}</CondTag>}
          {loop.timer && <TimerTag text={loop.timer} className={cn(loop.cond && "ml-1")} />}
          {loop.change && <Pill change={loop.change} className={cn("h-auto px-1", (loop.cond || loop.timer) && "ml-1")} />}
          {loop.end && <EndTag className={cn((loop.cond || loop.timer || loop.change) && "ml-1")} />}
        </span>
      )}
      {/* 要点の手順は太字と地の色だけで見せるので、読み上げには言葉で伝える */}
      {/* ループの矢印は、線を引けない自分自身への手順の代わりの印なので残す。番号の行(行の高さ 1.5rem)の縦の真ん中に置く(mt-1 + size-4 の真ん中 = 12px) */}
      <IterationCw strokeWidth={2.25} className="col-start-1 mt-1 size-4 flex-none text-ink" aria-label={loop.must ? "自分自身への手順(要点)" : "自分自身への手順"} />
      {/* 行は配置のときに文節の切れ目で分けてある(wrapLines)。ブラウザに折り返させると、測った行と描いた行がずれ、語の途中で折れる */}
      <span className="col-start-2 min-w-0">
        {/* 要点の手順は、線のラベルと同じく太字にして、行ごとに文字の幅だけ地を敷く(箱の幅いっぱいに敷くと、箱の中の帯に見える) */}
        {/* 番号は線のラベルと同じ数字の太字(stepNumber)。行は配置のときに分けてあり、最初の行は番号で始まる */}
        {loop.lines.map((l, i) => {
          const num = stepNumber(loop.head)
          return (
            <span key={i} className={cn("block whitespace-nowrap", loop.must && `-mx-0.5 w-fit rounded-xs px-0.5 font-semibold ${MUST_BG}`)}>
              {i === 0 && l.startsWith(num) ? (
                <>
                  <span data-step-num className="font-semibold">
                    {num}
                  </span>
                  {l.slice(num.length)}
                </>
              ) : (
                l
              )}
            </span>
          )
        })}
        {loop.attach?.map((a) => (
          <span key={a.id} className="flex h-6 items-center">
            <AttachMark id={a.id} title={a.title} className={IN_LINE} />
          </span>
        ))}
      </span>
    </span>
  )
}

/**
 * コンポーネントの量の変更前後(「月額 ¥320k → ¥120k 改善」)。前は控えめに、後の値は墨の太字にし、良くなったか悪くなったかは後ろの語(改善・悪化)で言う。
 * 行は配置のときに分けてある(compSize)ので、後の値や語の始まりが行をまたいでも、行ごとにその位置で分ける
 */
function MetricRow({ metric }: { metric: MetricLines }) {
  // 各行が文字の何文字目から始まるか
  const starts = metric.lines.map((_, i) => metric.lines.slice(0, i).reduce((n, l) => n + l.length, 0))
  return (
    <span data-metric data-trend={metric.trend} className="mt-1 text-sm font-medium text-muted-foreground">
      {metric.lines.map((l, i) => {
        const at = (n: number) => Math.max(0, Math.min(l.length, n - starts[i]))
        const [a, e] = [at(metric.after), at(metric.end)]
        return (
          <span key={i} className="block whitespace-nowrap">
            {l.slice(0, a)}
            {a < e && (
              <span data-metric-after className="font-semibold text-ink">
                {l.slice(a, e)}
              </span>
            )}
            {e < l.length && <span data-metric-trend>{l.slice(e)}</span>}
          </span>
        )
      })}
    </span>
  )
}

/**
 * 分岐の枝の条件(「上限内なら」)。どれか1つだけが起きる枝のうち、どの場合の手順かを番号のそばに出す。
 * 線のラベルは小さな箱なので、中に札(枠)を入れず、墨の太字だけで手順の文と分ける(枠を持てるのは新規・変更・削除のピルだけ)
 */
function CondTag({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span data-cond-tag className={cn("font-semibold whitespace-nowrap text-ink", className)}>
      {children}
    </span>
  )
}

/**
 * 削除したコンポーネントの置き換え先。今と後を1枚に重ねた図で、消えるコンポーネントの役目をどれが引き継ぐかを、線をたどらずに読めるようにする。
 * 押すと置き換え先のコンポーネントへ移る(Canvas の jump)。大きさは compSize で測っている(FONT.sm の 500)
 */
function ReplacedRow({ to, lines }: { to: string; lines: string[] }) {
  const jump = useContext(JumpCtx)
  return (
    <button
      type="button"
      data-replaced={to}
      data-text="replaced"
      // コンポーネントの説明の吹き出しの層(pointer-events-none)より前で押せるようにする。押しても図を動かす操作(ドラッグ)にしない
      // 押せる案内なので、ほかのリンク(LINK_MARK)と同じ墨の字と下線にする。削除の赤にすると、削除の印に読めて押せると分からない
      className="nodrag nopan pointer-events-auto mt-1 cursor-pointer rounded-sm text-left text-sm font-medium text-ink underline decoration-faint underline-offset-2 outline-none hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      onClick={(e) => (e.stopPropagation(), jump(to))}
    >
      <Lines lines={lines} />
    </button>
  )
}

/**
 * ハブへまとめた線の札の行(HubChip)。押すと相手のコンポーネントへ移る(Canvas の jump)。行き先の札(out)は data-hub-tag に行き先、
 * 入ってくるコンポーネントの札(into)は data-hub-from に出る側のコンポーネントを持つ。削除する線の札は、線と同じく赤い取り消し線で出す(削除が札に残るように)
 */
function HubTagRows({ rows, dir, owner }: { rows: HubChip[][]; dir: "out" | "into"; owner: string }) {
  const jump = useContext(JumpCtx)
  if (!rows.length) return null
  return (
    <span data-hub-rows={dir} className="mt-1 grid justify-items-start gap-1">
      {rows.map((r, i) => (
        <span key={i} className="flex items-start gap-1.5">
          {r.map((c) => (
            <button
              key={c.to}
              type="button"
              data-hub-tag={dir === "out" ? c.to : undefined}
              data-hub-from={dir === "into" ? c.to : undefined}
              data-change={c.change}
              // 同じ行き先の札がほかのコンポーネントにもあるので、読み上げではどのコンポーネントの札かを名前の頭に出す
              aria-label={dir === "out" ? `${owner} から ${c.lines.join("").replace(/^→\s*/, "")} へ移る` : `${c.lines.join("").replace(/^←\s*/, "")} から ${owner} へ`}
              // コンポーネントの説明の吹き出しの層(pointer-events-none)より前で押せるようにする。押しても図を動かす操作(ドラッグ)にしない。
              // 札は縁を付けない灰の文字(箱の中の箱にすると、コンポーネントの名前より札が重く見える)。押せることはホバーの下線で示す
              className={cn(
                "nodrag nopan pointer-events-auto cursor-pointer rounded-sm border border-transparent px-1.5 text-left text-sm font-medium outline-none hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                c.change === "removed" ? cn("text-err", STRUCK) : "text-muted-foreground",
              )}
              onClick={(e) => (e.stopPropagation(), jump(c.to))}
            >
              <Lines lines={c.lines} />
            </button>
          ))}
        </span>
      ))}
    </span>
  )
}

/** 自分自身への手順を再生しているときの説明。そのコンポーネントの箱のそばに吹き出しで出す(線の吹き出しと同じ置き方) */
function NodeBubble({ id, children }: { id: string; children: ReactNode }) {
  const zoom = useViewportStore((st) => st.transform[2])
  const sc = useContext(SceneCtx)
  const visible = useVisible(sc)
  const at = sc.rects.get(id) ?? { x: 0, y: 0, w: NW, h: NH }
  const dock = useContext(DockCtx)
  return (
    <div className="pointer-events-none absolute inset-0">
      <Bubble target={{ x: 0, y: 0, w: at.w, h: at.h }} avoid={obstacles(sc, at, [id], [], visible)} zoom={zoom} live dock={dock.el}>
        {children}
      </Bubble>
    </div>
  )
}

/**
 * コンポーネントの説明(desc)。コンポーネントに指を置いたときに、箱のそばに吹き出しで出す(図の中に文を詰めると線やコンポーネントが読めなくなり、
 * 図の外に並べると、どの箱の説明かを目で行き来して探すことになるため)。出し入れは CSS だけで行い、コンポーネントごとに状態を持たない。
 * 本文の縮図では出さない(読むのは大きく見る画面)。縮図の枠は図にぴったりで、隅のコンポーネントの吹き出しには空きがなく隣のコンポーネントを隠し、
 * 吹き出しの文字も図と一緒に縮んで読めない大きさになるため
 */
function CompTip({ id, desc, uses }: { id: string; desc?: string; uses?: string[] }) {
  const zoom = useViewportStore((st) => st.transform[2])
  const sc = useContext(SceneCtx)
  const visible = useVisible(sc)
  const thumb = useZoomFrameHeight() === null
  const at = sc.rects.get(id) ?? { x: 0, y: 0, w: NW, h: NH }
  const dock = useContext(DockCtx)
  // 置き場所は、指を置いた(フォーカスした)箱の説明だけで求める(全部の箱の説明が図を動かすたびに求め直すと重い)。
  // 指の印は図のホバー(指を動かしたときだけ立つ)ではなく箱の出入りで見る。説明は CSS の :hover で出すので、指を動かさずに箱が指の下へ来たとき
  // (キーボードで選んだ箱を枠の中へ送ったあと)も、CSS と同じく出るように
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const host = ref.current?.closest(".react-flow__node")
    if (!host) return
    const on = () => setNear(true)
    const off = (e: Event) => !(e instanceof globalThis.FocusEvent && host.contains(e.relatedTarget as Element | null)) && !host.matches(":hover") && setNear(false)
    const out = () => setNear(host.contains(document.activeElement))
    host.addEventListener("pointerenter", on)
    host.addEventListener("pointerleave", out)
    host.addEventListener("focusin", on)
    host.addEventListener("focusout", off)
    return () => {
      host.removeEventListener("pointerenter", on)
      host.removeEventListener("pointerleave", out)
      host.removeEventListener("focusin", on)
      host.removeEventListener("focusout", off)
    }
  }, [thumb])
  const active = near || dock.node === id
  if (thumb) return null
  return (
    <div
      ref={ref}
      className={cn(
        "pointer-events-none invisible absolute inset-0 opacity-0 group-hover/node:visible group-hover/node:opacity-100 group-focus-visible/comp:visible group-focus-visible/comp:opacity-100",
        // チップのある吹き出しは、キーボードでチップへ移った間(箱の :focus-visible が外れる)も出したままにする。
        // 隠すのは少し待つ(visibility の切り替えを遅らせる)。Tab で箱(か箱の中の札)からチップへ移る瞬間は、前の所のフォーカスが外れてから次へ移るので、
        // その間に隠すとチップがフォーカスできず、フォーカスが文書の頭へ落ちる。出すときは待たない。動きを減らす設定でも、この待ちは動きではないので残す。
        // 指で箱から吹き出しへ移る間は、吹き出しの周りの見えない縁(Bubble の interactive)が箱の上に指を留める
        uses
          ? "[transition:opacity_150ms,visibility_0s_linear_150ms] group-hover/node:[transition-delay:0s] group-focus-visible/comp:[transition-delay:0s] group-has-[:focus-visible]/comp:visible group-has-[:focus-visible]/comp:opacity-100 group-has-[:focus-visible]/comp:[transition-delay:0s] motion-reduce:[transition:visibility_0s_linear_150ms]"
          : "transition-opacity duration-150 motion-reduce:transition-none",
      )}
    >
      <Bubble
        target={{ x: 0, y: 0, w: at.w, h: at.h }}
        avoid={tipObstacles(sc, at, id, visible)}
        zoom={zoom}
        tone="plain"
        interactive={!!uses}
        dock={dock.el}
        shown={active}
        idle={!active}
      >
        {desc && <span data-tip-desc>{desc}</span>}
        {uses && <UsedIn ids={uses} rule={!!desc} />}
      </Bubble>
    </div>
  )
}

/**
 * 箱の吹き出しに並べるチップの数の上限。それより多いときは「ほか n 件」と数だけ出す(並べきると吹き出しが図の箱を何段も隠す。
 * 全部は検索(⌘K)でコンポーネントの名前を打てば並ぶ)
 */
const USES_MAX = 5

/**
 * その箱が出てくる手順図・API・テーブルのチップ。押すと大きく見る画面を閉じてその要素へ移り、指を置いて待つと行き先の概要を出す(LinkPeek)。
 * 種類はチップのアイコンで分かるので、見出しは付けない
 */
function UsedIn({ ids, rule }: { ids: string[]; rule: boolean }) {
  const { model } = useSpecData()
  const shown = ids.slice(0, USES_MAX)
  const go = (id: string) => {
    leaveOverlays()
    // 閉じた画面の後始末(フォーカスを戻す)が済んでから送る(先に送ると、戻したフォーカスで本文が開いた図の所へ送り返される)
    requestAnimationFrame(() => requestAnimationFrame(() => goTo(id)))
  }
  return (
    <span data-uses className={cn("grid justify-items-start gap-0.5", rule && "mt-2 border-t border-line pt-2")}>
      {shown.map((id) => (
        <PeekTrigger
          key={id}
          payload={{ kind: "link", page: model.placements.get(id) ?? model.page, hash: id, open: () => go(id) }}
          click={(e) => (e.stopPropagation(), go(id))}
          render={
            <button
              type="button"
              data-use={id}
              className="nodrag nopan flex max-w-full cursor-pointer items-baseline gap-1.5 rounded-sm text-left text-sm text-ink outline-none hover:underline hover:decoration-faint focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-popup-open:bg-accent"
            />
          }
        >
          <RefContent model={model} id={id} />
        </PeekTrigger>
      ))}
      {ids.length > shown.length && (
        <span data-uses-more className="text-xs text-muted-foreground">
          ほか {ids.length - shown.length} 件
        </span>
      )}
    </span>
  )
}

const ZoneNode = memo(function ZoneNode({ data }: NodeProps<Node<ZoneData>>) {
  return (
    // 入れ子のゾーンも同じ見た目にする。半透明の地を重ねるので、内側ほど少し濃く見え、深さがわかる
    <div className="size-full rounded-xl border border-dashed border-line-2 bg-soft/60">
      <span data-zone-title className="absolute top-2.5 flex items-center gap-2 text-xs font-semibold whitespace-nowrap text-muted-foreground" style={{ left: data.titleX }}>
        {data.icon && <img data-zone-icon src={data.icon} alt="" className="size-4 object-contain" />}
        {/* 線の間の狭い隙間に置くときは、配置で折った2行で描く(wrapTitle) */}
        {data.titleLines ? (
          <span className="flex flex-col">
            {data.titleLines.map((l, i) => (
              <span key={i}>{l}</span>
            ))}
          </span>
        ) : (
          data.name
        )}
        {data.provider && <ProviderTag provider={data.provider} />}
      </span>
    </div>
  )
})

function ElkEdge({ id, data, markerEnd, markerStart }: EdgeProps<Edge<EdgeData>>) {
  if (!data) return null
  // 指を置いている手順のラベル(番号、Canvas のホバーと組で持つ)。その手順の説明(tip)を吹き出しで出す
  const tipAt = data.tipAt
  const box = data.labelBox
  const steps = data.label && box ? labelSteps(data.label, data.heads) : []
  const tipStep = tipAt ? steps.find((st) => st.head === tipAt) : undefined
  const tip = tipStep && data.heads?.tips[tipStep.head]
  return (
    <>
      <BaseEdge path={roundedPath(data.points)} markerEnd={markerEnd} markerStart={markerStart} style={edgeStyle(data)} />
      {data.travel && <Travel points={data.points} back={data.travel === "back"} slot={data.slot} />}
      {data.label && box && (
        <EdgeLabelRenderer>
          {/*
            ラベルは枠のない素の文字にし、1本の線に載る手順は行を重ねて1つのかたまりにする(手順ごとに枠の付いた札を置くと、同じ線の札が縦にくっついて並び、
            札の枠ばかりが目に付いた)。文字の後ろは図の地の色(bg-panel)で塗り、下を通る線を消して読めるようにする(枠線・影・ぼかしの縁は使わない)。
            行は手順ごとの要素のまま(いまの手順だけを光らせ、指を置いた手順の説明を出すため)。
            再生中のいまの手順は、その行に選んだ物の地(primary-soft)を敷き、墨の字にして示す(ほかの手順は薄くなる)。枠は付けない(分岐の場面のように
            いまの手順が同じかたまりに2行あると、行ごとの枠がまた縦にくっついて並ぶ)。角は丸めない(地を敷いた行が並ぶと、角の丸みで行の間に切れ目が出る)
          */}
          {steps.map((st) => {
            const on = st.on ?? data.state === "on"
            // 手順図(手順の番号がある)だけ枠のない文字にする。構成図の線のラベルは1本に1つで、札が縦に並ばないので枠のまま
            const flow = !!data.heads
            return (
              <div
                key={st.top}
                // ラベルにホバーしても線にホバーしたのと同じに扱う(細い線より狙いやすい)
                onPointerMove={() => data.onHover(true, st.head || undefined)}
                onPointerLeave={() => data.onHover(false)}
                // ラベルは線の React のコンポーネントの中にあり(EdgeLabelRenderer の portal)、マウスの動きが線のホバー(onEdgeMouseMove)にも届いて、
                // 指を置いた手順の番号のないホバーで上書きされる。ラベルの上の動きは線へ渡さない
                onMouseMove={(e) => e.stopPropagation()}
                data-tip-text={(st.head && data.heads?.tips[st.head]) || undefined}
                data-on={on || undefined}
                data-must={st.must || undefined}
                data-step={st.head || undefined}
                data-edge={id}
                data-back={data.back || undefined}
                className={cn(
                  "nodrag nopan pointer-events-auto absolute text-sm font-medium whitespace-nowrap text-muted-foreground",
                  flow ? "" : "rounded-sm border border-line-2 bg-panel",
                  // 1つの手順だけのラベルは線の真ん中に、手順を重ねたかたまり(と複数行の構成図のラベル)は行の頭を左に揃える(真ん中に揃えると、行の頭がばらつき読みにくい)。
                  // 幅は一番長い行 + LABEL_PAD_X なので、左の余白はその半分(構成図のラベルは縁の 1px を除く)
                  flow ? (steps.length > 1 ? "pl-2.5 text-left" : "text-center") : st.lines.length > 1 ? "pl-[calc(0.625rem-1px)] text-left" : "text-center",
                  data.removed && STRUCK,
                  on && (flow ? "bg-primary-soft text-primary" : "border-primary bg-primary-soft text-primary"),
                  // 要点の手順は、墨の太字にする(地の色は行の中の文字の後ろに敷く)
                  st.must && "font-semibold text-ink",
                  data.state === "dim" && "opacity-45",
                )}
                style={{
                  width: box.w,
                  height: st.lines.length * LABEL_H,
                  lineHeight: flow ? `${LABEL_H}px` : `${(st.lines.length * LABEL_H - 2) / st.lines.length}px`,
                  transform: `translate(${box.x}px, ${box.y + st.top}px)`,
                  // 手順図のラベルの文字の後ろは、置いた所の図の地の色(ゾーンの中ならゾーンの地)で塗り、下を通る線だけを消す
                  ...(flow && !on ? { backgroundColor: groundColor(data.depth ?? 0) } : {}),
                }}
              >
                {st.lines.map((text, k) => (
                  // 構成図のラベルの2行目からは補足の文(細字)
                  <div key={k} className={cn(!flow && k > 0 && "font-normal")}>
                    <LabelText text={text} />
                  </div>
                ))}
              </div>
            )
          })}
          <Leader box={box} points={data.points} state={data.state} framed={!data.heads} />
          {/* 長い線の出発点の近くに置く、同じラベルの写し(headParts)。行き先の手前のラベルまで線を目で追わなくても、どの線か分かるように */}
          {data.headBox && (
            <div
              onPointerMove={() => data.onHover(true)}
              onPointerLeave={() => data.onHover(false)}
              data-head
              data-on={data.state === "on" || undefined}
              data-edge={id}
              className={cn(
                "nodrag nopan pointer-events-auto absolute rounded-sm border border-line-2 bg-panel text-center text-sm font-medium whitespace-nowrap text-muted-foreground",
                data.removed && STRUCK,
                data.state === "on" && "border-primary bg-primary-soft text-primary",
                data.state === "dim" && "opacity-45",
              )}
              style={{ width: data.headBox.w, height: data.headBox.h, lineHeight: `${data.headBox.h - 2}px`, transform: `translate(${data.headBox.x}px, ${data.headBox.y}px)` }}
            >
              <LabelText text={data.label} />
            </div>
          )}
          {data.headBox && <Leader box={data.headBox} points={data.points} state={data.state} framed />}
        </EdgeLabelRenderer>
      )}
      {/*
        吹き出しは線のラベルの層ではなく、コンポーネントより前の層(viewport-portal)に描く。ラベルの層はコンポーネントの吹き出しより下に置いてあり、
        指を置いたコンポーネント・吹き出しのあるコンポーネント(前に出す)や入れ子のゾーンの中のコンポーネントが、再生の吹き出しの文の上に乗っていたため
      */}
      {data.bubble && (
        <ViewportPortal>
          <SceneBubble target={box ?? { ...mid(data.points), w: 1, h: 1 }} ends={data.bubble.ends}>
            {data.bubble.content}
          </SceneBubble>
        </ViewportPortal>
      )}
      {/*
        must でない手順の説明(say)は、図のラベルには出さず、ラベルに指を置いたときに吹き出しで出す(再生しなくても読めるように。
        図の下に手順の一覧を出すと、図と一覧を目で行き来することになる)
      */}
      {tip && tipStep && box && (
        <ViewportPortal>
          <TipBubble target={{ x: box.x, y: box.y + tipStep.top, w: box.w, h: tipStep.lines.length * LABEL_H }} ends={data.bubble?.ends ?? []}>
            {tip}
          </TipBubble>
        </ViewportPortal>
      )}
    </>
  )
}

/**
 * 手順を光らせているときに、やりとりの向きに線を流れる点(返す手順は線の向きと逆に流れる)。動きを減らす設定では出さない。
 * 分岐の場面では、枝ごとに番を分けて交互に流す(同時に流すと両方が起きるように見える。「こちらか、あちらか」と読めるように)
 */
function Travel({ points, back, slot }: { points: Pt[]; back: boolean; slot?: [number, number] }) {
  const path = roundedPath(points)
  if (!slot)
    return (
      <circle r={4} className="fill-primary motion-reduce:hidden">
        <animateMotion dur="1.2s" repeatCount="indefinite" path={path} {...(back ? { keyPoints: "1;0", keyTimes: "0;1", calcMode: "linear" } : {})} />
      </circle>
    )
  const [k, n] = slot
  const [a, b] = [k / n, (k + 1) / n]
  const [p0, p1] = back ? ["1", "0"] : ["0", "1"]
  return (
    <circle r={4} className="fill-primary motion-reduce:hidden">
      <animateMotion dur={`${1.2 * n}s`} repeatCount="indefinite" path={path} keyPoints={`${p0};${p0};${p1};${p1}`} keyTimes={`0;${a};${b};1`} calcMode="linear" />
      <animate
        attributeName="opacity"
        dur={`${1.2 * n}s`}
        repeatCount="indefinite"
        calcMode="discrete"
        values={Array.from({ length: n }, (_, i) => (i === k ? 1 : 0)).join(";")}
        keyTimes={Array.from({ length: n }, (_, i) => i / n).join(";")}
      />
    </circle>
  )
}

/** 線のそばに出す吹き出し(再生中の場面の説明)。線のラベルのそばの、光っている線と両端のコンポーネントを隠さない場所に置く */
function SceneBubble({ target, ends, children }: { target: Rect; ends: string[]; children: ReactNode }) {
  const { zoom } = useViewport()
  const sc = useContext(SceneCtx)
  const visible = useVisible(sc)
  const dock = useContext(DockCtx)
  return (
    <Bubble target={target} avoid={obstacles(sc, { x: 0, y: 0 }, [], ends, visible)} zoom={zoom} live dock={dock.el}>
      {children}
    </Bubble>
  )
}

/** 手順のラベルに指を置いたときの説明の吹き出し。ラベルのそばの、コンポーネントと線を隠さない場所に置く。本文の縮図では出さない(コンポーネントの説明 CompTip と同じ理由) */
function TipBubble({ target, ends, children }: { target: Rect; ends: string[]; children: ReactNode }) {
  const { zoom } = useViewport()
  const sc = useContext(SceneCtx)
  const visible = useVisible(sc)
  const thumb = useZoomFrameHeight() === null
  const dock = useContext(DockCtx)
  if (thumb) return null
  return (
    <Bubble target={target} avoid={obstacles(sc, { x: 0, y: 0 }, [], ends, visible)} zoom={zoom} tone="plain" dock={dock.el}>
      <span data-step-tip>{children}</span>
    </Bubble>
  )
}

/**
 * ラベルの行を手順ごと(番号で始まる行から次の番号の行の前まで)にまとめる。top はラベルの上端からその手順までの距離。
 * 手順が光っているか・見落とすと困る手順かも返す
 */
function labelSteps(label: string, heads?: EdgeData["heads"]) {
  // 再生していないとき(光らせる手順がない)は手順ごとに決めず、線と同じに光らせる(線にホバーしたときは、線ごと光らせる)
  const each = !!heads?.on.length
  const out: { top: number; head: string; lines: string[]; on?: boolean; must: boolean }[] = []
  labelLines(label).forEach((text, row) => {
    const m = text.match(STEP_HEAD)
    const last = out[out.length - 1]
    if (!m && last) return last.lines.push(text)
    const head = m?.[0] ?? ""
    const top = row * LABEL_H + out.length * STEP_GAP
    out.push({ top, head, lines: [text], on: each ? !!head && !!heads?.on.includes(head) : undefined, must: !!head && !!heads?.must.includes(head) })
  })
  return out
}

/**
 * ラベルの1行。分岐の枝の条件の印(condMark)・変更の区分の印(changeMark)・終わりの印(END_MARK)は札にする。
 * 要点の行(MUST_MARK)は、手順の文までの後ろに注意の色の地を敷く。後ろのピルと添付の図の印は地の外に置く(ピルの地と重なると、ピルの字が読みにくい)
 */
function LabelText({ text }: { text: string }) {
  const all = labelTokens(tokens(text))
  if (!mustLine(text)) return all
  const at = tokens(text).findIndex((k) => k.t === "change" || k.t === "attach")
  const [head, tail] = at < 0 ? [all, []] : [all.slice(0, at), all.slice(at)]
  return (
    <>
      <span data-must-bg className={cn("-mx-1 rounded-xs px-1", MUST_BG)}>
        {head}
      </span>
      {tail}
    </>
  )
}
/**
 * ラベルの行の字と札。字はどれも行と同じ大きさ(text-sm)・同じベースラインに並べ、見分けは太さだけで付ける
 * (札だけ行の高さや縦の位置をずらすと、字の大きさが違って見えた)。変更の区分のピルだけは目印なので text-fine のまま
 */
function labelTokens(ks: Token[]) {
  return ks.map((k, i) =>
    k.t === "head" ? (
      // 番号は丸数字をやめ、同じ大きさの数字の太字で描く(丸数字の字形は小さく低く、番号だけ高さが違って見えた)。読み上げは線の名前が丸数字で伝える
      <span key={i} data-step-num className="font-semibold text-ink">
        {stepNumber(k.v)}
      </span>
    ) : k.t === "text" ? (
      k.v
    ) : k.t === "cond" ? (
      <CondTag key={i} className="mr-1">
        {k.v}
      </CondTag>
    ) : k.t === "change" ? (
      <Pill key={i} change={k.v} className="ml-1 h-auto px-1 align-[0.5px] leading-[1.15] no-underline" />
    ) : k.t === "attach" ? (
      <AttachMark key={i} id={k.id} title={k.v} className={cn("ml-1", IN_LINE)} />
    ) : k.t === "timer" ? (
      <TimerTag key={i} text={k.v} className="mr-1" />
    ) : (
      <EndTag key={i} className="ml-1" />
    ),
  )
}
/**
 * 添付した図の印(AttachMark)を、図の中の行の字と同じ大きさ・行の高さ・ベースラインで描く(既定は本文に添える text-fine)。
 * flex にせず行の字として並べる(inline-flex は先頭のアイコンの下端をベースラインにするので、題の字だけ 2px 上にずれた)。
 * 図のアイコンは字の高さ(size-4)にして、字の縦の真ん中に置く(-0.125em 下げると、和文の字の真ん中に合う)。
 * アイコンは外さない(題だけだと、手順の文の続きに読めて、別の図を開く印だと分からない)
 */
const IN_LINE = "inline text-sm leading-[inherit] align-baseline [&_svg]:mr-1 [&_svg]:inline [&_svg]:size-4 [&_svg]:align-[-0.125em]"

/** 分岐の枝がこの手順で終わる印。線のラベルの中に札(枠)を入れないよう、手順の文の後ろに墨の太字の「終わり」を置く */
function EndTag({ className }: { className?: string }) {
  return (
    <span data-end-tag className={cn("font-semibold whitespace-nowrap text-ink no-underline", className)}>
      {END_TEXT}
    </span>
  )
}

/**
 * ラベルの箱から自分の線への短い引き出し線。ラベルを線の脇に置いたとき、すぐ隣を別の線が平行に走ると、
 * どちらの線のラベルか見分けられないため(箱が線に載っているときは描かない)。線の上の点は、意味が読み取れず飾りに見えるので付けない
 */
function Leader({ box: given, points, state, framed }: { box: Rect; points: Pt[]; state: EdgeData["state"]; framed: boolean }) {
  // 手順図のラベルには枠がないので、箱の左右の余白(LABEL_PAD_X の半分)の外から引くと、文字から離れた所に短い線が浮いて見える。文字の端から引く
  const box = framed ? given : { x: given.x + LABEL_PAD_X / 2, y: given.y, w: given.w - LABEL_PAD_X, h: given.h }
  let best: { d: number; p: Pt; q: Pt } | undefined
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2))
    for (let k = 0; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }
      const q = { x: Math.min(box.x + box.w, Math.max(box.x, p.x)), y: Math.min(box.y + box.h, Math.max(box.y, p.y)) }
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      if (!best || d < best.d) best = { d, p, q }
    }
  }
  if (!best || best.d < 1 || best.d > 48) return null
  // すぐ脇の手順には引き出し線を付けない。縦線から文字の角へ伸びる短い線が分岐に見える。
  if (!framed && best.d <= LABEL_PAD_X / 2 + 4) return null
  const color = edgeColor(state, false)
  return (
    <svg data-leader className="pointer-events-none absolute overflow-visible" style={{ left: 0, top: 0, width: 1, height: 1, opacity: state === "dim" ? 0.35 : 1 }}>
      <line x1={best.q.x} y1={best.q.y} x2={best.p.x} y2={best.p.y} stroke={color} strokeWidth={1.25} />
    </svg>
  )
}

const mid = (pts: Pt[]) => pts[Math.floor(pts.length / 2)] ?? { x: 0, y: 0 }

/** 手順図の手順を構成図の上にたどるときの指定。active は光らせる手順(0 から、並行に進む手順は複数)。なければ手順すべて */
/** edges は手順ごとに載せる線(spec.connections の番号)。手順図の側で1本に決めてある(同じ組に接続が複数あっても、手順は1本の線にだけ載る) */
/** nums は手順ごとに図に出す番号(「⑤」、分岐の枝は「⑤a」)。長い流れを区切って描くとき、続きの図でも番号を通しで振る */
/** 自分自身への手順は、must の印(太字と地)・分岐の条件(when)をそのコンポーネントの箱の中の行に書く */
/** 自分自身への手順の change(ピル)・end(終わりの札)も箱の中の行に書く。線に載る手順は、手順図の側でラベルに印を入れてある。tip はラベルにホバーしたときに出す説明 */
type Route = {
  steps: {
    from: string
    to: string
    label: string
    type?: string
    must?: boolean
    when?: string
    timer?: string
    parallel?: boolean
    change?: ChangeKind
    end?: boolean
    tip?: string
    attach?: string[]
  }[]
  nums: string[]
  edges?: (number | undefined)[]
  active?: number[]
  bubble?: { step: number; content: ReactNode }
  order?: Order
}
/** order は続きの手順図で、流れ全体で決めたコンポーネントの段と並び(flowOrder)。あれば図ごとの層の決め方より優先する */

/**
 * 流れ全体の段と並び(order)に従わせる配置の決め方(planKey に入れる形)。
 * - 線の向きは段で決める(段の深いコンポーネントから浅いコンポーネントへの線を逆向きに数える)。図ごとに手順の順から決めると、続きの図で同じ2つのコンポーネントの上下が入れ替わるため
 * - 段の同じコンポーネントの間の線(流れ全体で層の計算に渡さなかった線)は、この図でも渡さない
 * - 図にあるコンポーネントを段ごとに、段の中の並びの順にまとめる(layers。配置で見えない線でつなぐ)
 * - 段の中の並びは pos(ELK の semiInteractive に位置として渡す)
 */
function orderPlan(spec: Spec, order: Order, side: Set<number>): [number[], number[], string[][], [string, number][]] {
  const at = (id: string) => order.get(id)?.[0] ?? 0
  const back: number[] = []
  const skip = new Set(side)
  spec.connections.forEach((k, i) => {
    if (at(k.from) > at(k.to)) back.push(i)
    else if (at(k.from) === at(k.to) && k.from !== k.to) skip.add(i)
  })
  const posOf = (id: string) => order.get(id)?.[1] ?? 0
  const layers = [...new Set(spec.components.map((c) => at(c.id)))]
    .sort((a, b) => a - b)
    .map((l) =>
      spec.components
        .filter((c) => at(c.id) === l)
        .map((c) => c.id)
        .sort((a, b) => posOf(a) - posOf(b)),
    )
  return [back, [...skip], layers, spec.components.map((c) => [c.id, posOf(c.id)])]
}

/** placeAxis を中身の範囲(ext)で。中身が余白(EXT_PAD)を除けば枠に入るときは、余白を除いた中身を真ん中に置く(余白の分だけ入らない図を端へ寄せない) */
const placeExt = (pos: number, lo: number, size: number, s: number, frame: number, mid: number) =>
  (size - 2 * EXT_PAD) * s <= frame ? placeAxis(pos, lo + EXT_PAD, size - 2 * EXT_PAD, s, frame, mid) : placeAxis(pos, lo, size, s, frame, mid)

const nodeTypes = { comp: CompNode, zone: ZoneNode }
const edgeTypes = { elk: ElkEdge }

/** 拡大縮小が止まってから配置を選び直すまでの待ち(操作の途中で何度も組み替えないように)と、組み替えでコンポーネントを動かす時間 */
const SETTLE_MS = 200
const GLIDE_MS = 300
/** 枠の下に足す高さ。凡例の帯(Legend)を、図の下の端のコンポーネントに重ねずに置く。凡例の字(text-sm)の1行の高さと上下の少しの間 */
const FRAME_EXTRA = LINE + rem(0.25)
/** 全体表示のときの図の周りの余白(px)。React Flow の padding は数値だと px として扱われる */
const FIT_PAD = 32
/** これより狭い枠(スマートフォンや細い埋め込み)では、余白を詰め、読める大きさより全体が入ることを優先する */
const NARROW = 640
const narrow = (width: number) => width < NARROW
const padFor = (width: number) => (narrow(width) ? 16 : FIT_PAD)
/** 全体を入れるときの最大の倍率。小さな図も枠いっぱいに大きく描く(図は文書の主役なので、余白を残して小さく置かない) */
const MAX_ZOOM = 1.4
/** オーバーレイで全体を入れるときの最大の倍率。大きく見るために開くので等倍より大きくするが、小さな図が巨大にならないよう止める */
const OVERLAY_ZOOM = 2
/** 全体表示の設定。本文の列の幅に図の全体を入れる(細かい所は読み手が拡大して見る) */
const fitOptions = (width: number) => ({ padding: `${padFor(width)}px` as const, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM })
/** 全体を入れるときの最小の倍率。これより小さくするとコンポーネントの形も見分けられない */
const MIN_ZOOM = 0.2
/**
 * 再生で手順の両端を枠に入れるために縮める下限。0.5 では名前の文字は小さいが、線の行き先のコンポーネントはアイコンと箱で見分けられ、拡大のボタンで読める。
 * これより縮めると箱の見分けもつかず、大きく見る意味がなくなる(縦に組んだ12手順の流れで、上の段から下の段への線が等倍で枠の高さの 1.7 倍ほどになる)
 */
const STEP_MIN_ZOOM = 0.5

const ARIA_LABELS = {
  "node.a11yDescription.default": "Enter で選択します。",
  "node.a11yDescription.keyboardDisabled": "Enter で選択します。",
  "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }: { direction: string; x: number; y: number }) => `${direction}へ移動しました(${x}, ${y})`,
  "edge.a11yDescription.default": "接続線",
  "minimap.ariaLabel": "ミニマップ",
  "handle.ariaLabel": "接続点",
}

function Controls({ onFit, onZoom }: { onFit: () => void; onZoom: () => void }) {
  const rf = useReactFlow()
  return <ZoomButtons onOut={() => (onZoom(), rf.zoomOut({ duration: 150 }))} onIn={() => (onZoom(), rf.zoomIn({ duration: 150 }))} onFit={onFit} />
}

function Canvas({ highlight: given_hl, route }: { highlight?: string[]; route?: Route }) {
  const { model } = useSpecData()
  const changed = useChanged()
  // ハブへ入る線は札にまとめる(lib/hubs.ts)。手順図では線を全部引く: 手順図に描く線はどれも手順を載せていて、
  // 札にすると再生でその手順の線が光らず、番号のラベルも置けないため(手順を載せた線はまとめない)
  const fold = !route
  const spec = fold ? foldHubs(model.spec).spec : model.spec
  // 手順をたどるときは、光らせる手順のコンポーネント(なければ手順に出てくるコンポーネントすべて)を強調する
  const routeSteps = route ? (route.active ? route.active.map((i) => route.steps[i]) : route.steps) : undefined
  const highlight = routeSteps ? routeSteps.flatMap((x) => [x.from, x.to]) : given_hl
  const hlGiven = given_hl?.join(" ") ?? ""
  const routeKey = route
    ? `${route.nums.join(",")}|${route.steps.map((x, j) => `${x.from}>${x.to}:${x.type ?? ""}:${x.must ? "!" : ""}:${route.edges?.[j] ?? ""}`).join(" ")}|${route.active?.join(",") ?? ""}`
    : ""
  // 自分自身への手順はコンポーネントの箱の中に行で描くので、箱の大きさ(配置)に関わる。手順が変わったときだけ配置し直す
  const loopKey = route
    ? JSON.stringify(
        route.steps.flatMap((x, j) =>
          x.from === x.to
            ? [
                [
                  x.from,
                  {
                    head: route.nums[j],
                    label: x.label,
                    must: x.must,
                    cond: x.when,
                    timer: x.timer,
                    change: x.change,
                    end: x.end,
                    attach: x.attach?.map((id) => ({ id, title: viewTitle(spec.views ?? [], id) })),
                  } satisfies Loop,
                ],
              ]
            : [],
        ),
      )
    : "[]"
  const loops = useMemo(() => {
    const m: Loops = new Map()
    for (const [id, l] of JSON.parse(loopKey) as [string, Loop][]) m.set(id, [...(m.get(id) ?? []), l])
    return m
  }, [loopKey])
  // 層の計算で逆向きに数える線と、層の計算に渡さない線。手順のある図は手順の順で、ほかは接続を書いた順で決め(backEdges)、
  // 兄弟のゾーンの順は入口からの近さで決める(layerPlan)
  const zonePlan = layerPlan(spec, new Set(route?.edges?.filter((i) => i !== undefined)))
  const planKey = JSON.stringify(
    route?.order ? orderPlan(spec, route.order, zonePlan.side) : [[...backEdges(spec.connections, route?.steps, route?.edges), ...zonePlan.back], [...zonePlan.side]],
  )
  const plan = useMemo((): Plan => {
    const [b, sd, layers, pos] = JSON.parse(planKey) as [number[], number[], string[][]?, [string, number][]?]
    return { back: new Set(b), side: new Set(sd), ...(layers && pos ? { layers, pos: new Map(pos) } : {}) }
  }, [planKey])
  const layoutKey = `${fold}|${planKey}|${loopKey}\n${contentKey(spec)}`
  const [all, setAll] = useState<Layout | null>(() => laidCache.get(layoutKey)?.ready ?? null)
  const [chosen, setDir] = useState<Lay>("RIGHT")
  const [fitted, setFitted] = useState(false)
  const [frameH, setHeight] = useState(480)
  // ホバー中のコンポーネントか線。それに関わるコンポーネントと線を浮かせる
  // ホバーは指の入り(enter)ではなく指の動き(move)で立てる。手順を選ぶと図が描き直され、止まった指の下にコンポーネントやラベルが来たり作り直されたりすると、
  // ブラウザは指を動かしていないのに入りを送り、そのあと要素が消えたり離れたりしても出(leave)を送らないことがある。残ったホバーが
  // 再生の吹き出しを止めるため、読み手が実際に指を動かしたときだけホバーとする
  // また、ホバーは立ったときの場面(再生中の光らせる手順)と組で持ち、場面が変わったら外す(指をコンポーネントに置いたまま次の手順へ進めても、吹き出しが出るように)
  const activeKey = route?.active?.join(",")
  // 線のホバーの step は、指を置いた手順のラベルの番号(その手順の説明の吹き出しを出す)
  const [hoverAt, setHoverAt] = useState<{ h: { node: string } | { edge: number; step?: string }; at?: string } | null>(null)
  const hover = hoverAt && hoverAt.at === activeKey ? hoverAt.h : null
  // 指の動き(move)のたびに呼ばれるので、同じホバーなら状態を変えない(描き直さない)
  const setHover = useCallback(
    (h: { node: string } | { edge: number; step?: string } | null) =>
      setHoverAt((prev) => (h && prev && prev.at === activeKey && JSON.stringify(prev.h) === JSON.stringify(h) ? prev : h && { h, at: activeKey })),
    [activeKey],
  )
  const rf = useReactFlow()
  const wrap = useRef<HTMLDivElement>(null)
  // 吹き出しを図の中に置けないときの置き場所(Bubble の dock。図の枠の下)
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const hoverNode = hover && "node" in hover ? hover.node : undefined
  const dockValue = useMemo(() => ({ el: dock, node: hoverNode }), [dock, hoverNode])
  // 枠の下の説明のチップへキーボードで移った間は、そのコンポーネントの説明を出したままにする(図の外へフォーカスが出たときに外すと、
  // 説明が消えてフォーカスが文書の頭へ落ちる)。図にも枠の下にもないところへ移ったら外す
  const leave = (e: FocusEvent, stay: (HTMLElement | null)[]) =>
    !(e.relatedTarget instanceof Element && stay.some((x) => x?.contains(e.relatedTarget as Element))) && setHover(null)
  // オーバーレイの中なら、枠に使える高さ(下の拡大縮小のボタンの帯の分を除く)。図を画面いっぱいに大きく描く
  const overlay = useZoomFrameHeight()
  // 本文の続きの手順図なら、図どうしで向きを揃える口(大きく見る画面は向きを自分で選ぶので使わない)
  const stages = useContext(StagesCtx)
  const stageId = useId()
  // 本文の縮図の向き: 横長の枠にほぼ同じ大きさで入る配置の中で、線のいちばんたどりやすいもの(ER図と同じ選び方。画像の書き出しと同じ)。
  // 続きの手順図はほかの図と揃えた向きで、揃うまでは描かない(仮の向きで描くと、揃えたときに縮図の大きさが跳ねる)。列の幅によらないので、描くときに決める
  const thumbKey = overlay !== null || !all ? null : stages ? (stages.pick === null ? null : LAYS[stages.pick]) : thumbLay(all)
  const dir = thumbKey ?? chosen
  const laid = overlay === null && stages && stages.pick === null ? undefined : all?.[dir]
  // 縮図は図の高さをそのまま枠にし、Thumb が縮める(凡例は縮める層の外の行に置く)
  const height = thumbKey && all ? all[thumbKey].ext.h : frameH
  // 大きく見る画面で「横」を選んだとき: 横に流す配置(RIGHT)を等倍で描き、はみ出す幅は横に送って見る。文書の中はいつも縦
  const { orient, register } = useOrient()
  const wide = overlay !== null && orient === "right"
  useEffect(() => {
    if (overlay !== null) register()
  }, [overlay, register])
  // 読み手が拡大・移動したか。したあとは、列の幅を変えても最初の見え方に戻さず、倍率と見ていた所を保つ
  const moved = useRef(false)
  // 最初の見え方の倍率と、全体が入るか(chooseFit の結果)
  const first = useRef<Fit | null>(null)
  // 最後に組んだときの向き(切り替えたかを見分ける)
  const orientWas = useRef<string | undefined>(undefined)
  // 拡大縮小で組み替えるときの縦の配置(最初の見え方で選んだ配置)と、最後に組み替えを決めた倍率
  const baseKey = useRef<Key | null>(null)
  const decidedZoom = useRef(1)
  // 読み手が倍率を変えたか(止まってから組み替えを決める)と、その待ち
  const zoomed = useRef(false)
  const settle = useRef(0)
  // ResizeObserver や待ちの中から、いまの描画の decide を呼ぶ
  const decideRef = useRef<() => void>(() => {})
  // 組み替えた直後だけ、コンポーネントを新しい位置へ短く動かす
  const [gliding, setGliding] = useState(false)
  // 再生で枠の中へ送り終えた場面(下の再生の送りで使う。向きを変えたら送り直す)
  const panned = useRef<string | undefined>(undefined)
  // 最初の見え方に置き直した回数。置き直すと送った場面の見え方が消えるので、下の再生の送りをやり直す
  // (開いた直後に枠の幅が決まって置き直すと、最初の場面だけ行き先が枠の外に残っていた)
  const [placed, setPlaced] = useState(0)
  // 大きく見る画面を開いたときに見せるコンポーネント(縮図でその箱を押した・検索で選んだ。IntentCtx の focus)。手順図は再生の送りが見せる所を決めるので使わない。
  // 光らせるのは開いて最初に置いたときの1回だけ(枠の幅が変わって置き直しても、光らせ直さない)
  const intent = useContext(IntentCtx)
  const focusId = overlay !== null && !route ? intent?.focus : undefined
  const focusLit = useRef(false)
  // 再生の送りで縮めた倍率(set)と、縮める前の倍率(base)。次の場面で両端が元の倍率で入れば base に戻す。読み手が倍率を変えていれば(set と違えば)、今の倍率を base にする
  const stepZoom = useRef<{ set: number; base: number } | null>(null)

  useEffect(() => {
    let alive = true
    layoutOnce(spec, loops, plan, fold, layoutKey).then(
      (l) => alive && setAll(l),
      (e) => console.warn("構成図の配置に失敗しました", e),
    )
    return () => {
      alive = false
    }
  }, [spec, loops, plan, fold, layoutKey])

  /** 図の全体を枠に入れる(「全体を表示」のボタン)。等倍より大きくはしない */
  const fit = useCallback(
    (duration = 0) => {
      const w = wrap.current?.clientWidth ?? 1000
      void rf.fitView({ ...fitOptions(w), maxZoom: 1, duration })
    },
    [rf],
  )
  /**
   * 最初の見え方。倍率は chooseFit で決める(全体が読める大きさで入るなら全体を、等倍より大きくはしない)。
   * 中身の範囲(ext)を枠の左右の真ん中に置く。縦は、中身が入るなら上下の真ん中に、入らない(大きく見る画面で等倍のとき)なら上端から見せる
   * (縦も真ん中に合わせると、図の途中を切り取った所から始まり、上のコンポーネントが枠の外に出て見えない。ER図と同じ考え)。
   * 入るかは周りの余白(EXT_PAD)を除いた中身で見る(余白だけが入らない図を上端に寄せると、下のコンポーネントが枠の端で切れる)
   */
  // 配置の結果から位置を計算する。描かれたコンポーネントから測る fitView は使わない: 向きを変えた直後は、まだ前の向きのコンポーネントが
  // 描かれていて、全体が枠の外へずれる(「大きく見る」を開くと、列での向きのまま測って図が左上の外に出ていた)。
  // オーバーレイでは chooseFit が画面いっぱいに入る倍率を選ぶ(等倍より大きくしてよい。大きく見るために開くので)
  // 枠の高さは、選んだ高さ(h)を使う。測ると、高さを変えた描画がまだ終わっていないとき前の高さが返り、上下にずれる
  // 大きく見る画面で、等倍では図がダイアログの高さに入らないとき: ホイールで図を縦に送る(ページを送るのと同じ手で、切れて見える残りを読める)。
  // 枠はダイアログに収める(枠を伸ばしてダイアログを送ると、再生の操作が下に押し出される)。縮めて入れると、図の文字が読めない大きさになる
  // 送れる範囲は図の上端から下端まで。端まで送ったら、ホイールを外へ渡す(続きの図が並ぶ画面で、次の図へ送れるように。ページの中の入れ子のスクロールと同じ)
  // 横に流す配置では、横のホイール(トラックパッドの横の動き・Shift + ホイール)で図を横に送る。縦のホイールは、図が枠の高さに入らないときだけ図を縦に送り、
  // 入るときは外へ渡す(続きの図が並ぶ手順図では、縦のホイールで次の図へ送る)。矢印キーは手順図の前へ・次へに使うので取らない
  const [wheelPan, setWheelPan] = useState<{ ext: Rect; x: boolean; y: boolean } | null>(null)
  useEffect(() => {
    const el = wrap.current
    if (!wheelPan || !el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      const { x, y, zoom } = rf.getViewport()
      const k = e.deltaMode === 1 ? 16 : 1
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY * k, 0] : [e.deltaX * k, e.deltaY * k]
      const ext = wheelPan.ext
      // 縮めて枠に入った向きは送らない(端に寄せると、真ん中に置いた図が片側へ跳ぶ)
      const clamp = (v: number, lo: number, size: number, frame: number) => (size * zoom <= frame ? v : Math.max(frame - (lo + size) * zoom, Math.min(-lo * zoom, v)))
      const nx = wheelPan.x ? clamp(x - dx, ext.x, ext.w, el.clientWidth) : x
      const ny = wheelPan.y ? clamp(y - dy, ext.y, ext.h, el.clientHeight) : y
      if (Math.abs(nx - x) < 0.5 && Math.abs(ny - y) < 0.5) return
      e.preventDefault()
      void rf.setViewport({ x: nx, y: ny, zoom })
    }
    // React の onWheel は passive で preventDefault が効かないので、直接付ける
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [wheelPan, rf])
  // left: 横に流す配置で幅が枠に入らないときは、左端(入口の側)から見せる
  // top: 入るときも上端から見せる
  // focus: 見せるコンポーネントの箱(配置の座標)。倍率は変えず(chooseFit で決めたまま)、置く位置だけを、その箱が枠の真ん中に来るよう合わせる。
  // 枠に入る向きは今までどおり図を真ん中に置き、入らない向きだけ箱へ寄せる(図の外の空きは見せない。placeExt)。
  // (上端・左端から見せると、枠に入らない図では下の段や右の箱が枠の外になり、押した箱を探すことになる)
  const initial = useCallback(
    (ext: Rect, zoom: number, h: number, left = false, top = false, focus?: Rect) => {
      const w = wrap.current?.clientWidth ?? 1000
      const fits = (ext.h - 2 * EXT_PAD) * zoom <= h
      const at = focus
        ? { x: placeExt(w / 2 - (focus.x + focus.w / 2) * zoom, ext.x, ext.w, zoom, w, w / 2), y: placeExt(h / 2 - (focus.y + focus.h / 2) * zoom, ext.y, ext.h, zoom, h, h / 2) }
        : { x: (left ? 0 : (w - ext.w * zoom) / 2) - ext.x * zoom, y: (fits && !top ? (h - ext.h * zoom) / 2 : 0) - ext.y * zoom }
      void rf.setViewport({ ...at, zoom }).then(() => {
        panned.current = undefined
        stepZoom.current = null
        setPlaced((n) => n + 1)
        setFitted(true)
      })
    },
    [rf],
  )

  // 配置が決まったとき、と枠の幅が変わったとき(画面の幅を変えたときなど)に最初の見え方に戻す
  useLayoutEffect(() => {
    if (!all || !wrap.current) return
    let frame = 0
    // 本文の縮図: 決めた向き(thumbKey)の配置を等倍で描き、縮図の枠(Thumb)が列に合わせて縮める。
    // 図の大きさは列の幅によらないので、幅が変わっても組み直さない。続きの手順図の向きが揃うまでは枠(wrap)を描かないので、ここへは来ない
    if (overlay === null) {
      if (!thumbKey) return
      const ext = all[thumbKey].ext
      baseKey.current = null
      // React Flow の初期化が済んだら、余分なフレームを挟まずに位置を確定する。
      if (!rf.viewportInitialized) return
      let live = true
      // ノードの測定後に線も揃った状態で表示する。
      void rf.setViewport({ x: -ext.x, y: -ext.y, zoom: 1 }).then(() => {
        if (live) frame = requestAnimationFrame(() => setFitted(true))
      })
      return () => {
        live = false
        cancelAnimationFrame(frame)
      }
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      const w = wrap.current?.clientWidth ?? 1000
      // 中身の範囲(ext)はもう周りの余白(EXT_PAD)を含むので、枠の余白はその分を引いて数える(二重に空けると、ちょうど入る図が入らないとみなされる)
      const pad = Math.max(8, padFor(w) - EXT_PAD)
      const cands = KEYS.map((k) => ({ width: all[k].ext.w, height: all[k].ext.h }))
      // 左下の凡例の分だけ枠の下を足す
      const opts = { pad, overlay, extra: FRAME_EXTRA }
      const one = (i: number): Fit => ({ ...chooseFit([cands[i]], w, opts), index: i })
      const R = KEYS.indexOf("RIGHT")
      const D = KEYS.indexOf("DOWN")
      // 横を選んだときは横に流す配置(RIGHT)、縦を選んだときは上から下の配置(DOWN)に決める。
      // 「自動」では、全体が読める大きさで入る配置のうち、線のいちばんたどりやすいものを選ぶ(本文の縮図と同じ向きを先の候補にし、同じなら先の候補)。
      // どちらも入らなければ、画面の幅に入る配置のうち線のいちばんたどりやすいものを上端から見せ、縦に送って読む(chooseFit)。
      // 横に流す配置が入らないからと上から下の配置に決めると、枠より背の高い図になって光っている手順の行き先が枠の外に切れ、
      // 横に流す配置が入れば小さくても選ぶと、背の低い図が枠の上に寄って下の半分が空いていた
      const across = one(R)
      const thumbDir = thumbLay(all)
      const order = thumbDir === "DOWN" ? [D, R] : [R, D]
      const auto = (): Fit => {
        // 線のたどりやすさで選ぶ(読める大きさに入る配置の中で、線のいちばんたどりやすいもの。ER図と同じ)
        const c = chooseFit(
          order.map((i) => cands[i]),
          w,
          { ...opts, cost: order.map((i) => lineCost(all[KEYS[i]])) },
        )
        return { ...c, index: order[c.index] }
      }
      const f = wide ? across : orient === "down" ? one(D) : auto()
      const d = KEYS[f.index]
      const ext = all[d].ext
      const left = d === "RIGHT" && ext.w * f.scale > w
      // 向きを変えたら、組み直した図が最初の見え方に置かれるまで隠し、再生中の手順へ送り直す
      if (orientWas.current !== orient) {
        if (orientWas.current !== undefined) {
          setFitted(false)
          panned.current = undefined
        }
        orientWas.current = orient
      }
      setDir(d)
      // 自動で横を選んだときも、拡大縮小で上から下の配置に戻せるよう、組み替えの基準は上から下の配置にする
      baseKey.current = wide ? null : "DOWN"
      decidedZoom.current = f.scale
      first.current = f
      setWheelPan(!f.whole || left ? { ext, x: left, y: !f.whole && (ext.h - 2 * EXT_PAD) * f.scale > f.frameH } : null)
      // 高さを変えてから(次のフレームで)最初の見え方にする
      setHeight(f.frameH)
      // 横に流す配置も、全体が枠に入れば上下の真ん中に置く(上に詰めると、全画面の枠の下の半分が空き、図が上に偏って見える)。
      // 幅が入らず左端から横に送って見る図は、上に詰める(送るたびに光っている手順へ寄せる動きが、上下の真ん中を基準にするとコンポーネントを枠の外へ押し出す)
      frame = requestAnimationFrame(() => requestAnimationFrame(() => initial(ext, f.scale, f.frameH, left, left, focusId ? compBoxes(all[d].out).get(focusId) : undefined)))
    }
    let lastW = wrap.current.clientWidth
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      if (Math.abs(w - lastW) < 1) return
      // 読み手が拡大・移動したあとは、倍率を保ったまま、見ていた所が枠の中で同じ位置に来るよう横にずらすだけにする
      // (枠の幅を変えるたびに最初の見え方へ戻ると、拡大して見ていた所を見失う)
      if (moved.current) {
        const v = rf.getViewport()
        void rf.setViewport({ ...v, x: v.x + (w - lastW) / 2 })
        lastW = w
        // 枠の幅が変わると、今の倍率で入る配置も変わる。止まってから選び直す
        decidedZoom.current = NaN
        clearTimeout(settle.current)
        settle.current = window.setTimeout(() => decideRef.current(), SETTLE_MS)
        return
      }
      lastW = w
      schedule()
    })
    ro.observe(wrap.current)
    schedule()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [all, initial, overlay, rf, wide, orient, thumbKey, focusId])
  // 見せるコンポーネントの箱を、置き終えたら光らせる(どの箱を押して開いたのかを、大きな図の中で探さなくてよいように)。
  // land は使わない(文書を送るので、大きく見る画面の裏で本文が動く)
  useEffect(() => {
    if (!focusId || !fitted || focusLit.current) return
    const frame = requestAnimationFrame(() => {
      const el = wrap.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(focusId)}"] [data-ref]`)
      if (!el) return
      focusLit.current = true
      mark(el)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusId, fitted])
  // 続きの手順図は、配置の候補の大きさを渡して向きを揃える。消えた図は揃えから外す
  const report = overlay === null ? stages?.report : undefined
  useEffect(() => {
    if (!report || !all) return
    report(
      stageId,
      LAYS.map((k) => ({ width: all[k].ext.w, height: all[k].ext.h })),
    )
    return () => report(stageId, null)
  }, [report, all, stageId])

  /**
   * 拡大縮小のあとに配置を選び直す。今の倍率で枠に見える範囲(枠の幅・高さ ÷ 倍率)に、縦の配置(最初に選んだ配置)と横に流す配置(RIGHT)の
   * どちらが入るかを見る。片方だけ入ればそれに、両方入れば線のたどりやすいほう(交わり・曲がり・長さ。lineCost。横が縦の1割増しまでなら横。
   * 縮めて全体を見ている読み手には、横に広い画面を使う配置のほうが追いやすい)に、どちらも入らなければ今のまま。
   * 大きく見る画面で縦・横を手で選んでいれば選び直さない。
   * 組み替えたら、見えていた所の真ん中にあったコンポーネントが同じ所に来るよう図を置き、図が枠からはみ出さないよう寄せる(入る配置にしか組み替えないので、全体が枠に見える)
   */
  const decide = (): boolean => {
    const el = wrap.current
    const base = baseKey.current
    if (!all || !el || !base || base === "RIGHT" || orient !== "auto") return false
    const { x, y, zoom } = rf.getViewport()
    const fw = el.clientWidth
    // 入るかは周りの余白(EXT_PAD)を除いた中身で見る(最初の見え方と同じ。余白だけが入らない配置を外すと、横に流す配置へ組み替わるのが1段遅れる)
    const fits = (k: Key) => (all[k].ext.w - 2 * EXT_PAD) * zoom <= fw && (all[k].ext.h - 2 * EXT_PAD) * zoom <= height
    const both = fits(base) && fits("RIGHT")
    const next: Key | undefined = both ? (lineCost(all.RIGHT) <= lineCost(all[base]) * 1.1 ? "RIGHT" : base) : fits("RIGHT") ? "RIGHT" : fits(base) ? base : undefined
    if (!next || next === dir) return false
    // 見えている所(枠と画面の重なり)の真ん中にいちばん近いコンポーネントを目印にする。文書の中の枠は画面より高いことがあるので、枠の真ん中では見ていた所とずれる
    const { x: cx, y: cy } = seenMid(el)
    const center = { x: (cx - x) / zoom, y: (cy - y) / zoom }
    const now = compBoxes(all[dir].out)
    const after = compBoxes(all[next].out)
    let anchor: string | undefined
    let best = Infinity
    for (const [id, r] of now) {
      const dd = Math.hypot(r.x + r.w / 2 - center.x, r.y + r.h / 2 - center.y)
      if (dd < best && after.has(id)) [best, anchor] = [dd, id]
    }
    const a0 = anchor ? now.get(anchor)! : undefined
    const a1 = anchor ? after.get(anchor)! : undefined
    const ext = all[next].ext
    const nx = a0 && a1 ? x + (a0.x + a0.w / 2 - (a1.x + a1.w / 2)) * zoom : x
    const ny = a0 && a1 ? y + (a0.y + a0.h / 2 - (a1.y + a1.h / 2)) * zoom : y
    const smooth = scrollBehavior() === "smooth"
    setGliding(smooth)
    setDir(next)
    setWheelPan(null)
    void rf.setViewport({ x: placeExt(nx, ext.x, ext.w, zoom, fw, cx), y: placeExt(ny, ext.y, ext.h, zoom, height, cy), zoom }, { duration: smooth ? GLIDE_MS : 0 })
    if (smooth) window.setTimeout(() => setGliding(false), GLIDE_MS + 50)
    return true
  }
  /**
   * 倍率が変わって止まったら、配置を選び直し(decide)、組み替えなければ今の配置を置き直す: 枠に入る向きは真ん中に、入らない向きは端に空きが出ないよう寄せる(placeAxis)。
   * 拡大縮小のボタンは枠の真ん中を中心に縮めるので、上端や左端から見せていた図を縮めると、左上が空いて右下が切れたままになっていた。動かしただけ(倍率が同じ)なら何もしない
   */
  const settleView = () => {
    const el = wrap.current
    const { x, y, zoom } = rf.getViewport()
    if (!all || !el || Math.abs(zoom - decidedZoom.current) < 0.005) return
    decidedZoom.current = zoom
    if (decide()) return
    const ext = all[dir].ext
    const mid = seenMid(el)
    const nx = placeExt(x, ext.x, ext.w, zoom, el.clientWidth, mid.x)
    const ny = placeExt(y, ext.y, ext.h, zoom, height, mid.y)
    if (Math.abs(nx - x) > 0.5 || Math.abs(ny - y) > 0.5) void rf.setViewport({ x: nx, y: ny, zoom }, { duration: scrollBehavior() === "smooth" ? GLIDE_MS : 0 })
  }
  useEffect(() => {
    decideRef.current = settleView
  })
  useEffect(() => () => clearTimeout(settle.current), [])
  const onZoomed = () => {
    if (!zoomed.current) return
    zoomed.current = false
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => decideRef.current(), SETTLE_MS)
  }

  /**
   * 図の中のコンポーネントへ移る(置き換え先の札を押したとき)。枠の中に見えていれば図は動かさず、ページをそのコンポーネントまで送って光らせる。
   * 見えていなければ、倍率を保ったままコンポーネントを枠の真ん中に寄せる(倍率を変えると、図のどこを見ているのか分からなくなるため)
   */
  const jump = useCallback(
    (id: string) => {
      const el = wrap.current?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"] [data-ref]`)
      const frame = wrap.current?.getBoundingClientRect()
      if (!el || !frame) return
      const r = el.getBoundingClientRect()
      const seen = r.left >= frame.left && r.right <= frame.right && r.top >= frame.top && r.bottom <= frame.bottom
      if (!seen) {
        const at = rf.getInternalNode(id)?.internals.positionAbsolute
        const n = rf.getNode(id)
        if (at && n) {
          moved.current = true
          void rf.setCenter(at.x + (n.width ?? NW) / 2, at.y + (n.height ?? NH) / 2, { zoom: rf.getZoom(), duration: 300 })
        }
      }
      requestAnimationFrame(() => land(el))
    },
    [rf],
  )

  const { nodes, edges, scene } = useMemo(() => {
    if (!all || !laid) return { nodes: [] as Node[], edges: [] as Edge<EdgeData>[], scene: undefined }
    const spec = all.spec
    const comps = new Map(spec.components.map((c) => [c.id, c]))
    const zones = new Map(spec.zones.map((z) => [z.id, z]))
    // 文書の構成図は、書き手が指したコンポーネント(ゾーンなら中のコンポーネント)を、ホバーしていない間ずっと浮かせる
    const marked = highlight?.length
      ? new Set(spec.components.filter((c) => highlight.includes(c.id) || zonesOf(spec, c.zone).some((z) => highlight.includes(z))).map((c) => c.id))
      : undefined
    const reach = !hover ? marked : undefined
    // 手順をたどるときは、手順のやりとりにあたる線(向きは問わない)と、その手順の番号(番号とラベルは手順図の側で線のラベルに書いてある)
    const nums = new Map<Spec["connections"][number], number[]>()
    const pair = (k: { from: string; to: string }, x: { from: string; to: string }) => (k.from === x.from && k.to === x.to) || (k.from === x.to && k.to === x.from)
    // 手順図が決めた線を使う。編集中の再読み込みで配置(all.spec)が手順より古く、番号の線が手順の組と合わないときだけ、組の最初の線にする
    const stepEdge = (j: number) => {
      const x = route!.steps[j]
      const k = route!.edges?.[j] !== undefined ? spec.connections[route!.edges[j]!] : undefined
      return k && pair(k, x) ? k : spec.connections.find((c) => pair(c, x))
    }
    const bubbleEdge = route?.bubble && reach === marked && route.steps[route.bubble.step].from !== route.steps[route.bubble.step].to ? stepEdge(route.bubble.step) : undefined
    // 戻りの手順だけを載せた線。矢じりを白抜きにし、行きの線と見分ける
    const kinds = new Map<Spec["connections"][number], boolean[]>()
    route?.steps.forEach((x, j) => {
      const k = x.from !== x.to ? stepEdge(j) : undefined
      if (k) kinds.set(k, [...(kinds.get(k) ?? []), x.type === "return"])
    })
    const isBack = (k: Spec["connections"][number]) => !!kinds.get(k)?.every(Boolean)
    const travel = new Map<Spec["connections"][number], "forward" | "back">()
    // 分岐の場面(どれか1つだけが起きる枝を同時に光らせる)では、枝ごとに点を流す番(何番目・枝の数)を分ける
    const slots = new Map<Spec["connections"][number], [number, number]>()
    if (route && reach === marked)
      route.steps.forEach((x, j) => {
        if (route.active && !route.active.includes(j)) return
        const k = x.from !== x.to ? stepEdge(j) : undefined
        if (!k) return
        nums.set(k, [...(nums.get(k) ?? []), j + 1])
        if (route.active) travel.set(k, k.from === x.from ? "forward" : "back")
        if (route.active && route.active.length > 1) slots.set(k, [route.active.indexOf(j), route.active.length])
      })
    // 自分自身への手順のうち、いま光らせる番号(再生していないときはなし)。吹き出しは、場面の最初の手順が自分自身への手順ならそのコンポーネントに付ける
    const loopsOn = new Set(route?.active?.flatMap((j) => (route.steps[j].from === route.steps[j].to ? [route.nums[j]] : [])))
    // ラベルの行を光らせる・印の色にする手順の番号(手順図の側でラベルの行の頭に書いた丸数字)
    const head = (j: number) => route?.nums[j] ?? ""
    const heads = route && {
      on: (route.active ?? []).map(head),
      must: route.steps.flatMap((x, j) => (x.must ? [head(j)] : [])),
      tips: Object.fromEntries(route.steps.flatMap((x, j) => (x.tip ? [[head(j), x.tip]] : []))),
    }
    const bubbleStep = route?.bubble && reach === marked ? route.steps[route.bubble.step] : undefined
    const bubbleNode = bubbleStep && bubbleStep.from === bubbleStep.to ? bubbleStep.from : undefined
    // 強調の起点: ホバー中の線 > ホバー中のコンポーネント
    const hoverEdge = hover && "edge" in hover ? spec.connections[hover.edge] : undefined
    const focusComp = hover && "node" in hover ? hover.node : null
    const isOn = (k: Spec["connections"][number]) =>
      route && reach === marked
        ? nums.has(k)
        : reach
          ? reach.has(k.from) && reach.has(k.to)
          : hoverEdge
            ? k === hoverEdge
            : !!focusComp && (k.from === focusComp || k.to === focusComp)
    const active = !!(hoverEdge || focusComp || reach?.size)
    // 再生していない手順図(指も置いていない)は、手順の線とラベルを中立の色で描く。全部を光らせると、どこが今の手順かも、何を強調したいのかも読めない。
    // 手順に出てこない線を退かせるのと番号は、光らせるときと同じ(isOn・nums)
    const still = !!route && !route.active && reach === marked
    const related = new Set<string>(reach)
    spec.connections.forEach((k) => isOn(k) && (related.add(k.from), related.add(k.to)))
    if (focusComp) related.add(focusComp)
    // ハブへまとめた線も、指を置いたコンポーネントの相手として浮かせる(線がなくても、どこへ入るか・どこから来るかが分かるように)
    if (focusComp && fold) {
      const { out, into } = foldHubs(model.spec)
      for (const l of [...(out.get(focusComp) ?? []), ...(into.get(focusComp) ?? [])]) related.add(l.from).add(l.to)
    }
    const nodes: Node[] = []
    // 箱の吹き出しに並べる、その箱が出てくる手順図・API・テーブル(usedIn。検索の索引と同じ対応)。移れる所(文書のどこかに置いたもの)だけ。
    // 吹き出しは大きく見る画面だけに出すので、本文の縮図では求めない
    const placed = (id: string) => model.placements.has(id) || !!document.querySelector(`main [data-ref="${CSS.escape(id)}"]`)
    const usesOf = (id: string) => {
      if (overlay === null) return undefined
      const ids = usedIn(model, id).filter(placed)
      return ids.length ? ids : undefined
    }
    const compNode = (n: ElkNode, parentId: string | undefined): Node<CompData> => {
      const c = comps.get(n.id)!
      const box = all.sizes.get(c.id)
      const state = !active ? "idle" : related.has(c.id) ? "rel" : "dim"
      return {
        id: c.id,
        type: "comp",
        parentId,
        position: { x: n.x!, y: n.y! },
        data: {
          drill: !route && drillable(spec).has(c.id),
          w: n.width ?? NW,
          h: n.height ?? NH,
          pad: box?.pad,
          id: c.id,
          name: c.name,
          tech: c.tech,
          desc: c.desc,
          kind: c.kind,
          icon: c.icon,
          provider: ownProvider(spec, c),
          change: changeBorder(all.marks, c),
          pill: box?.pill,
          status: c.status,
          review: route ? undefined : reviewMark(c, model.review.get(c.id)?.status),
          state,
          flash: changed.has(c.id),
          impacts: box?.impacts ?? [],
          nameLines: box?.name ?? [c.name],
          techLines: box?.tech ?? [techText(all.marks, c) ?? ""],
          loops: box?.loops.length ? box.loops : undefined,
          loopsOn: [...loopsOn],
          replacedBy: c.change === "removed" && box?.replaced.length ? c.replacedBy : undefined,
          replacedLines: box?.replaced,
          metric: box?.metric,
          bubble: c.id === bubbleNode ? route?.bubble?.content : undefined,
          tags: laid.tags.get(c.id) ?? {},
          attach: box?.attach.length ? box.attach : undefined,
          hubs: box && (box.hubs.out.length || box.hubs.into.length) ? box.hubs : undefined,
          uses: usesOf(c.id),
        },
        draggable: false,
        // 指を置いたコンポーネント・キーボードで選んだコンポーネントを、ほかのコンポーネントと線のラベルの層より前に出す(説明の吹き出しが隠れないように)。React Flow が z-index をインラインで書くので ! で上書きする
        // 並べ直したとき(枠の幅で向きが変わったとき)は、コンポーネントが新しい位置へ動く
        // 自分自身への手順の吹き出しを出しているコンポーネントも、ほかのコンポーネントの下に隠れないよう前に出す
        className:
          (c.id === bubbleNode ? "z-[1000]! " : "") + "group/node hover:z-[1001]! has-[:focus-visible]:z-[1001]! transition-transform duration-300 motion-reduce:transition-none",
        width: n.width ?? NW,
        height: n.height ?? NH,
        // 大きさを測り終えたものとして渡す(ゾーンも同じ)。コンポーネントは場面が変わるたびに作り直すので、measured がないと React Flow は
        // 測り直すまで接続点を捨て、その間は線(と線に付く再生の吹き出し)を1本も描かず、大きさを style だけで渡すゾーンは隠す。
        // 遅い PC では測り直しが数秒遅れ、場面の説明が出なかった。実際の大きさが変わったときは、React Flow の ResizeObserver が測り直す
        measured: { width: n.width ?? NW, height: n.height ?? NH },
      }
    }
    const rects = new Map<string, Rect>()
    const titles: Rect[] = []
    const zoneRects: Rect[] = []
    // 入れ子のゾーンは、外側を先に置き、中身は外側からの相対位置にする(React Flow の parentId)
    const add = (ns: ElkNode[], parentId?: string, ox = 0, oy = 0) => {
      for (const n of ns) {
        if (n.id.startsWith("zone:")) {
          const z = zones.get(n.id.slice(5))!
          const t = laid.titles.get(z.id)
          nodes.push({
            id: n.id,
            type: "zone",
            parentId,
            position: { x: n.x!, y: n.y! },
            data: { name: z.name, provider: zoneProvider(z), icon: zoneIcon(z), titleX: t?.x ?? TITLE_X, titleLines: t?.lines },
            style: { width: n.width, height: n.height },
            measured: { width: n.width, height: n.height },
            className: "transition-[transform,width,height] duration-300 motion-reduce:transition-none",
            selectable: false,
            draggable: false,
            focusable: false,
            zIndex: -1,
          })
          titles.push({ x: ox + n.x! + (t?.x ?? TITLE_X), y: oy + n.y! + TITLE_Y, w: t?.w ?? titleWidth(z), h: t?.h ?? TITLE_H })
          zoneRects.push({ x: ox + n.x!, y: oy + n.y!, w: n.width ?? 0, h: n.height ?? 0 })
          add(n.children ?? [], n.id, ox + n.x!, oy + n.y!)
        } else {
          nodes.push(compNode(n, parentId))
          rects.set(n.id, { x: ox + n.x!, y: oy + n.y!, w: n.width ?? NW, h: n.height ?? NH })
        }
      }
    }
    add(laid.out.children ?? [])
    // コンポーネントは見た目の順(上から、同じ段は左から)に並べ直す。React Flow は配列の順に DOM へ入れるので、Tab の順と読み上げの順がこれになる
    //(ELK の子の順のままだと、ゾーンの入れ子の順に飛び、見た目の順と合わない)。ゾーンは中のコンポーネントより先に置く決まりなので先頭に残す
    const at = (n: Node) => rects.get(n.id)!
    const ordered = [
      ...nodes.filter((n) => n.type === "zone"),
      ...nodes.filter((n) => n.type === "comp").sort((a, b) => (Math.abs(at(a).y - at(b).y) > NH / 2 ? at(a).y - at(b).y : at(a).x - at(b).x)),
    ]
    nodes.splice(0, nodes.length, ...ordered)
    // ラベルの真ん中を含むゾーンの数(入れ子の段)。ラベルはゾーンの枠線をまたがないように置かれるので、真ん中で決めてよい
    const depthAt = (b?: Rect) => (b ? zoneRects.filter((z) => b.x + b.w / 2 > z.x && b.x + b.w / 2 < z.x + z.w && b.y + b.h / 2 > z.y && b.y + b.h / 2 < z.y + z.h).length : 0)
    const edges: Edge<EdgeData>[] = spec.connections.flatMap((k, i) => {
      if (!comps.has(k.from) || !comps.has(k.to)) return []
      const state = !active ? "idle" : isOn(k) ? (still ? "idle" : "on") : "dim"
      const color = edgeColor(state, k.change === "removed")
      const back = isBack(k)
      const marker = { type: back ? MarkerType.Arrow : MarkerType.ArrowClosed, color, width: 14, height: 14 }
      return {
        // 向きを変えて並べ直したときは、線を作り直す(曲がり方が変わる線は形を補間できないため)
        id: `e${i}-${dir}`,
        source: k.from,
        target: k.to,
        domAttributes: { "data-from": k.from, "data-to": k.to } as Edge["domAttributes"],
        type: "elk",
        markerEnd: marker,
        markerStart: k.both ? marker : undefined,
        // 読み上げは「画面 → Redux ストア: dispatch / select」の形にする(React Flow の既定は英語の「Edge from ui to redux」で、コンポーネントの ID しか出ない)
        ariaLabel: `${comps.get(k.from)!.name} ${k.both ? "↔" : "→"} ${comps.get(k.to)!.name}${k.label ? `: ${markText(k.label)}` : ""}`,
        data: {
          points: laid.paths[i],
          label: k.label,
          labelBox: laid.labelBoxes[i],
          headBox: laid.headBoxes[i],
          heads,
          depth: depthAt(laid.labelBoxes[i]),
          travel: state === "on" ? travel.get(k) : undefined,
          slot: slots.get(k),
          bubble: k === bubbleEdge && route?.bubble ? { content: route.bubble.content, ends: [k.from, k.to] } : undefined,
          async: k.async,
          removed: k.change === "removed",
          back,
          state,
          tipAt: hover && "edge" in hover && hover.edge === i ? hover.step : undefined,
          onHover: (on, step) => setHover(on ? { edge: i, step } : null),
        },
      }
    })
    // 選択に関わる線を最後に描いて上に出す(zIndex を使うとラベルより上に来てしまう)
    edges.sort((a, b) => Number(a.data?.state === "on") - Number(b.data?.state === "on"))
    const litIdx = spec.connections.flatMap((k, i) => (comps.has(k.from) && comps.has(k.to) && active && isOn(k) ? [i] : []))
    const lit = litIdx.map((i) => laid.paths[i])
    const litLabels = litIdx.flatMap((i) => (spec.connections[i].label && laid.labelBoxes[i] ? [laid.labelBoxes[i]!] : []))
    // 光っていない線のラベルとゾーンの見出しも、吹き出しでなるべく覆わない(覆うと、図のどこの話か・ほかの手順が読めなくなる)
    const marks = [...laid.labelBoxes, ...laid.headBoxes].flatMap((b, i) => (b && !litIdx.includes(i % laid.labelBoxes.length) ? [b] : []))
    // コンポーネントごとの、指を置いたときに光るもの(説明の吹き出しは大きく見る画面だけなので、そこでだけ求める。上の related・isOn の指を置いたときと同じ決め方)
    const folded = fold ? foldHubs(model.spec) : undefined
    const around =
      overlay === null
        ? undefined
        : new Map(
            [...rects.keys()].map((id) => {
              const on = spec.connections.flatMap((k, i) => (comps.has(k.from) && comps.has(k.to) && (k.from === id || k.to === id) ? [i] : []))
              const near = new Set([id, ...on.flatMap((i) => [spec.connections[i].from, spec.connections[i].to])])
              for (const l of [...(folded?.out.get(id) ?? []), ...(folded?.into.get(id) ?? [])]) near.add(l.from).add(l.to)
              const labels = on.flatMap((i) => (spec.connections[i].label && laid.labelBoxes[i] ? [laid.labelBoxes[i]!] : []))
              const quiet = [...laid.labelBoxes, ...laid.headBoxes].flatMap((b, i) => (b && !on.includes(i % laid.labelBoxes.length) ? [b] : []))
              return [id, { nodes: [...near], labels, marks: quiet }]
            }),
          )
    const texts = [...laid.labelBoxes, ...laid.headBoxes].filter((b): b is Rect => !!b)
    const scene: Scene = {
      rects,
      bounds: laid.ext,
      lit,
      litNodes: active ? [...related] : [],
      litLabels,
      marks,
      titles,
      wires: laid.paths.filter((p) => p.length > 1),
      texts,
      around,
    }
    return { nodes, edges, scene }
    // highlight は呼び出しごとに新しい配列になりうるので、中身(hlGiven・routeKey)で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, laid, dir, model, changed, hover, hlGiven, routeKey, setHover, overlay])

  // 再生で手順が変わったら、いまの手順のラベルと、光っている線の両端のコンポーネントが枠の外にあるとき、枠の中へ送る。
  // 縮めずに描いた大きな図では、手順が枠の横の外にあり、本文をスクロールしても見えないため。ラベルだけを入れると、線の行き先のコンポーネントが枠の外に切れたまま残る
  // (手順図を大きく見るのは行き先まで読んで流れを追うため)。両端が離れていて今の倍率で枠に入らないときだけ、入るまで縮める
  // (縦に組んだ図では、上の段のコンポーネントから下の段のコンポーネントへの線が枠の高さを超える)。次の場面で元の倍率に入れば戻す。STEP_MIN_ZOOM より縮めると文字が読めないので、そこで止めて上端(左端)から入れる。
  // 倍率はプログラムで変えるので、配置は選び直さない(onMoveStart は読み手の操作だけを見る)。枠の中にあれば動かさない(panned は上で作る)
  useEffect(() => {
    if (activeKey === undefined) panned.current = undefined
    if (!scene || !fitted || activeKey === undefined || panned.current === activeKey || !wrap.current) return
    panned.current = activeKey
    const targets = [...scene.litLabels, ...scene.litNodes.flatMap((id) => (scene.rects.has(id) ? [scene.rects.get(id)!] : []))]
    if (!targets.length) return
    const x0 = Math.min(...targets.map((r) => r.x))
    const y0 = Math.min(...targets.map((r) => r.y))
    const x1 = Math.max(...targets.map((r) => r.x + r.w))
    const y1 = Math.max(...targets.map((r) => r.y + r.h))
    const now = rf.getViewport()
    const m = 24
    const w = wrap.current.clientWidth
    const fitZoom = Math.min((w - 2 * m) / (x1 - x0), (height - 2 * m) / (y1 - y0))
    const last = stepZoom.current
    const base = last && Math.abs(now.zoom - last.set) < 0.005 ? last.base : now.zoom
    const zoom = fitZoom < base ? Math.max(fitZoom, STEP_MIN_ZOOM) : base
    stepZoom.current = { set: zoom, base }
    // 縮めるときは、両端の真ん中を今の画面の同じ場所に保ってから寄せる(図のどこを見ているかを見失わないため)
    const k = zoom / now.zoom
    const cx = ((x0 + x1) / 2) * now.zoom + now.x
    const cy = ((y0 + y1) / 2) * now.zoom + now.y
    const v = { zoom, x: cx - (cx - now.x) * k, y: cy - (cy - now.y) * k }
    const shift = (lo: number, hi: number, size: number) => (hi - lo > size - 2 * m ? m - lo : lo < m ? m - lo : hi > size - m ? size - m - hi : 0)
    const dx = shift(x0 * v.zoom + v.x, x1 * v.zoom + v.x, w)
    const dy = shift(y0 * v.zoom + v.y, y1 * v.zoom + v.y, height)
    if (dx || dy || zoom !== now.zoom) void rf.setViewport({ zoom, x: v.x + dx, y: v.y + dy }, { duration: 300 })
  }, [scene, fitted, placed, activeKey, rf, height])

  // 大きく見る画面で、キーボードで選んだコンポーネントの名前などが枠の外なら、枠の中へ送る
  useFocusFollow(wrap, overlay !== null, (dx, dy) => {
    moved.current = true
    const v = rf.getViewport()
    void rf.setViewport({ ...v, x: v.x + dx, y: v.y + dy }, { duration: 200 })
  })
  // ボタンを続けて押したときは、前の押しの置き直し(settleView)を取り消す。待ちが次の拡大縮小の動きの途中で走ると、その動きを止めて倍率が1段分足りなくなる
  const controls = <Controls onFit={() => ((zoomed.current = true), fit(200))} onZoom={() => ((moved.current = true), (zoomed.current = true), clearTimeout(settle.current))} />
  // 本文では、図を等倍で描いて縮図の枠(Thumb)で縮める。拡大縮小・移動はせず、押すと大きく見る画面で開く
  const thumb = overlay === null
  const legend = all && laid && (
    <Legend
      spec={all.spec}
      back={edges.some((e) => e.data?.back)}
      plain={all.marks.plain}
      reviews={[...new Set(nodes.flatMap((n) => (n.type === "comp" && (n.data as CompData).review ? [(n.data as CompData).review!] : [])))]}
      inline={thumb}
    />
  )
  const canvas = (
    <div
      ref={wrap}
      data-layout={laid ? dir : undefined}
      // 手順図の図か(検索で選んだコンポーネントを大きく見る画面で見せるのは構成図だけ。手順図は再生が見せる所を決める)
      data-route={route ? "" : undefined}
      // 画像に写すときは、中身の範囲(余白込み)を等倍で全部入れ、凡例の分を下に足す(lib/capture)
      data-capture-box={laid ? `${laid.ext.x} ${laid.ext.y} ${laid.ext.w} ${laid.ext.h}` : undefined}
      data-capture-extra={thumb ? undefined : FRAME_EXTRA}
      // キーボードでコンポーネント(とその中の札)を選んだら、指を置いたときと同じくそのコンポーネントの線を強調する
      onFocus={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node-comp")?.dataset.id
        if (id) setHover({ node: id })
      }}
      onBlur={(e) => leave(e, [dock])}
      className={cn("relative overflow-hidden", !thumb && "bg-panel", gliding && "[&_.react-flow__node]:transition-transform [&_.react-flow__node]:duration-300")}
      style={{ height, width: thumb && laid ? laid.ext.w : undefined }}
    >
      {!laid && (
        <div data-capture-busy className="absolute inset-0">
          <LayoutProgress />
        </div>
      )}
      <SceneCtx value={scene ?? EMPTY_SCENE}>
        <DockCtx value={dockValue}>
          <JumpCtx value={jump}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              onNodeMouseMove={(_, n) => n.type === "comp" && setHover({ node: n.id })}
              onNodeMouseLeave={() => setHover(null)}
              onEdgeMouseMove={(_, e) => setHover({ edge: parseInt(e.id.slice(1)) })}
              onEdgeMouseLeave={() => setHover(null)}
              // 読み手の操作(ドラッグ・ピンチ・Ctrl/⌘ + ホイール)だけ印を付ける。プログラムで動かしたときは event がない
              onMoveStart={(e) => {
                if (!e) return
                moved.current = true
                // 指やホイールで倍率を変えたときだけ、止まってから配置を選び直す(移動だけなら倍率が変わらないので decide が何もしない)
                zoomed.current = true
                clearTimeout(settle.current)
              }}
              onMoveEnd={onZoomed}
              // ホイールはページのスクロールに使う。拡大縮小は Ctrl/⌘ + ホイール、ピンチ、ボタンで(本文の縮図では動かさない)
              zoomOnScroll={false}
              panOnScroll={false}
              preventScrolling={false}
              panOnDrag={!thumb}
              zoomOnPinch={!thumb}
              zoomOnDoubleClick={!thumb}
              zoomActivationKeyCode={thumb ? null : ["Meta", "Control"]}
              minZoom={0.2}
              maxZoom={OVERLAY_ZOOM * 1.2}
              ariaLabelConfig={ARIA_LABELS}
              proOptions={{ hideAttribution: true }}
              // 線のラベルはゾーンより前に出す。入れ子のゾーンは React Flow が深さの分だけ z-index を上げるので、ラベルの層(z-index なし)が
              // 深いゾーンの背景の下に入り、薄く見えていた。コンポーネントの吹き出し(指を置いたコンポーネントは 1001)よりは下にする
              // 再生の吹き出しと手順の説明の吹き出し(viewport-portal)は、コンポーネント(指を置いたコンポーネントは 1001)より前に出す
              className={cn(
                "[--xy-background-color:transparent] [&_[class*=edgelabel-renderer]]:z-500 [&_[class*=viewport-portal]]:absolute [&_[class*=viewport-portal]]:top-0 [&_[class*=viewport-portal]]:left-0 [&_[class*=viewport-portal]]:z-[1002]",
                !fitted && "invisible",
              )}
            >
              {/* 縮図では、方眼は縮図の枠が縮めずに描く */}
            </ReactFlow>
          </JumpCtx>
        </DockCtx>
      </SceneCtx>
      {!thumb && legend}
    </div>
  )
  if (thumb)
    return laid ? (
      // 続きの手順図は図どうしで向きを揃えるので、1枚ごとの選ばなかった配置は出さない(1枚だけで比べると、揃えた向きが負けて見える)
      <Thumb
        width={laid.ext.w}
        height={height}
        // 続きの手順図は、どの図もいちばん小さく縮める図と同じ倍率にする(同じ箱が図ごとに大きさ違いで出ないように)
        fitTo={stages?.size ?? undefined}
        foot={legend}
        label={route ? "手順図" : "構成図"}
        // 縮図で選ばなかった配置と、選んだ配置の線のたどりやすさ(続きの手順図は図どうしで向きを揃えるので、線では選ばない)
        alts={
          all && !stages
            ? LAYS.filter((k, i) => all[k] !== all[dir] && LAYS.findIndex((x) => all[x] === all[k]) === i).map((k) => ({
                width: all[k].ext.w,
                height: all[k].ext.h,
                cost: lineCost(all[k]),
              }))
            : []
        }
        cost={all && !stages ? lineCost(laid) : undefined}
        cross={
          all && !stages
            ? [crossings(laid.paths), crossings(all.plain[LAYS[landscape(LAYS.map((k) => ({ width: all.plain[k].ext.w, height: all.plain[k].ext.h })))]].paths)]
            : undefined
        }
      >
        {canvas}
      </Thumb>
    ) : (
      <div data-capture-busy className={cn(panelClass, "h-60")}>
        <LayoutProgress />
      </div>
    )
  // 大きく見る画面: 枠の内側の一番上の行に拡大縮小のボタンを置き(ZoomBand)、その下を図を動かす所にする
  return (
    <div data-zoom-frame className={cn(panelClass, "overflow-hidden")}>
      <ZoomBand>{controls}</ZoomBand>
      {canvas}
      {/*
        図の中のどこに置いても文字を隠す吹き出しの置き場所(Bubble の dock)。図の下に足し、図は動かさない(図の上に足すと出し入れのたびに図が跳ね、
        図の中の端に重ねると端の文字を隠す)。再生は吹き出しの所まで画面を送るので見える
      */}
      <div ref={setDock} data-bubble-dock className="px-3 pt-2 pb-3 empty:hidden" onBlur={(e) => leave(e, [dock, wrap.current])} />
    </div>
  )
}

/**
 * 凡例。図の中の文字では読めない印だけを、この図で使っているものだけ並べる。なければ出さない。
 * 新規・変更・削除・障害・劣化は箱の中のピル・札の文字で読めるので並べない(同じことの繰り返しになる)。
 * 並べるのは、ピルを付けずに縁の色だけにした区分(plain。changeMarks)、線の形(非同期の破線・削除する線の点線・戻り)、実装レビューの印(設計と違う・未実装)。
 * 大きく見る画面では枠の下の端の帯(枠の下に足した高さ FRAME_EXTRA)に1行で置き、位置は動かさない。図を動かして帯の下を通っても読めるよう、帯には地を敷く。
 * 本文の縮図では、縮める層の外(枠の下の行。Thumb の foot)に等倍で置く(図と一緒に縮むと文字が 5px ほどになり読めない)。
 * 箱の枠は付けない(図の枠の中の枠になる)。文字はどれも同じ灰にし、色は見本だけに付ける
 */
function Legend({ spec, back, plain, reviews, inline = false }: { spec: Spec; back: boolean; plain?: ChangeKind; reviews: ReviewStatusKind[]; inline?: boolean }) {
  // 線の種類も、この図で使っているものだけ出す(破線が非同期だと図から読めず、本文で説明するしかなかったため)
  const ids = new Set(spec.components.map((c) => c.id))
  const drawn = spec.connections.filter((k) => ids.has(k.from) && ids.has(k.to))
  const lines = [
    ...(drawn.some((k) => k.async && k.change !== "removed") ? [{ key: "line-async", label: "非同期", dash: ASYNC_DASH, color: "var(--color-edge)" }] : []),
    ...(drawn.some((k) => k.change === "removed") ? [{ key: "line-removed", label: "削除する線", dash: REMOVED_DASH, color: "var(--color-err)" }] : []),
    ...(back ? [{ key: "line-back", label: "戻り", dash: undefined, color: "var(--color-edge)", open: true }] : []),
  ]
  const marks = (["diff", "missing"] as const).filter((k) => reviews.includes(k))
  if (!plain && !lines.length && !marks.length) return null
  return (
    <div
      data-legend={inline ? "foot" : "bl"}
      className={cn("pointer-events-none flex items-center bg-panel px-3", inline ? "pt-1 pb-2" : "absolute inset-x-0 bottom-0")}
      style={inline ? undefined : { height: FRAME_EXTRA }}
    >
      {/* 凡例の字も図の中の字と同じ text-sm にする(図の下の端の帯に、図より小さい字が並ぶと、同じ図の字の高さが違って見える) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-muted-foreground">
        {plain && (
          <span data-legend-item={plain} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn("size-3 flex-none rounded-[3px] border border-line-2 bg-raised", NODE_CHANGE[plain])} />
            {CHANGE_LABEL[plain]}
          </span>
        )}
        {/* 実装レビューの印(箱の中の丸)も、図で使っている状態だけ並べる(印の意味が、指を置いたときの title でしか読めなかったため) */}
        {marks.map((k) => (
          <span key={`review-${k}`} data-legend-item={`review-${k}`} className="flex items-center gap-1.5">
            <ReviewMark status={k} className="text-sm [&_svg]:size-4" />
            {REVIEW_LABEL[k]}
          </span>
        ))}
        {lines.map((l) => (
          <span key={l.key} data-legend-item={l.key} className="flex items-center gap-1.5">
            {/* 線と同じ太さ・破線・矢じりの見本 */}
            <svg aria-hidden="true" width="22" height="10" viewBox="0 0 22 10" className="flex-none">
              <line x1="1" y1="5" x2={l.open ? 17 : 21} y2="5" stroke={l.color} strokeWidth="1.5" strokeDasharray={l.dash} />
              {l.open && <polyline points="14,1.5 20,5 14,8.5" fill="none" stroke={l.color} strokeWidth="1.5" />}
            </svg>
            {l.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * 構成図。highlight のコンポーネント(ゾーンも可)を強調し、route を渡すと手順をたどる線に番号を振って光らせる
 */
export function ArchCanvas({ highlight, route }: { highlight?: string[]; route?: Route }) {
  return (
    <ReactFlowProvider>
      <Canvas highlight={highlight} route={route} />
    </ReactFlowProvider>
  )
}
