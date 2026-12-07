import type { ChangeKind, ComponentKind } from "@specview/schema"
import {
  AppWindow,
  Archive,
  Bot,
  Box,
  Braces,
  Check,
  Copy,
  Cpu,
  Database,
  DatabaseZap,
  FileJson,
  Globe,
  KeyRound,
  ListOrdered,
  Monitor,
  Network,
  Sparkles,
  SquareTerminal,
  Users,
  Workflow,
  BookOpen,
  type LucideIcon,
} from "lucide-react"
import { useState, type ComponentProps, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card as UICard, CardFooter, CardHeader, CardTitle as UICardTitle } from "@/components/ui/card"
import { Kbd } from "@/components/ui/kbd"
import { Table, TableBody } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { CHANGE_LABEL, type View } from "../lib/model"
import { useSpec } from "../lib/store"

export { cn }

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

export const VIEW_META: Record<View, { label: string; icon: LucideIcon; key: string }> = {
  overview: { label: "概要と構成", icon: Network, key: "1" },
  stories: { label: "ストーリー", icon: Users, key: "2" },
  flows: { label: "フロー", icon: Workflow, key: "3" },
  api: { label: "API", icon: Braces, key: "4" },
  data: { label: "データ", icon: Database, key: "5" },
  system: { label: "仕組み", icon: BookOpen, key: "6" },
}

/* ---------- ページの骨組み ---------- */

export function Page({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="max-w-[1160px] animate-page-in px-10 pt-9 pb-24 motion-reduce:animate-none max-md:px-4 max-md:pt-5 max-md:pb-12">
      <header className="mb-6">
        <h1 className="text-3xl leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[70ch] text-xl text-muted-foreground">{sub}</p>}
      </header>
      {children}
    </div>
  )
}

export function SectionHead({ icon: Icon, title, count, children }: { icon?: LucideIcon; title: string; count?: number; children?: ReactNode }) {
  return (
    <div className="mt-10 mb-3 flex items-center gap-2 text-md font-semibold">
      {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="text-faint" />}
      <span>{title}</span>
      {count !== undefined && <span className="font-normal text-faint">{count}</span>}
      {children && <span className="ml-auto inline-flex items-center gap-2 font-normal">{children}</span>}
    </div>
  )
}

/** 枠付きのリスト。子(行)の間に罫線を引く。 */
export function List({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(listClass, className)} {...props} />
}
export const listClass = "divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel shadow-xs"

export const rowClass = (opts: { interactive?: boolean } = {}) =>
  cn(
    "grid w-full min-h-12 grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-4 px-4.5 py-3 text-left text-base leading-[1.55] max-md:grid-cols-[40px_minmax(0,1fr)]",
    opts.interactive && "cursor-pointer hover:bg-hover focus-visible:-outline-offset-2 aria-pressed:bg-primary-soft aria-selected:bg-primary-soft",
  )

/** リストの1行。onClick があればボタンになる。 */
export function Row({ className, onClick, selected, ...props }: { className?: string; onClick?: () => void; selected?: boolean; children: ReactNode; "data-ref"?: string }) {
  if (onClick) return <button type="button" className={cn(rowClass({ interactive: true }), className)} aria-pressed={selected} onClick={onClick} {...props} />
  return <div className={cn(rowClass(), className)} {...props} />
}

type Tone = "error" | "warn"
const TONE_TEXT: Record<Tone, string> = { error: "text-err", warn: "text-mod" }

