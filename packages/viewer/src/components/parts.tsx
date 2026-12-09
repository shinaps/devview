import { ReviewStatus, type ChangeKind, type CodeRef, type ComponentKind, type Impact, type ReviewStatusKind } from "@shinaps/devview-schema"
import { cva, type VariantProps } from "class-variance-authority"
import {
  BookOpen,
  AppWindow,
  Archive,
  ArrowUpRight,
  Bot,
  Box,
  Braces,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Copy,
  FileCode,
  Cpu,
  Database,
  DatabaseZap,
  FileJson,
  Globe,
  KeyRound,
  ListOrdered,
  Monitor,
  Network,
  PanelRightOpen,
  ScanSearch,
  Sparkles,
  SquareTerminal,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react"
import { Fragment, useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card as UICard, CardFooter, CardHeader, CardTitle as UICardTitle } from "@/components/ui/card"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { Kbd } from "@/components/ui/kbd"
import { Table, TableBody } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { copyText } from "../lib/clipboard"
import { highlightLines, parseHunk, type Token } from "../lib/highlight"
import { CHANGE_LABEL, codeKey, codeText, columnTable, impactFacts, KIND, REVIEW_LABEL, type Model, type View } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"

export const KIND_ICON: Record<ComponentKind, LucideIcon> = {
  client: Monitor,
  worker: Cpu,
  r2: Archive,
  d1: Database,
  kv: KeyRound,
  queue: ListOrdered,
  "durable-object": Box,
  postgres: DatabaseZap,
  ai: Sparkles,
  file: FileJson,
  cli: SquareTerminal,
  browser: AppWindow,
  agent: Bot,
  external: Globe,
}

/** group: サイドバーで、設計を見るビューと実装を見るビューを分けて並べる */
export const VIEW_META: Record<View, { label: string; icon: LucideIcon; key: string; group: "読む" | "設計" | "実装" }> = {
  doc: { label: "文書", icon: BookOpen, key: "1", group: "読む" },
  overview: { label: "概要と構成", icon: Network, key: "2", group: "設計" },
  impacts: { label: "影響", icon: Zap, key: "3", group: "設計" },
  stories: { label: "ストーリー", icon: Users, key: "4", group: "設計" },
  api: { label: "API", icon: Braces, key: "5", group: "設計" },
  data: { label: "データ", icon: Database, key: "6", group: "設計" },
  review: { label: "実装レビュー", icon: ScanSearch, key: "7", group: "実装" },
}

/* ---------- ページの骨組み ---------- */

/**
 * ページ。図・表・カードは使える幅いっぱいに広げる(とても広い画面でも間延びしないよう上限だけ置く)。
 * 文章が中心の節は Prose に入れて、読みやすい幅に収める。
 */
export function Page({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="max-w-[1760px] animate-page-in px-10 pt-9 pb-24 motion-reduce:animate-none max-md:px-4 max-md:pt-5 max-md:pb-12">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-[-0.02em]">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[70ch] text-base text-muted-foreground">{sub}</p>}
      </header>
      {children}
    </div>
  )
}

/** 節の見出し。ページや節の最初に来るときは上の余白を取らない */
export function SectionHead({ icon: Icon, title, count, actions }: { icon?: LucideIcon; title: string; count?: number; actions?: ReactNode }) {
  return (
    <div className="mt-10 mb-3 flex items-center gap-2 text-sm font-semibold first:mt-0">
      {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="text-faint" />}
      <span>{title}</span>
      {count !== undefined && <span className="font-normal text-faint">{count}</span>}
      {actions && <span className="ml-auto inline-flex items-center gap-2 font-normal">{actions}</span>}
    </div>
  )
}

/** 文章や短いリストを読みやすい幅に収める。図や表は入れない */
export function Prose({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("max-w-[920px]", className)}>{children}</div>
}

/** 見出し付きの節。ページや列の最初に来るときは上の余白を取らない */
export function Section({ className, children, ...head }: Parameters<typeof SectionHead>[0] & { className?: string; children: ReactNode }) {
  return (
    <section className={cn("mt-10 first:mt-0", className)}>
      <SectionHead {...head} />
      {children}
    </section>
  )
}

/** 枠付きのリスト。子(行)の間に罫線を引く。 */
export function List({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(listClass, className)} {...props} />
}
export const listClass = "divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel shadow-xs"

