import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandShortcut,
} from "@ui-sdk/react/command"
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog"
import { Braces, CircleHelp, Copy, Database, Lightbulb, Search, Users, Workflow } from "lucide-react"
import { VIEWS, type RefKind } from "../lib/model"
import { useSpec } from "../lib/store"
import { KIND_ICON, VIEW_META } from "./ui"

const KIND_LABEL: Partial<Record<RefKind, string>> = {
  component: "部品",
  story: "ストーリー",
  flow: "フロー",
  endpoint: "API",
  table: "データ",
  decision: "判断",
  question: "未決事項",
}
const KIND_ICON2 = { story: Users, flow: Workflow, endpoint: Braces, table: Database, decision: Lightbulb, question: CircleHelp }

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { model, setView, go } = useSpec()
  const groups = Object.entries(KIND_LABEL).map(([kind, label]) => ({
    kind: kind as RefKind,
    label,
    items: [...model.refs.values()].filter((r) => r.kind === kind),
  }))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="backdrop" />
      <DialogContent className="palette">
        <DialogTitle className="sr-only">検索・移動</DialogTitle>
        <Command
          onAction={(value) => {
            onOpenChange(false)
            if (value.startsWith("view:")) setView(value.slice(5) as never)
            else if (value === "act:copy") void navigator.clipboard.writeText(JSON.stringify(model.spec, null, 2)).catch(() => undefined)
            else go(value.slice(4))
          }}
        >
          <div className="palette-input">
            <Search size={16} aria-hidden="true" />
            <CommandInput aria-label="検索" placeholder="部品、API、ストーリー、ビューを検索…" />
          </div>
          <CommandEmpty className="palette-empty">見つかりません</CommandEmpty>
          <CommandList className="palette-list">
            <CommandGroup>
              <CommandGroupLabel className="palette-group">ビュー</CommandGroupLabel>
              {VIEWS.map((v) => {
                const M = VIEW_META[v]
                return (
                  <CommandItem key={v} value={`view:${v}`} label={M.label} className="palette-item">
                    <CommandItemIcon>
                      <M.icon size={15} strokeWidth={1.75} />
                    </CommandItemIcon>
                    {M.label}
                    <CommandShortcut className="kbd">{M.key}</CommandShortcut>
                  </CommandItem>
                )
              })}
            </CommandGroup>
            {groups.map((g) =>
              g.items.length ? (
                <CommandGroup key={g.kind}>
                  <CommandGroupLabel className="palette-group">{g.label}</CommandGroupLabel>
                  {g.items.map((r) => {
                    const Icon = g.kind === "component" ? KIND_ICON[model.spec.components.find((c) => c.id === r.id)!.kind] : KIND_ICON2[g.kind as keyof typeof KIND_ICON2]
                    const text = r.kind === "component" || r.kind === "endpoint" || r.kind === "table" ? r.label : `${r.label} ${r.title ?? ""}`
                    return (
                      <CommandItem key={r.id} value={`ref:${r.id}`} label={text} keywords={[r.id, r.title ?? ""]} className="palette-item">
                        <CommandItemIcon>
                          <Icon size={15} strokeWidth={1.75} />
                        </CommandItemIcon>
                        <span className="truncate">{text}</span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              ) : null,
            )}
            <CommandGroup>
              <CommandGroupLabel className="palette-group">操作</CommandGroupLabel>
              <CommandItem value="act:copy" label="スペックのJSONをコピー" className="palette-item">
                <CommandItemIcon>
                  <Copy size={15} strokeWidth={1.75} />
                </CommandItemIcon>
                スペックのJSONをコピー
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
