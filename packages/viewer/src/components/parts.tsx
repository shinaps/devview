import { WidthProbe } from "./WidthProbe"
import {
  diffSides,
  lineInDiff,
  PROVIDERS,
  specCodes,
  STATUS_LABEL,
  type ChangeKind,
  type CodeRef,
  type ComponentKind,
  type ComponentStatus,
  type Provider,
  type ReviewStatusKind,
} from "@shinaps/devview-schema"
import { cva, type VariantProps } from "class-variance-authority"
import {
  Activity,
  AppWindow,
  Archive,
  ChevronLeft,
  ChevronRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Box,
  ChartColumnBig,
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Cpu,
  Database,
  DatabaseZap,
  FileJson,
  Globe,
  IdCard,
  KeyRound,
  Layers,
  ListOrdered,
  LockKeyhole,
  Monitor,
  OctagonX,
  RadioTower,
  Sparkles,
  Split,
  SquareDashed,
  SquareTerminal,
  TriangleAlert,
  type LucideIcon,
  Waves,
  Workflow,
  WrapText,
} from "lucide-react"
import {
  Fragment,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react"
import { createPortal, flushSync } from "react-dom"
import { isInkIcon } from "../lib/cloudIcons"
import { storage } from "../lib/storage"
import type { Rect } from "../lib/geom"
import { placeBubble, type Obstacles, type Placement } from "../lib/place"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card as UICard, CardFooter, CardHeader, CardTitle as UICardTitle } from "@/components/ui/card"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { Table, TableBody } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn, reveal, scrollBehavior } from "@/lib/utils"
import { FONT, rem, textWidth, wideCap } from "../lib/measure"
import { InSlide, StagedCtx } from "../lib/overlay"
import { parseHunk, useHighlight, type Token } from "../lib/highlight"
import { CHANGE_LABEL, codeKey, codeText, columnTable, KIND, REVIEW_LABEL, type Model } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { JUMP_EVENT } from "../lib/doc"
import { arrive, mark } from "../lib/land"
import { FigureBar, FIGURE_BAR, ToolToggle } from "./PartTools"
import { Prose } from "./Markdown"
import { chipSequence, LINK_MARK, openView, ViewPeek } from "./ViewModal"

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

/** 部品の枠(図・表・一覧・指標のカードなど)。角の丸み・細い枠線・枠の地を、どの部品でも同じにする */
export const panelClass = "rounded-xl border border-line bg-panel"

const figurePanel = cva(panelClass, {
  variants: {
    variant: { chart: "px-4 pt-3 pb-2", lanes: "px-4 py-3" },
    scroll: { true: "overflow-x-auto" },
  },
  defaultVariants: { variant: "lanes" },
})

export function FigurePanel({ variant, scroll, controls, className, children, ...props }: ComponentProps<"figure"> & VariantProps<typeof figurePanel> & { controls?: ReactNode }) {
  return (
    <figure {...props} className={cn(figurePanel({ variant, scroll }), className)}>
      <FigureBar className={FIGURE_BAR}>{controls}</FigureBar>
      {children}
    </figure>
  )
}

/** 枠付きのリスト。子(行)の間に罫線を引く。 */
export function List({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(listClass, className)} {...props} />
}
const listClass = cn("divide-y divide-line overflow-hidden", panelClass)

/** 画像の大きく見る画面の題(読み上げ用)。画像の説明がなければ「画像」 */
export const imageTitle = (alt: string) => alt.trim() || "画像"

/**
 * 画像の枠。枠は濃いほうの罫(暗い画面のスクリーンショットをダークの地に置いても境目が見える)。
 * onOpen があれば押すと大きく見る画面を開くボタン(画像そのものが入口)。大きく見る画面の中のように開く先がなければ、押せない枠
 */
