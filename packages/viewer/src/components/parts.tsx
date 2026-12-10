import { diffSides, lineInDiff, PROVIDERS, ReviewStatus, STATUS_LABEL, type ChangeKind, type CodeRef, type ComponentKind, type ComponentStatus, type Impact, type Provider, type ReviewStatusKind } from "@shinaps/devview-schema"
import { cva, type VariantProps } from "class-variance-authority"
import { Activity, AppWindow, Archive, ArrowDownToLine, ArrowUpFromLine, Bot, Box, ChartColumnBig, CircleAlert, CircleCheck, CircleDashed, Clock, Cpu, Database, DatabaseZap, FileCode, FileJson, Globe, IdCard, KeyRound, Layers, ListOrdered, LockKeyhole, Monitor, OctagonX, RadioTower, Sparkles, Split, SquareDashed, SquareTerminal, TriangleAlert, type LucideIcon, Waves, Workflow, WrapText, Zap } from "lucide-react"
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from "react"
import { isInkIcon } from "../lib/cloudIcons"
import type { Rect } from "../lib/geom"
import { placeBubble, type Obstacles } from "../lib/place"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card as UICard, CardFooter, CardHeader, CardTitle as UICardTitle } from "@/components/ui/card"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { Table, TableBody } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn, reveal } from "@/lib/utils"
import { FONT, rem, textWidth } from "../lib/measure"
import { highlightLines, parseHunk, type Token } from "../lib/highlight"
import { CHANGE_LABEL, codeKey, codeText, columnTable, impactFacts, KIND, REVIEW_LABEL, type Model } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Prose } from "./Markdown"
import { chipSequence, openView } from "./ViewModal"

const KIND_ICON: Record<ComponentKind, LucideIcon> = {
  client: Monitor,
  worker: Cpu,
  storage: Archive,
  db: Database,
  cache: KeyRound,
  queue: ListOrdered,
  "durable-object": Box,
  postgres: DatabaseZap,
  ai: Sparkles,
  file: FileJson,
  cli: SquareTerminal,
  browser: AppWindow,
  agent: Bot,
  external: Globe,
  cdn: RadioTower,
  gateway: Split,
  warehouse: ChartColumnBig,
  secret: LockKeyhole,
  stream: Waves,
  idp: IdCard,
  monitor: Activity,
}

/* ---------- ページの骨組み ---------- */

/** 枠付きのリスト。子(行)の間に罫線を引く。 */
export function List({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(listClass, className)} {...props} />
}
const listClass = "divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel shadow-xs"

/**
 * 行のグリッド。先頭は ID の列(44px)、アイコンだけの行は 16px。
 * 本文が折り返しても ID と右端は1行目に揃える(上揃え)。狭い画面では右端の列を本文の下へ回す。
 * 一覧は図と同じ幅に広げるので、本文は読める長さ(80字)で折り返す。
 */
const rowClass = cva("grid w-full min-h-12 items-start gap-3 px-4.5 py-3 text-left text-base", {
  variants: {
    lead: {
      id: "grid-cols-[44px_minmax(0,1fr)_auto] max-md:grid-cols-[44px_minmax(0,1fr)]",
      icon: "grid-cols-[16px_minmax(0,1fr)_auto] max-md:grid-cols-[16px_minmax(0,1fr)]",
    },
  },
  defaultVariants: { lead: "id" },
})

type RowProps = { className?: string; children: ReactNode; "data-ref"?: string; "data-copy"?: string; "data-review-item"?: string } & VariantProps<typeof rowClass>

/** リストの1行 */
export function Row({ className, lead, ...props }: RowProps) {
  return <div className={cn(rowClass({ lead }), className)} {...props} />
}

type Tone = "error" | "warn"
const TONE_TEXT: Record<Tone, string> = { error: "text-err", warn: "text-mod" }

