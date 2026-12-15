import { useVisibleQuestions } from "@/doc/Answers"
import { type ReactNode, useMemo, useRef, useState } from "react"
import { flowScenes, viewTables } from "@shinaps/devview-schema"
import { Braces, CircleHelp, Copy, Database, FileCode, Hash, ImageDown, Layers, Lightbulb, TextSearch, Users, Workflow, Zap } from "lucide-react"
import { DIAGRAM_ICON } from "../doc/BoxDiagrams"
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { jumpToHeading, outline } from "../lib/doc"
import { documentSpec, impactLines, KIND, type Model, type RefKind } from "../lib/model"
import { refName, shown, texts } from "../lib/refIndex"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"
import { selectStep } from "./FlowSteps"
import { copyText } from "../lib/clipboard"
import { arrive, land, mark } from "../lib/land"
import { pushPlace } from "../lib/nav"
import { openView } from "./ViewModal"
import { expandFocus } from "../lib/overlay"
import { imageSaveLabel, htmlSaveLabel, saveHtml, savePage } from "./SaveMenu"
import { matchRange, searchText } from "../lib/searchText"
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

type Candidate = {
  value: string
  icon: ReactNode
  text: string
  page?: string
  where?: string
  names: string[]
  keywords?: string[]
  details?: string[]
}

type Group = { label: string; items: Candidate[] }

// 名前や ID の一致が別の種類の説明文に埋もれないよう、一致した場所ごとに分けてから種類別に並べる。
function rankGroups(groups: Group[], needle: string): Group[] {
  if (!needle) return groups.filter((group) => group.items.length)
  const exact: Candidate[] = []
  const ranked: Group[] = []
  const details: Candidate[] = []
  for (const { label, items } of groups) {
    const partial: Candidate[] = []
    for (const item of items) {
      if (item.names.includes(needle)) exact.push(item)
      else if (item.names.some((name) => name.includes(needle))) partial.push(item)
      else if (item.keywords?.some((word) => word.includes(needle))) details.push(item)
    }
    if (partial.length) ranked.push({ label, items: partial })
  }
  if (exact.length) ranked.unshift({ label: "完全一致", items: exact })
  if (details.length) ranked.push({ label: "関連する項目", items: details })
  return ranked
}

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

// 表示名や参照先の文章を展開するのは検索を開いたときだけ。候補の絞り込みでは同じ索引を使う。
function refGroups(model: Model, visible?: Model["spec"]["questions"]): Group[] {
  const placed = new Set([...document.querySelectorAll("main [data-ref]")].map((e) => e.getAttribute("data-ref")))
  const refs = [...model.refs.values()]
  return (Object.keys(KIND_ICON2) as RefKind[]).map((kind) => ({
    label: KIND[kind].label,
    items: refs
      // 図(view)だけは段階に添付され、文書中に単体で置かれなくても開ける。
      .filter(
        (r) => r.kind === kind && (kind !== "question" || !visible || visible.some((q) => q.id === r.id)) && (kind === "view" || placed.has(r.id) || model.placements.has(r.id)),
      )
      .map((r) => {
        const text = KIND[r.kind].titled ? `${r.label} ${r.title ?? ""}` : r.label
        // 図(view)は、ID の並びで見せる要素の中身の文でも引けるようにする(スナップショットの列名などは図のデータそのものに入っている)
        const view = kind === "view" ? model.spec.views.find((v) => v.id === r.id) : undefined
        // 中身の文は、要素の ID だけの値(手順の from・to の「dlq」など)と文の中の [[ID]] を表示名にして出す。引くときは ID のままでも当たる
        // 前の図を元に差だけを書いた図(base)は、元の図から引き継いだ列名でも引けるよう、差を重ねた後のテーブルも入れる
        const raw = texts([model.raw.get(r.id), ...(view?.ids ?? []).map((id) => model.raw.get(id)), view?.base ? viewTables(model.spec, view) : undefined])
        // 影響は、本文に出る「元に戻せない」などの語でも引けるようにする(データの値は reversible: "no" のような記号なので、そのままでは引けない)
        const impact = kind === "impact" ? model.impacts.get(r.id) : undefined
        const more = [...raw.map((t) => shown(t, model)), ...(impact ? impactLines(impact) : [])]
        const page = placed.has(r.id) ? undefined : model.pages.find((p) => p.id === model.placements.get(r.id))?.title
        const comp = kind === "component" ? model.components.get(r.id) : undefined
        const Icon = KIND_ICON2[kind as keyof typeof KIND_ICON2]
        return {
          value: `ref:${r.id}`,
          text,
          page,
          icon: comp ? <KindGlyph kind={comp.kind} className="[&_svg]:text-kind!" /> : <Icon strokeWidth={1.75} aria-hidden="true" />,
          names: [text, r.id, ...(KIND[r.kind].titled && r.title ? [r.title] : [])].map(searchText),
          keywords: [...new Set([r.title ?? "", ...raw, ...more].map(searchText))],
          details: more,
        }
      }),
  }))
}

