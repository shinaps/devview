import { useState } from "react"
import { Braces, CircleHelp, Copy, Database, Lightbulb, Users, Workflow, Zap } from "lucide-react"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { Kbd } from "@/components/ui/kbd"
import { viewsFor, type RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph, VIEW_META } from "./parts"
import { copyText } from "../lib/clipboard"

const KIND_LABEL: Partial<Record<RefKind, string>> = {
  component: "部品",
  story: "ストーリー",
  flow: "フロー",
  endpoint: "API",
  table: "データ",
  decision: "判断",
  impact: "気づきにくい影響",
  question: "未決事項",
}
const KIND_ICON2 = { story: Users, flow: Workflow, endpoint: Braces, table: Database, decision: Lightbulb, impact: Zap, question: CircleHelp }

/** 部分一致で絞り込む(cmdk 既定のあいまい一致だと無関係な候補が残る)。 */
const filter = (_value: string, search: string, keywords?: string[]) => ((keywords ?? []).join("\n").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)

/** 一致した部分を強調する */
function Hi({ text, q }: { text: string; q: string }) {
  const i = q.trim() ? text.toLowerCase().indexOf(q.trim().toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  const n = q.trim().length
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-transparent font-semibold text-primary">{text.slice(i, i + n)}</mark>
      {text.slice(i + n)}
    </>
  )
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { model } = useSpecData()
  const { setView, go } = useUI()
  const groups = Object.entries(KIND_LABEL).map(([kind, label]) => ({
    kind: kind as RefKind,
    label,
    items: [...model.refs.values()].filter((r) => r.kind === kind),
  }))
  const [q, setQ] = useState("")
  const run = (value: string) => {
    onOpenChange(false)
    setQ("")
    if (value.startsWith("view:")) setView(value.slice(5) as never)
    else if (value === "act:copy") void copyText(JSON.stringify(model.spec, null, 2))
    else go(value.slice(4))
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setQ("")
      }}
      title="検索・移動"
    >
      <Command loop filter={filter}>
        <CommandInput value={q} onValueChange={setQ} aria-label="検索" placeholder="部品、API、ストーリー、ビューを検索…" />
        <CommandList>
          <CommandEmpty>見つかりません</CommandEmpty>
          <CommandGroup heading="ビュー">
            {viewsFor(model.spec).map((v) => {
              const M = VIEW_META[v]
              return (
                <CommandItem key={v} value={`view:${v}`} keywords={[M.label]} onSelect={run}>
                  <M.icon size={15} strokeWidth={1.75} aria-hidden="true" />
                  <Hi text={M.label} q={q} />
                  <CommandShortcut>
                    <Kbd>{M.key}</Kbd>
                  </CommandShortcut>
                </CommandItem>
              )
            })}
          </CommandGroup>
          {groups.map((g) =>
            g.items.length ? (
              <CommandGroup key={g.kind} heading={g.label}>
                {g.items.map((r) => {
                  const comp = g.kind === "component" ? model.components.get(r.id) : undefined
                  const Icon = KIND_ICON2[g.kind as keyof typeof KIND_ICON2]
                  const text = r.kind === "component" || r.kind === "endpoint" || r.kind === "table" ? r.label : `${r.label} ${r.title ?? ""}`
                  return (
                    <CommandItem key={r.id} value={`ref:${r.id}`} keywords={[text, r.id, r.title ?? ""]} onSelect={run}>
                      {comp ? <KindGlyph kind={comp.kind} size={15} className="[&_svg]:text-kind!" /> : <Icon size={15} strokeWidth={1.75} aria-hidden="true" />}
                      <span className="min-w-0 truncate">
                        <Hi text={text} q={q} />
                      </span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : null,
          )}
          <CommandGroup heading="操作">
            <CommandItem value="act:copy" keywords={["スペックのJSONをコピー", "copy json"]} onSelect={run}>
              <Copy size={15} strokeWidth={1.75} aria-hidden="true" />
              <Hi text="スペックのJSONをコピー" q={q} />
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