export function ImageFrame({ alt, onOpen, className, style, children }: { alt: string; onOpen?: () => void; className?: string; style?: CSSProperties; children: ReactNode }) {
  const frame = cn("overflow-hidden rounded-lg border border-line-2", className)
  if (!onOpen)
    return (
      <div className={frame} style={style}>
        {children}
      </div>
    )
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${imageTitle(alt)}を大きく見る`}
      className={cn(frame, "cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
      style={style}
    >
      {children}
    </button>
  )
}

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

export function RowId({ tone, className, children, ...props }: { tone?: Tone; className?: string; children: ReactNode; "data-item-id"?: boolean }) {
  return (
    <span {...props} className={cn("inline-flex h-5.5 items-center font-mono text-xs text-muted-foreground", tone && TONE_TEXT[tone], className)}>
      {children}
    </span>
  )
}

// 文章で読む項目は見出しと本文を左にそろえ、参照用の ID は題より後ろに置く。
export function DocumentItem({ id, title, aside, tone, children }: { id: string; title: ReactNode; aside?: ReactNode; tone?: Tone; children: ReactNode }) {
  return (
    <section data-ref={id} className="mb-8 min-w-0 space-y-3 leading-relaxed wrap-anywhere print:break-inside-avoid">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div data-item-title className="min-w-0 text-base font-semibold">
          {title}
        </div>
        <RowId tone={tone} data-item-id className={cn("shrink-0", !tone && "text-faint")}>
          {id}
        </RowId>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** 印刷ではカードの途中でページを切らない(見出しと中身が別のページに分かれると、どのカードの続きか分からない。1ページより長いカードはブラウザが切る) */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <UICard className={cn("mb-5 print:break-inside-avoid", className)} {...props} />
}

export function CardHead({ children, className }: { children: ReactNode; className?: string }) {
  return <CardHeader className={className}>{children}</CardHeader>
}

/** removed なら取り消し線を引く(削除する要素だと見出しだけで分かるように) */
export function CardTitle({ removed, children }: { removed?: boolean; children: ReactNode }) {
  return <UICardTitle className={cn("min-w-0", removed && `text-muted-foreground ${STRUCK}`)}>{children}</UICardTitle>
}

export function CardFoot({ children }: { children: ReactNode }) {
  return <CardFooter>{children}</CardFooter>
}

/**
 * 並べた表どうしで列の位置をそろえる列の幅。widths は測った列の幅(px、セルの余白込み)で、最後に説明の列(残りの幅)を足す。
 * 名前・型などの識別子の列は測った幅のまま縮めない(縮めると識別子が「payment_ / method」と途中で折れ、型が「string / → integer」と矢印の前で折れる)。
 * 説明の列は desc 以上の残りの幅をすべて取る。fit は表を3列以上で並べられる最小の幅で、これより狭い表は説明を名前の下の行に回す(FieldTable)。
 * 測った幅は中身から決まるので、同じ中身から測ったカードどうし(1つの埋め込みに並べたテーブル・1枚の API の表)は、列の始まりがそろう
 */
export function sharedTracks(widths: number[], desc = rem(14)) {
  // 列の区切りの縦線(1px)の分を足す(線はセルの内側に引くので、測った中身の幅から線の分だけ削られ、名前や型が次の行に落ちる)
  const fixed = widths.map((w) => Math.ceil(w) + 1)
  return { tracks: [...fixed.map((w) => `${w}px`), `minmax(${desc}px,1fr)`].join(" "), fit: fixed.reduce((a, w) => a + w, 0) + desc }
}
export type Tracks = ReturnType<typeof sharedTracks>

/** 狭い表の積み方: 1行目に名前と型(と札)、2行目に説明。狭い画面(max-md)と、説明の列が残らない幅の表(data-stacked)で同じ形にする */
const STACKED = cn(
  "block [&_tbody]:block",
  "[&_tr]:flex [&_tr]:flex-wrap [&_tr]:items-baseline [&_tr]:gap-x-3 [&_tr]:gap-y-1 [&_tr]:border-b [&_tr]:border-line [&_tr]:px-4.5 [&_tr]:py-1.5 [&_tbody:last-child>tr:last-child]:border-b-0",
  "[&_td]:border-0 [&_td]:p-0 [&_td:empty]:hidden [&_td:last-child]:basis-full",
  "[&_tr[data-change]_td]:bg-transparent [&_tr[data-change=new]]:bg-new/8 [&_tr[data-change=modified]]:bg-mod/8 [&_tr[data-change=removed]]:bg-err/8",
)
const STACKED_MD = cn(
  "max-md:block max-md:[&_tbody]:block",
  "max-md:[&_tr]:flex max-md:[&_tr]:flex-wrap max-md:[&_tr]:items-baseline max-md:[&_tr]:gap-x-3 max-md:[&_tr]:gap-y-1 max-md:[&_tr]:border-b max-md:[&_tr]:border-line max-md:[&_tr]:px-4.5 max-md:[&_tr]:py-1.5 max-md:[&_tbody:last-child>tr:last-child]:border-b-0",
  "max-md:[&_td]:border-0 max-md:[&_td]:p-0 max-md:[&_td:empty]:hidden max-md:[&_td:last-child]:basis-full",
  "max-md:[&_tr[data-change]_td]:bg-transparent max-md:[&_tr[data-change=new]]:bg-new/8 max-md:[&_tr[data-change=modified]]:bg-mod/8 max-md:[&_tr[data-change=removed]]:bg-err/8",
)

/**
 * フィールド表。罫線と、変更のある行の地の色を持つ。
 * 列の幅を中身に合わせるため、広い画面では表をグリッドで並べる(table の自動レイアウトは、説明が長いと短い列まで折り返す)。
 * 狭い画面と、名前と型を折らずに並べると説明の列が残らない幅(tracks.fit)では、1行目に名前と型、2行目に説明の形に積む。
 * 列の幅(tracks)は呼び出し側が中身から測って渡す。別々のカードの表どうしで列の位置をそろえるため
 * (カードは別の要素なので、1つのグリッドには乗せられない)。
 * 列を並べる幅では、行の横線に加えて列の間に縦線を引く(余白だけで列を分けると、説明の長い行で型と説明の境目を目で追えない)。
 * 外枠はカードの枠が兼ねる(表をカードの端まで広げ、枠の中に枠を重ねない)。
 */
export function FieldTable({ tracks, children }: { tracks: Tracks; children: ReactNode }) {
  const [stacked, setStacked] = useState(false)
  const { fit } = tracks
  const update = useCallback((width: number) => setStacked(width > 0 && width < fit), [fit])
  return (
    <div data-field-table data-stacked={stacked || undefined}>
      <WidthProbe onWidth={update} />
      <Table
        style={{ "--cols": tracks.tracks } as CSSProperties}
        className={cn(
          !stacked && "md:[&_td]:py-1 md:block md:[&_tbody]:grid md:[&_tbody]:grid-cols-(--cols) md:[&_tr]:contents md:[&_td+td]:border-l",
          // 区切りの最後の行の下の線は残し(次の帯との境)、表の最後の行だけ引かない(カードの枠と重なる)
          "[&_tbody:last-child>tr:last-child>td]:border-b-0",
          // 変わった行は、名前の横のピルと行の地の色で示す(行の左に色の縦線を引くと、生成 AI の UI に典型的な片側の縁取りになる)。
          // 広い画面では tr が contents で箱を持たないので、地の色は td に塗る
          "[&_tr[data-change=new]_td]:bg-new/8 [&_tr[data-change=modified]_td]:bg-mod/8 [&_tr[data-change=removed]_td]:bg-err/8",
          // 色の地の上では faint の文字(任意・NULL・→・└)が 4.5:1 を割るので、1段濃くする
          "[&_tr[data-change]_.text-faint]:text-muted-foreground",
          // 削除する行は名前と型に取り消し線を引く(説明は理由を読めるよう線を引かない)
          // 名前は inline-flex の中にあり、取り消し線が子に伝わらないので code にも直接引く
          "[&_tr[data-change=removed]_td:not(:last-child)]:line-through [&_tr[data-change=removed]_td:not(:last-child)]:decoration-err/70 [&_tr[data-change=removed]_td:first-child_code]:line-through [&_tr[data-change=removed]_td:first-child_code]:decoration-err/70",
          stacked ? STACKED : STACKED_MD,
        )}
      >
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  )
}

/** 識別子を「.」や「/」の後ろでだけ折り返せるようにする(単語の途中で切らない) */
export function breakable(text: string) {
  const parts = text.split(/(?<=[./_·])/)
  return parts.flatMap((p, i) => (i < parts.length - 1 ? [p, <wbr key={i} />] : [p]))
}

function FieldName({ children }: { children: string }) {
  return <code className="font-medium">{breakable(children)}</code>
}

export function FieldType({ children }: { children: string }) {
  return <code className="text-muted-foreground">{breakable(children)}</code>
}

export const nullText = (v: boolean | undefined) => (v ? "NULL" : "NOT NULL")

export function fieldNameWidth(name: string, previous: string | undefined, depth: number) {
  const head = depth ? depth * INDENT + textWidth("└", FONT.sm, 400) + rem(0.375) : 0
  const lead = previous && previous !== name ? textWidth(previous, FONT.sm, 400, true) + rem(0.5) + textWidth("→", FONT.sm, 400) : 0
  return head + lead + textWidth(name, FONT.sm, 500, true)
}

type Nested = { name: string; fields?: Nested[] }

/** 入れ子の1段ぶんの字下げ。名前の前の開閉ボタンの幅と同じにして、子の名前が親の名前の頭に揃うようにする */
const INDENT = 18

/**
 * 入れ子のフィールドを、字下げした行の並びに開く。畳まない(中身は全部、最初から読めるように)。
 * row には各行の要素を返させ、最初のセルに name(字下げと名前)を置かせる。
 */
export function FieldTree<T extends Nested>({
  items,
  row,
  previousName,
}: {
  items: T[]
  row: (f: T, name: ReactNode, path: string) => ReactNode
  previousName: (f: T) => string | undefined
}) {
  const out: ReactNode[] = []
  const walk = (fs: T[], depth: number, prefix: string) =>
    fs.forEach((f) => {
      const path = prefix + f.name
      const old = previousName(f)
      const name = (
        // 字下げは余白で付ける(空の要素を置くと、行の文字のベースラインがずれる)。子の行は親の名前の下から始まる印を付ける
        <span className="inline-flex min-w-0 items-center" style={{ paddingLeft: depth * INDENT }}>
          {depth > 0 && (
            <span aria-hidden="true" className="mr-1.5 text-faint">
              └
            </span>
          )}
          {old && old !== f.name && (
            <span data-renamed-from className="mr-1 inline-flex max-w-full items-center gap-1 font-mono">
              <del className="min-w-0 text-muted-foreground decoration-muted-foreground">{breakable(old)}</del>
              <span aria-hidden="true" className="text-faint">
                →
              </span>
            </span>
          )}
          <FieldName>{f.name}</FieldName>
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
  // 1項目だけのときは点を付けない(並べる相手のない点は、箇条書きの印として働かない)
  const bullet = items.length > 1
  return (
    <ul className={cn("grid gap-1", className)}>
      {items.map((a) => (
        <li key={a} data-bullet={bullet || undefined} className="flex gap-2 text-sm text-muted-foreground">
          {bullet && <span aria-hidden="true" className="mt-[0.6em] size-1 flex-none rounded-full bg-faint" />}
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
      {/* 前の値の取り消し線は灰(赤い線は削除の印。型・NULL・必須などの「前 → 今」はどれも同じ灰でそろえる) */}
      <del className="text-muted-foreground line-through decoration-muted-foreground [&_*]:line-through [&_*]:decoration-muted-foreground">{was}</del>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden="true" className="text-faint">
          →
        </span>
        {children}
      </span>
    </span>
  )
}

const PILL_VARIANT = { new: "new", modified: "modified", removed: "destructive" } as const

export function Pill({ change, className }: { change: ChangeKind; className?: string }) {
  return (
    <Badge variant={PILL_VARIANT[change]} className={className}>
      {CHANGE_LABEL[change]}
    </Badge>
  )
}

/**
 * 時刻・時間の条件(「5分たったら」「毎日 03:00」)。墨の太字にして、何かを待つ・時刻で起動する手順だと、手順の文と見分けられるようにする。
 * 時計のアイコンは付けない(線のラベルの1行の中で、アイコンだけ字と高さ・縦の位置が揃わず、字の大きさが違って見えた。条件は太字の言葉で読める)。
 * 札(枠)も付けない(線のラベルの中に枠を入れない)。大きさと行の高さは囲む行のものを使い、同じベースラインに並べる。
 * 読み上げでは、何の言葉かを添える。幅は timerTagWidth で測る(図のラベルの大きさを、描く印と同じ幅で決めるため)
 */
export function TimerTag({ text, className }: { text: string; className?: string }) {
  return (
    <span data-timer-tag className={cn("font-semibold whitespace-nowrap text-ink no-underline", className)}>
      <span className="sr-only">時刻・時間の条件 </span>
      {text}
    </span>
  )
}
/** 時刻の印の幅: 太字の字 */
export const timerTagWidth = (text: string, fontPx: number) => textWidth(text, fontPx, 600)

/** 状態遷移図の枠の、結んだ列の印(data 属性)。列の札から図へ移るときに、この印で図を探す */
export const STATES_COLUMN_ATTR = "data-states-column"
/** 状態遷移図へ移る札の文字 */
const STATES_MARK_TEXT = "状態遷移図"
/** 状態遷移図へ移る印の幅: 印(size-3)・間(gap-1)・文字(text-fine の 600) */
export const statesMarkWidth = () => rem(0.75) + rem(0.25) + textWidth(STATES_MARK_TEXT, FONT.fine, 600)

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
      className={cn(LINK_MARK, "font-sans text-fine leading-[1.3]", className)}
      onClick={(e) => {
        e.stopPropagation()
        const el = document.querySelector(`main [${STATES_COLUMN_ATTR}="${CSS.escape(column)}"]`)
        if (!el) return
        reveal(el)
        el.animate([{ boxShadow: "0 0 0 3px var(--color-primary)" }, { boxShadow: "0 0 0 3px transparent" }], { duration: 1600, easing: "ease-out" })
      }}
    >
      <Workflow strokeWidth={2.25} aria-hidden="true" className="size-3 flex-none" />
      {STATES_MARK_TEXT}
    </button>
  )
}

/** タイムラインの行の段階(検知・判断・対処・復旧など、書き手が付ける任意の札)。時刻とは別の印にし、出来事の文の頭に置く */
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
    <Badge className="h-auto min-h-5 px-1 text-center text-balance whitespace-normal [word-break:normal]" data-task-status={status} variant={TASK_STATUS[status]}>
      {status}
    </Badge>
  )
}

const STATUS_ICON = { down: OctagonX, degraded: TriangleAlert } as const

/** 障害の振り返りでのコンポーネントの状態(障害・劣化)の札。新規・変更・削除のピルとは別の印にする */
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

/** 影響の印の見出しの語。チップの中で ID の前に置く(稲妻などのアイコンでは影響の印と読めない) */
export const IMPACT_WORD = "影響"

/**
 * その要素(列は「テーブル名.列名」)に関わる影響の印。細部を読まなくても目に入るよう、要素の見出しや行に置く。
 * 縁と地はほかの参照のチップと同じ灰にする(赤・橙の縁は影響の大きさに見えるが、凡例がなく読み取れない。大きさは影響のカードで読む)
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
          data-impact-chip={x.id}
          title={`${x.when} → ${x.then}`}
          onClick={() => go(x.id)}
          className="inline-flex h-5.5 cursor-pointer items-center gap-1 text-xs whitespace-nowrap text-muted-foreground underline-offset-4 hover:text-ink hover:underline"
        >
          {IMPACT_WORD}
          <span className="font-mono text-ink">{x.id}</span>
        </button>
      ))}
    </span>
  )
}

/* ---------- 実装レビュー ---------- */

const REVIEW_META: Record<ReviewStatusKind, { label: string; icon: LucideIcon; className: string }> = {
  ok: { label: REVIEW_LABEL.ok, icon: CircleCheck, className: "text-new" },
  diff: { label: REVIEW_LABEL.diff, icon: CircleAlert, className: "text-err" },
  // 未実装は「欠けている」と形で読める印にする(点線の丸は読み込み中にも、ガントチャートの未着手にも見える)
  missing: { label: REVIEW_LABEL.missing, icon: CircleMinus, className: "text-mod" },
}

/** 実装レビューの状態。アイコンと色で示し、label なしでは文字を出さない(行の中など狭い所用) */
export function ReviewMark({ status, label, className }: { status: ReviewStatusKind; label?: boolean; className?: string }) {
  const m = REVIEW_META[status]
  const Icon = m.icon
  return (
    <span
      data-review={status}
      className={cn("inline-flex flex-none items-center gap-1 text-xs font-medium whitespace-nowrap", m.className, className)}
      title={label ? undefined : m.label}
    >
      <Icon strokeWidth={2} aria-hidden={label ? "true" : undefined} aria-label={label ? undefined : m.label} />
      {label && m.label}
    </span>
  )
}

/**
 * 要素IDから実装レビューの状態を引いて出す。レビューがなければ何も出さない。
 * onlyIssues は「設計どおり」を出さない(API・テーブルのカードの見出し。合っているのが普通で、全カードに出ると違うカードが埋もれる。
 * 合っている件数は文書の頭の照合の要約と実装レビューの一覧に出る)
 */
export function ReviewOf({ id, label, onlyIssues, className }: { id: string; label?: boolean; onlyIssues?: boolean; className?: string }) {
  const { model } = useSpecData()
  const r = model.review.get(id)
  return r && !(onlyIssues && r.status === "ok") ? <ReviewMark status={r.status} label={label} className={className} /> : null
}

/** コードの場所。右クリックでパスをコピーできる */
function CodePath({ c, className }: { c: CodeRef; className?: string }) {
  return (
    // パスの前にファイルのアイコンを置かない(等幅のパスだけで、コードの場所だと分かる)
    <span data-copy={codeKey(c)} className={cn("block min-w-0 font-mono text-sm wrap-anywhere text-muted-foreground", className)}>
      {codeText(c)}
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
  for (let i = 0, j = 0; i < x.length && j < y.length;)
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
function splitDiff(diff: string, oldTok: Token[][], newTok: Token[][]): DiffRow[] {
  const raw = diff.replace(/\n$/, "").split("\n")
  const kind = (l: string) => (l.startsWith("@@") ? "@" : l[0] === "+" || l[0] === "-" ? l[0] : " ")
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
/** 新規・変更・削除した箱(構成図のコンポーネント・ER図のテーブル)の縁。図が違っても同じ区分は同じ縁にする(見比べたとき、色の違いが別の意味に読めるため) */
export const CHANGE_BORDER: Record<ChangeKind, string> = {
  new: "border-[color-mix(in_srgb,var(--color-new)_45%,var(--color-line-2))]",
  modified: "border-[color-mix(in_srgb,var(--color-mod)_50%,var(--color-line-2))]",
  removed: "border-dashed border-[color-mix(in_srgb,var(--color-err)_50%,var(--color-line-2))]",
}

export const HAS_TIP = "underline decoration-dotted decoration-faint decoration-2 underline-offset-[5px] cursor-help"

/** 差分の行の地。`~` は両側にある変更の行(ER図の列・クラス図の属性)で、削除・追加と見分けられるよう橙にする */
export const DIFF_BG = { "-": "bg-err/10", "+": "bg-new/10", "~": "bg-mod/10", " ": "" }
/** 留めた行番号の地。下のコードが透けないよう、地の色に差分の色を重ねた不透明な色にする */
const DIFF_GUTTER = {
  "-": "bg-[color-mix(in_srgb,var(--color-err)_10%,var(--color-panel))]",
  "+": "bg-[color-mix(in_srgb,var(--color-new)_10%,var(--color-panel))]",
  " ": "bg-panel",
}
export const DIFF_NUM = { "-": "text-err", "+": "text-new", "~": "text-mod", " ": "text-faint" }
/**
 * 見出しの行番号が指す行の、行番号と行の見た目。行番号を太くし、地で示す(主の色はリンクと押せる物だけに使う。左に色の縦線を引くと、生成 AI の UI に典型的な片側の縁取りになる)。
 * 足した行・消した行は、行の地と行番号の色を区分のまま残し、行番号の地だけを区分の色の濃い版にする(灰の地で上書きすると、指している行が足した行か消した行か読めなくなる)。
 * 元からある行は区分の色がないので灰の地
 */
const DIFF_HERE_GUTTER = {
  "-": "bg-[color-mix(in_srgb,var(--color-err)_24%,var(--color-panel))]",
  "+": "bg-[color-mix(in_srgb,var(--color-new)_24%,var(--color-panel))]",
  " ": "bg-hover text-ink",
}
/** 行番号の色と地。指す行かどうかで地を選び分ける(同じ要素に2つの地を並べて上書きさせない) */
const gutterClass = (kind: DiffCell["kind"], here: boolean) => cn(DIFF_NUM[kind], here ? cn("font-bold", DIFF_HERE_GUTTER[kind]) : kind === " " ? "bg-panel" : DIFF_GUTTER[kind])
const hereLine = (kind: DiffCell["kind"]) => kind === " " && "bg-hover"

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
 * 行は折り返さないので高さが揃い、左右の同じ行が同じ高さに並ぶ。空の側は地の色を変えて、行がないことを示す。
 * 枠の外に続きがあることは、端で切れた行の字そのもので分かる(構成図の、端で切れている箱が続きの印になるのと同じ)。
 * 端をフェードさせない(ぼかしが影に見え、グラデーションの地にもなるため)
 */
function DiffPane({ rows, side, numW, divided, at }: { rows: DiffLine[]; side: "left" | "right"; numW: string; divided?: boolean; at?: { side: "left" | "right"; n: number } }) {
  return (
    <div className={cn("min-w-0", divided && "border-l border-line")}>
      {/* 長い行は折り返さず、片側ずつ横にスクロールする(折り返すとコードの形が崩れて読みにくい)。もう片側も同じだけ動かす */}
      <div data-diff-pane={side} onScroll={(e) => mirror(e.currentTarget)} className="overflow-x-auto py-1.5">
        <div className="grid w-max min-w-full" style={{ gridTemplateColumns: `${numW} minmax(max-content, 1fr)` }}>
          {rows.map((r, i) => {
            const cell = r[side]
            if (!cell) return <div key={i} className="col-span-2 h-lh bg-soft" />
            // 見出しの行番号の行。差分のどこを指しているかを、行番号を数えずに読めるようにする(hereGutter)
            const here = at?.side === side && cell.n === at.n
            return (
              <Fragment key={i}>
                <span aria-hidden="true" className={cn("sticky left-0 z-[1] pr-2 pl-3 text-right tabular-nums select-none", gutterClass(cell.kind, here))}>
                  {cell.n ?? (cell.kind === " " ? "" : cell.kind)}
                </span>
                <span
                  data-line={cell.kind}
                  data-n={cell.n}
                  data-at-line={here ? "" : undefined}
                  className={cn("pr-3 whitespace-pre", DIFF_BG[cell.kind], here && hereLine(cell.kind))}
                >
                  <CodeLine tokens={cell.tokens} word={cell.word} kind={cell.kind} />
                </span>
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** 横に送る枠の、続きのある向き。HScroll が、はみ出しているときだけ送るボタンを出し、端に着いた向きのボタンを押せなくするのに使う */
function useScrollMore<T extends HTMLElement = HTMLDivElement>() {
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

/**
 * 列より広い図(ガントチャート・ジャーニー・案の比較)を横に送る枠。最初の表示は縮めない。
 * 端はフェードさせない(図の棒や目盛りがぼかしの下で読めなくなり、棒がグラデーションに見えるため)。macOS ではスクロールバーも隠れるので、
 * はみ出しているときだけ、枠の下の右に左右へ送るボタンを出して、続きがあることと送り方を示す(端に着いた向きのボタンは押せない)
 */
export function HScroll({ className, children }: { className?: string; children: ReactNode }) {
  const { ref, more, measure } = useScrollMore()
  // 中身の列の幅が変わっても、中身の箱(幅いっぱいの格子)の大きさは変わらず ResizeObserver が知らせないことがある。描き直すたびに測り直す
  useLayoutEffect(() => measure())
  const by = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: scrollBehavior() })
  return (
    <div className="relative min-w-0">
      <div ref={ref} data-hscroll className={cn("overflow-x-auto", className)} onScroll={measure}>
        {children}
      </div>
      {(more.left || more.right) && (
        // 画像に写すときは操作のボタンを入れない(lib/capture)
        <div data-hscroll-nudge data-capture-hide className="mt-1 flex justify-end gap-1 print:hidden">
          <Button variant="ghost" size="icon-xs" aria-label="左へ送る" disabled={!more.left} onClick={() => by(-1)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="右へ送る" disabled={!more.right} onClick={() => by(1)}>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  )
}

// 片側しかない変更では空の比較列を作らない。前後が両方あるときは行の対応を追えるよう等幅にする。
function hunkSides(rows: DiffLine[]) {
  return (["left", "right"] as const).filter((side) => rows.some((r) => r[side]))
}

/** 折り返さない表示の見出し(hunk)1つ分の左右。どの見出しも行の頭から見せる(自動で横に送ると、行の頭や短い行が隠れる) */
function DiffHunk({ rows, numW, at }: { rows: DiffLine[]; numW: string; at?: { side: "left" | "right"; n: number } }) {
  const sides = hunkSides(rows)
  return (
    <div data-diff-hunk className={cn("grid", sides.length === 2 && "grid-cols-2")}>
      {sides.map((side, i) => (
        <DiffPane key={side} rows={rows} side={side} numW={numW} divided={i > 0} at={at} />
      ))}
    </div>
  )
}

/** 行の頭の字下げ: 字の数と、その幅(字数。タブは4字) */
const indentOf = (tokens: Token[]) => {
  const lead = /^[ \t]*/.exec(lineText(tokens))![0]
  return { chars: lead.length, width: [...lead].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0) }
}
/** 折り返した続きの行を、その行の字下げより深く下げる字数 */
const WRAP_INDENT = 2
/** 折り返した続きの行の印(↪)。行の頭の左(行番号の列の右の余白)の、2行目からの各行に出す。行番号の色で塗る(mask) */
const CONT_MARK = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 20"><path d="M3 5v5a2 2 0 0 0 2 2h5M8 9.5 10.5 12 8 14.5" fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>')}")`

/**
 * 折り返して読む見出し(hunk)1つ分。見出しの「折り返す」を押したときの表示。左右それぞれの中で折り返す。左右の同じ行を1つのグリッドの同じ段に置き、
 * 折り返して背が伸びた行に、反対側の行の高さもそろえる(左右を別の枠にすると、折り返した行の数だけ左右の行がずれる)。
 * 折り返した続きは元の字下げにそろえ(コードの形が崩れないように)、行番号は最初の行にだけ出し、続きの行には行番号の列に ↪ を出す
 */
function DiffWrapped({ rows, numW, at }: { rows: DiffLine[]; numW: string; at?: { side: "left" | "right"; n: number } }) {
  const sides = hunkSides(rows)
  return (
    <div data-diff-hunk data-wrapped className="grid py-1.5" style={{ gridTemplateColumns: `repeat(${sides.length}, ${numW} minmax(0,1fr))` }}>
      {rows.map((r, i) =>
        sides.map((side, k) => {
          const cell = r[side]
          const edge = k > 0 && "border-l border-line"
          if (!cell) return <div key={`${i}:${side}`} data-diff-side={side} className={cn("col-span-2 min-h-lh bg-soft", edge)} />
          const here = at?.side === side && cell.n === at.n
          // 字下げは字ではなく左の余白で付ける(字下げの空白を字のまま置くと、空白の後で折れて最初の行が空になる)。
          // 続きの行は、その行の字下げよりさらに WRAP_INDENT 字下げる(同じ位置から始めると、折り返した続きが次の文の始まりに見える。エディタの折り返しと同じ)。
          // 字下げが列の半分を超えるような深い行でも、続きの行に字の入る幅を残す
          const lead = indentOf(cell.tokens)
          const indent = Math.min(lead.width, 24)
          return (
            <Fragment key={`${i}:${side}`}>
              <span aria-hidden="true" data-diff-side={side} className={cn("pr-2 pl-3 text-right tabular-nums select-none", gutterClass(cell.kind, here), edge)}>
                {cell.n ?? (cell.kind === " " ? "" : cell.kind)}
              </span>
              <span
                data-line={cell.kind}
                data-n={cell.n}
                data-diff-side={side}
                data-at-line={here ? "" : undefined}
                className={cn("min-w-0 pr-3", DIFF_BG[cell.kind], here && hereLine(cell.kind))}
              >
                {/* 印は、この行の字の高さの中(段の高さではなく)に置く。反対側の行だけが折り返して段が伸びたときに、折り返していない側に印を出さない */}
                <span className="relative block" style={{ paddingLeft: `${indent + WRAP_INDENT}ch`, textIndent: `-${WRAP_INDENT}ch` }}>
                  <span
                    aria-hidden="true"
                    data-diff-cont
                    className={cn("absolute top-[1lh] bottom-0 -left-3 w-3 bg-current opacity-50", DIFF_NUM[cell.kind])}
                    style={{ maskImage: CONT_MARK, maskRepeat: "repeat-y", maskSize: "0.75rem 1lh" }}
                  />
                  <CodeLine tokens={cell.tokens} word={cell.word} kind={cell.kind} wrap skip={lead.chars} />
                </span>
              </span>
            </Fragment>
          )
        }),
      )}
    </div>
  )
}

const DIFF_WORD = { "-": "rounded-sm bg-err/30", "+": "rounded-sm bg-new/30", " ": "" }

/**
 * 色付けしたコードの1行。fontStyle は shiki のビット(1: 斜体, 2: 太字)。
 * word があれば、その範囲(行の中で変わった所)を差分の色で強調する。色付けの区切りが範囲の端をまたぐときは、端で分ける
 */
function CodeLine({ tokens = [], word = [], kind = " ", wrap, skip = 0 }: { tokens?: Token[]; word?: [number, number][]; kind?: DiffCell["kind"]; wrap?: boolean; skip?: number }) {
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
  // 頭の skip 字(字下げ)は描かない(呼ぶ側が字下げを余白で付ける)
  for (let n = skip; n > 0 && pieces.length;) {
    const cut = Math.min(n, pieces[0].text.length)
    pieces[0] = { ...pieces[0], text: pieces[0].text.slice(cut) }
    n -= cut
    if (!pieces[0].text) pieces.shift()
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
      {!pieces.some((p) => p.text) && " "}
    </span>
  )
}

/**
 * コードの場所と、あれば差分。差分は変更前(左)と変更後(右)を並べる。
 * bare はカードの中に置くとき: 外枠と角丸を持たず、上の線1本で区切ってカードの左右の端まで広げる(枠の中に枠を重ねない。角丸はカードの枠に任せる)
 */
export function CodeBlock({ code, bare }: { code: CodeRef; bare?: boolean }) {
  if (!code.diff) return <CodeSpot c={code} className={bare ? "border-t border-line px-4.5 py-2.5" : "py-0.5"} />
  return <SplitDiff code={code} bare={bare} />
}

/** 本文に描いた差分の目印。値は差分の場所(codeText)。差分のない場所から、同じファイルの差分を探して移るのに使う(CodeSpot) */
const DIFF_AT = "data-diff-at"

/**
 * 差分のない場所(path:line)に合う、本文に描いた差分の囲み。同じパスで、その行が差分の見出し(hunk)の範囲に入るもののうち、本文で最初のもの。
 * 行のない場所・範囲の外の行は合わせない(ファイルのどこを指すか分からない場所を、たまたま同じファイルの別の所の差分へ送らない)。
 * 本文(main article)の中だけを探す(吹き出しの中の差分と、データにあっても今のページに描いていない差分は行き先にならない)
 */
function diffFor(c: CodeRef, codes: CodeRef[]): { code: CodeRef; fig: HTMLElement } | undefined {
  if (!c.line) return undefined
  const cands = codes.filter((d) => d.diff && d.path === c.path && lineInDiff({ line: c.line, diff: d.diff }) === true)
  if (!cands.length) return undefined
  for (const fig of document.querySelectorAll<HTMLElement>(`main article figure[${DIFF_AT}]`)) {
    const code = cands.find((d) => codeText(d) === fig.getAttribute(DIFF_AT))
    if (code) return { code, fig }
  }
  return undefined
}

/**
 * 差分のない場所。本文の別の所(差分の囲み・注目点のカード)に、同じファイルのその行を含む差分があるときだけリンクにする。
 * 押すとその差分へ移って指した行を光らせ(行が描かれていなければ差分ごと)、指を置くと差分を吹き出しで見せる(参照のチップと同じ動き)。
 * 差分がなければ今までどおりの文字(押せそうに見えて何も起きない所を作らない)。行き先は描いた後の本文で決める(どの差分を本文に置いたかは文書の書き方で決まる)
 */
function CodeSpot({ c, className }: { c: CodeRef; className?: string }) {
  const { model } = useSpecData()
  const codes = useMemo(() => specCodes(model.spec).map((x) => x.code), [model.spec])
  const [to, setTo] = useState<CodeRef>()
  const [column, setColumn] = useState<Element>()
  // 行き先は描いた本文から探すので、場所の要素を置いたとき(本文の全部の要素が置かれた後)に決める
  const probe = useCallback(
    (el: HTMLElement | null) => {
      setTo(el ? diffFor(c, codes)?.code : undefined)
      setColumn(el?.closest("[data-column]") ?? undefined)
    },
    [c, codes],
  )
  const jump = () => {
    const fig = diffFor(c, codes)?.fig
    if (!fig) return
    // 指した行は変更後の側を先に探す(差分の見出しの行番号と同じ決め方)。折り返さない表示は片側の枠、折り返す表示は行の印で側を持つ
    const row = (side: "left" | "right") =>
      fig.querySelector<HTMLElement>(`[data-diff-pane="${side}"] [data-n="${c.line}"], [data-diff-side="${side}"][data-line][data-n="${c.line}"]`)
    const line = row("right") ?? row("left")
    // 差分の頭(パス)が見える所へ送り、光らせるのは行(差分ごと光らせると、長い差分のどこを指したか分からない)
    arrive(fig, () => mark(line ?? fig))
    const heads = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
    const head = heads.filter((h) => h.compareDocumentPosition(fig) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
    if (head) dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: head.id }))
  }
  return (
    <span ref={probe} className={cn("block min-w-0", className)}>
      {!to ? (
        <CodePath c={c} />
      ) : (
        <HoverCard>
          <HoverCardTrigger
            render={
              <button
                type="button"
                data-copy={codeKey(c)}
                data-code-link={codeText(to)}
                className={cn(LINK_MARK, "inline cursor-pointer text-left font-mono text-sm font-normal whitespace-normal wrap-anywhere")}
                onClick={jump}
              />
            }
          >
            {codeText(c)}
          </HoverCardTrigger>
          {/* 差分は幅を使うので、チップの吹き出しより広くする。中は押せないようにする(折り返しの切り替えは画面のすべての差分に効くため) */}
          <HoverCardContent collisionBoundary={column} className="w-[40rem] overflow-hidden p-0" data-code-peek>
            <div inert className="max-h-[min(20rem,50vh)] overflow-hidden">
              <SplitDiff code={to} peek />
            </div>
          </HoverCardContent>
        </HoverCard>
      )}
    </span>
  )
}

