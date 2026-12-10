import { useMemo, useState } from "react"
import { Braces, CircleHelp, Copy, Database, Hash, Layers, Lightbulb, TextSearch, Users, Workflow, Zap } from "lucide-react"
import { DIAGRAM_ICON } from "../doc/BoxDiagrams"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { jumpToHeading, outline } from "../lib/doc"
import { KIND, type RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"
import { copyText } from "../lib/clipboard"
import { reveal } from "@/lib/utils"
import { openView } from "./ViewModal"

/** 要素のデータに書いた文字すべて(手順のラベル・説明、項目の名前・説明、列名など)。名前だけで引くと、文書に出ている文で探して「見つかりません」になる */
function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") {
    if (v.trim()) out.push(v)
  }
  else if (Array.isArray(v)) v.forEach((x) => texts(x, out))
  else if (v && typeof v === "object") Object.values(v).forEach((x) => texts(x, out))
  return out
}

/** 本文の文字をまとめる単位(段落・項目・表のセル・囲み)。カードは要素として引けるので、ここでは拾わない */
const BLOCK = "p, li, td, th, blockquote, figcaption, dt, dd, pre"
/** 本文の候補を、出す数の上限 */
const MAX_TEXT = 20

/** 文書に出ている地の文の、探せる単位ごとの文字 */
function docTexts(): { el: HTMLElement; text: string }[] {
  const out = new Map<HTMLElement, string>()
  const root = document.querySelector("main article")
  if (!root) return []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const p = n.parentElement
    // 図の中の文字(状態遷移図の状態・きっかけ、線のラベル)も拾う。部品の箱は要素(data-ref)として上で引ける
    if (!p || !n.textContent?.trim() || p.closest("[data-ref], [data-heading], button, nav, [aria-hidden='true']")) continue
    const el = p.closest<HTMLElement>(BLOCK) ?? p
    if (!out.has(el)) out.set(el, (el.textContent ?? "").replace(/\s+/g, " ").trim())
  }
  return [...out].map(([el, text]) => ({ el, text }))
}

/** 検索に出す種類と並び(ゾーンは出さない)。部品は種類ごとのアイコンで出す */
const KIND_ICON2 = { component: Workflow, story: Users, flow: Workflow, endpoint: Braces, table: Database, bucket: Database, decision: Lightbulb, impact: Zap, question: CircleHelp, view: Layers, ...DIAGRAM_ICON }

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
  const heads = outline(model)
  // 移れるのは文書に部品がある要素だけ(go は文書の中の部品へ送るので、部品のない要素を出すと押しても何も起きない)。開くたびに文書から拾い直す
  const placed = useMemo(() => (open ? new Set([...document.querySelectorAll("main [data-ref]")].map((e) => e.getAttribute("data-ref"))) : new Set<string | null>()), [open])
  const groups = (Object.keys(KIND_ICON2) as RefKind[]).map((kind) => ({
    kind,
    label: KIND[kind].label,
    // 図(view)は文書に置かず段階に添付して見せるので、置いた所の有無で絞らない(選ぶとモーダルで開く)
    items: [...model.refs.values()].filter((r) => r.kind === kind && (kind === "view" || placed.has(r.id))),
  }))
  const body = useMemo(() => (open ? docTexts() : []), [open])
  const [q, setQ] = useState("")
  const needle = q.trim().toLowerCase()
  // 候補の値は本文の中の位置で決める(打つたびに並びが変わっても、同じ値の候補の文字が変わらないように。cmdk は値ごとに最初の文字を覚える)
  const hits = needle ? body.map((b, i) => ({ ...b, i })).filter((b) => b.text.toLowerCase().includes(needle)).slice(0, MAX_TEXT) : []
  const run = (value: string) => {
    onOpenChange(false)
    setQ("")
    if (value.startsWith("head:")) jumpToHeading(Number(value.slice(5)))
    else if (value.startsWith("txt:")) {
      const el = body[Number(value.slice(4))]?.el
      reveal(el, "center")
      el?.animate([{ backgroundColor: "var(--color-primary-soft)" }, { backgroundColor: "transparent" }], { duration: 1600, easing: "ease-out" })
    }
    else if (value === "act:copy") void copyText(JSON.stringify(model.spec, null, 2))
    else if (model.refs.get(value.slice(4))?.kind === "view") openView(value.slice(4))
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
        <CommandInput value={q} onValueChange={setQ} aria-label="検索" placeholder="見出し・部品・API・本文の文字を検索" />
        <CommandList>
          <CommandEmpty>見つかりません</CommandEmpty>
          {heads.length > 0 && (
            <CommandGroup heading="見出し">
              {heads.map((h, i) => (
                <CommandItem key={i} value={`head:${i}`} keywords={[h.text]} onSelect={run}>
                  <Hash strokeWidth={1.75} aria-hidden="true" />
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
                  // 図(view)は、ID の並びで見せる要素の中身の文でも引けるようにする(スナップショットの列名などは図のデータそのものに入っている)
                  const view = g.kind === "view" ? model.spec.views.find((v) => v.id === r.id) : undefined
                  const more = texts([model.raw.get(r.id), ...(view?.ids ?? []).map((id) => model.raw.get(id))])
                  // 名前に当たらず中身の文に当たったときは、当たった文を下に出す(なぜ候補に出たのか分かるように)
                  const inner = needle && !`${text} ${r.id}`.toLowerCase().includes(needle) ? more.find((t) => t.toLowerCase().includes(needle)) : undefined
                  return (
                    <CommandItem key={r.id} value={`ref:${r.id}`} keywords={[text, r.id, r.title ?? "", ...more]} onSelect={run} className="h-auto min-h-9 py-1.5">
                      {comp ? <KindGlyph kind={comp.kind} className="[&_svg]:text-kind!" /> : <Icon strokeWidth={1.75} aria-hidden="true" />}
                      <span className="grid min-w-0">
                        <Hi text={text} q={q} />
                        {inner && (
                          <span data-hit-text className="text-sm text-muted-foreground">
                            <Hi text={inner} q={q} />
                          </span>
                        )}
                      </span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : null,
          )}
          {hits.length > 0 && (
            <CommandGroup heading="本文">
              {hits.map((h) => (
                <CommandItem key={h.i} value={`txt:${h.i}`} keywords={[h.text]} onSelect={run} className="h-auto min-h-9 py-1.5">
                  <TextSearch strokeWidth={1.75} aria-hidden="true" />
                  {/* 文は切らずに全部出す(… で切ると、どの文か読み分けられない) */}
                  <span data-hit-text className="min-w-0 text-sm">
                    <Hi text={h.text} q={q} />
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="操作">
            <CommandItem value="act:copy" keywords={["スペックのJSONをコピー", "copy json"]} onSelect={run}>
              <Copy strokeWidth={1.75} aria-hidden="true" />
              <Hi text="スペックのJSONをコピー" q={q} />
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