export function RowId({ tone, className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex items-center font-mono text-xs text-muted-foreground", tone && TONE_TEXT[tone], className)}>{children}</span>
}

export function RowSide({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex max-w-[280px] flex-wrap justify-end gap-1 max-md:col-start-2 max-md:max-w-full max-md:justify-start", className)}>{children}</span>
}

export const emptyClass = "p-3.5 text-md text-faint"

export function Card({ className, current, ...props }: ComponentProps<"div"> & { current?: boolean }) {
  return <UICard className={cn("mb-5", current && "border-primary-ring shadow-[0_0_0_3px_var(--color-primary-soft)]", className)} aria-current={current || undefined} {...props} />
}

/** カードの見出し。onClick があればボタンになる。 */
export function CardHead({ onClick, children }: { onClick?: () => void; children: ReactNode }) {
  if (onClick)
    return (
      <CardHeader className="p-0">
        <button type="button" className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-4.5 py-3.5 text-left hover:bg-hover [&>svg]:text-faint" onClick={onClick}>
          {children}
        </button>
      </CardHeader>
    )
  return <CardHeader className="[&>svg]:text-faint">{children}</CardHeader>
}

export function CardTitle({ mono, children }: { mono?: boolean; children: ReactNode }) {
  return <UICardTitle className={cn(mono && "font-mono")}>{children}</UICardTitle>
}

export function CardFoot({ children }: { children: ReactNode }) {
  return <CardFooter>{children}</CardFooter>
}

/** フィールド表。罫線と、変更のある行の左端の色を持つ。 */
export function FieldTable({ children }: { children: ReactNode }) {
  return (
    <Table
      className={cn(
        "md:[&_td:first-child]:whitespace-nowrap [&_td:last-child]:min-w-[10em]",
        "[&_tr[data-change=new]_td:first-child]:shadow-[inset_2px_0_var(--color-new)] [&_tr[data-change=modified]_td:first-child]:shadow-[inset_2px_0_var(--color-mod)]",
      )}
    >
      <TableBody>{children}</TableBody>
    </Table>
  )
}

export function FieldName({ children }: { children: ReactNode }) {
  return <code className="font-medium break-normal">{children}</code>
}

export function FieldType({ children }: { children: ReactNode }) {
  return <code className="break-normal whitespace-nowrap text-muted-foreground">{children}</code>
}

/** チェックボックス風の箇条書き(受け入れ条件など) */
export function Checks({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("grid gap-0.75", className)}>
      {items.map((a) => (
        <li key={a} className="flex gap-2 text-md text-muted-foreground before:mt-1 before:size-[11px] before:flex-none before:rounded-[3px] before:border-[1.25px] before:border-line-2 before:content-['']">
          {a}
        </li>
      ))}
    </ul>
  )
}

/* ---------- 小さな部品 ---------- */

export function Tag({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Badge variant="secondary" className={cn("flex-none", className)}>
      <span className="truncate">{children}</span>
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

/** 新規・変更はピル。既存は quiet でなければ「既存」と小さく出す。 */
export function Change({ change, quiet, className }: { change?: ChangeKind; quiet?: boolean; className?: string }) {
  if (!change) return quiet ? null : <span className={cn("inline-flex items-center text-xs whitespace-nowrap text-muted-foreground", className)}>既存</span>
  return <Pill change={change} className={className} />
}

/** 部品の種類を示す色付きアイコン */
export function KindIcon({ kind, size = 28, iconSize = 15, className }: { kind: ComponentKind; size?: number; iconSize?: number; className?: string }) {
  const Icon = KIND_ICON[kind]
  return (
    <span data-kind={kind} className={cn("grid flex-none place-items-center rounded-lg border border-kind/30 bg-kind/12 text-kind", className)} style={{ width: size, height: size }}>
      <Icon size={iconSize} strokeWidth={1.9} />
    </span>
  )
}

const METHOD_TONE: Record<string, string> = { GET: "text-primary", POST: "text-new", PUT: "text-new", PATCH: "text-new", DELETE: "text-err" }

export function Method({ method }: { method: string }) {
  return (
    <span className={cn("inline-block w-11.5 flex-none rounded-sm border border-line bg-soft text-center font-mono text-3xs leading-5 font-semibold text-muted-foreground", METHOD_TONE[method])}>{method}</span>
  )
}

export const chipsClass = "flex flex-wrap gap-1"

const chipClass = "inline-flex h-6 max-w-full items-center gap-1.25 overflow-hidden rounded-md border border-line bg-panel px-2 text-xs whitespace-nowrap"
const chipButtonClass = "max-w-full justify-start gap-1.25 overflow-hidden font-normal text-foreground shadow-none"

/** IDで別の要素へ移動するチップ。参照先がなければ警告色で出す。 */
export function RefChip({ id, full }: { id: string; full?: boolean }) {
  const { model, go } = useSpec()
  const ref = model.refs.get(id)
  if (!ref)
    return (
      <span className={cn(chipClass, "border-mod text-mod")} title="参照先が見つかりません">
        <span className="truncate">{id}</span>
      </span>
    )
  const kind = ref.kind === "component" ? model.spec.components.find((c) => c.id === id)!.kind : undefined
  const Icon = kind ? KIND_ICON[kind] : null
  return (
    <Button variant="outline" size="xs" className={chipButtonClass} onClick={() => go(id)} title={ref.title}>
      {Icon && (
        <span className="inline-flex flex-none text-kind" data-kind={kind}>
          <Icon size={12} strokeWidth={2} aria-hidden="true" />
        </span>
      )}
      <span className={cn("truncate", ref.kind === "endpoint" ? "font-mono text-[0.89em]" : "flex-none")}>{ref.label}</span>
      {full && ref.title && ref.kind !== "endpoint" && <span className="truncate text-muted-foreground">{ref.title}</span>}
    </Button>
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
  return (
    <IconButton
      label={done ? "コピーしました" : label}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setDone(true)
            setTimeout(() => setDone(false), 1500)
          },
          () => undefined,
        )
      }
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </IconButton>
  )
}