export function RowId({ tone, className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex h-5.5 items-center font-mono text-xs text-muted-foreground", tone && TONE_TEXT[tone], className)}>{children}</span>
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <UICard className={cn("mb-5", className)} {...props} />
}

export function CardHead({ children }: { children: ReactNode }) {
  return <CardHeader>{children}</CardHeader>
}

/** removed なら取り消し線を引く(削除する要素だと見出しだけで分かるように) */
export function CardTitle({ removed, children }: { removed?: boolean; children: ReactNode }) {
  return <UICardTitle className={cn("min-w-0", removed && `text-muted-foreground ${STRUCK}`)}>{children}</UICardTitle>
}

export function CardFoot({ children }: { children: ReactNode }) {
  return <CardFooter>{children}</CardFooter>
}

/**
 * フィールド表の列の幅。短い値(名前・型・キーなど)は余白があるかぎり折り返さず、
 * 長い型だけが上限を超えたところで折り返す。説明は残りの幅を使う。
 */
const COL_TRACK = {
  name: "fit-content(16rem)",
  label: "fit-content(14rem)",
  type: "fit-content(28rem)",
  key: "max-content",
  status: "max-content",
  desc: "minmax(12rem,1fr)",
} as const
type FieldCol = keyof typeof COL_TRACK
/** 列の幅の並び(grid-template-columns)。表を並べる親が、列をそろえるために使う */
const fieldTracks = (cols: FieldCol[]) => cols.map((c) => COL_TRACK[c]).join(" ")

/**
 * フィールド表。罫線と、変更のある行の左端の色を持つ。
 * 列の幅を中身に合わせるため、広い画面では表をグリッドで並べる(table の自動レイアウトは、説明が長いと短い列まで折り返す)。
 * 狭い画面では1行目に名前と型、2行目に説明の形に積む。
 */
/**
 * tracks を渡すと、列の幅(grid-template-columns)をそれで決める。別々のカードの表どうしで列の位置をそろえるときに、
 * 呼び出し側が全部の表の中身から測った幅を渡す(カードは別の要素なので、1つのグリッドには乗せられない)
 */
export function FieldTable({ cols, tracks, children }: { cols: FieldCol[]; tracks?: string; children: ReactNode }) {
  return (
    <Table
      style={{ "--cols": tracks ?? fieldTracks(cols) } as CSSProperties}
      className={cn(
        "md:block md:[&_tbody]:grid md:[&_tbody]:grid-cols-(--cols) md:[&_tr]:contents",
        "[&_tr[data-change=new]_td:first-child]:shadow-[inset_2px_0_var(--color-new)] [&_tr[data-change=modified]_td:first-child]:shadow-[inset_2px_0_var(--color-mod)] [&_tr[data-change=removed]_td:first-child]:shadow-[inset_2px_0_var(--color-err)]",
        // 削除する行は名前と型に取り消し線を引く(説明は理由を読めるよう線を引かない)
        // 名前は inline-flex の中にあり、取り消し線が子に伝わらないので code にも直接引く
        "[&_tr[data-change=removed]_td:not(:last-child)]:line-through [&_tr[data-change=removed]_td:not(:last-child)]:decoration-err/70 [&_tr[data-change=removed]_td:first-child_code]:line-through [&_tr[data-change=removed]_td:first-child_code]:decoration-err/70",
        "max-md:block max-md:[&_tbody]:block",
        "max-md:[&_tr]:flex max-md:[&_tr]:flex-wrap max-md:[&_tr]:items-baseline max-md:[&_tr]:gap-x-3 max-md:[&_tr]:gap-y-1 max-md:[&_tr]:border-b max-md:[&_tr]:border-line max-md:[&_tr]:px-4.5 max-md:[&_tr]:py-2.5 max-md:[&_tr:last-child]:border-b-0",
        "max-md:[&_td]:border-0 max-md:[&_td]:p-0 max-md:[&_td:empty]:hidden max-md:[&_td:last-child]:basis-full",
        "max-md:[&_tr[data-change]_td:first-child]:shadow-none max-md:[&_tr[data-change=new]]:shadow-[inset_2px_0_var(--color-new)] max-md:[&_tr[data-change=modified]]:shadow-[inset_2px_0_var(--color-mod)] max-md:[&_tr[data-change=removed]]:shadow-[inset_2px_0_var(--color-err)]",
      )}
    >
      <TableBody>{children}</TableBody>
    </Table>
  )
}

/** 識別子を「.」や「/」の後ろでだけ折り返せるようにする(単語の途中で切らない) */
function breakable(text: string) {
  const parts = text.split(/(?<=[./_·])/)
  return parts.flatMap((p, i) => (i < parts.length - 1 ? [p, <wbr key={i} />] : [p]))
}

function FieldName({ children }: { children: string }) {
  return <code className="font-medium">{breakable(children)}</code>
}

export function FieldType({ children }: { children: string }) {
  return <code className="text-muted-foreground">{breakable(children)}</code>
}

type Nested = { name: string; fields?: Nested[] }

/** 入れ子の1段ぶんの字下げ。名前の前の開閉ボタンの幅と同じにして、子の名前が親の名前の頭に揃うようにする */
const INDENT = 18

/**
 * 入れ子のフィールドを、字下げした行の並びに開く。畳まない(中身は全部、最初から読めるように)。
 * row には各行の要素を返させ、最初のセルに name(字下げと名前)を置かせる。
 */
export function FieldTree<T extends Nested>({ items, row, lead }: { items: T[]; row: (f: T, name: ReactNode, path: string) => ReactNode; lead?: (f: T) => ReactNode }) {
  const out: ReactNode[] = []
  const walk = (fs: T[], depth: number, prefix: string) =>
    fs.forEach((f) => {
      const path = prefix + f.name
      const name = (
        // 字下げは余白で付ける(空の要素を置くと、行の文字のベースラインがずれる)。子の行は親の名前の下から始まる印を付ける
        <span className="inline-flex min-w-0 items-center" style={{ paddingLeft: depth * INDENT }}>
          {depth > 0 && <span aria-hidden="true" className="mr-1.5 text-faint">└</span>}
          {lead?.(f)}<FieldName>{f.name}</FieldName>
        </span>
      )
      out.push(<Fragment key={path}>{row(f, name, path)}</Fragment>)
      if (f.fields?.length) walk(f.fields as T[], depth + 1, `${path}.`)
    })
  walk(items, 0, "")
  return <>{out}</>
}

/**
 * 箇条書き(受け入れ条件・バケットの決まりなど)。先頭の印はただの点にする
 * (チェックの印を付けると、確かめた根拠がなくても「確認済み」と読めてしまう。確かめた結果は実装レビューの照合で出す)。
 * 文の中の [[ID]] はチップにする
 */
export function Checks({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("grid gap-1", className)}>
      {items.map((a) => (
        <li key={a} data-bullet className="flex gap-2 text-sm text-muted-foreground">
          <span aria-hidden="true" className="mt-[0.6em] size-1 flex-none rounded-full bg-faint" />
          <span className="min-w-0">
            <Prose text={a} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ---------- 小さな部品 ---------- */

export function Tag({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Badge variant="secondary" className={cn("flex-none", className)}>
      <span className="min-w-0">{children}</span>
    </Badge>
  )
}

/**
 * 変わった属性の、前の値(取り消し線)と今の値を「前 → 今」と並べる。テーブルの列・API の項目の変更前・変更後で、変わった所だけを見せる。
 * 前の値がなければ今の値だけ
 */
export function Was({ was, children }: { was?: ReactNode; children: ReactNode }) {
  if (was === undefined) return children
  return (
    // 狭くて折り返すときは「前」と「→ 今」に分ける(矢印が行末に残ると、次の行の値とのつながりが読めない)
    <span data-was className="inline-flex flex-wrap items-center gap-x-1">
      <del className={`text-muted-foreground ${STRUCK}`}>{was}</del>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden="true" className="text-faint">
          →
        </span>
        {children}
      </span>
    </span>
  )
}

/** 手順の番号(①②③)。20 を超えたら (21) のように書く */
export const circled = (n: number) => (n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`)

const PILL_VARIANT = { new: "new", modified: "modified", removed: "destructive" } as const

export function Pill({ change, className }: { change: ChangeKind; className?: string }) {
  return (
    <Badge variant={PILL_VARIANT[change]} className={className}>
      {CHANGE_LABEL[change]}
    </Badge>
  )
}

/**
 * 時刻・時間の条件の札(「5分たったら」「毎日 03:00」)。時計の印で、何かを待つ・時刻で起動する手順だと、ほかの手順や分岐の条件と見分けられるようにする。
 * 文字は text-fine の 600。幅は timerTagWidth で測る(図のラベルの大きさを、描く札と同じ幅で決めるため)
 */
export function TimerTag({ text, className }: { text: string; className?: string }) {
  return (
    <span data-timer-tag className={cn("inline-flex items-center gap-0.5 rounded-sm border border-ink px-1 font-semibold whitespace-nowrap text-ink no-underline", className)}>
      <Clock strokeWidth={2.5} aria-label="時刻・時間の条件" className="size-[1em] flex-none" />
      {text}
    </span>
  )
}
/** 時刻の札の幅: 時計の印(1em)・間(gap-0.5)・左右の余白(px-1)・縁(1px ずつ) */
export const timerTagWidth = (text: string, fontPx: number) => fontPx + 2 + textWidth(text, fontPx, 600) + rem(0.5) + 2

/** 状態遷移図の枠の、結んだ列の印(data 属性)。列の札から図へ移るときに、この印で図を探す */
export const STATES_COLUMN_ATTR = "data-states-column"
/** 状態遷移図へ移る札の文字 */
export const STATES_MARK_TEXT = "状態遷移図"
/** 状態遷移図へ移る札の幅: 印(size-3)・間(gap-1)・文字(text-fine の 600)・左右の余白(px-1)・縁 */
export const statesMarkWidth = () => rem(0.75) + rem(0.25) + textWidth(STATES_MARK_TEXT, FONT.fine, 600) + rem(0.5) + 2

/**
 * 列(status など)から、その列に結んだ状態遷移図(```states の column:)へ移る札。列の値の並びだけでは、どの値からどの値へ移れるかが読めないため。
 * 文書の中の図を、要素へ移るときと同じく真ん中に出して光らせる(大きく見る枠の中の写しではなく、本文の図へ)
 */
export function StatesMark({ column, className }: { column: string; className?: string }) {
  return (
    <button
      type="button"
      data-states-mark={column}
      title={`${column} の状態遷移図へ`}
      className={cn("inline-flex cursor-pointer items-center gap-1 rounded-sm border border-primary-ring bg-primary-soft px-1 font-sans text-fine leading-[1.3] font-semibold whitespace-nowrap text-primary hover:border-primary", className)}
      onClick={(e) => {
        e.stopPropagation()
        const el = document.querySelector(`main [${STATES_COLUMN_ATTR}="${CSS.escape(column)}"]`)
        if (!el) return
        reveal(el, "center")
        el.animate([{ boxShadow: "0 0 0 3px var(--color-primary-ring)" }, { boxShadow: "0 0 0 3px transparent" }], { duration: 1600, easing: "ease-out" })
      }}
    >
      <Workflow strokeWidth={2.25} aria-hidden="true" className="size-3 flex-none" />
      {STATES_MARK_TEXT}
    </button>
  )
}

/** 時系列の行の段階(検知・判断・対処・復旧など、書き手が付ける任意の札)。時刻とは別の印にし、出来事の文の頭に置く */
export function PhaseTag({ phase }: { phase: string }) {
  return (
    <Badge data-phase variant="outline" className="mr-2 align-[0.1em] font-medium">
      {phase}
    </Badge>
  )
}

/** 対応の状態(表のセルにこの言葉だけを書くと、色つきのピルになる)。済みは緑、作業中は青、決定待ちは注意の色、未着手は灰色 */
export const TASK_STATUS = { 済み: "new", 作業中: "progress", 決定待ち: "modified", 未着手: "secondary" } as const
export type TaskStatus = keyof typeof TASK_STATUS

export function TaskPill({ status }: { status: TaskStatus }) {
  return (
    <Badge data-task-status={status} variant={TASK_STATUS[status]}>
      {status}
    </Badge>
  )
}

const STATUS_ICON = { down: OctagonX, degraded: TriangleAlert } as const

/** 障害の振り返りでの部品の状態(障害・劣化)の札。新規・変更・削除のピルとは別の印にする */
export function StatusPill({ status, className }: { status: ComponentStatus; className?: string }) {
  const Icon = STATUS_ICON[status]
  return (
    <Badge variant={status} className={className}>
      <Icon strokeWidth={2.25} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </Badge>
  )
}

/* ---------- 影響 ---------- */

/** 戻せない・費用が増える影響は、ほかより強い色で出す */
const impactSevere = (x: Impact) => impactFacts(x).some((f) => f.severe)

// 費用や範囲は長い文になり折り返すことがあるので、高さは固定せず中身に合わせる
const factClass = "inline-flex min-h-5.5 items-center gap-1 rounded-md border px-1.5 py-0.5 text-fine leading-snug font-medium"
const severeClass = "border-[color-mix(in_srgb,var(--color-err)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-err)_10%,transparent)] text-err"

/** 戻せない・費用増のような、強く知らせたい性質の札 */
export function SevereBadge({ children }: { children: ReactNode }) {
  return <span className={cn(factClass, severeClass, "flex-none")}>{children}</span>
}

/**
 * その要素(列は「テーブル名.列名」)に関わる影響の印。細部を読まなくても目に入るよう、要素の見出しや行に置く
 */
export function ImpactOf({ id, className }: { id: string; className?: string }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const xs = model.impactsFor(id)
  if (!xs.length) return null
  // 押すと文書の中の影響のカードへ移る。右クリックではコピーできる
  return (
    <span className={cn("inline-flex flex-none flex-wrap items-center gap-1", className)}>
      {xs.map((x) => (
        <button
          type="button"
          key={x.id}
          data-copy={x.id}
          title={`${x.when} → ${x.then}`}
          onClick={() => go(x.id)}
          className={cn(
            "inline-flex h-5.5 cursor-pointer items-center gap-1 rounded-md border px-1.5 font-mono text-fine font-medium whitespace-nowrap hover:opacity-80",
            impactSevere(x) ? severeClass : "border-[color-mix(in_srgb,var(--color-mod)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mod)_10%,transparent)] text-mod",
          )}
        >
          <Zap strokeWidth={2.25} aria-hidden="true" />
          {x.id}
        </button>
      ))}
    </span>
  )
}

/* ---------- 実装レビュー ---------- */

const REVIEW_META: Record<ReviewStatusKind, { label: string; icon: LucideIcon; className: string }> = {
  ok: { label: REVIEW_LABEL.ok, icon: CircleCheck, className: "text-new" },
  diff: { label: REVIEW_LABEL.diff, icon: CircleAlert, className: "text-err" },
  missing: { label: REVIEW_LABEL.missing, icon: CircleDashed, className: "text-mod" },
}

/** 実装レビューの状態。アイコンと色で示し、label なしでは文字を出さない(行の中など狭い所用) */
export function ReviewMark({ status, label, className }: { status: ReviewStatusKind; label?: boolean; className?: string }) {
  const m = REVIEW_META[status]
  const Icon = m.icon
  return (
    <span className={cn("inline-flex flex-none items-center gap-1 text-xs font-medium whitespace-nowrap", m.className, className)} title={label ? undefined : m.label}>
      <Icon strokeWidth={2} aria-hidden={label ? "true" : undefined} aria-label={label ? undefined : m.label} />
      {label && m.label}
    </span>
  )
}

/** 照合の状態ごとの件数 */
export function ReviewCounts({ items }: { items: { status: ReviewStatusKind }[] }) {
  return ReviewStatus.options.map((st) => (
    <span key={st} className="inline-flex items-center gap-1.5">
      <ReviewMark status={st} />
      {REVIEW_META[st].label}
      <span className="text-ink tabular-nums">{items.filter((x) => x.status === st).length}</span>
    </span>
  ))
}

/** 要素IDから実装レビューの状態を引いて出す。レビューがなければ何も出さない */
export function ReviewOf({ id, label, className }: { id: string; label?: boolean; className?: string }) {
  const { model } = useSpecData()
  const r = model.review.get(id)
  return r ? <ReviewMark status={r.status} label={label} className={className} /> : null
}

/** コードの場所。右クリックでパスをコピーできる */
function CodePath({ c, className }: { c: CodeRef; className?: string }) {
  return (
    <span data-copy={codeKey(c)} className={cn("flex min-w-0 items-center gap-1.5 font-mono text-sm text-muted-foreground", className)}>
      <FileCode aria-hidden="true" className="flex-none text-faint" />
      <span className="min-w-0 wrap-anywhere">{codeText(c)}</span>
    </span>
  )
}

/** 差分の片側の1行。n は行番号(差分の見出しがなく分からなければ undefined)。word は行の中で変わった所(文字の位置の [始め, 終わり)) */
type DiffCell = { kind: "-" | "+" | " "; n?: number; tokens: Token[]; word?: [number, number][] }
type DiffLine = { left?: DiffCell; right?: DiffCell }
type DiffRow = { gap: true } | DiffLine

/** 行の中の変わった所を語の単位で比べる(文字の単位だと、語の途中だけが強調されて読みにくい)。語より長い行は比べない(LCS の表が大きくなりすぎる) */
const WORD = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu
const MAX_WORDS = 400

/**
 * 組にした消した行と足した行の、変わった所(語の並びの最長共通部分列に入らない語)。間が空白だけの変わった所は1つにつなぐ。
 * 同じ所(空白を除く)が長い方の 1/3 に満たない行は書き直しとみなし、強調しない(行のほとんどが強調で埋まると、どこが変わったかの手がかりにならない)
 */
function wordChange(a: string, b: string): { a?: [number, number][]; b?: [number, number][] } {
  const x = a.match(WORD) ?? []
  const y = b.match(WORD) ?? []
  if (x.length > MAX_WORDS || y.length > MAX_WORDS) return {}
  // 後ろから埋める LCS の表。L[i][j] = x[i..] と y[j..] の共通部分列の長さ
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const keepX = new Array<boolean>(x.length).fill(false)
  const keepY = new Array<boolean>(y.length).fill(false)
  for (let i = 0, j = 0; i < x.length && j < y.length; )
    if (x[i] === y[j]) {
      keepX[i++] = true
      keepY[j++] = true
    } else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  const solid = (ws: string[], keep: boolean[]) => ws.reduce((n, w, i) => n + (keep[i] && !/^\s/.test(w) ? w.length : 0), 0)
  const all = (t: string) => t.replace(/\s/g, "").length
  if (solid(x, keepX) * 3 < Math.max(all(a), all(b))) return {}
  const ranges = (t: string, ws: string[], keep: boolean[]) => {
    const out: [number, number][] = []
    let at = 0
    ws.forEach((w, i) => {
      const start = at
      at += w.length
      // 空白だけの語は強調しない(変わった所の端に、空白の強調が残る)
      if (keep[i] || /^\s+$/.test(w)) return
      const last = out.at(-1)
      // 直前の変わった所との間が空白だけなら、つなぐ
      if (last && /^\s*$/.test(t.slice(last[1], start))) last[1] = at
      else out.push([start, at])
    })
    return out.length ? out : undefined
  }
  return { a: ranges(a, x, keepX), b: ranges(b, y, keepY) }
}
const lineText = (tokens: Token[] = []) => tokens.map((t) => t.content).join("")

/**
 * unified diff を左右に並べる行にする。消した行の並びと、その直後に足した行の並びを上から順に組にし、
 * 数が合わない分は反対側を空ける(GitHub の split view と同じ組み方)。
 * 「@@ -10,6 +10,14 @@」の見出しの行は出さない(行番号は左右の数字で読める)。行が続かない見出しの所にだけ、間が飛んでいる区切りを入れる
 */
function splitDiff(diff: string, path: string): DiffRow[] {
  const raw = diff.replace(/\n$/, "").split("\n")
  const kind = (l: string) => (l.startsWith("@@") ? "@" : l[0] === "+" || l[0] === "-" ? l[0] : " ")
  // 左右それぞれのコードとしてまとめて色付けする(diffSides。CLI も同じコードで要る文法を選ぶ)
  const [oldSide, newSide] = diffSides(diff)
  const oldTok = highlightLines(oldSide.join("\n"), path)
  const newTok = highlightLines(newSide.join("\n"), path)
  let oi = 0
  let ni = 0
  let on: number | undefined
  let nn: number | undefined
  const rows: DiffRow[] = []
  let dels: DiffCell[] = []
  let adds: DiffCell[] = []
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) {
      const [left, right] = [dels[i], adds[i]]
      if (left && right) {
        const w = wordChange(lineText(left.tokens), lineText(right.tokens))
        left.word = w.a
        right.word = w.b
      }
      rows.push({ left, right })
    }
    dels = []
    adds = []
  }
  for (const l of raw) {
    const k = kind(l)
    if (k === "@") {
      flush()
      const h = parseHunk(l)
      if (rows.length && (h?.old === undefined || h.old !== on)) rows.push({ gap: true })
      on = h?.old
      nn = h?.new
    } else if (k === "-") {
      if (adds.length) flush()
      dels.push({ kind: "-", n: on, tokens: oldTok[oi++] })
      if (on !== undefined) on++
    } else if (k === "+") {
      adds.push({ kind: "+", n: nn, tokens: newTok[ni++] })
      if (nn !== undefined) nn++
    } else {
      flush()
      rows.push({ left: { kind: " ", n: on, tokens: oldTok[oi++] }, right: { kind: " ", n: nn, tokens: newTok[ni++] } })
      if (on !== undefined) on++
      if (nn !== undefined) nn++
    }
  }
  flush()
  return rows
}

/** 差分の行の地の色と、行番号の色。ファイルの差分と、ER図の変更前後の箱で揃える */
/**
 * 指を置くと説明の吹き出しが出る文字に付ける印(点線の下線)。説明を持つものにだけ付け、出ないものと見分けられるようにする。
 * 下線は文字の幅を変えないので、図の配置の計算に響かない
 */
/**
 * 指を置くと説明の吹き出しが出る文字の印。点線の下線を主の色で引き、指の形を「?」付きにする(説明があると気づけるように。
 * 灰色の下線だけでは、ただの飾りや区切りに見えて見過ごされる)
 */
/** 削除した物・前の名前の取り消し線。どの部品でも同じ線にする(線の色で削除だと分かるように) */
export const STRUCK = "line-through decoration-err/70"
/** 新規・変更・削除した箱(構成図の部品・ER 図のテーブル)の縁。図が違っても同じ区分は同じ縁にする(見比べたとき、色の違いが別の意味に読めるため) */
export const CHANGE_BORDER: Record<ChangeKind, string> = {
  new: "border-[color-mix(in_srgb,var(--color-new)_45%,var(--color-line-2))]",
  modified: "border-[color-mix(in_srgb,var(--color-mod)_50%,var(--color-line-2))]",
  removed: "border-dashed border-[color-mix(in_srgb,var(--color-err)_50%,var(--color-line-2))]",
}

export const HAS_TIP = "underline decoration-dotted decoration-primary/75 decoration-2 underline-offset-[5px] cursor-help"

/** 差分の行の地。`~` は両側にある変更の行(ER 図の列・クラス図の属性)で、削除・追加と見分けられるよう橙にする */
export const DIFF_BG = { "-": "bg-err/10", "+": "bg-new/10", "~": "bg-mod/10", " ": "" }
/** 留めた行番号の地。下のコードが透けないよう、地の色に差分の色を重ねた不透明な色にする */
const DIFF_GUTTER = { "-": "bg-[color-mix(in_srgb,var(--color-err)_10%,var(--color-panel))]", "+": "bg-[color-mix(in_srgb,var(--color-new)_10%,var(--color-panel))]", " ": "bg-panel" }
export const DIFF_NUM = { "-": "text-err", "+": "text-new", "~": "text-mod", " ": "text-faint" }

/**
 * 片側を横に動かしたら、もう片側を同じ位置にする。動かされた側の scroll では動かし返さない:
 * 行の短い側は端で止まる(位置が合わない)ので、位置の比較だけでは止まらず、長い側を短い側の端まで引き戻してしまい、
 * 長い側の行末が見られなくなる。そこで、合わせた側に合わせた位置を覚えさせ、その位置からの scroll は送り返さない
 */
function mirror(pane: HTMLElement) {
  if (pane.dataset.synced === String(pane.scrollLeft)) return
  delete pane.dataset.synced
  for (const other of pane.closest("[data-diff-hunk]")?.querySelectorAll<HTMLElement>("[data-diff-pane]") ?? [])
    if (other !== pane && other.scrollLeft !== pane.scrollLeft) {
      other.scrollLeft = pane.scrollLeft
      other.dataset.synced = String(other.scrollLeft)
    }
}

/**
 * 差分の片側(変更前か変更後)、または追加だけ・削除だけの差分の1枚。行番号の列は横にスクロールしても左に留める(どの行かを見失わないように)。
 * 行は折り返さないので高さが揃い、左右の同じ行が同じ高さに並ぶ。空の側は地の色を変えて、行がないことを示す
 */
function DiffPane({ rows, side, numW, divided, at }: { rows: DiffLine[]; side: "left" | "right"; numW: string; divided?: boolean; at?: { side: "left" | "right"; n: number } }) {
  const { ref, more, measure } = useScrollMore()
  return (
    <div className={cn("relative min-w-0", divided && "border-l border-line")}>
      {/* 長い行は折り返さず、片側ずつ横にスクロールする(折り返すとコードの形が崩れて読みにくい)。もう片側も同じだけ動かす */}
      <div
        ref={ref}
        data-diff-pane={side}
        onScroll={(e) => {
          mirror(e.currentTarget)
          measure()
        }}
        className="overflow-x-auto py-1.5"
      >
        <div className="grid w-max min-w-full" style={{ gridTemplateColumns: `${numW} minmax(max-content, 1fr)` }}>
          {rows.map((r, i) => {
            const cell = r[side]
            if (!cell) return <div key={i} className="col-span-2 h-5 bg-soft" />
            // 見出しの行番号の行。差分のどこを指しているかを、行番号を数えずに読めるよう、行番号を太く・行の左に主の色の線を引く
            const here = at?.side === side && cell.n === at.n
            return (
              <Fragment key={i}>
                <span aria-hidden="true" className={cn("sticky left-0 z-[1] pr-2 pl-3 text-right tabular-nums select-none", DIFF_NUM[cell.kind], cell.kind === " " ? "bg-panel" : DIFF_GUTTER[cell.kind], here && "font-bold text-ink shadow-[inset_3px_0_0_var(--color-primary)]")}>
                  {cell.n ?? (cell.kind === " " ? "" : cell.kind)}
                </span>
                <span data-line={cell.kind} data-at-line={here ? "" : undefined} className={cn("pr-3 whitespace-pre", DIFF_BG[cell.kind], here && "bg-primary-soft")}>
                  <CodeLine tokens={cell.tokens} word={cell.word} kind={cell.kind} />
                </span>
              </Fragment>
            )
          })}
        </div>
      </div>
      {/* 左の印は留めた行番号の右に置く(行番号の下にコードが隠れているので) */}
      <ScrollFades more={more} left={numW} />
    </div>
  )
}

/**
 * 横に送る枠の、続きのある向き。macOS ではスクロールバーが隠れるので、端をフェードさせて(ScrollFades)、はみ出していることに気づけるようにする。
 * 差分の枠と、列より広い図(マインドマップ・WBS・ブロック図・タイミング図・かんばん)で同じ見せ方にする
 */
export function useScrollMore<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null)
  const [more, setMore] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    // 端に着いたかは 1px の余裕で見る(拡大率によって scrollLeft が端の手前の小数で止まる)
    const next = { left: el.scrollLeft > 1, right: el.scrollLeft < max - 1 }
    setMore((m) => (m.left === next.left && m.right === next.right ? m : next))
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    // 枠の幅や中身の幅が変わる(画面の幅・左右の列の開け閉め・文字の読み込み)と、はみ出すかどうかも変わる
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [measure])
  return { ref, more, measure }
}