/**
 * 差分を折り返すか。読み手の1つの好みとして、画面の差分すべてで同じ値を使い、次に開いたときも使う
 * (差分ごとに持つと、長い行のある差分に出会うたびに押し直すことになる)。保存するのは押したときだけで、押していなければ既定の折り返さない表示
 */
const WRAP_KEY = "devview:diff-wrap"
const wrapSubs = new Set<() => void>()
let diffWrap = storage.getItem(WRAP_KEY) === "1"
const subWrap = (fn: () => void) => (wrapSubs.add(fn), () => void wrapSubs.delete(fn))
/**
 * 印刷している間は、選んだ表示によらず折り返す表示で描く(紙は横に送れないので、折り返さないと長い行の右が切れる)。
 * ブラウザは beforeprint の後すぐに刷るので、知らせた先が描き終えるまで待つ(flushSync)
 */
let printing = false
const setPrinting = (on: boolean) => {
  printing = on
  flushSync(() => wrapSubs.forEach((f) => f()))
}
addEventListener("beforeprint", () => setPrinting(true))
addEventListener("afterprint", () => setPrinting(false))
function useDiffWrap() {
  const wrap = useSyncExternalStore(subWrap, () => diffWrap || printing)
  const toggle = () => {
    diffWrap = !diffWrap
    try {
      storage.setItem(WRAP_KEY, diffWrap ? "1" : "0")
    } catch {
      // 保存先がいっぱいなどで保存できなくても、今の表示は切り替わる
    }
    wrapSubs.forEach((f) => f())
  }
  return [wrap, toggle] as const
}

