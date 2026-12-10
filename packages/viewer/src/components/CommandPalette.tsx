import { useMemo, useState } from "react"
import { viewTables } from "@shinaps/devview-schema"
import { Braces, CircleHelp, Copy, Database, Hash, Layers, Lightbulb, TextSearch, Users, Workflow, Zap } from "lucide-react"
import { DIAGRAM_ICON } from "../doc/BoxDiagrams"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { jumpToHeading, outline } from "../lib/doc"
import { KIND, type Model, type RefKind } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"
import { copyText } from "../lib/clipboard"
import { land } from "../lib/land"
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

/** 要素の ID だけの値と、文の中の [[ID]] を、画面に出す名前にする(内部の ID を検索の候補にそのまま出さない) */
function shown(t: string, model: Model): string {
  const name = (id: string) => refName(model, id)
  return name(t.trim()) ?? t.replace(/\[\[([^\]]+)\]\]/g, (m, id: string) => name(id) ?? m)
}

/** 要素の画面に出す名前(題のある種類は「ID 題」) */
function refName(model: Model, id: string): string | undefined {
  const ref = model.refs.get(id)
  return ref ? (KIND[ref.kind].titled && ref.title ? `${ref.label} ${ref.title}` : ref.label) : undefined
}

/** 本文の文字をまとめる単位(段落・項目・表のセル・囲み)。カードは要素として引けるので、ここでは拾わない */
const BLOCK = "p, li, td, th, blockquote, figcaption, dt, dd, pre"
/** 本文の候補を、出す数の上限 */
const MAX_TEXT = 20

/**
 * 本文の候補の所属: 節の見出し(その前にある最後の目次の見出し)、図の中の文字ならその要素の名前(ER 図のテーブルなど)、
 * 表のセルなら行の1列目の文字。候補が「本文」とだけ並ぶと、同じ語を含む文のどれがどこの文か読み分けられない
 */
function whereOf(el: HTMLElement, heads: HTMLElement[], name: (id: string) => string | undefined): string {
  const head = heads.filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
  const owner = el.closest("[data-copy]")?.getAttribute("data-copy")
  const parts = [head?.dataset.headingText ?? head?.textContent ?? "", (owner && name(owner)) || ""]
  const cell = el.closest("td, th")
  const first = cell?.parentElement?.firstElementChild
  if (cell && first && first !== cell) parts.push((first.textContent ?? "").replace(/\s+/g, " ").trim())
  return parts.filter(Boolean).join(" › ")
}

/** 文書に出ている地の文の、探せる単位ごとの文字 */
function docTexts(name: (id: string) => string | undefined): { el: HTMLElement; text: string; where: string }[] {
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
  const heads = [...root.querySelectorAll<HTMLElement>("[data-heading]")]
  return [...out].map(([el, text]) => ({ el, text, where: whereOf(el, heads, name) }))
}

/** 検索に出す種類と並び(ゾーンは出さない)。部品は種類ごとのアイコンで出す */
const KIND_ICON2 = { component: Workflow, story: Users, flow: Workflow, endpoint: Braces, table: Database, bucket: Database, decision: Lightbulb, impact: Zap, question: CircleHelp, view: Layers, ...DIAGRAM_ICON }

/** 部分一致で絞り込む(cmdk 既定のあいまい一致だと無関係な候補が残る)。 */
const filter = (_value: string, search: string, keywords?: string[]) => ((keywords ?? []).join("\n").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)

/**
 * 一致した部分を強調する。1つの span にまとめて返す(候補の行はグリッドやフレックスなので、文字と強調を並べて返すと、
 * それぞれが別の段になり、一致した語の前後で文が改行される)
 */
function Hi({ text, q }: { text: string; q: string }) {
  const i = q.trim() ? text.toLowerCase().indexOf(q.trim().toLowerCase()) : -1
  if (i < 0) return <span>{text}</span>
  const n = q.trim().length
  return (
    <span>
      {text.slice(0, i)}
      <mark className="bg-transparent font-semibold text-primary">{text.slice(i, i + n)}</mark>
      {text.slice(i + n)}
    </span>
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
  const body = useMemo(() => (open ? docTexts((id) => refName(model, id)) : []), [open, model])
  const [q, setQ] = useState("")
  const needle = q.trim().toLowerCase()
  // 候補の値は本文の中の位置で決める(打つたびに並びが変わっても、同じ値の候補の文字が変わらないように。cmdk は値ごとに最初の文字を覚える)
  const hits = needle ? body.map((b, i) => ({ ...b, i })).filter((b) => b.text.toLowerCase().includes(needle)).slice(0, MAX_TEXT) : []
  const run = (value: string) => {
    onOpenChange(false)
    setQ("")
    if (value.startsWith("head:")) jumpToHeading(Number(value.slice(5)))
    else if (value.startsWith("txt:")) {
      land(body[Number(value.slice(4))]?.el)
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
                  // 中身の文は、要素の ID だけの値(手順の from・to の「dlq」など)と文の中の [[ID]] を表示名にして出す。引くときは ID のままでも当たる
                  // 前の図を元に差だけを書いた図(base)は、元の図から引き継いだ列名でも引けるよう、差を重ねた後のテーブルも入れる
                  const raw = texts([model.raw.get(r.id), ...(view?.ids ?? []).map((id) => model.raw.get(id)), view?.base ? viewTables(model.spec, view) : undefined])
                  const more = raw.map((t) => shown(t, model))
                  // 名前に当たらず中身の文に当たったときは、当たった文を下に出す(なぜ候補に出たのか分かるように)
                  const inner = needle && !`${text} ${r.id}`.toLowerCase().includes(needle) ? more.find((t) => t.toLowerCase().includes(needle)) : undefined
                  return (
                    <CommandItem key={r.id} value={`ref:${r.id}`} keywords={[text, r.id, r.title ?? "", ...raw, ...more]} onSelect={run} className="h-auto min-h-9 py-1.5">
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
                  {/* 文は切らずに全部出す(… で切ると、どの文か読み分けられない)。上に所属(節・表の行)を添える */}
                  <span className="grid min-w-0">
                    {h.where && <span data-hit-where className="text-xs text-muted-foreground">{h.where}</span>}
                    <span data-hit-text className="text-sm">
                      <Hi text={h.text} q={q} />
                    </span>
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