/** 続きのある端のフェード。親は relative にする。left は左のフェードの位置(留めた列の右など) */
export function ScrollFades({ more, left = 0 }: { more: { left: boolean; right: boolean }; left?: string | number }) {
  const fade = "pointer-events-none absolute inset-y-0 z-[2] w-8 from-panel to-transparent"
  return (
    <>
      <div aria-hidden="true" data-more="left" className={cn(fade, "bg-linear-to-r", more.left ? "opacity-100" : "opacity-0")} style={{ left }} />
      <div aria-hidden="true" data-more="right" className={cn(fade, "right-0 bg-linear-to-l", more.right ? "opacity-100" : "opacity-0")} />
    </>
  )
}

/** 列より広い中身を横に送る枠。最初の表示は縮めず、はみ出す向きの端をフェードさせる。left は左に留めた列の幅(左のフェードをその右に置く) */
export function HScroll({ className, left, children }: { className?: string; left?: number; children: ReactNode }) {
  const { ref, more, measure } = useScrollMore()
  // 中身が描き直されるたびに測り直す(タイミング図の格子のように、中身の幅が変わっても箱の大きさは枠の幅のままで、ResizeObserver が気づかない中身がある)
  useLayoutEffect(measure)
  return (
    <div className="relative min-w-0">
      <div ref={ref} data-hscroll onScroll={measure} className={cn("overflow-x-auto", className)}>
        {children}
      </div>
      <ScrollFades more={more} left={left} />
    </div>
  )
}