/**
 * 左右に並べた差分。エディタの差分の見え方に合わせる:
 * - 変更前と変更後は等幅で並べ、追加だけ・削除だけの区間は全幅で示す
 *   (どの差分でも左が変更前・右が変更後と読める)
 * - 既定は折り返さず、コードの形のまま横に送る(エディタと同じ形で読める。横のスクロールは見出し(hunk)ごと・片側ずつ持ち、
 *   片側を動かすともう片側も同じだけ動く。行番号は動かない。最初は行の頭から)。見出しの「折り返す」を押すと、長い行も右端で折り返して全部見せる
 * - 行番号の列の幅は左右で揃える(中身の長さで幅が変わらない)
 */
function SplitDiff({ code, bare, peek }: { code: CodeRef; bare?: boolean; peek?: boolean }) {
  // 左右それぞれのコードとしてまとめて色付けする(diffSides。CLI も同じコードで要る文法を選ぶ)
  const [oldSide, newSide] = useMemo(() => diffSides(code.diff!).map((side) => side.join("\n")), [code.diff])
  const oldHl = useHighlight(oldSide, code.path)
  const newHl = useHighlight(newSide, code.path)
  const busy = oldHl.busy || newHl.busy
  const rows = useMemo(() => splitDiff(code.diff!, oldHl.lines, newHl.lines), [code.diff, oldHl.lines, newHl.lines])
  const digits = Math.max(1, ...rows.flatMap((r) => ("gap" in r ? [] : [r.left?.n, r.right?.n].map((n) => String(n ?? "").length))))
  // 行番号の桁数 + 左右の余白(pl-3・pr-2)
  const numW = `calc(${digits}ch + 1.25rem)`
  // 見出しの行番号が指す行: 変更後の側を先に探し、なければ変更前(消した行を指すとき)
  const find = (sd: "left" | "right") => (code.line && rows.some((r) => !("gap" in r) && r[sd]?.n === code.line) ? sd : undefined)
  const atSide = find("right") ?? find("left")
  const at = atSide && code.line ? { side: atSide, n: code.line } : undefined
  const outside = lineInDiff(code) === false
  // 見出し(hunk)ごとの行。行が続かない見出しの所(gap)で分ける
  const hunks = rows.reduce<DiffLine[][]>((hs, r) => ("gap" in r ? [...hs, []] : (hs[hs.length - 1].push(r), hs)), [[]])
  const [wrapPref, toggleWrap] = useDiffWrap()
  // 画像の写し台(StagedCtx)では、左右を折り返さずに並べた幅が画像の幅の上限(wideCap)を越える差分を、折り返す表示で描く。
  // 折り返さない表示のまま上限を越えて広げると、貼った先で縮めて出されたときに地の文まで読めなくなる。左右の行は片側ずつ折り返すと
  // 高さがずれるので、写しの DOM を後から折り返すのではなく、左右の行を同じ段に置く折り返す表示(DiffWrapped)で描き直す
  const staged = useContext(StagedCtx) !== null
  const tooWide = useMemo(() => {
    if (!staged) return false
    const size = rem(0.75)
    const longest = Math.max(
      0,
      ...rows.flatMap((r) => ("gap" in r ? [] : [r.left, r.right].map((c) => (c ? textWidth(lineText(c.tokens).replace(/\t/g, "    "), size, 400, true) : 0)))),
    )
    // 片側 = 行番号の列(桁 + 左右の余白 1.25rem)+ 行 + 行の右の余白(pr-3)。左右と、境目と枠の線
    const side = digits * textWidth("0", size, 400, true) + rem(1.25) + longest + rem(0.75)
    return hunkSides(rows.filter((r): r is DiffLine => !("gap" in r))).length * side + 3 > wideCap()
  }, [staged, rows, digits])
  const inSlide = useContext(InSlide)
  const wrap = inSlide || wrapPref || tooWide
  return (
    // 吹き出しの中(peek)は行き先でもコピーの的でもないので、目印を付けない。枠は吹き出しの枠が持つ
    <figure
      data-copy={peek ? undefined : codeKey(code)}
      {...{ [DIFF_AT]: peek ? undefined : codeText(code) }}
      // 色が届くまでは配置中の印を付ける(表示の完了と画像は、色の付いた状態を待つ)
      data-capture-busy={busy || undefined}
      className={cn("overflow-hidden bg-panel", peek ? "" : bare ? "border-t border-line" : "rounded-lg border border-line")}
    >
      <figcaption className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-soft py-1.5", bare ? "px-4.5" : "px-3")}>
        <CodePath c={code} />
        {/* 見出しの行番号が差分に出てこない。読み手が表示の中で行を探して迷わないよう、外であることを書く */}
        {outside && (
          <span data-line-outside className="inline-flex items-center gap-1 text-xs font-medium text-mod">
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            {code.line} 行目は下の差分の外
          </span>
        )}
        {/* 押した状態(折り返す)は、地の色とアイコンの濃さで示す。何のボタンか・今どちらかはツールチップと読み上げの名前で分かる */}
        {!peek && !inSlide && (
          <span className="ml-auto">
            <ToolToggle tip={wrap ? "折り返す" : "折り返さない"} pressed={wrap} icon={WrapText} onClick={toggleWrap} data-diff-wrap="" />
          </span>
        )}
      </figcaption>
      <pre data-split-diff={peek ? undefined : true} className="font-mono text-xs leading-5 [font-variant-ligatures:none] [tab-size:4]">
        {hunks.map((h, i) => (
          <Fragment key={i}>
            {/* 離れた見出しの間。細い線1本では続いた行に見えるので、地の色の帯にして、行が飛んでいることを示す */}
            {i > 0 && <div aria-hidden="true" data-diff-gap className="h-2.5 border-y border-line bg-soft" />}
            {wrap ? <DiffWrapped rows={h} numW={numW} at={at} /> : <DiffHunk rows={h} numW={numW} at={at} />}
          </Fragment>
        ))}
      </pre>
    </figure>
  )
}