/**
 * 行のグリッド。先頭は ID の列(44px)、アイコンだけの行は 16px。
 * 本文が折り返しても ID と右端は1行目に揃える(上揃え)。狭い画面では右端の列を本文の下へ回す。
 * 一覧は図と同じ幅に広げるので、本文は読める長さ(80字)で折り返す。
 */
export const rowClass = cva("grid w-full min-h-12 items-start gap-3 px-4.5 py-3 text-left text-base [&>:nth-child(2)]:max-w-[80ch]", {
  variants: {
    lead: {
      id: "grid-cols-[44px_minmax(0,1fr)_auto] max-md:grid-cols-[44px_minmax(0,1fr)]",
      icon: "grid-cols-[16px_minmax(0,1fr)_auto] max-md:grid-cols-[16px_minmax(0,1fr)]",
    },
    interactive: {
      true: "cursor-pointer hover:bg-hover focus-visible:-outline-offset-2 aria-[current]:bg-primary-soft aria-selected:bg-primary-soft",
      false: "",
    },
  },
  defaultVariants: { lead: "id", interactive: false },
})

type RowProps = { className?: string; onClick?: () => void; selected?: boolean; children: ReactNode; "data-ref"?: string; "data-copy"?: string } & VariantProps<typeof rowClass>

/** リストの1行。onClick があればボタンになる。選択中は aria-current。 */
export function Row({ className, onClick, selected, lead, ...props }: RowProps) {
  if (onClick) return <button type="button" className={cn(rowClass({ lead, interactive: true }), className)} aria-current={selected || undefined} onClick={onClick} {...props} />
  return <div className={cn(rowClass({ lead }), className)} {...props} />
}

type Tone = "error" | "warn"
const TONE_TEXT: Record<Tone, string> = { error: "text-err", warn: "text-mod" }