/**
 * 最初の表示で、行の中の変わった所(data-word)が左右とも見える位置まで横に動かしておく。列が狭いと、変わった所が右端の外にあって
 * 見落とされる(実際に、行の後ろの方に引数を足した変更が、レビューで読み飛ばされた)。
 * 左右は連動したまま同じ位置にする。位置は、見て分かる変わった所が一番多くなる所を選ぶ。変更後(右)の数、変更前(左)の数、
 * 右・左の見える幅、左に近い方の順に比べる(両方が入るなら両方が、入らなければ変更後が、なるべく多く見える)。
 * 変わった所が初めから見えているなら動かさない(0 のまま)。端のフェード(FADE。w-8)の下は見えない所として数える
 */
function fitHunk(panes: HTMLElement[]) {
  const FADE = 32
  const measure = (p: HTMLElement) => {
    const base = p.getBoundingClientRect().left - p.scrollLeft
    const words = [...p.querySelectorAll<HTMLElement>("[data-word]")].map((w) => {
      const r = w.getBoundingClientRect()
      return { a: r.left - base, b: r.right - base }
    })
    return { words, gutter: p.querySelector<HTMLElement>(".sticky")?.offsetWidth ?? 0, width: p.clientWidth, max: p.scrollWidth - p.clientWidth }
  }
  const sides = panes.map(measure)
  if (!sides.some((x) => x.words.length) || !sides[0].width) return
  // 位置 s のとき、片側の変わった所ごとの見える幅(留めた行番号の右から右端まで。スクロールした分があれば左のフェード、続きがあれば右のフェードを除く)
  const shown = (x: (typeof sides)[number], s: number) => {
    const at = Math.min(s, Math.max(0, x.max))
    const lo = at + x.gutter + (at > 1 ? FADE : 0)
    const hi = at + x.width - (at < x.max - 1 ? FADE : 0)
    return x.words.map((w) => ({ px: Math.max(0, Math.min(w.b, hi) - Math.max(w.a, lo)), w: w.b - w.a }))
  }
  // 見て分かる変わった所の数(全部か、40px 以上見えていれば数える)と、見える幅の合計。1px 未満の差は同じとみなす(小数の差で、わずかに動かす位置を選ばないように)
  const seen = (x: (typeof sides)[number] | undefined, s: number) => {
    const v = x ? shown(x, s) : []
    return [v.filter((y) => y.px >= Math.min(40, y.w - 0.5)).length, Math.round(v.reduce((n, y) => n + y.px, 0))]
  }
  // 候補は、0 と、変わった所の始めを左に・終わりを右に合わせる位置
  const tries = [0, ...sides.flatMap((x) => x.words.flatMap((w) => [w.a - x.gutter - FADE, w.b - x.width + FADE]))].map((s) => Math.max(0, Math.round(s)))
  const right = sides[sides.length - 1]
  const left = sides.length === 2 ? sides[0] : undefined
  const score = (s: number) => {
    const [rn, rpx] = seen(right, s)
    const [ln, lpx] = seen(left, s)
    return [rn, ln, rpx, lpx, -s]
  }
  const better = (p: number[], q: number[]) => (p.map((v, i) => v - q[i]).find((d) => d !== 0) ?? 0) > 0
  let s = 0
  for (const t of tries) if (better(score(t), score(s))) s = t
  // フェードの幅ほど動かしても見て分かる数が変わらないなら、動かさない(見える幅がわずかに増えるだけで、行の頭が切れる)
  const [a, b] = [score(s), score(0)]
  if (s <= FADE && a[0] === b[0] && a[1] === b[1]) s = 0
  for (const p of panes) {
    p.scrollLeft = s
    // 合わせた位置を覚えさせ、届く scroll で相手を動かし返さない(mirror)。短い側が端で止まっても、長い側を引き戻さない
    p.dataset.synced = String(p.scrollLeft)
    // フェードを付け直す(scroll は非同期で、隠れた画面では届かないこともある)
    p.dispatchEvent(new Event("scroll"))
  }
}