/** 実装の場所の並び。差分があるものはコードごと出す。bare はカードの中に置くとき(CodeBlock)で、間を空けずに上の線だけで区切る */
export function CodeLocations({ code, bare }: { code: CodeRef[]; bare?: boolean }) {
  if (!code.length) return null
  return (
    <div className={bare ? "grid" : "mt-1.5 grid gap-1.5"}>
      {code.map((c, i) => (
        <CodeBlock key={i} code={c} bare={bare} />
      ))}
    </div>
  )
}

/**
 * 新規・変更・削除はピル。変えないものには何も出さない(ピルのないものが変えないものと読める。「既存」だけ地の字で出すと、ピルと形がそろわない)
 */
export function Change({ change, className }: { change?: ChangeKind; className?: string }) {
  return change ? <Pill change={change} className={className} /> : null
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
 * コンポーネントの種類を示す色付きアイコン。icon(コンポーネントに書いた画像。CLI が data URL にして埋め込む)があれば、その画像を同じ大きさで出す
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
 * 置き場所は、図の中の文字(avoid.block)に重ならない所から placeBubble が選ぶ。座標はどれも、吹き出しを置く場所と同じ図の座標。
 * 図の拡大縮小に関係なく、文字は等倍の大きさで出す(zoom で打ち消す)。場面が変わったときは、新しい場所へなめらかに動く。
 * 図の中のどこに置いても文字を隠すとき(狭い画面の大きな吹き出し)は、図の枠の下(dock)に尾なしで出す。吹き出しの大きさは図の中の見えない写しで測り続ける
 * (枠の下の幅で測ると、図の中に戻れるかを比べられない)
 */
/** interactive: 中に押せるもの(構成図の箱の吹き出しの手順図・API のチップ)があり、吹き出しに指を載せられるようにする */
/**
 * dock: 図の中に置けないときの置き場所(図の枠の下の要素)。shown: そこに出したときに見せるか(指を置いた間だけ出す説明は、図の中では CSS で出し入れするので、外では呼び出し側が決める)。
 * idle: 置き場所を求めない(指を置いていないコンポーネントの説明。全部のコンポーネントの説明が、図を動かすたびに置き場所を求め直すと重い)
 */
export function Bubble({
  target,
  avoid = {},
  zoom,
  live,
  tone = "scene",
  interactive,
  dock,
  shown = true,
  idle,
  children,
}: {
  target: Rect
  avoid?: Obstacles
  zoom: number
  live?: boolean
  tone?: "scene" | "plain"
  interactive?: boolean
  dock?: HTMLElement | null
  shown?: boolean
  idle?: boolean
  children: ReactNode
}) {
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
  // 接する所に置く吹き出し(コンポーネントの説明)は、尾の先が箱から数 px の所に来るよう少し詰める
  const gap = (tone === "scene" ? 20 : avoid.near ? 8 : 10) / zoom
  // 求めないとき(idle)は、最後に求めた置き場所のまま残す(キーボードで箱から吹き出しのチップへ移る間、指の印が一瞬外れても、チップが見えないまま消えないように)
  const [kept, setKept] = useState<Placement | null>(null)
  const p = !size ? null : idle ? kept : placeBubble({ w: size.w / zoom, h: size.h / zoom }, target, gap, live ? { ...avoid, named: true } : avoid, last)
  if (!idle && p?.key !== kept?.key) setKept(p)
  // 図の中に置けなければ図の枠の下に出す(図の文字を1つも隠さない。再生は吹き出しの所まで画面を送るので見える)
  const b = avoid.bounds
  // 指すものが見えている範囲の外にあるときは出さない(図を送る途中・キーボードで枠の外の箱を選んだ直後。枠の下に出すと、見えないものの説明が出て枠が伸び縮みする)
  const seen = !b || (target.x < b.x + b.w && target.x + target.w > b.x && target.y < b.y + b.h && target.y + target.h > b.y)
  const at = size && !p && !idle && seen ? dock : null
  const docked = !!at
  // 置き場所の中では、指すものの真下(真上)の辺りに寄せる(左端に出すと、図の右の方の手順の説明が遠くなる)
  const offset = b && size ? (target.x + target.w / 2 - b.x) * zoom - size.w / 2 : 0
  if (p && p.key !== last) setLast(p.key)
  const face = cn(
    "relative w-max max-w-80 rounded-lg border bg-panel px-3 py-2 text-left text-sm leading-relaxed font-normal whitespace-normal text-ink",
    "border-line-2",
    tone === "scene" && "animate-page-in motion-reduce:animate-none",
  )
  // 図の中の印(data-bubble・data-tip・読み上げ)は、いま見えている方にだけ付ける(図の外に出したときの図の中の写しは、測るためだけの見えないもの)
  const marks = (on: boolean, side?: string) => ({
    "data-bubble": live && on ? "" : undefined,
    "data-tip": !live && on ? "" : undefined,
    "data-side": on ? side : undefined,
    role: live || !on ? undefined : "tooltip",
    "aria-live": live && on ? ("polite" as const) : undefined,
    "aria-hidden": on ? undefined : true,
  })
  return (
    <>
      <div
        {...marks(!docked, p?.side)}
        className={cn(
          "nodrag nopan absolute z-10 origin-top-left transition-transform duration-200 motion-reduce:transition-none",
          interactive && !docked ? "pointer-events-auto" : "pointer-events-none",
          (!p || docked) && "invisible",
        )}
        style={{ left: 0, top: 0, transform: `translate(${p?.x ?? target.x}px, ${p?.y ?? target.y}px) scale(${1 / zoom})` }}
      >
        <div
          ref={box}
          className={cn(
            face,
            // 押せる吹き出しは、周りに見えない縁(12px)を足して指の通り道にする。指を要素から吹き出しへ移す間(吹き出しは要素から数 px 離して置く)に、
            // 要素からも吹き出しからも外れて吹き出しが消えないように。中身より下の層に置き、中のチップを押す邪魔をしない
            interactive && "before:absolute before:-inset-3 before:-z-10 before:content-['']",
          )}
        >
          {children}
          {/* 尾。指している要素の側の辺に付ける。指すものから離れた空き地に置いたとき(free)は付けない */}
          {p && p.side !== "free" && (
            <span
              aria-hidden="true"
              className={cn("absolute size-2.5 rotate-45 bg-panel", "border-line-2", TAIL[p.side])}
              style={p.side === "top" || p.side === "bottom" ? { left: p.tail * zoom - 5 } : { top: p.tail * zoom - 5 }}
            />
          )}
        </div>
      </div>
      {at &&
        shown &&
        createPortal(
          <div {...marks(true, "dock")} className="pointer-events-auto w-fit" style={{ marginLeft: `clamp(0px, ${Math.round(offset)}px, calc(100% - ${size!.w}px))` }}>
            <div className={face}>{children}</div>
          </div>,
          at,
        )}
    </>
  )
}

const TAIL = {
  top: "-bottom-[5.5px] border-r border-b",
  bottom: "-top-[5.5px] border-t border-l",
  left: "-right-[5.5px] border-t border-r",
  right: "-left-[5.5px] border-b border-l",
}

/** クラウドの名前の札(コンポーネントの service・ゾーンの provider)。どのクラウドも同じ見た目にし、特定のクラウドの色を使わない */
export function ProviderTag({ provider, className }: { provider: Provider; className?: string }) {
  return (
    <span
      data-provider={provider}
      className={cn(
        "inline-flex h-5 items-center rounded-sm border border-line-2 bg-raised px-1.5 text-fine leading-none font-semibold whitespace-nowrap text-muted-foreground",
        className,
      )}
    >
      {PROVIDERS[provider]}
    </span>
  )
}

/** コンポーネントの種類のアイコンと名前(文中の小さな表示)。コンポーネントがなければ ID のまま */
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
  return (
    <span
      data-icon
      data-ink
      aria-hidden="true"
      className={cn("block flex-none bg-current text-ink mask-contain mask-center mask-no-repeat", className)}
      style={{ maskImage: `url("${src}")` }}
    />
  )
}

