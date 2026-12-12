import { useMemo, useRef, useState } from "react"
import { flowScenes, viewTables } from "@shinaps/devview-schema"
import { Braces, CircleHelp, Copy, Database, FileCode, Hash, ImageDown, Layers, Lightbulb, TextSearch, Users, Workflow, Zap } from "lucide-react"
import { DIAGRAM_ICON } from "../doc/BoxDiagrams"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { jumpToHeading, outline } from "../lib/doc"
import { impactFacts, KIND, type RefKind } from "../lib/model"
import { refName, shown, texts } from "../lib/refIndex"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"
import { selectStep } from "./FlowSteps"
import { copyText } from "../lib/clipboard"
import { arrive, land, mark } from "../lib/land"
import { pushPlace } from "../lib/nav"
import { openView } from "./ViewModal"
import { expandFocus } from "../lib/overlay"
import { htmlSaveLabel, saveHtml, savePage } from "./SaveMenu"
import { otherPages } from "../lib/pages"

/** 本文の文字をまとめる単位(段落・項目・表のセル・引用と注記・コード)。カードは要素として引けるので、ここでは拾わない */
const BLOCK = "p, li, td, th, blockquote, figcaption, dt, dd, pre"
/** 本文の候補を、出す数の上限 */
const MAX_TEXT = 20

/**
 * 本文の候補の所属: 節の見出し(その前にある最後の目次の見出し)、図の中の文字ならその要素の名前(ER図のテーブルなど)、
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

/**
 * 文書に出ている地の文の、探せる単位ごとの文字。要素(isRef)の部品の中の文字は、要素の候補として引けるので拾わない。
 * レビューの注目点(R-n)のカードのように、data-ref があっても要素ではないカードの文字は拾う(拾わないと、カードの中の文がどこからも引けない)
 */
function docTexts(name: (id: string) => string | undefined, isRef: (id: string) => boolean): { el: HTMLElement; text: string; where: string }[] {
  const out = new Map<HTMLElement, string>()
  const root = document.querySelector("main article")
  if (!root) return []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const p = n.parentElement
    // 図の中の文字(状態遷移図の状態・きっかけ、線のラベル)も拾う。コンポーネントの箱は要素(data-ref)として上で引ける
    if (!p || !n.textContent?.trim() || p.closest("[data-heading], button, nav, [aria-hidden='true']")) continue
    const owner = p.closest<HTMLElement>("[data-ref]")?.dataset.ref
    if (owner && isRef(owner)) continue
    const el = p.closest<HTMLElement>(BLOCK) ?? p
    if (!out.has(el)) out.set(el, (el.textContent ?? "").replace(/\s+/g, " ").trim())
  }
  const heads = [...root.querySelectorAll<HTMLElement>("[data-heading]")]
  return [...out].map(([el, text]) => ({ el, text, where: whereOf(el, heads, name) }))
}

const NO_PAGES = { heads: [], texts: [] }

/** ほかのページの候補に添える、そのページの名前(右端に小さく) */
function PageName({ title }: { title?: string }) {
  if (!title) return null
  return (
    <span data-hit-page className="ml-auto flex-none pl-2 text-xs text-muted-foreground">
      {title}
    </span>
  )
}

/** 検索に出す種類と並び(ゾーンは出さない)。コンポーネントは種類ごとのアイコンで出す */
const KIND_ICON2 = {
  component: Workflow,
  story: Users,
  flow: Workflow,
  endpoint: Braces,
  table: Database,
  bucket: Database,
  decision: Lightbulb,
  impact: Zap,
  question: CircleHelp,
  view: Layers,
  ...DIAGRAM_ICON,
}

/**
 * 部分一致で絞り込む(cmdk 既定のあいまい一致だと無関係な候補が残る)。
 * 並びは、名前(keywords の頭の2つ: 名前と ID、見出しの文字)がちょうど同じ > 名前に含む > 説明・本文に含む。
 * 「ビューア」で、名前がビューアのコンポーネントより、説明に「ビューア」と出てくるだけのコンポーネントが上に来ないように(cmdk は群れの並びも、いちばん高い候補で決める)
 */