/** 見出し(hunk)1つ分の左右。最初の表示と、人が横に動かすまでの幅の変化・文字の読み込みのたびに、変わった所が見える位置に合わせる */
function DiffHunk({ rows, sides, numW, at, tracks }: { rows: DiffLine[]; sides: ("left" | "right")[]; numW: string; at?: { side: "left" | "right"; n: number }; tracks?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const panes = [...el.querySelectorAll<HTMLElement>("[data-diff-pane]")]
    // 人が触ったら、それ以降は合わせ直さない。scroll では見分けない(行の短い側が、幅の変化で端に押し戻されたときにも scroll が来る)
    let touched = false
    const touch = () => (touched = true)
    const input = ["wheel", "pointerdown", "keydown", "touchstart"] as const
    for (const e of input) el.addEventListener(e, touch, { passive: true })
    const fit = () => touched || fitHunk(panes)
    // 最初の合わせは ResizeObserver の最初の知らせで行う(描いた直後にまとめて来る。描く途中で見出しごとに配置を測らせない)
    let live = true
    document.fonts?.ready.then(() => live && fit())
    // 枠の幅と、行の幅(文字の読み込みで変わる)の変化で合わせ直す
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    for (const p of panes) if (p.firstElementChild) ro.observe(p.firstElementChild)
    return () => {
      live = false
      ro.disconnect()
      for (const e of input) el.removeEventListener(e, touch)
    }
  }, [])
  return (
    <div ref={ref} data-diff-hunk className="grid" style={{ gridTemplateColumns: sides.length === 2 && tracks ? tracks : "minmax(0,1fr)" }}>
      {sides.map((side, i) => (
        <DiffPane key={side} rows={rows} side={side} numW={numW} divided={i > 0} at={at} />
      ))}
    </div>
  )
}

/**
 * 折り返して読む見出し(hunk)1つ分。左右それぞれの中で折り返す。左右の同じ行を1つのグリッドの同じ段に置き、
 * 折り返して背が伸びた行に、反対側の行の高さもそろえる(左右を別の枠にすると、折り返した行の数だけ左右の行がずれる)
 */
function DiffWrapped({ rows, sides, numW, at, tracks }: { rows: DiffLine[]; sides: ("left" | "right")[]; numW: string; at?: { side: "left" | "right"; n: number }; tracks?: string }) {
  const cols = sides.length === 2 && tracks ? tracks.split(" ").flatMap((t) => [numW, t]).join(" ") : `${numW} minmax(0,1fr)`
  return (
    <div data-diff-hunk data-wrapped className="grid py-1.5" style={{ gridTemplateColumns: cols }}>
      {rows.map((r, i) =>
        sides.map((side, k) => {
          const cell = r[side]
          const edge = k > 0 && "border-l border-line"
          if (!cell) return <div key={`${i}:${side}`} className={cn("col-span-2 min-h-5 bg-soft", edge)} />
          const here = at?.side === side && cell.n === at.n
          return (
            <Fragment key={`${i}:${side}`}>
              <span aria-hidden="true" className={cn("pr-2 pl-3 text-right tabular-nums select-none", DIFF_NUM[cell.kind], cell.kind === " " ? "bg-panel" : DIFF_GUTTER[cell.kind], here && "font-bold text-ink shadow-[inset_3px_0_0_var(--color-primary)]", edge)}>
                {cell.n ?? (cell.kind === " " ? "" : cell.kind)}
              </span>
              <span data-line={cell.kind} data-at-line={here ? "" : undefined} className={cn("min-w-0 pr-3", DIFF_BG[cell.kind], here && "bg-primary-soft")}>
                <CodeLine tokens={cell.tokens} word={cell.word} kind={cell.kind} wrap />
              </span>
            </Fragment>
          )
        }),
      )}
    </div>
  )
}

/**
 * 左右の列の幅の配分。それぞれの側のいちばん長い行の文字数に合わせる(短い側を狭く)。半々に割ると、左に空きがあっても
 * 右の長い行の変わった所が切れる。片側が細くなりすぎて行番号とわずかな文字しか見えなくならないよう、どちらも全体の3割は残す
 */
function diffTracks(rows: DiffRow[]): string {
  const len = (sd: "left" | "right") => Math.max(1, ...rows.flatMap((r) => ("gap" in r || !r[sd] ? [] : [lineText(r[sd]!.tokens).length])))
  const [l, rr] = [len("left"), len("right")]
  const floor = (l + rr) * 0.3
  const [a, b] = [Math.max(l, floor), Math.max(rr, floor)]
  return `minmax(0,${a.toFixed(1)}fr) minmax(0,${b.toFixed(1)}fr)`
}

const DIFF_WORD = { "-": "rounded-sm bg-err/30", "+": "rounded-sm bg-new/30", " ": "" }

/**
 * 色付けしたコードの1行。fontStyle は shiki のビット(1: 斜体, 2: 太字)。
 * word があれば、その範囲(行の中で変わった所)を差分の色で強調する。色付けの区切りが範囲の端をまたぐときは、端で分ける
 */
export function CodeLine({ tokens = [], word = [], kind = " ", wrap }: { tokens?: Token[]; word?: [number, number][]; kind?: DiffCell["kind"]; wrap?: boolean }) {
  // 色付けの区切りを、変わった所の端でも分け、区切りごとに入る変わった所の番号(-1 は外)を持たせる
  const pieces: { t: Token; text: string; w: number }[] = []
  const edges = word.flat()
  let at = 0
  for (const t of tokens) {
    const cuts = [...new Set([0, t.content.length, ...edges.map((e) => e - at)])].filter((c) => c >= 0 && c <= t.content.length).sort((x, y) => x - y)
    for (let i = 1; i < cuts.length; i++) {
      const start = at + cuts[i - 1]
      pieces.push({ t, text: t.content.slice(cuts[i - 1], cuts[i]), w: word.findIndex(([s, e]) => start >= s && start < e) })
    }
    at += t.content.length
  }
  const draw = ({ t, text }: (typeof pieces)[number], key: number) => (
    <span key={key} style={{ color: t.color, fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : undefined, fontWeight: t.fontStyle && t.fontStyle & 2 ? 600 : undefined }}>
      {text}
    </span>
  )
  // 変わった所は1つずつまとめて囲む(角の丸みも、位置を測るのも、変わった所ごとに1つ)
  const groups: (typeof pieces)[] = []
  for (const p of pieces) {
    const last = groups.at(-1)
    if (last && last[0].w === p.w) last.push(p)
    else groups.push([p])
  }
  return (
    <span className={wrap ? "whitespace-pre-wrap wrap-anywhere" : "whitespace-pre"}>
      {groups.map((g, i) =>
        g[0].w < 0 ? (
          <Fragment key={i}>{g.map(draw)}</Fragment>
        ) : (
          <span key={i} data-word={kind} className={DIFF_WORD[kind]}>
            {g.map(draw)}
          </span>
        ),
      )}
      {!tokens.some((t) => t.content) && " "}
    </span>
  )
}

/** コードの場所と、あれば差分。差分は変更前(左)と変更後(右)を並べる */
export function CodeBlock({ code }: { code: CodeRef }) {
  if (!code.diff) return <CodePath c={code} className="py-0.5" />
  return <SplitDiff code={code} />
}

/**
 * 左右に並べた差分。エディタの差分の見え方に合わせる:
 * - 左右の幅は、それぞれの側のいちばん長い行に合わせて配る(diffTracks)。行番号の列の幅は左右で揃える(中身の長さで幅が変わらない)
 * - 見出しの「折り返す」で、左右それぞれの中で折り返して読める(既定は折り返さない)
 * - 横のスクロールは見出し(hunk)ごと・片側ずつ持ち、片側を動かすともう片側も同じだけ動く。行番号は動かない。縦はページのスクロールのまま。
 *   見出しごとに分けるのは、変わった所の横の位置が見出しごとに違うため(最初の表示で、見出しごとに変わった所が見える位置まで動かしておく)
 * - 追加だけ(新規ファイルなど)・削除だけの差分は左右に分けず、枠の幅いっぱいの1枚で出す(片側が丸ごと空いたまま幅の半分を取り、
 *   もう片側のコードが狭く切れてしまうため)
 */