/**
 * 枠のない種類アイコン(行やチップの中で使う)。コンポーネントに画像のアイコン(service の公式アイコンなど)があればそれを出す
 * (図の箱は公式アイコンなのにチップだけ種類のアイコンだと、同じコンポーネントに見えない)。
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

/**
 * メソッドの札(GET・POST・mutation・event など)。色は付けず、灰の地に濃い字にする(読む・変えるの区別は字で読める。
 * 色で分けると、変更のピルの緑・橙や参照のチップと意味が重なる)
 */
export function Method({ method }: { method: string }) {
  return (
    // 幅は最小だけ揃え、「subscription」のような長い札は広げる(固定の幅だと切れる)
    <span data-method className="inline-block min-w-12 flex-none rounded-md bg-current/10 px-2 py-1 text-center font-mono text-xs font-semibold">
      {method}
    </span>
  )
}

export const chipsClass = "flex min-w-0 flex-wrap gap-1.5"

// チップの中の題や識別子は省略せず、長ければチップの中で折り返す(… で切ると何を指すか読めない)
const chipClass = "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-xs"
const chipButtonClass = "h-auto min-h-6 max-w-full justify-start gap-1.5 py-0.5 text-left font-normal whitespace-normal text-foreground"

/**
 * 参照のアイコン。コンポーネントは種類のアイコン、テーブル・バケット・列は置き場所のコンポーネントの種類のアイコン(BigQuery なら倉庫の形)、
 * 置き場所がコンポーネントにないときはデータベース・箱のアイコン、ゾーンは囲みのアイコン。ほかの種類(判断・API など)は出さない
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
export function RefContent({ model, id }: { model: Model; id: string }) {
  const ref = model.refs.get(id)!
  const titled = ref.title && KIND[ref.kind].titled
  const ep = ref.kind === "endpoint" ? model.endpoints.get(id) : undefined
  return (
    <>
      <RefIcon model={model} id={id} />
      {ep ? (
        <>
          <span className="flex-none font-mono text-fine font-semibold text-muted-foreground">{ep.method}</span>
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
 * 文の中のチップの中身。コンポーネント・ゾーン・テーブル・列など名前で呼ぶ要素は、アイコンと表示名(コンポーネントの ID ではなく名前)で出す。
 * 判断・影響など題を持つ要素(D-1 など)と API(E-1 など)は、文の途中で長い題やパスを出すと文が読めなくなるので ID だけ(中身はホバーで出す)
 */