const filter = (value: string, search: string, keywords?: string[]) => {
  const q = search.trim().toLowerCase()
  const ks = (keywords ?? []).map((k) => k.toLowerCase())
  if (!ks.some((k) => k.includes(q))) return 0
  const names = value.startsWith("txt:") ? [] : ks.slice(0, 2)
  if (names.some((k) => k === q)) return 1
  if (names.some((k) => k.includes(q))) return 0.8
  return 0.5
}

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

/**
 * 手順の文に当たった手順図の候補を選んだとき、当たった手順を選んだ状態にして吹き出しを出し、光らせる(手順図のカードに着くだけだと、
 * 文は吹き出しにしか出ないので、何も書かれていない図に着いたように見える)。本文の手順図は縮図なので、手順図の口(selectStep)が大きく見る画面を開いて、その手順を選ぶ。
 * フォーカスは大きく見る画面の再生の操作のバーの、その区切りのボタンへ移す。区切った続きの図ではその手順の図が今の図になる。
 * カードへ送り終えてから選ぶ(閉じたときに、本文のそのカードに戻るように)。
 * 着いた先(検索を閉じたときにフォーカスを移す所)のカードを返す。手順図がなければ undefined(呼び手はカードへ移る)
 */
function goStep(id: string, scene: number): HTMLElement | undefined {
  const card = document.querySelector<HTMLElement>(`main [data-ref="${CSS.escape(id)}"]`)
  if (!card?.querySelector("[data-flow-steps]")) return undefined
  pushPlace(id)
  arrive(card, () => {
    selectStep(card, id, scene)
    // 大きく見る画面が開き、吹き出しが出て、見える所まで送り終える(位置が数フレーム止まる)のを待ってから、区切りのボタンへフォーカスを移して光らせる
    const find = () => document.querySelector<HTMLElement>(`[data-overlay] [data-stage][data-current] [data-bubble][data-side] > div:has([data-scene="${scene}"])`)
    let last = ""
    let still = 0
    let left = 180
    const look = () => {
      const el = find()
      const r = el?.getBoundingClientRect()
      const at = r ? `${Math.round(r.left)},${Math.round(r.top)}` : ""
      still = el && at === last ? still + 1 : 0
      last = at
      if (el && (still >= 6 || left <= 0)) {
        document.querySelector<HTMLElement>("[data-overlay] [data-player] [data-progress]")?.focus({ preventScroll: true })
        return mark(el)
      }
      if (left-- > 0) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  return card
}

/**
 * コンポーネントを選んだとき、本文の構成図の縮図の中にその箱があれば、縮図へ送ってから大きく見る画面を開き、その箱を枠に入れて光らせる(expandFocus)。
 * 本文の縮図で光らせるだけにしないのは、縮図は列の幅に縮めた図で、箱の名前や線のラベルが読める大きさでないことが多く、
 * 箱の説明やその箱が出てくる手順図・API(箱の吹き出し)も大きく見る画面にしか出ないため(手順を選んだときに大きく見る画面で見せる goStep と同じ考え)。
 * 先に縮図へ送るのは、閉じたときに本文のその図の所に戻るように。着いた先の縮図を返す。構成図の縮図になければ undefined(呼び手はカードへ移る)
 */
function goComp(id: string): HTMLElement | undefined {
  const box = [...document.querySelectorAll<HTMLElement>(`main [data-thumb] .react-flow__node-comp [data-ref="${CSS.escape(id)}"]`)].find((e) => !e.closest("[data-route]"))
  const thumb = box?.closest<HTMLElement>("[data-thumb]")
  if (!box || !thumb) return undefined
  pushPlace(id)
  arrive(box, () => expandFocus(box, id))
  return thumb
}

/** 検索で移った先にフォーカスを移す。フォーカスできない所(カード・見出し・段落)は、その間だけ tabindex="-1" を付ける */
function focusAt(el: HTMLElement) {
  if (!el.matches("a[href], button, input, select, textarea, [tabindex]")) {
    el.tabIndex = -1
    el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true })
  }
  // 送っている途中なので、フォーカスでは送らない
  el.focus({ preventScroll: true })
}

/**
 * 検索・移動。returnTo は開く前にフォーカスのあった所(Esc で閉じたときにそこへ戻す)。
 * Enter で移ったときは、移った先(部品・手順・見出し・段落)へフォーカスを移す(戻す所がないとフォーカスが body に落ち、Tab が文書の頭からになる)
 */
export function CommandPalette({ open, onOpenChange, returnTo }: { open: boolean; onOpenChange: (o: boolean) => void; returnTo?: { current: Element | null } }) {
  const { model, source, guide } = useSpecData()
  const htmlLabel = htmlSaveLabel(!!guide)
  const { go, openPage } = useUI()
  const heads = outline(model)
  // ほかのページの見出しと文(ページの名前を添えて出す)。ほかのページに置いた要素は go がそのページへ移ってから着く
  const others = open ? otherPages(model, (id) => refName(model, id)) : NO_PAGES
  // 移れるのは文書に部品がある要素だけ(go は文書の中の部品へ送るので、部品のない要素を出すと押しても何も起きない)。開くたびに文書から拾い直す
  const placed = useMemo(() => (open ? new Set([...document.querySelectorAll("main [data-ref]")].map((e) => e.getAttribute("data-ref"))) : new Set<string | null>()), [open])
  const pageOf = (id: string) => (placed.has(id) ? undefined : model.pages.find((p) => p.id === model.placements.get(id)))
  const groups = (Object.keys(KIND_ICON2) as RefKind[]).map((kind) => ({
    kind,
    label: KIND[kind].label,
    // 図(view)は文書に置かず段階に添付して見せるので、置いた所の有無で絞らない(選ぶとモーダルで開く)
    items: [...model.refs.values()].filter((r) => r.kind === kind && (kind === "view" || placed.has(r.id) || model.placements.has(r.id))),
  }))
  const body = useMemo(
    () =>
      open
        ? docTexts(
            (id) => refName(model, id),
            (id) => model.refs.has(id),
          )
        : [],
    [open, model],
  )
  // Enter で移った先(閉じたあとにフォーカスを移す)。Esc や外を押して閉じたときは null のまま
  const dest = useRef<HTMLElement | null>(null)
  const [q, setQ] = useState("")
  const needle = q.trim().toLowerCase()
  // 候補の値は本文の中の位置で決める(打つたびに並びが変わっても、同じ値の候補の文字が変わらないように。cmdk は値ごとに最初の文字を覚える)
  const hits = needle
    ? body
        .map((b, i) => ({ ...b, i }))
        .filter((b) => b.text.toLowerCase().includes(needle))
        .slice(0, MAX_TEXT)
    : []
  const pageHits = needle
    ? others.texts
        .map((b, i) => ({ ...b, i }))
        .filter((b) => b.text.toLowerCase().includes(needle))
        .slice(0, Math.max(0, MAX_TEXT - hits.length))
    : []
  const run = (value: string) => {
    dest.current = null
    onOpenChange(false)
    setQ("")
    if (value.startsWith("page:")) {
      const [kind, i] = value.slice(5).split(":")
      const x = (kind === "head" ? others.heads : others.texts)[Number(i)]
      if (x) openPage(x.page, x.id)
      return
    }
    const id = value.slice(4)
    const at = (sel: string) => document.querySelector<HTMLElement>(sel)
    if (value.startsWith("head:")) {
      const i = Number(value.slice(5))
      jumpToHeading(i)
      dest.current = document.querySelectorAll<HTMLElement>("main article [data-heading]")[i] ?? null
    } else if (value.startsWith("txt:")) {
      const el = body[Number(value.slice(4))]?.el
      // 本文の文は ID を持たないので、URL の # は変えずに履歴だけ積む(「戻る」で検索する前の位置へ戻れるように)
      if (el) pushPlace()
      land(el)
      dest.current = el ?? null
    } else if (value === "act:copy") void copyText(JSON.stringify(model.spec, null, 2))
    else if (value === "act:page") savePage()
    else if (value === "act:html") saveHtml()
    else if (model.refs.get(id)?.kind === "view") openView(id)
    else {
      const scene = stepHit(id)
      const seg = scene === undefined ? (model.refs.get(id)?.kind === "component" ? goComp(id) : undefined) : goStep(id, scene)
      if (seg) dest.current = seg
      else {
        go(id)
        dest.current = at(`main [data-ref="${CSS.escape(id)}"]`)
      }
    }
  }
  // 名前ではなく手順の文に当たった手順図なら、当たった手順の場面の番号(分岐の枝は、枝をまとめた場面)
  const stepHit = (id: string): number | undefined => {
    const flow = model.flows.get(id)
    const ref = model.refs.get(id)
    if (!flow || !needle || !ref || `${ref.label} ${ref.title ?? ""} ${id}`.toLowerCase().includes(needle)) return undefined
    const i = flow.steps.findIndex((st) => texts(st).some((t) => t.toLowerCase().includes(needle) || shown(t, model).toLowerCase().includes(needle)))
    if (i < 0) return undefined
    const k = flowScenes(flow.steps).scenes.findIndex((sc) => sc.includes(i))
    return k < 0 ? undefined : k
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setQ("")
      }}
      title="検索・移動"
      finalFocus={() => {
        const to = dest.current
        dest.current = null
        if (to?.isConnected) {
          focusAt(to)
          return false
        }
        const back = returnTo?.current
        return back instanceof HTMLElement && back.isConnected && back !== document.body ? back : true
      }}
    >
      <Command loop filter={filter}>
        <CommandInput value={q} onValueChange={setQ} aria-label="検索" placeholder="見出し・コンポーネント・API・本文の文字を検索" />
        <CommandList>
          <CommandEmpty>見つかりません</CommandEmpty>
          {heads.length + others.heads.length > 0 && (
            <CommandGroup heading="見出し">
              {heads.map((h, i) => (
                <CommandItem key={i} value={`head:${i}`} keywords={[h.text]} onSelect={run}>
                  <Hash strokeWidth={1.75} aria-hidden="true" />
                  <Hi text={h.text} q={q} />
                </CommandItem>
              ))}
              {others.heads.map((h, i) => (
                <CommandItem key={`p${i}`} value={`page:head:${i}`} keywords={[h.text, h.title]} onSelect={run}>
                  <Hash strokeWidth={1.75} aria-hidden="true" />
                  <Hi text={h.text} q={q} />
                  <PageName title={h.title} />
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
                  // 影響は、カードに出る性質の文(「元に戻せない」「費用・負荷が増える」)でも引けるようにする(データの値は reversible: "no" のような記号なので、そのままでは引けない)
                  const impact = g.kind === "impact" ? model.impacts.get(r.id) : undefined
                  const more = [...raw.map((t) => shown(t, model)), ...(impact ? impactFacts(impact).map((f) => f.text) : [])]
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
                      <PageName title={pageOf(r.id)?.title} />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : null,
          )}
          {hits.length + pageHits.length > 0 && (
            <CommandGroup heading="本文">
              {hits.map((h) => (
                <CommandItem key={h.i} value={`txt:${h.i}`} keywords={[h.text]} onSelect={run} className="h-auto min-h-9 py-1.5">
                  <TextSearch strokeWidth={1.75} aria-hidden="true" />
                  {/* 文は切らずに全部出す(… で切ると、どの文か読み分けられない)。上に所属(節・表の行)を添える */}
                  <span className="grid min-w-0">
                    {h.where && (
                      <span data-hit-where className="text-xs text-muted-foreground">
                        {h.where}
                      </span>
                    )}
                    <span data-hit-text className="text-sm">
                      <Hi text={h.text} q={q} />
                    </span>
                  </span>
                </CommandItem>
              ))}
              {pageHits.map((h) => (
                <CommandItem key={`p${h.i}`} value={`page:text:${h.i}`} keywords={[h.text]} onSelect={run} className="h-auto min-h-9 py-1.5">
                  <TextSearch strokeWidth={1.75} aria-hidden="true" />
                  <span className="grid min-w-0">
                    <span data-hit-where className="text-xs text-muted-foreground">
                      {h.where}
                    </span>
                    <span data-hit-text className="text-sm">
                      <Hi text={h.text} q={q} />
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="操作">
            <CommandItem value="act:copy" keywords={["データのJSONをコピー", "copy json"]} onSelect={run}>
              <Copy strokeWidth={1.75} aria-hidden="true" />
              <Hi text="データのJSONをコピー" q={q} />
            </CommandItem>
            <CommandItem value="act:page" keywords={["ページを画像で保存", "save page image webp"]} onSelect={run}>
              <ImageDown strokeWidth={1.75} aria-hidden="true" />
              <Hi text="ページを画像で保存" q={q} />
            </CommandItem>
            {source !== "sample" && (
              <CommandItem value="act:html" keywords={[htmlLabel, "save page html download"]} onSelect={run}>
                <FileCode strokeWidth={1.75} aria-hidden="true" />
                <Hi text={htmlLabel} q={q} />
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
