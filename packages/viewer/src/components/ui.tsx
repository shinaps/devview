import type { ChangeKind, ComponentKind } from "@specview/schema"
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip"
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
import { useState, type ReactNode } from "react"
import { CHANGE_LABEL, type View } from "../lib/model"
import { useSpec } from "../lib/store"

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

export function ChangeDot({ change }: { change?: ChangeKind }) {
  return <span className="dot" data-change={change ?? "none"} aria-hidden="true" />
}

export function Change({ change, quiet }: { change?: ChangeKind; quiet?: boolean }) {
  if (!change) return quiet ? null : <span className="change">既存</span>
  return (
    <span className="pill change-pill" data-change={change}>
      {CHANGE_LABEL[change]}
    </span>
  )
}

/** IDで別の要素へ移動するチップ。参照先がなければ警告色で出す。 */
export function RefChip({ id, full }: { id: string; full?: boolean }) {
  const { model, go } = useSpec()
  const ref = model.refs.get(id)
  if (!ref)
    return (
      <span className="chip" data-bad title="参照先が見つかりません">
        {id}
      </span>
    )
  const kind = ref.kind === "component" ? model.spec.components.find((c) => c.id === id)!.kind : undefined
  const Icon = kind ? KIND_ICON[kind] : null
  return (
    <button type="button" className="chip" onClick={() => go(id)} title={ref.title}>
      {Icon && (
        <span className="chip-icon" data-kind={kind}>
          <Icon size={12} strokeWidth={2} aria-hidden="true" />
        </span>
      )}
      <span className={ref.kind === "endpoint" ? "mono" : undefined}>{ref.label}</span>
      {full && ref.title && ref.kind !== "endpoint" && <span className="chip-title">{ref.title}</span>}
    </button>
  )
}

export function IconButton({ label, shortcut, onClick, children, pressed }: { label: string; shortcut?: string; onClick?: () => void; children: ReactNode; pressed?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<button type="button" className="icon-btn" onClick={onClick} aria-pressed={pressed} />}>{children}</TooltipTrigger>
      <TooltipContent className="tooltip" side="bottom">
        {label}
        {shortcut && <TooltipShortcut className="kbd">{shortcut}</TooltipShortcut>}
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

export function SectionHead({ icon: Icon, title, count, children }: { icon?: LucideIcon; title: string; count?: number; children?: ReactNode }) {
  return (
    <div className="section-head">
      {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden="true" />}
      <span>{title}</span>
      {count !== undefined && <span className="count">{count}</span>}
      {children && <span className="section-tools">{children}</span>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