function SplitDiff({ code }: { code: CodeRef }) {
  const rows = useMemo(() => splitDiff(code.diff!, code.path), [code.diff, code.path])
  const cells = rows.flatMap((r) => ("gap" in r ? [] : [r.left, r.right]))
  const hasDel = cells.some((c) => c?.kind === "-")
  const hasAdd = cells.some((c) => c?.kind === "+")
  // 1枚のときは、追加だけなら変更後、削除だけなら変更前の行番号で出す
  const sides: ("left" | "right")[] = hasDel && hasAdd ? ["left", "right"] : hasDel ? ["left"] : ["right"]
  const digits = Math.max(1, ...rows.flatMap((r) => ("gap" in r ? [] : [r.left?.n, r.right?.n].map((n) => String(n ?? "").length))))
  // 行番号の桁数 + 左右の余白(pl-3・pr-2)
  const numW = `calc(${digits}ch + 1.25rem)`
  // 見出しの行番号が指す行: 変更後の側を先に探し、なければ変更前(消した行を指すとき)
  const find = (sd: "left" | "right") => (code.line && sides.includes(sd) && rows.some((r) => !("gap" in r) && r[sd]?.n === code.line) ? sd : undefined)
  const atSide = find("right") ?? find("left")
  const at = atSide && code.line ? { side: atSide, n: code.line } : undefined
  const outside = lineInDiff(code) === false
  // 見出し(hunk)ごとの行。行が続かない見出しの所(gap)で分ける
  const hunks = rows.reduce<DiffLine[][]>((hs, r) => ("gap" in r ? [...hs, []] : (hs[hs.length - 1].push(r), hs)), [[]])
  const tracks = useMemo(() => diffTracks(rows), [rows])
  // 既定は折り返さない(コードの形のまま横に送り、変わった所へ寄せる)。押すと左右それぞれの中で折り返す
  const [wrap, setWrap] = useState(false)
  return (
    <figure data-copy={codeKey(code)} className="overflow-hidden rounded-lg border border-line bg-panel">
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-soft px-3 py-1.5">
        <CodePath c={code} />
        {/* 見出しの行番号が差分に出てこない。読み手が表示の中で行を探して迷わないよう、外であることを書く */}
        {outside && (
          <span data-line-outside className="inline-flex items-center gap-1 text-xs font-medium text-mod">
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            {code.line} 行目は下の差分の外
          </span>
        )}
        <button
          type="button"
          data-diff-wrap
          aria-pressed={wrap}
          onClick={() => setWrap((w) => !w)}
          className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-hover hover:text-ink aria-pressed:bg-primary-soft aria-pressed:text-primary"
        >
          <WrapText aria-hidden="true" className="size-3.5" />
          折り返す
        </button>
      </figcaption>
      <pre data-split-diff className="font-mono text-xs leading-5 [font-variant-ligatures:none]">
        {hunks.map((h, i) => (
          <Fragment key={i}>
            {i > 0 && <div aria-hidden="true" className="h-px bg-line" />}
            {wrap ? <DiffWrapped rows={h} sides={sides} numW={numW} at={at} tracks={tracks} /> : <DiffHunk rows={h} sides={sides} numW={numW} at={at} tracks={tracks} />}
          </Fragment>
        ))}
      </pre>
    </figure>
  )
}

/** 実装の場所の並び。差分があるものはコードごと出す */
export function CodeLocations({ code }: { code: CodeRef[] }) {
  if (!code.length) return null
  return (
    <div className="mt-1.5 grid gap-1.5">
      {code.map((c, i) => (
        <CodeBlock key={i} code={c} />
      ))}
    </div>
  )
}

/** 新規・変更はピル。既存は quiet でなければ「既存」と小さく出す。 */
export function Change({ change, quiet, className }: { change?: ChangeKind; quiet?: boolean; className?: string }) {
  if (!change) return quiet ? null : <span className={cn("inline-flex items-center text-xs whitespace-nowrap text-muted-foreground", className)}>既存</span>
  return <Pill change={change} className={className} />
}

const kindIconVariants = cva("grid flex-none place-items-center border border-kind/30 bg-kind/12 text-kind", {
  variants: {
    size: {
      sm: "size-6 rounded-md [&>svg]:size-3.5",
      md: "size-8 rounded-lg [&>svg]:size-4",
      lg: "size-9 rounded-lg [&>svg]:size-4.5",
    },
  },
  defaultVariants: { size: "md" },
})

/**
 * 部品の種類を示す色付きアイコン。icon(部品に書いた画像。CLI が data URL にして埋め込む)があれば、その画像を同じ大きさで出す
 * (クラウドの公式アイコンなどは、それ自体に色と形があるので、種類の色の枠に入れない)
 */
export function KindIcon({ kind, icon, size, className }: { kind: ComponentKind; icon?: string; className?: string } & VariantProps<typeof kindIconVariants>) {
  if (icon?.startsWith("data:"))
    return (
      <span data-kind={kind} data-icon className={cn(kindIconVariants({ size }), "border-transparent bg-transparent", className)}>
        {isInkIcon(icon) ? <InkIcon src={icon} className="size-full" /> : <img src={icon} alt="" className="size-full object-contain" />}
      </span>
    )
  const Icon = KIND_ICON[kind]
  return (
    <span data-kind={kind} className={cn(kindIconVariants({ size }), className)}>
      <Icon strokeWidth={1.9} aria-hidden="true" />
    </span>
  )
}

/**
 * 図の中の要素(target)のそばに出す吹き出し。再生中の場面の説明(scene)と、要素の説明(plain)に同じ形と同じ置き方を使う。
 * 置き場所は、隠してはいけない線や箱(avoid)を避けて placeBubble が選ぶ。座標はどれも、吹き出しを置く場所と同じ図の座標。
 * 図の拡大縮小に関係なく、文字は等倍の大きさで出す(zoom で打ち消す)。場面が変わったときは、新しい場所へなめらかに動く
 */
