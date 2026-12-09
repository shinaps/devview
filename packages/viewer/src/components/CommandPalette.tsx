import { useMemo, useState } from "react"
import { Braces, CircleHelp, Copy, Database, Hash, Lightbulb, Users, Workflow, Zap } from "lucide-react"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { docText, jumpToHeading, outline } from "../lib/doc"
import { KIND, type RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"
import { copyText } from "../lib/clipboard"

/** 検索に出す種類と並び(ゾーンは出さない)。部品は種類ごとのアイコンで出す */
const KIND_ICON2 = { component: Workflow, story: Users, flow: Workflow, endpoint: Braces, table: Database, bucket: Database, decision: Lightbulb, impact: Zap, question: CircleHelp }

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
  const { go } = useUI()
  const heads = outline(docText(model.spec))
  // 移れるのは文書に部品がある要素だけ(go は文書の中の部品へ送るので、部品のない要素を出すと押しても何も起きない)。開くたびに文書から拾い直す
  const placed = useMemo(() => (open ? new Set([...document.querySelectorAll("main [data-ref]")].map((e) => e.getAttribute("data-ref"))) : new Set<string | null>()), [open])
  const groups = (Object.keys(KIND_ICON2) as RefKind[]).map((kind) => ({
    kind,
    label: KIND[kind].label,
    items: [...model.refs.values()].filter((r) => r.kind === kind && placed.has(r.id)),
  }))
  const [q, setQ] = useState("")
  const run = (value: string) => {
    onOpenChange(false)
    setQ("")
    if (value.startsWith("head:")) jumpToHeading(Number(value.slice(5)))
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
        <CommandInput value={q} onValueChange={setQ} aria-label="検索" placeholder="見出し、部品、API、ストーリーを検索…" />
        <CommandList>
          <CommandEmpty>見つかりません</CommandEmpty>
          {heads.length > 0 && (
            <CommandGroup heading="見出し">
              {heads.map((h, i) => (
                <CommandItem key={i} value={`head:${i}`} keywords={[h.text]} onSelect={run}>
                  <Hash size={15} strokeWidth={1.75} aria-hidden="true" />
                  <Hi text={h.text} q={q} />
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {groups.map((g) =>
            g.items.length ? (
              <CommandGroup key={g.kind} heading={g.label}>
                {g.items.map((r) => {
                  const comp = g.kind === "component" ? model.components.get(r.id) : undefined
                  const Icon = KIND_ICON2[g.kind as keyof typeof KIND_ICON2]
                  const text = KIND[r.kind].titled ? `${r.label} ${r.title ?? ""}` : r.label
                  return (
                    <CommandItem key={r.id} value={`ref:${r.id}`} keywords={[text, r.id, r.title ?? ""]} onSelect={run}>
                      {comp ? <KindGlyph kind={comp.kind} size={15} className="[&_svg]:text-kind!" /> : <Icon size={15} strokeWidth={1.75} aria-hidden="true" />}
                      <span className="min-w-0">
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