export const inlineIdOnly = (ref: { kind: keyof typeof KIND } | undefined) => !!ref && (!!KIND[ref.kind].titled || ref.kind === "endpoint")
/**
 * 文の中のチップの幅(px)。InlineRefContent と inlineChipClass の描き方(text-fine の字、名前の前のアイコン 1em と間 0.3em、左右の余白 0.3em、枠線)で測る。
 * 文の幅をあらかじめ決める部品(ジャーニーの列)が、チップの分を実際の幅で見込むため
 */
export function inlineChipWidth(model: Model, id: string) {
  const ref = model.refs.get(id)
  const em = FONT.fine
  if (inlineIdOnly(ref) || !ref) return textWidth(id, em, 400, true) + em * 0.6 + 2
  const named = ref.kind === "component" || ref.kind === "zone"
  return textWidth(ref.label ?? id, em, 400, !named) + em * 1.3 + em * 0.6 + 2
}
function InlineRefContent({ model, id }: { model: Model; id: string }) {
  const ref = model.refs.get(id)
  if (inlineIdOnly(ref)) return id
  // コンポーネント・ゾーンの名前はふつうの文字、テーブル・列は識別子なので等幅のまま
  const named = ref?.kind === "component" || ref?.kind === "zone"
  return (
    <>
      <RefIcon model={model} id={id} className="mr-[0.3em] self-center" />
      <span className={cn(named && "font-sans")}>{ref?.label ?? id}</span>
    </>
  )
}