function documentIndex(model: Model, htmlLabel?: string, visible?: Model["spec"]["questions"]) {
  const name = (id: string) => refName(model, id)
  const others = otherPages(model, name)
  const body = docTexts(name, (id) => model.refs.has(id))
  const heading = (text: string, value: string, page?: string): Candidate => ({
    value,
    text,
    page,
    icon: <Hash strokeWidth={1.75} aria-hidden="true" />,
    names: [searchText(text)],
    keywords: page ? [searchText(page)] : [],
  })
  const action = (value: string, text: string, alias: string, Icon: typeof Copy): Candidate => ({
    value,
    text,
    icon: <Icon strokeWidth={1.75} aria-hidden="true" />,
    names: [searchText(text), alias],
  })
  const groups: Group[] = [
    { label: "見出し", items: [...outline(model).map((h, i) => heading(h.text, `head:${i}`)), ...others.heads.map((h, i) => heading(h.text, `page:head:${i}`, h.title))] },
    ...refGroups(model, visible),
    {
      label: "操作",
      items: [
        action("act:copy", "データのJSONをコピー", "copy json", Copy),
        action("act:page", imageSaveLabel(model), "save page image webp", ImageDown),
        ...(htmlLabel ? [action("act:html", htmlLabel, "save page html download", FileCode)] : []),
      ],
    },
  ]
  // 本文は元の位置を値に使う。入力のたびに並びが変わっても移動先を取り違えない。
  const lines = [
    ...body.map(({ text, where }, i) => ({ text, where, value: `txt:${i}` })),
    ...others.texts.map(({ text, where }, i) => ({ text, where, value: `page:text:${i}` })),
  ].map((line) => ({ ...line, normalized: searchText(line.text) }))
  const results = (needle: string) => {
    const ranked: Group[] = rankGroups(groups, needle)
    if (!needle) return ranked
    const items: Candidate[] = []
    for (const { text, where, value, normalized } of lines) {
      if (!normalized.includes(needle)) continue
      items.push({ text, where, value, names: [], icon: <TextSearch strokeWidth={1.75} aria-hidden="true" /> })
      if (items.length === MAX_TEXT) break
    }
    if (items.length) ranked.push({ label: "本文", items })
    return ranked
  }
  return { others, body, results }
}

/**
 * 一致した部分を強調する。1つの span にまとめて返す(候補の行はグリッドやフレックスなので、文字と強調を並べて返すと、
 * それぞれが別の段になり、一致した語の前後で文が改行される)
 */
function Hi({ text, needle }: { text: string; needle: string }) {
  const range = matchRange(text, needle)
  if (!range) return <span>{text}</span>
  const [start, end] = range
  return (
    <span>
      {text.slice(0, start)}
      <mark className="bg-transparent font-semibold text-primary">{text.slice(start, end)}</mark>
      {text.slice(end)}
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
  const data = useSpecData()
  const { model, source } = data
  const htmlLabel = htmlSaveLabel(data)
  const { go, openPage } = useUI()
  // 検索を開くときに本文と他ページの索引を作る。入力のたびに全文の解析・正規化を繰り返さない。
  const visible = useVisibleQuestions()
  const index = useMemo(() => (open ? documentIndex(model, source === "sample" ? undefined : htmlLabel, visible) : null), [open, model, source, htmlLabel, visible])
  // Enter で移った先(閉じたあとにフォーカスを移す)。Esc や外を押して閉じたときは null のまま
  const dest = useRef<HTMLElement | null>(null)
  const [q, setQ] = useState("")
  const needle = searchText(q).trim()
  const groups = useMemo(() => index?.results(needle) ?? [], [index, needle])
  const [selected, setSelected] = useState("")
  const change = (value: string) => {
    setQ(value)
    setSelected("")
  }
  const run = (value: string) => {
    if (!index) return
    const { others, body } = index
    dest.current = null
    onOpenChange(false)
    change("")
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
    } else if (value === "act:copy") void copyText(JSON.stringify(documentSpec(model), null, 2))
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
    if (!flow || !needle || !ref || searchText(`${ref.label} ${ref.title ?? ""} ${id}`).includes(needle)) return undefined
    const i = flow.steps.findIndex((st) => texts(st).some((t) => searchText(t).includes(needle) || searchText(shown(t, model)).includes(needle)))
    if (i < 0) return undefined
    const k = flowScenes(flow.steps).scenes.findIndex((sc) => sc.includes(i))
    return k < 0 ? undefined : k
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) change("")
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
      <Command loop shouldFilter={false} value={selected || groups[0]?.items[0]?.value || ""} onValueChange={setSelected}>
        <CommandInput value={q} onValueChange={change} aria-label="検索" placeholder="見出し・コンポーネント・API・本文の文字を検索" />
        <CommandList>
          <CommandEmpty>見つかりません</CommandEmpty>
          {groups.map(({ label, items }) => (
            <CommandGroup key={label} heading={label}>
              {items.map(({ value, icon, text, page, where, details, names }) => {
                const inner = needle && !names.some((n) => n.includes(needle)) ? details?.find((t) => searchText(t).includes(needle)) : undefined
                return (
                  <CommandItem key={value} value={value} onSelect={run} className="h-auto min-h-9 py-1.5">
                    {icon}
                    <span className="grid min-w-0">
                      {where && (
                        <span data-hit-where className="text-xs text-muted-foreground">
                          {where}
                        </span>
                      )}
                      {where !== undefined ? (
                        <span data-hit-text className="text-sm">
                          <Hi text={text} needle={needle} />
                        </span>
                      ) : (
                        <Hi text={text} needle={needle} />
                      )}
                      {inner && (
                        <span data-hit-text className="text-sm text-muted-foreground">
                          <Hi text={inner} needle={needle} />
                        </span>
                      )}
                    </span>
                    <PageName title={page} />
                  </CommandItem>
                )
              })}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