export function RowId({ tone, className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex h-5.5 items-center font-mono text-xs text-muted-foreground", tone && TONE_TEXT[tone], className)}>{children}</span>
}

export function RowSide({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn("-my-px inline-flex max-w-[320px] flex-wrap justify-end gap-1.5 max-md:col-start-2 max-md:max-w-full max-md:justify-start", className)}>{children}</span>
}

export const emptyClass = "px-4.5 py-4 text-sm text-muted-foreground"

export function Card({ className, current, ...props }: ComponentProps<"div"> & { current?: boolean }) {
  return <UICard className={cn("mb-5", current && "border-primary shadow-selected", className)} {...props} />
}

/** カードの見出し。onClick があればボタンになる。 */
export function CardHead({ onClick, selected, children }: { onClick?: () => void; selected?: boolean; children: ReactNode }) {
  if (onClick)
    return (
      <CardHeader className="p-0">
        <button type="button" className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-4.5 py-3.5 text-left hover:bg-hover" aria-current={selected || undefined} onClick={onClick}>
          {children}
        </button>
      </CardHeader>
    )
  return <CardHeader>{children}</CardHeader>
}

/** removed なら取り消し線を引く(削除する要素だと見出しだけで分かるように) */
export function CardTitle({ mono, removed, children }: { mono?: boolean; removed?: boolean; children: ReactNode }) {
  return <UICardTitle className={cn("min-w-0", mono && "font-mono", removed && "text-muted-foreground line-through decoration-err/70")}>{children}</UICardTitle>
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
export type FieldCol = keyof typeof COL_TRACK
/** 列の幅の並び(grid-template-columns)。表を並べる親が、列をそろえるために使う */
export const fieldTracks = (cols: FieldCol[]) => cols.map((c) => COL_TRACK[c]).join(" ")

/**
 * フィールド表。罫線と、変更のある行の左端の色を持つ。
 * 列の幅を中身に合わせるため、広い画面では表をグリッドで並べる(table の自動レイアウトは、説明が長いと短い列まで折り返す)。
 * 狭い画面では1行目に名前と型、2行目に説明の形に積む。
 */
/**
 * shared を付けると、列の幅を自分で持たず、親のグリッド(fieldTracks で組んだもの)の列に乗る。
 * 同じカードの中の表どうしで、説明などの列の始まりをそろえるときに使う(表ごとに幅を決めると列がずれる)。
 */
export function FieldTable({ cols, shared, children }: { cols: FieldCol[]; shared?: boolean; children: ReactNode }) {
  return (
    <Table
      style={shared ? undefined : ({ "--cols": fieldTracks(cols) } as CSSProperties)}
      className={cn(
        shared ? "md:contents md:[&_tbody]:col-span-full md:[&_tbody]:grid md:[&_tbody]:grid-cols-subgrid md:[&_tr]:contents md:[&_td:last-child]:col-[3/-1]" : "md:block md:[&_tbody]:grid md:[&_tbody]:grid-cols-(--cols) md:[&_tr]:contents",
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

export function FieldName({ children }: { children: string }) {
  return <code className="font-medium">{breakable(children)}</code>
}

export function FieldType({ children }: { children: string }) {
  return <code className="text-muted-foreground">{breakable(children)}</code>
}

type Nested = { name: string; fields?: Nested[] }

/** 入れ子の1段ぶんの字下げ。名前の前の開閉ボタンの幅と同じにして、子の名前が親の名前の頭に揃うようにする */
const INDENT = 18

/**
 * 入れ子のフィールドを、字下げした行の並びに開く。子を持つ行は名前の前のボタンで畳める(既定は開く)。
 * row には各行の要素を返させ、最初のセルに name(字下げ・開閉ボタン・名前)を置かせる。
 */
export function FieldTree<T extends Nested>({ items, row }: { items: T[]; row: (f: T, name: ReactNode, path: string) => ReactNode }) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (path: string) =>
    setClosed((s) => {
      const n = new Set(s)
      if (!n.delete(path)) n.add(path)
      return n
    })
  // 入れ子が1つでもあれば、子のない行にも開閉ボタンの幅を空けて名前の頭を揃える
  const nested = items.some((f) => f.fields?.length)
  const out: ReactNode[] = []
  const walk = (fs: T[], depth: number, prefix: string) =>
    fs.forEach((f) => {
      const path = prefix + f.name
      const kids = f.fields?.length ? (f.fields as T[]) : undefined
      const open = !closed.has(path)
      const name = (
        // 字下げは余白で付ける(空の要素を置くと、行の文字のベースラインがずれる)
        <span className="inline-flex min-w-0 items-center" style={{ paddingLeft: depth * INDENT + (nested && !kids ? INDENT : 0) }}>
          {kids && (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${f.name} の中身を${open ? "畳む" : "開く"}`}
              onClick={() => toggle(path)}
              className="grid flex-none cursor-pointer place-items-center rounded-sm text-faint hover:bg-hover hover:text-ink"
              style={{ width: INDENT - 2, height: INDENT - 2, marginRight: 2 }}
            >
              <ChevronRight size={13} strokeWidth={2} aria-hidden="true" className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
            </button>
          )}
          <FieldName>{f.name}</FieldName>
        </span>
      )
      out.push(<Fragment key={path}>{row(f, name, path)}</Fragment>)
      if (kids && open) walk(kids, depth + 1, `${path}.`)
    })
  walk(items, 0, "")
  return <>{out}</>
}

/** 開閉する中身。高さをなめらかに変える(閉じても中身は残し、操作だけ止める) */
export function Collapse({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      inert={!open}
      className={cn("grid transition-[grid-template-rows] duration-(--duration-panel) ease-(--ease-out-soft) motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

/** 箇条書き(受け入れ条件など)。先頭に薄いチェックを付ける */
export function Checks({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("grid gap-1", className)}>
      {items.map((a) => (
        <li key={a} className="flex gap-2 text-sm text-muted-foreground">
          <Check size={13} strokeWidth={2} aria-hidden="true" className="mt-1 flex-none text-faint" />
          <span className="min-w-0">{a}</span>
        </li>
      ))}
    </ul>
  )
}

/** 横にスクロールする箱(シーケンス図など)。端のぼかしなどの重ねる表示は付けない */
export function ScrollX({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("overflow-x-auto", className)}>{children}</div>
}

/* ---------- 小さな部品 ---------- */

export function Tag({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Badge variant="secondary" className={cn("flex-none", className)}>
      <span className="min-w-0">{children}</span>
    </Badge>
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

/* ---------- 影響 ---------- */

/** 戻せない・費用が増える影響は、ほかより強い色で出す */
export const impactSevere = (x: Impact) => impactFacts(x).some((f) => f.severe)

// 費用や範囲は長い文になり、狭いインスペクタでは折り返すので、高さは固定せず中身に合わせる
const factClass = "inline-flex min-h-5.5 items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs leading-snug font-medium"
const severeClass = "border-[color-mix(in_srgb,var(--color-err)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-err)_10%,transparent)] text-err"

/** 戻せない・費用増のような、強く知らせたい性質の札 */
export function SevereBadge({ children }: { children: ReactNode }) {
  return <span className={cn(factClass, severeClass, "flex-none")}>{children}</span>
}

/** 影響の性質(元に戻せるか・費用や負荷・範囲)。戻せない・費用増は強い色にする */
export function ImpactFacts({ impact, className }: { impact: Impact; className?: string }) {
  const facts = impactFacts(impact)
  if (!facts.length) return null
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {facts.map((f) => (
        <span key={f.text} className={cn(factClass, f.severe ? severeClass : "border-line text-foreground")}>
          {f.text}
        </span>
      ))}
    </span>
  )
}

/**
 * その要素(列は「テーブル名.列名」)に関わる影響の印。細部を読まなくても目に入るよう、要素の見出しや行に置く
 */
export function ImpactOf({ id, className }: { id: string; className?: string }) {
  const { model } = useSpecData()
  const xs = model.impactsFor(id)
  if (!xs.length) return null
  // 押せる見出しや一覧の行の中に置くので、ボタンにはしない(中身はインスペクタと概要の一覧で開く)。右クリックではコピーできる
  return (
    <span className={cn("inline-flex flex-none flex-wrap items-center gap-1", className)}>
      {xs.map((x) => (
        <span
          key={x.id}
          data-copy={x.id}
          title={`${x.when} → ${x.then}`}
          className={cn(
            "inline-flex h-5.5 items-center gap-1 rounded-md border px-1.5 font-mono text-2xs font-medium whitespace-nowrap",
            impactSevere(x) ? severeClass : "border-[color-mix(in_srgb,var(--color-mod)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mod)_10%,transparent)] text-mod",
          )}
        >
          <Zap size={12} strokeWidth={2.25} aria-hidden="true" />
          {x.id}
        </span>
      ))}
    </span>
  )
}

/* ---------- 実装レビュー ---------- */

export const REVIEW_META: Record<ReviewStatusKind, { label: string; icon: LucideIcon; className: string }> = {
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
      <Icon size={14} strokeWidth={2} aria-hidden={label ? "true" : undefined} aria-label={label ? undefined : m.label} />
      {label && m.label}
    </span>
  )
}

/** 照合の状態ごとの件数(概要と実装レビューの見出しで同じ並びにする) */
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

/** 設計どおりでない要素の、違い・残りの説明。インスペクタを開かないビュー(API)のカードに出す */
export function ReviewNote({ id }: { id: string }) {
  const { model } = useSpecData()
  const r = model.review.get(id)
  if (!r || r.status === "ok" || (!r.note && !r.code.length)) return null
  return (
    <div className="flex gap-2.5 border-b border-line bg-soft px-4.5 py-3 text-sm">
      <ReviewMark status={r.status} className="mt-0.5 self-start" />
      <div className="min-w-0">
        {r.note}
        <CodeLocations code={r.code} />
      </div>
    </div>
  )
}

/** コードの場所。押すとインスペクタにファイルを開く(外部のリンクへは飛ばさない) */
function CodePath({ c, className }: { c: CodeRef; className?: string }) {
  const { select, selected } = useUI()
  const key = codeKey(c)
  return (
    <button
      data-copy={key}
      type="button"
      onClick={(e) => {
        // 行やカードの選択(onClick)に食われず、コードを開く
        e.stopPropagation()
        select(key)
      }}
      aria-pressed={selected === key}
      className={cn("group/code flex w-full min-w-0 cursor-pointer items-center gap-1.5 text-left font-mono text-2xs text-muted-foreground hover:text-ink aria-pressed:text-primary", className)}
    >
      <FileCode size={12} aria-hidden="true" className="flex-none text-faint group-hover/code:text-ink group-aria-pressed/code:text-primary" />
      <span className="min-w-0 wrap-anywhere">{codeText(c)}</span>
      <PanelRightOpen size={12} aria-label="右に開く" className="ml-auto flex-none text-faint opacity-0 group-hover/code:opacity-100 group-focus-visible/code:opacity-100" />
    </button>
  )
}

/** 差分の片側の1行。n は行番号(差分の見出しがなく分からなければ undefined) */
type DiffCell = { kind: "-" | "+" | " "; n?: number; tokens: Token[] }
type DiffRow = { hunk: string } | { left?: DiffCell; right?: DiffCell }

/**
 * unified diff を左右に並べる行にする。消した行の並びと、その直後に足した行の並びを上から順に組にし、
 * 数が合わない分は反対側を空ける(GitHub の split view と同じ組み方)
 */
function splitDiff(diff: string, path: string): DiffRow[] {
  const raw = diff.replace(/\n$/, "").split("\n")
  const kind = (l: string) => (l.startsWith("@@") ? "@" : l[0] === "+" || l[0] === "-" ? l[0] : " ")
  // 左右それぞれのコードとしてまとめて色付けする(消した行と足した行を混ぜると文字列やコメントの範囲がずれる)
  const side = (k: string) => raw.filter((l) => kind(l) === " " || kind(l) === k).map((l) => l.slice(1))
  const oldTok = highlightLines(side("-").join("\n"), path)
  const newTok = highlightLines(side("+").join("\n"), path)
  let oi = 0
  let ni = 0
  let on: number | undefined
  let nn: number | undefined
  const rows: DiffRow[] = []
  let dels: DiffCell[] = []
  let adds: DiffCell[] = []
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) rows.push({ left: dels[i], right: adds[i] })
    dels = []
    adds = []
  }
  for (const l of raw) {
    const k = kind(l)
    if (k === "@") {
      flush()
      const h = parseHunk(l)
      on = h?.old
      nn = h?.new
      rows.push({ hunk: l })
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

const DIFF_BG = { "-": "bg-err/10", "+": "bg-new/10", " ": "" }
const DIFF_NUM = { "-": "text-err", "+": "text-new", " ": "text-faint" }

/** 左右に並べた差分の片側。空の側は地の色を変えて、行がないことを示す */
function DiffSide({ cell, first }: { cell?: DiffCell; first?: boolean }) {
  if (!cell) return <div className={cn("col-span-2 bg-soft", !first && "border-l border-line")} />
  return (
    <>
      <span aria-hidden="true" className={cn("pr-2 pl-3 text-right tabular-nums select-none", DIFF_BG[cell.kind], DIFF_NUM[cell.kind], !first && "border-l border-line")}>
        {cell.n ?? (cell.kind === " " ? "" : cell.kind)}
      </span>
      {/* 片側の幅が狭いので、長い行は横にスクロールさせず折り返す */}
      <span className={cn("min-w-0 pr-3 [&>span]:wrap-anywhere [&>span]:whitespace-pre-wrap", DIFF_BG[cell.kind])}>
        <CodeLine tokens={cell.tokens} />
      </span>
    </>
  )
}

/** 色付けしたコードの1行。fontStyle は shiki のビット(1: 斜体, 2: 太字) */
export function CodeLine({ tokens = [] }: { tokens?: Token[] }) {
  return (
    <span className="whitespace-pre">
      {tokens.map((t, i) => (
        <span key={i} style={{ color: t.color, fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : undefined, fontWeight: t.fontStyle && t.fontStyle & 2 ? 600 : undefined }}>
          {t.content}
        </span>
      ))}
      {!tokens.some((t) => t.content) && " "}
    </span>
  )
}

/** コードの場所と、あれば差分。差分は変更前(左)と変更後(右)を並べる */
export function CodeBlock({ code }: { code: CodeRef }) {
  if (!code.diff) return <CodePath c={code} className="py-0.5" />
  const rows = splitDiff(code.diff, code.path)
  return (
    <figure data-copy={codeKey(code)} className="overflow-hidden rounded-lg border border-line bg-panel">
      <figcaption className="border-b border-line bg-soft px-3 py-1.5">
        <CodePath c={code} />
      </figcaption>
      <pre className="grid grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] py-1.5 font-mono text-xs leading-5 [font-variant-ligatures:none]">
        {rows.map((r, i) =>
          "hunk" in r ? (
            <div key={i} className="col-span-4 px-3 wrap-anywhere text-faint">
              {r.hunk}
            </div>
          ) : (
            <Fragment key={i}>
              <DiffSide cell={r.left} first />
              <DiffSide cell={r.right} />
            </Fragment>
          ),
        )}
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

/** 部品の種類を示す色付きアイコン */
export function KindIcon({ kind, size, className }: { kind: ComponentKind; className?: string } & VariantProps<typeof kindIconVariants>) {
  const Icon = KIND_ICON[kind]
  return (
    <span data-kind={kind} className={cn(kindIconVariants({ size }), className)}>
      <Icon strokeWidth={1.9} aria-hidden="true" />
    </span>
  )
}

/** 部品の種類のアイコンと名前(文中の小さな表示)。部品がなければ ID のまま */
export function CompName({ model, id }: { model: Model; id: string }) {
  const c = model.components.get(id)
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {c && <KindGlyph kind={c.kind} size={12} />}
      {c?.name ?? id}
    </span>
  )
}

/** 枠のない種類アイコン(行やチップの中で使う) */
export function KindGlyph({ kind, size = 14, className }: { kind: ComponentKind; size?: number; className?: string }) {
  const Icon = KIND_ICON[kind]
  return (
    <span data-kind={kind} className={cn("inline-flex flex-none text-kind", className)}>
      <Icon size={size} strokeWidth={2} aria-hidden="true" />
    </span>
  )
}

const METHOD_TONE: Record<string, string> = { GET: "text-primary", POST: "text-new", PUT: "text-new", PATCH: "text-new", DELETE: "text-err" }

export function Method({ method }: { method: string }) {
  return (
    <span className={cn("inline-block h-5 w-12 flex-none rounded-sm border border-line bg-soft text-center font-mono text-2xs leading-4.5 font-semibold text-muted-foreground", METHOD_TONE[method])}>
      {method}
    </span>
  )
}

export const chipsClass = "flex min-w-0 flex-wrap gap-1.5"

// チップの中の題や識別子は省略せず、長ければチップの中で折り返す(… で切ると何を指すか読めない)
const chipClass = "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-xs"
const chipButtonClass = "h-auto min-h-6 max-w-full justify-start gap-1.5 py-0.5 text-left font-normal whitespace-normal text-foreground shadow-none"

/** チップの中身: 種類のアイコン、ID、タイトル */
function RefContent({ model, id, idOnly }: { model: Model; id: string; idOnly?: boolean }) {
  const ref = model.refs.get(id)!
  const kind = ref.kind === "component" ? model.components.get(id)?.kind : undefined
  const titled = !idOnly && ref.title && KIND[ref.kind].titled
  const ep = ref.kind === "endpoint" ? model.endpoints.get(id) : undefined
  return (
    <>
      {kind && <KindGlyph kind={kind} size={12} />}
      {ep ? (
        <>
          <span className={cn("flex-none font-mono text-2xs font-semibold", METHOD_TONE[ep.method] ?? "text-muted-foreground")}>{ep.method}</span>
          <code className="min-w-0 wrap-anywhere">{ep.path}</code>
        </>
      ) : (
        <span className={cn(titled ? "flex-none font-mono text-2xs text-muted-foreground" : "min-w-0")}>{ref.label}</span>
      )}
      {titled && <span className="min-w-0">{ref.title}</span>}
    </>
  )
}

/**
 * 押すと別のビューへ移る印。同じ画面の中で選択やフォーカスが変わるだけのものには付けない
 * (外へ飛ぶように見える矢印は、ページが切り替わるときだけに使う)。
 */
export function LeavesView({ id, className }: { id: string; className?: string }) {
  const { model } = useSpecData()
  const { view } = useUI()
  const target = model.refs.get(id)?.view
  if (!target || target === view) return null
  return <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" className={cn("flex-none text-faint transition-colors group-hover/leave:text-ink", className)} />
}

/**
 * IDで別の要素へ移動するチップ。ストーリーやフローはタイトルも出す。
 * 参照先がなければ警告色で出す。
 */
export function RefChip({ id, idOnly }: { id: string; idOnly?: boolean }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = model.refs.get(id)
  const table = columnTable(model, id)
  if (!ref && table)
    return (
      <Button variant="outline" size="xs" data-copy={table} className={chipButtonClass} onClick={() => go(table)}>
        <Database size={12} aria-hidden="true" className="flex-none text-faint" />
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
    <HoverCard>
      <HoverCardTrigger render={<Button variant="outline" size="xs" data-copy={id} className={cn(chipButtonClass, "group/leave")} onClick={() => go(id)} />}>
        <RefContent model={model} id={id} idOnly={idOnly} />
        <LeavesView id={id} className="-mr-0.5" />
      </HoverCardTrigger>
      <HoverCardContent>
        <RefSummary id={id} />
      </HoverCardContent>
    </HoverCard>
  )
}

/** 入れ子のフィールドを名前と型だけで小さく並べる(インスペクタや概要のカード用) */
export function MiniFields({ fields }: { fields: { name: string; type: string; fields?: { name: string; type: string; fields?: unknown[] }[] }[] }) {
  return (
    <ul className="grid gap-0.5">
      {fields.map((f) => (
        <li key={f.name}>
          <div className="flex items-baseline gap-2 text-xs">
            <code className="font-medium">{f.name}</code>
            <code className="min-w-0 wrap-anywhere text-faint">{f.type}</code>
          </div>
          {f.fields && f.fields.length > 0 && (
            <div className="mt-0.5 mb-1 ml-1 border-l border-line pl-2.5">
              <MiniFields fields={f.fields as typeof fields} />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

/** 要素の概要。ホバーカードの中身 */
export function RefSummary({ id }: { id: string }) {
  const { model } = useSpecData()
  const ref = model.refs.get(id)
  if (!ref) return null
  const idLine = <div className="mb-1 font-mono text-2xs text-faint">{id}</div>
  const title = (t: ReactNode) => <div className="text-sm font-semibold">{t}</div>
  const body = (t?: string) => t && <p className="mt-1.5 text-xs text-muted-foreground">{t}</p>
  switch (ref.kind) {
    case "component": {
      const c = model.components.get(id)!
      return (
        <>
          <div className="flex items-center gap-2.5">
            <KindIcon kind={c.kind} size="sm" />
            <div className="min-w-0">
              {title(c.name)}
              {c.tech && <code className="block text-2xs text-faint">{c.tech}</code>}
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
          <div className="flex items-center gap-2">
            <Method method={e.method} />
            <code className="min-w-0 text-sm font-medium wrap-anywhere">{e.path}</code>
          </div>
          {body(e.summary)}
          {e.response.fields.length > 0 && (
            <div className="mt-2.5 border-t border-line pt-2">
              <MiniFields fields={e.response.fields} />
            </div>
          )}
        </>
      )
    }
    case "table":
    case "bucket": {
      const t = model.tables.get(id)!
      return (
        <>
          {title(t.name)}
          {"file" in t && t.file && <code className="block text-2xs text-faint">{t.file}</code>}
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

/** チップと同じ大きさの文字(「+2」など) */
export function ChipText({ children }: { children: ReactNode }) {
  return <span className={cn(chipClass, "text-muted-foreground")}>{children}</span>
}

/** RefChip と同じ見た目の、押せない版(ボタンの行の中で使う) */
export function RefTag({ id, idOnly }: { id: string; idOnly?: boolean }) {
  const { model } = useSpecData()
  const ref = model.refs.get(id)
  if (!ref && columnTable(model, id))
    return (
      <span className={cn(chipClass, "text-foreground")}>
        <Database size={12} aria-hidden="true" className="flex-none text-faint" />
        <code className="min-w-0 wrap-anywhere">{id}</code>
      </span>
    )
  if (!ref) return <span className={cn(chipClass, "border-mod text-mod")}>{id}</span>
  return (
    <span className={cn(chipClass, "text-foreground")} title={ref.title ?? ref.label}>
      <RefContent model={model} id={id} idOnly={idOnly} />
    </span>
  )
}

/** アイコンだけのボタン。名前はツールチップで出す。 */
export function IconButton({ label, shortcut, onClick, children, pressed, side = "bottom" }: { label: string; shortcut?: string; onClick?: () => void; children: ReactNode; pressed?: boolean; side?: "top" | "bottom" }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} aria-pressed={pressed} />}>{children}</TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

export function CopyButton({ text, label = "コピー" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <IconButton
      label={done ? "コピーしました" : label}
      onClick={() => {
        const ok = () => {
          setDone(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setDone(false), 1500)
        }
        void copyText(text).then((done) => done && ok())
      }}
    >
      {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </IconButton>
  )
}