export function Bubble({ target, avoid = {}, zoom, live, tone = "scene", children }: { target: Rect; avoid?: Obstacles; zoom: number; live?: boolean; tone?: "scene" | "plain"; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  // 前の置き方。場面が変わっても同じ置き方で済むなら変えない
  const [last, setLast] = useState<string>()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize((s) => (s && s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // 場面の説明は手順の番号の分だけ離す
  const gap = (tone === "scene" ? 20 : 10) / zoom
  const p = size ? placeBubble({ w: size.w / zoom, h: size.h / zoom }, target, gap, avoid, last) : null
  if (p && p.key !== last) setLast(p.key)
  return (
    <div
      data-bubble={live ? "" : undefined}
      data-tip={live ? undefined : ""}
      data-side={p?.side}
      role={live ? undefined : "tooltip"}
      aria-live={live ? "polite" : undefined}
      className={cn("nodrag nopan pointer-events-none absolute z-10 origin-top-left transition-transform duration-200 motion-reduce:transition-none", !p && "invisible")}
      style={{ left: 0, top: 0, transform: `translate(${p?.x ?? target.x}px, ${p?.y ?? target.y}px) scale(${1 / zoom})` }}
    >
      <div
        ref={box}
        className={cn(
          "relative w-max max-w-80 rounded-lg border bg-panel px-3 py-2 text-left text-sm leading-relaxed font-normal whitespace-normal text-ink",
          tone === "scene" ? "animate-page-in border-primary-ring motion-reduce:animate-none" : "border-line-2",
        )}
      >
        {children}
        {/* 尾。指している要素の側の辺に付ける */}
        {p && (
          <span
            aria-hidden="true"
            className={cn("absolute size-2.5 rotate-45 bg-panel", tone === "scene" ? "border-primary-ring" : "border-line-2", TAIL[p.side])}
            style={p.side === "top" || p.side === "bottom" ? { left: p.tail * zoom - 5 } : { top: p.tail * zoom - 5 }}
          />
        )}
      </div>
    </div>
  )
}

const TAIL = { top: "-bottom-[5.5px] border-r border-b", bottom: "-top-[5.5px] border-t border-l", left: "-right-[5.5px] border-t border-r", right: "-left-[5.5px] border-b border-l" }

/** クラウドの名前の札(部品の service・ゾーンの provider)。どのクラウドも同じ見た目にし、特定のクラウドの色を使わない */
export function ProviderTag({ provider, className }: { provider: Provider; className?: string }) {
  return (
    <span data-provider={provider} className={cn("inline-flex h-5 items-center rounded-sm border border-line-2 bg-raised px-1.5 text-fine leading-none font-semibold whitespace-nowrap text-muted-foreground", className)}>
      {PROVIDERS[provider]}
    </span>
  )
}

/** 部品の種類のアイコンと名前(文中の小さな表示)。部品がなければ ID のまま */
export function CompName({ model, id }: { model: Model; id: string }) {
  const c = model.components.get(id)
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {c && <KindGlyph kind={c.kind} icon={c.icon} />}
      {c?.name ?? id}
    </span>
  )
}

/** 単色の SVG(currentColor で描くもの)を、形をマスクにして文字の色(ink)で塗る。ダークモードでも地と見分けられる */
function InkIcon({ src, className }: { src: string; className?: string }) {
  return <span data-icon data-ink aria-hidden="true" className={cn("block flex-none bg-current text-ink mask-contain mask-center mask-no-repeat", className)} style={{ maskImage: `url("${src}")` }} />
}

/**
 * 枠のない種類アイコン(行やチップの中で使う)。部品に画像のアイコン(service の公式アイコンなど)があればそれを出す
 * (図の箱は公式アイコンなのにチップだけ種類のアイコンだと、同じ部品に見えない)。
 * 画像も svg に入れて、種類のアイコンと同じ大きさの決まり(置かれた所の svg の大きさ)に従わせる
 */
export function KindGlyph({ kind, icon, className }: { kind: ComponentKind; icon?: string; className?: string }) {
  const Icon = KIND_ICON[kind]
  return (
    <span data-kind={kind} className={cn("inline-flex flex-none text-kind", className)}>
      {icon?.startsWith("data:") && isInkIcon(icon) ? (
        <InkIcon src={icon} className="size-[1em]" />
      ) : icon?.startsWith("data:") ? (
        // lucide のアイコンと同じく、大きさを指定されなければ横の文字の大きさにする(既定の 24px のままだと、文の中のチップが行より高くなり、行がずれる)
        <svg data-icon viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="size-[1em]">
          <image href={icon} width="24" height="24" preserveAspectRatio="xMidYMid meet" />
        </svg>
      ) : (
        <Icon strokeWidth={2} aria-hidden="true" />
      )}
    </span>
  )
}

// 手続き型の API(tRPC など)も、読む(query)は GET、変える(mutation)は POST と同じ色にして、REST と並んでも読み分けられるようにする
// ANY(すべてのメソッド)は読む・変えるのどちらにも寄せない灰色のまま
const METHOD_TONE: Record<string, string> = { GET: "text-primary", POST: "text-new", PUT: "text-new", PATCH: "text-new", DELETE: "text-err", query: "text-primary", mutation: "text-new", subscription: "text-primary", event: "text-mod" }

export function Method({ method }: { method: string }) {
  return (
    // 幅は最小だけ揃え、「subscription」のような長い札は広げる(固定の幅だと切れる)
    <span data-method className={cn("inline-block h-5 min-w-12 flex-none rounded-sm border border-line bg-soft px-1 text-center font-mono text-fine leading-4.5 font-semibold text-muted-foreground", METHOD_TONE[method])}>
      {method}
    </span>
  )
}

export const chipsClass = "flex min-w-0 flex-wrap gap-1.5"

// チップの中の題や識別子は省略せず、長ければチップの中で折り返す(… で切ると何を指すか読めない)
const chipClass = "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-xs"
const chipButtonClass = "h-auto min-h-6 max-w-full justify-start gap-1.5 py-0.5 text-left font-normal whitespace-normal text-foreground shadow-none"

/**
 * 参照のアイコン。部品は種類のアイコン、テーブル・バケット・列は置き場所の部品の種類のアイコン(BigQuery なら倉庫の形)、
 * 置き場所が部品にないときはデータベース・箱のアイコン、ゾーンは囲みのアイコン。ほかの種類(判断・API など)は出さない
 */
function RefIcon({ model, id, className }: { model: Model; id: string; className?: string }) {
  const ref = model.refs.get(id)
  const kind = ref?.kind ?? (columnTable(model, id) ? "table" : undefined)
  if (kind === "component") {
    const c = model.components.get(id)
    return c ? <KindGlyph kind={c.kind} icon={c.icon} className={className} /> : null
  }
  if (kind === "zone")
    return (
      <span className={cn("inline-flex flex-none text-faint", className)}>
        <SquareDashed strokeWidth={2} aria-hidden="true" />
      </span>
    )
  if (kind !== "table" && kind !== "bucket") return null
  const data = model.tables.get(ref ? id : columnTable(model, id)!)
  const store = data && model.components.get(data.store)
  if (store) return <KindGlyph kind={store.kind} icon={store.icon} className={className} />
  const Icon = kind === "bucket" ? Archive : Database
  return (
    <span className={cn("inline-flex flex-none text-faint", className)}>
      <Icon strokeWidth={2} aria-hidden="true" />
    </span>
  )
}

/** チップの中身: 種類のアイコン、ID、タイトル */
function RefContent({ model, id }: { model: Model; id: string }) {
  const ref = model.refs.get(id)!
  const titled = ref.title && KIND[ref.kind].titled
  const ep = ref.kind === "endpoint" ? model.endpoints.get(id) : undefined
  return (
    <>
      <RefIcon model={model} id={id} />
      {ep ? (
        <>
          <span className={cn("flex-none font-mono text-fine font-semibold", METHOD_TONE[ep.method] ?? "text-muted-foreground")}>{ep.method}</span>
          <code className="min-w-0 wrap-anywhere">{ep.path}</code>
        </>
      ) : (
        <span className={cn(titled ? "flex-none font-mono text-fine text-muted-foreground" : "min-w-0")}>{ref.label}</span>
      )}
      {titled && <span className="min-w-0">{ref.title}</span>}
    </>
  )
}

/**
 * 文や表の中に置くチップの見た目。行の高さを越えないよう、枠と余白を文字の大きさ(em)に合わせて細くし、名前(か ID)を1行で出す
 * (高さの決まった箱にすると、チップのある行だけ行間が広がり、括弧との間も空いて「中( I-4 )」のように読める)。
 * 題は文の途中で折り返して文を読めなくするので出さず、ホバーで出す
 */
export const inlineChipClass =
  "inline-flex cursor-pointer items-baseline rounded-sm border border-line bg-soft px-[0.3em] align-baseline font-mono text-fine leading-[1.3] whitespace-nowrap text-muted-foreground hover:border-line-2 hover:text-ink"

/**
 * 文の中のチップの中身。部品・ゾーン・テーブル・列など名前で呼ぶ要素は、アイコンと表示名(部品の ID ではなく名前)で出す。
 * 判断・影響など題を持つ要素(D-1 など)と API(E-1 など)は、文の途中で長い題やパスを出すと文が読めなくなるので ID だけ(中身はホバーで出す)
 */
export const inlineIdOnly = (ref: { kind: keyof typeof KIND } | undefined) => !!ref && (!!KIND[ref.kind].titled || ref.kind === "endpoint")
function InlineRefContent({ model, id }: { model: Model; id: string }) {
  const ref = model.refs.get(id)
  if (inlineIdOnly(ref)) return id
  // 部品・ゾーンの名前はふつうの文字、テーブル・列は識別子なので等幅のまま
  const named = ref?.kind === "component" || ref?.kind === "zone"
  return (
    <>
      <RefIcon model={model} id={id} className="mr-[0.3em] self-center" />
      <span className={cn(named && "font-sans")}>{ref?.label ?? id}</span>
    </>
  )
}

/**
 * IDで別の要素へ移動するチップ。ストーリーやフローはタイトルも出す。
 * 参照先がなければ警告色で出す。inline は文や表の中に置く細い版(inlineChipClass)
 */
/** wrap: 表のセルの中。図のチップは題を出すので、列の幅に合わせてチップの中で折り返す(折らないと隣の列にはみ出して重なる) */
export function RefChip({ id, inline, wrap }: { id: string; inline?: boolean; wrap?: boolean }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = model.refs.get(id)
  const table = columnTable(model, id)
  // 図(view)のチップは、その図へ移るのではなく全画面のモーダルで開く(図は文書に置かず、段階に添付して見せるもののため)。表の行・時系列の行に段階の図を添えるのにも使う
  if (ref?.kind === "view")
    return (
      <button
        type="button"
        data-view-chip={id}
        data-copy={id}
        title={`${ref.title}を開く`}
        className={cn(inline ? inlineChipClass : chipClass, "cursor-pointer gap-1 border-primary-ring bg-primary-soft font-sans font-semibold text-primary hover:border-primary hover:text-primary", !inline && "items-center", wrap && "text-left whitespace-normal")}
        onClick={(e) => openView(id, chipSequence(e.currentTarget))}
      >
        <Layers strokeWidth={2.25} aria-hidden="true" className={cn("flex-none", inline ? "size-[1em] self-center" : "size-3.5")} />
        {ref.title}
      </button>
    )
  if (inline) {
    if (!ref && !table)
      return (
        <span className={cn(inlineChipClass, "cursor-default border-mod text-mod")} title="参照先が見つかりません">
          {id}
        </span>
      )
    if (!ref) return (
      <button type="button" data-copy={table} title={table} className={inlineChipClass} onClick={() => go(table!)}>
        <InlineRefContent model={model} id={id} />
      </button>
    )
    return (
      <RefHover id={id} render={<button type="button" data-copy={id} aria-label={ref.title ? `${inlineIdOnly(ref) ? id : ref.label} ${ref.title}` : undefined} className={inlineChipClass} onClick={() => go(id)} />}>
        <InlineRefContent model={model} id={id} />
      </RefHover>
    )
  }
  if (!ref && table)
    return (
      <Button variant="outline" size="xs" data-copy={table} className={chipButtonClass} onClick={() => go(table)}>
        <RefIcon model={model} id={id} />
        <code className="min-w-0 wrap-anywhere">{id}</code>
      </Button>
    )
  if (!ref)
    return (
      <span className={cn(chipClass, "border-mod text-mod")} title="参照先が見つかりません">
        <span className="min-w-0 wrap-anywhere">{id}</span>
      </span>
    )
  // 押さなくても何かわかるよう、ホバーで概要を出す。押すとその要素へ移動する
  return (
    <RefHover id={id} render={<Button variant="outline" size="xs" data-copy={id} className={cn(chipButtonClass, "group/leave")} onClick={() => go(id)} />}>
      <RefContent model={model} id={id} />
    </RefHover>
  )
}

/**
 * チップにホバーしたときの要素の概要。本文の列の中のチップなら、概要も本文の列の中に収める
 * (画面の端まで使うと、右に留めた目次の上に重なり、目次の項目が読めなくなる)。列の外(大きく見る枠など)では画面の中に収める
 */
function RefHover({ id, render, children }: { id: string; render: ReactElement; children: ReactNode }) {
  const [column, setColumn] = useState<Element>()
  const anchor = useCallback((el: HTMLElement | null) => setColumn(el?.closest("[data-column]") ?? undefined), [])
  return (
    <HoverCard>
      <HoverCardTrigger ref={anchor} render={render}>
        {children}
      </HoverCardTrigger>
      <HoverCardContent collisionBoundary={column}>
        <RefSummary id={id} />
      </HoverCardContent>
    </HoverCard>
  )
}

type MiniField = { name: string; type: string; in?: string; change?: ChangeKind; renamedFrom?: string; before?: { name?: string; type?: string }; fields?: MiniField[] }

/**
 * 入れ子のフィールドを名前と型だけで小さく並べる(ホバーの概要用)。カードと同じく変更の区分を出す:
 * 削除は取り消し線と「削除」、新規は「新規」、改名・型の変更は前の値を取り消し線で「前 → 今」と並べる
 * (区分なしで並べると、削除した項目が今もある項目に読め、変更前と変更後が混ざる)
 */
function MiniFields({ fields }: { fields: MiniField[] }) {
  return (
    <ul className="grid gap-0.5">
      {fields.map((f) => {
        const modified = f.change === "modified"
        const oldName = (f.renamedFrom ?? (modified ? f.before?.name : undefined)) || undefined
        const oldType = modified && f.before?.type !== undefined && f.before.type !== f.type ? f.before.type : undefined
        const struck = `text-muted-foreground ${STRUCK}`
        return (
          <li key={f.name} data-mini-field={f.name} data-change={f.change}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <code className={cn("font-medium", f.change === "removed" && struck)}>
                <Was was={oldName && oldName !== f.name ? oldName : undefined}>{f.name}</Was>
              </code>
              <code className={cn("min-w-0 wrap-anywhere text-faint", f.change === "removed" && struck)}>
                <Was was={oldType}>{f.type}</Was>
              </code>
              {f.in && f.in !== "body" && <span className="text-fine text-faint">{f.in}</span>}
              {f.change && <Pill change={f.change} className="h-4.5" />}
            </div>
            {f.fields && f.fields.length > 0 && (
              <div className="mt-0.5 mb-1 ml-1 border-l border-line pl-2.5">
                <MiniFields fields={f.fields} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
/** ホバーの概要の中の、受け取る・返す項目の欄 */
function MiniSection({ icon: Icon, label, children }: { icon: LucideIcon; label: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-2.5 border-t border-line pt-2">
      <div className="mb-1 flex items-center gap-1 text-fine text-muted-foreground">
        <Icon aria-hidden="true" className="size-3" />
        {label}
      </div>
      {children}
    </div>
  )
}

/**
 * 実装レビューの照合の結果と根拠。ホバーの概要の下に出す(受け入れ条件そのものには印を付けず、確かめた結果はここで読む)
 */
function ReviewNote({ id }: { id: string }) {
  const { model } = useSpecData()
  const r = model.review.get(id)
  if (!r) return null
  return (
    <div data-review-note={r.status} className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-line pt-2 text-xs">
      <ReviewMark status={r.status} label className="self-center" />
      {r.note && (
        <span className="min-w-0 text-muted-foreground">
          <Prose text={r.note} />
        </span>
      )}
    </div>
  )
}

/** 要素の概要と、あれば実装レビューの照合。ホバーカードの中身 */
function RefSummary({ id }: { id: string }) {
  return (
    <>
      <RefSummaryBody id={id} />
      <ReviewNote id={id} />
    </>
  )
}

function RefSummaryBody({ id }: { id: string }) {
  const { model } = useSpecData()
  const ref = model.refs.get(id)
  if (!ref) return null
  const idLine = <div className="mb-1 font-mono text-fine text-faint">{id}</div>
  const title = (t: ReactNode) => <div className="text-sm font-semibold">{t}</div>
  const body = (t?: string) => t && <p className="mt-1.5 text-xs text-muted-foreground">{t}</p>
  switch (ref.kind) {
    case "component": {
      const c = model.components.get(id)!
      return (
        <>
          <div className="flex items-center gap-2.5">
            <KindIcon kind={c.kind} icon={c.icon} size="sm" />
            <div className="min-w-0">
              {title(c.name)}
              {c.tech && <code className="block text-sm text-faint">{c.tech}</code>}
            </div>
            <Change change={c.change} quiet className="ml-auto" />
          </div>
          {body(c.desc)}
        </>
      )
    }
    case "story": {
      const st = model.stories.get(id)!
      return (
        <>
          {idLine}
          {title(st.want)}
          {body([st.who && `${st.who}として。`, st.why].filter(Boolean).join(""))}
          {st.acceptance.length > 0 && <Checks items={st.acceptance} className="mt-2 *:text-xs" />}
        </>
      )
    }
    case "flow": {
      const f = model.flows.get(id)!
      return (
        <>
          {idLine}
          {title(f.title)}
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            {f.participants.map((p) => (
              <CompName key={p} model={model} id={p} />
            ))}
          </div>
        </>
      )
    }
    case "endpoint": {
      const e = model.endpoints.get(id)!
      return (
        <>
          {idLine}
          <div className="flex flex-wrap items-center gap-2">
            {(e.before?.method || e.before?.path) && (
              <>
                <del className={`font-mono text-xs text-muted-foreground ${STRUCK}`}>
                  {e.before.method ?? e.method} {e.before.path ?? e.path}
                </del>
                <span aria-hidden="true" className="text-faint">
                  →
                </span>
              </>
            )}
            <Method method={e.method} />
            <code className="min-w-0 text-sm font-medium wrap-anywhere">{e.path}</code>
            <Change change={e.change} quiet />
          </div>
          {body(e.summary)}
          {e.request.length > 0 && (
            <MiniSection icon={ArrowDownToLine} label="受け取る">
              <MiniFields fields={e.request} />
            </MiniSection>
          )}
          {e.method === "event" && (
            <p data-mini-event className="mt-1.5 text-sm text-muted-foreground">
              発行 {model.components.get(e.component)?.name ?? e.component} → 受ける {e.consumers.map((c) => model.components.get(c)?.name ?? c).join("・") || "未記入"}
            </p>
          )}
          {e.fields.length > 0 && (
            <MiniSection icon={ArrowUpFromLine} label="ペイロード">
              <MiniFields fields={e.fields} />
            </MiniSection>
          )}
          {e.response && e.response.fields.length > 0 && (
            <MiniSection
              icon={ArrowUpFromLine}
              label={
                <>
                  返す <code>{e.response.status}</code>
                </>
              }
            >
              <MiniFields fields={e.response.fields} />
            </MiniSection>
          )}
        </>
      )
    }
    case "table":
    case "bucket": {
      const t = model.tables.get(id)!
      return (
        <>
          <div className="flex items-center gap-2">
            {title(t.name)}
            <Change change={t.change} quiet />
          </div>
          {"file" in t && t.file && <code className="block text-sm text-faint">{t.file}</code>}
          {"columns" in t && t.columns.length > 0 && (
            <div className="mt-2.5 border-t border-line pt-2">
              <MiniFields fields={t.columns.map(({ fields: _, ...c }) => c)} />
            </div>
          )}
        </>
      )
    }
    case "decision": {
      const d = model.decisions.get(id)!
      return (
        <>
          {idLine}
          {title(d.title)}
          {body(d.why)}
        </>
      )
    }
    case "question":
      return (
        <>
          {idLine}
          {title(model.questions.get(id)!.text)}
        </>
      )
    case "impact": {
      const x = model.impacts.get(id)!
      return (
        <>
          {idLine}
          {title(x.when)}
          {body(x.then)}
        </>
      )
    }
    default:
      return title(ref.label)
  }
}

/** RefChip と同じ見た目の、押せない版(ボタンの行の中で使う) */
export function RefTag({ id }: { id: string }) {
  const { model } = useSpecData()
  const ref = model.refs.get(id)
  if (!ref && columnTable(model, id))
    return (
      <span className={cn(chipClass, "text-foreground")}>
        <RefIcon model={model} id={id} />
        <code className="min-w-0 wrap-anywhere">{id}</code>
      </span>
    )
  if (!ref) return <span className={cn(chipClass, "border-mod text-mod")}>{id}</span>
  return (
    <span className={cn(chipClass, "text-foreground")} title={ref.title ?? ref.label}>
      <RefContent model={model} id={id} />
    </span>
  )
}

/** アイコンだけのボタン。名前はツールチップで出す。 */
export function IconButton({ label, onClick, children, side = "bottom" }: { label: string; onClick?: () => void; children: ReactNode; side?: "top" | "bottom" }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}

