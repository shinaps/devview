import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandItemIcon, CommandList, CommandShortcut } from "@ui-sdk/react/command"
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog"
import { Braces, CircleHelp, Copy, Database, Lightbulb, Search, Users, Workflow } from "lucide-react"
import { VIEWS, type RefKind } from "../lib/model"
import { useSpec } from "../lib/store"
import { KIND_ICON, kbdClass, VIEW_META } from "./ui"

const groupLabelClass = "px-2.5 pt-2.5 pb-1 text-2xs font-medium text-faint"
const itemClass =
  "flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-base data-highlighted:bg-hover [&_svg]:flex-none [&_svg]:text-faint data-highlighted:[&_svg]:text-ink [&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-accent"
const shortcutClass = `${kbdClass} ml-auto`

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
      <DialogBackdrop className="fixed inset-0 z-60 bg-scrim transition-opacity duration-140 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent className="fixed top-[14vh] left-1/2 z-61 flex max-h-[64vh] w-[min(620px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-4xl border border-line bg-raised text-ink shadow-pop transition-[opacity,scale] duration-140 data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0">
        <DialogTitle className="sr-only">検索・移動</DialogTitle>
        <Command
          className="flex min-h-0 flex-col"
          onAction={(value) => {
            onOpenChange(false)
            if (value.startsWith("view:")) setView(value.slice(5) as never)
            else if (value === "act:copy") void navigator.clipboard.writeText(JSON.stringify(model.spec, null, 2)).catch(() => undefined)
            else go(value.slice(4))
          }}
        >
          <div className="flex items-center gap-2.5 border-b border-line px-4 text-faint">
            <Search size={16} aria-hidden="true" />
            <CommandInput className="h-12.5 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint" aria-label="検索" placeholder="部品、API、ストーリー、ビューを検索…" />
          </div>
          <CommandEmpty className="p-6 text-center text-md text-faint empty:hidden">見つかりません</CommandEmpty>
          <CommandList className="overflow-y-auto p-1.5">
            <CommandGroup>
              <CommandGroupLabel className={groupLabelClass}>ビュー</CommandGroupLabel>
              {VIEWS.map((v) => {
                const M = VIEW_META[v]
                return (
                  <CommandItem key={v} value={`view:${v}`} label={M.label} className={itemClass}>
                    <CommandItemIcon>
                      <M.icon size={15} strokeWidth={1.75} />
                    </CommandItemIcon>
                    {M.label}
                    <CommandShortcut className={shortcutClass}>{M.key}</CommandShortcut>
                  </CommandItem>
                )
              })}
            </CommandGroup>
            {groups.map((g) =>
              g.items.length ? (
                <CommandGroup key={g.kind}>
                  <CommandGroupLabel className={groupLabelClass}>{g.label}</CommandGroupLabel>
                  {g.items.map((r) => {
                    const Icon = g.kind === "component" ? KIND_ICON[model.spec.components.find((c) => c.id === r.id)!.kind] : KIND_ICON2[g.kind as keyof typeof KIND_ICON2]
                    const text = r.kind === "component" || r.kind === "endpoint" || r.kind === "table" ? r.label : `${r.label} ${r.title ?? ""}`
                    return (
                      <CommandItem key={r.id} value={`ref:${r.id}`} label={text} keywords={[r.id, r.title ?? ""]} className={itemClass}>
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
              <CommandGroupLabel className={groupLabelClass}>操作</CommandGroupLabel>
              <CommandItem value="act:copy" label="スペックのJSONをコピー" className={itemClass}>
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