/**
 * IDで別の要素へ移動するチップ。ストーリーや手順図はタイトルも出す。
 * 参照先がなければ警告色で出す。inline は文や表の中に置く細い版(inlineChipClass)
 */
/** wrap: 表のセルの中。図のチップは題を出すので、列の幅に合わせてチップの中で折り返す(折らないと隣の列にはみ出して重なる) */
export function RefChip({ id, inline, wrap }: { id: string; inline?: boolean; wrap?: boolean }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = model.refs.get(id)
  const table = columnTable(model, id)
  const self = useRef<HTMLButtonElement>(null)
  // 図(view)のチップは、その図へ移るのではなく全画面のモーダルで開く(図は文書に置かず、段階に添付して見せるもののため)。表の行・タイムラインの行に段階の図を添えるのにも使う
  if (ref?.kind === "view") {
    const open = () => openView(id, self.current ? chipSequence(self.current) : undefined)
    return (
      // 指を置いて待つと、その図の縮図を吹き出しで出す(ViewPeek)。吹き出しを出している間は墨の地にして、どのチップの図かを示す
      // (チップはふだんから淡い地を持つので、淡い地を足しても変わらない)
      <ViewPeek
        id={id}
        open={open}
        render={
          <button
            ref={self}
            type="button"
            data-view-chip={id}
            data-copy={id}
            className={cn(
              inline ? inlineChipClass : chipClass,
              "cursor-pointer gap-1 border-primary-ring bg-primary-soft font-sans font-semibold text-primary hover:border-primary hover:text-primary data-popup-open:border-primary data-popup-open:bg-primary data-popup-open:text-primary-foreground",
              !inline && "items-center",
              wrap && "text-left whitespace-normal",
            )}
          />
        }
      >
        <Layers strokeWidth={2.25} aria-hidden="true" className={cn("flex-none", inline ? "size-[1em] self-center" : "size-3.5")} />
        {ref.title}
      </ViewPeek>
    )
  }
  if (inline) {
    if (!ref && !table)
      return (
        <span className={cn(inlineChipClass, "cursor-default border-mod text-mod")} title="参照先が見つかりません">
          {id}
        </span>
      )
    // 列のチップは、ほかのチップと同じくホバーで概要(テーブル・型・説明)を出す。押すとそのテーブルへ移る
    if (!ref)
      return (
        <RefHover id={id} render={<button type="button" data-copy={table} className={inlineChipClass} onClick={() => go(table!)} />}>
          <InlineRefContent model={model} id={id} />
        </RefHover>
      )
    return (
      <RefHover
        id={id}
        render={
          <button
            type="button"
            data-copy={id}
            aria-label={ref.title ? `${inlineIdOnly(ref) ? id : ref.label} ${ref.title}` : undefined}
            className={inlineChipClass}
            onClick={() => go(id)}
          />
        }
      >
        <InlineRefContent model={model} id={id} />
      </RefHover>
    )
  }
  if (!ref && table)
    return (
      <RefHover id={id} render={<Button variant="outline" size="xs" data-copy={table} className={chipButtonClass} onClick={() => go(table)} />}>
        <RefIcon model={model} id={id} />
        <code className="min-w-0 wrap-anywhere">{id}</code>
      </RefHover>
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
 * 図の題の位置に置く、列へ移るリンク(状態遷移図を結んだ列)。枠の中に縁取りのチップを置くと枠の中の枠になるので、
 * ほかの図の添付の印(LINK_MARK)と同じ、アイコンと下線の付いた文字にする。列は識別子なので等幅で書く
 */
export function ColumnLink({ id }: { id: string }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const table = columnTable(model, id)
  const to = model.refs.get(id) ? id : table
  return (
    <button
      type="button"
      data-copy={to ?? id}
      disabled={!to}
      className={cn(LINK_MARK, "font-mono text-xs font-medium disabled:cursor-default disabled:text-mod disabled:no-underline")}
      onClick={() => to && go(to)}
    >
      <RefIcon model={model} id={id} className="size-3.5 flex-none" />
      {id}
    </button>
  )
}

/**
 * チップにホバーしたときの要素の概要。本文の列の中のチップなら、概要も本文の列の中に収める
 * (画面の端まで使うと、右に留めた目次の上に重なり、目次の項目が読めなくなる)。列の外(大きく見る枠など)では画面の中に収める
 */
export function RefHover({ id, render, children }: { id: string; render: ReactElement; children: ReactNode }) {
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
              <div className="mt-0.5 mb-1 pl-3.5">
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
export function RefSummary({ id }: { id: string }) {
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
  const idLine = <div className="mb-1 font-mono text-fine text-faint">{id}</div>
  const title = (t: ReactNode) => <div className="text-sm font-semibold">{t}</div>
  const body = (t?: string) => t && <p className="mt-1.5 text-xs text-muted-foreground">{t}</p>
  if (!ref) {
    // 要素ではないが、チップで指せるもの: レビューの注目点(R-n)と列(テーブル名.列名)
    const focus = model.spec.review?.focus.find((f) => f.id === id)
    if (focus)
      return (
        <>
          {idLine}
          {title(focus.title)}
          {body(focus.ask ?? focus.why)}
        </>
      )
    const table = columnTable(model, id)
    const t = table ? model.tables.get(table) : undefined
    const c = t && "columns" in t ? t.columns.find((x) => x.name === id.slice(table!.length + 1)) : undefined
    if (!t || !c) return null
    return (
      <>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <RefIcon model={model} id={id} />
          {t.name}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <code className="text-sm font-semibold">{c.name}</code>
          <code className="min-w-0 text-xs wrap-anywhere text-faint">{c.type}</code>
          {c.key && <span className="font-mono text-fine text-muted-foreground">{c.key}</span>}
          <Change change={c.change} />
        </div>
        {body(c.desc)}
      </>
    )
  }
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
            <Change change={c.change} className="ml-auto" />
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
            <Change change={e.change} />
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
          {e.response?.union ? (
            <MiniSection
              icon={ArrowUpFromLine}
              label={
                <>
                  返す <code>{e.response.status}</code>
                </>
              }
            >
              <code className="wrap-anywhere">
                {e.response.union.discriminator} = {e.response.union.variants.map((v) => JSON.stringify(v.value)).join(" | ")}
              </code>
            </MiniSection>
          ) : (
            e.response &&
            e.response.fields.length > 0 && (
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
            )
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
            <Change change={t.change} />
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

/** アイコンだけのボタン。名前はツールチップで出す。 */
export function IconButton({ label, onClick, children, side = "bottom" }: { label: string; onClick?: () => void; children: ReactNode; side?: "top" | "bottom" }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
