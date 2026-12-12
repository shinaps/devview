import type { DocImage, Guide, SpecSummary } from "@shinaps/devview-schema"
import {
  allBlocks,
  CHANGE_LABEL,
  docPages,
  drillPages,
  elements,
  pageOrder,
  pagePlacements,
  specBlocks,
  specCodes,
  type Bucket,
  type DocPage,
  type CodeRef,
  type Component,
  type Decision,
  type ElementKind,
  type Endpoint,
  type Flow,
  type Impact,
  type Question,
  type ReviewItem,
  type Spec,
  type Story,
  type Table,
  type Validation,
  SERVICES,
} from "@shinaps/devview-schema"
import { compIcon } from "./cloudIcons"

export { CHANGE_LABEL }

export type RefKind = ElementKind

/**
 * 種類ごとの呼び名・タイトルで出すか(ID より中身の文が大事な種類)。
 * コピーの文・検索・文書の部品で同じ言葉を使う
 */
export const KIND: Record<RefKind, { label: string; titled?: boolean }> = {
  zone: { label: "ゾーン" },
  component: { label: "コンポーネント" },
  story: { label: "ストーリー", titled: true },
  flow: { label: "手順図", titled: true },
  endpoint: { label: "API" },
  table: { label: "テーブル" },
  bucket: { label: "バケット" },
  decision: { label: "判断", titled: true },
  impact: { label: "影響", titled: true },
  question: { label: "未決事項", titled: true },
  model: { label: "クラス図", titled: true },
  view: { label: "段階の図", titled: true },
}

interface Ref {
  id: string
  kind: RefKind
  label: string
  title?: string
}

export interface Model {
  spec: Spec
  refs: Map<string, Ref>
  components: Map<string, Component>
  stories: Map<string, Story>
  flows: Map<string, Flow>
  endpoints: Map<string, Endpoint>
  /** テーブルとバケット(名前で引く) */
  tables: Map<string, Table | Bucket>
  decisions: Map<string, Decision>
  impacts: Map<string, Impact>
  /** 要素ID(テーブルの列は「テーブル名.列名」)に関わる影響。テーブルには、その列に関わる影響も含める */
  impactsFor: (id: string) => Impact[]
  /** 「テーブル名.列名」→ テーブル名(影響の対象は列も指せる。テーブル名にドットがあっても引けるよう、文字列を分けずに引く) */
  columns: Map<string, string>
  /** 文書の状態遷移図に結んだ列(「テーブル名.列名」。column: の行)。列から状態遷移図へ札で移るのに使う */
  stateColumns: Set<string>
  questions: Map<string, Question>
  zones: Map<string, Spec["zones"][number]>
  /** IDから元の要素(更新の差分検出・置き換え先の参照用) */
  raw: Map<string, { replacedBy?: string }>
  /** ストーリーと手順図の所属(refs で指したものと、手順の帯で示したもの) */
  flowsOf: (storyId: string) => Flow[]
  /** ある要素を参照している要素のID */
  backlinks: Map<string, Set<string>>
  questionsFor: (id: string) => Spec["questions"]
  /** 実装レビューの結果(対象の要素IDで引く)。レビュー前は空 */
  review: Map<string, ReviewItem>
  /** 実装レビューが指すコードの場所(codeKey で引く)。右クリックのコピーで使う */
  code: Map<string, CodeRef>
  /** 文書のファイル(リポジトリのルートからの相対パス)。コピーする文で、どの文書の話かを示す */
  file?: string
  /** 文書の画像(文書に書いたパス → CLI が埋め込んだ data URI と本文の大きさ)。ここにない画像は描かない(外のファイルを読まない) */
  images: Record<string, DocImage>
  /** 文書のページ。最初のページ(id は "")から、リンクと降りる印をたどった順 */
  pages: DocPage[]
  /** ページの上のページ(最初のページから一番近い道筋の1つ上)。最初のページにはない。パンくずの道筋に使う */
  pageParents: Map<string, string>
  /** いま描いているページの id(最初のページは "")。spec.doc はこのページの文書 */
  page: string
  /** 要素の ID → それを置いた(図に描いた)最初のページ。チップ・リンク・検索で、ほかのページの要素へ移るのに使う */
  placements: Map<string, string>
  /** 親のコンポーネントの ID → その中身の図(```devview <親>)を置いたページ。構成図の親の箱の「降りる」印の行き先 */
  drills: Map<string, string>
}

/**
 * コードの場所を、要素のIDと同じく右クリックのコピー(data-copy)で指すときのキー。
 * 要素のIDは "code:" で始まらない前提。
 */
export const CODE_PREFIX = "code:"
/** コードの場所の書き方(path:line)。表示とコピーのキーで同じ形にする */
export const codeText = (c: CodeRef) => (c.line ? `${c.path}:${c.line}` : c.path)
export const codeKey = (c: CodeRef) => `${CODE_PREFIX}${codeText(c)}`

/** 「テーブル名.列名」の参照なら、そのテーブル名(影響の対象は列も指せる) */
export const columnTable = (m: Pick<Model, "refs" | "columns">, id: string): string | undefined => (m.refs.has(id) ? undefined : m.columns.get(id))

/**
 * 影響の性質の1文。「元に戻せるか」「範囲」のような見出しと値を並べると、何を問うた答えなのか読み取れないので、
 * 問いの答えをそのまま言い切った頭(lead)と、その中身・理由(detail)で、1文として読めるようにする。
 * 戻せない・一部しか戻せないものは severe(見出しの右端に赤い字で出す)。危険度は戻せるかで決まるので、費用増は severe にしない。
 * short は見出しの右端に出す短い言葉(severe のときだけ)
 */
type ImpactFact = { key: "reversible" | "cost" | "scope"; lead: string; detail: string; severe: boolean; short?: string; text: string }
const fact = (key: ImpactFact["key"], lead: string, detail: string, severe: boolean, short?: string): ImpactFact => ({
  key,
  lead,
  detail,
  severe,
  short,
  text: detail ? `${lead}。${detail}` : lead,
})
const REVERSIBLE = {
  yes: ["取り消せば元に戻せる", false, undefined],
  partial: ["一部しか元に戻せない", true, "一部しか戻せない"],
  no: ["取り消しても元に戻せない", true, "元に戻せない"],
} as const
/**
 * 費用の向き。cost は自由な文なので、書き手が「月額 -38万円」「約2割減」と書いた減りを「増える」と言い切らないよう、
 * 数の前の符号と「減・増」の語から読む。どちらとも読めない・両方あるときは向きを言わない(誤った向きを出すより安全)
 */
function costDirection(cost: string): "up" | "down" | undefined {
  const down = /(^|[^\w.])[-−▲△]\s*[¥$€£]?\d/.test(cost) || /減|下が|下げ|安く|節約/.test(cost)
  const up = /(^|[^\w.])\+\s*[¥$€£]?\d/.test(cost) || /増|上が|上げ|高く/.test(cost)
  return down === up ? undefined : down ? "down" : "up"
}
const COST = { up: "費用・負荷が増える", down: "費用・負荷が減る", none: "費用・負荷" } as const
const costFact = (cost: string) => [COST[costDirection(cost) ?? "none"], cost, false] as const
/** 判断に効く順(戻せるか・費用・範囲)に並べる */
export const impactFacts = (x: Impact) =>
  [
    x.reversible && fact("reversible", REVERSIBLE[x.reversible][0], x.reversibleWhy, REVERSIBLE[x.reversible][1], REVERSIBLE[x.reversible][2]),
    x.cost && fact("cost", ...costFact(x.cost)),
    x.scope && fact("scope", `影響が及ぶのは、${x.scope.replace(/。$/, "")}`, "", false),
  ].filter((f): f is ImpactFact => !!f)

const add = (m: Map<string, Set<string>>, k: string, v: string) => {
  if (!m.has(k)) m.set(k, new Set())
  m.get(k)!.add(v)
}

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))

export function buildModel(given: Spec, file?: string, images: Record<string, DocImage> = {}): Model {
  // サービス(service)を書いて技術(tech)を書かなかったコンポーネントは、サービス名を技術として出す。
  // アイコンは、コンポーネントに書いた icon がなければ service の公式アイコン(利用者が取得してあるとき)
  // 同じ形のコンポーネントの数(count)は名前の後ろに「×N」と添え、図・チップ・カードのどこでも1つの箱が N 個を表すと読めるようにする。
  // 名前に入れた count は外す: 手順図や部分の図は、組み立てたデータ(model.spec)の一部をもう一度 buildModel に通すので、残すと「×12 ×12」と2回付く
  const spec = {
    ...given,
    components: given.components.map((c) => ({
      ...c,
      icon: compIcon(c),
      ...(c.count ? { name: `${c.name} ×${c.count}`, count: undefined } : {}),
      ...(!c.tech && c.service && SERVICES[c.service] ? { tech: SERVICES[c.service].name } : {}),
    })),
  }
  const raw = new Map<string, { replacedBy?: string }>()
  const all = elements(spec)
  for (const e of all) raw.set(e.id, e.item)
  const refs = new Map<string, Ref>()
  for (const e of all) {
    const x = e.item as Record<string, string>
    const label = e.kind === "endpoint" ? `${x.method} ${x.path}` : e.kind === "component" || e.kind === "zone" ? x.name : e.id
    // 影響のチップには、きっかけ(when)ではなく起きること(then)を出す。「I-1 写真が1枚上がるたび」では何が起きるのか読めない
    const title = { component: x.tech, story: x.want, flow: x.title, endpoint: x.summary, decision: x.title, impact: x.then, question: x.text, view: x.title, model: x.title }[
      e.kind as string
    ]
    refs.set(e.id, { id: e.id, kind: e.kind, label, title })
  }
  const flowsOfStory = new Map(spec.stories.map((st) => [st.id, spec.flows.filter((f) => st.refs.includes(f.id) || f.steps.some((x) => x.story === st.id))]))

  const backlinks = new Map<string, Set<string>>()
  for (const s of spec.stories) [...s.refs, ...flowsOfStory.get(s.id)!.map((f) => f.id)].forEach((r) => add(backlinks, r, s.id))
  for (const d of spec.decisions) d.targets.forEach((t) => add(backlinks, t, d.id))
  const columns = new Map<string, string>(spec.data.tables.flatMap((t) => t.columns.map((c) => [`${t.name}.${c.name}`, t.name] as const)))
  const impactsBy = new Map<string, Set<Impact>>()
  for (const x of spec.impacts)
    for (const t of x.targets) {
      // 列を指す影響は、テーブルにも出す(テーブルを見たときに見落とさないため)
      const table = columnTable({ refs, columns }, t)
      for (const k of table ? [t, table] : [t]) impactsBy.set(k, (impactsBy.get(k) ?? new Set()).add(x))
    }
  for (const f of spec.flows) f.participants.forEach((p) => add(backlinks, p, f.id))
  for (const e of spec.endpoints) add(backlinks, e.component, e.id)
  for (const t of spec.data.tables) [t.store, ...t.accessedBy].forEach((a) => add(backlinks, a, t.name))
  for (const b of spec.data.buckets) add(backlinks, b.store, b.name)

  const questionsByTarget = new Map<string, Question[]>()
  for (const q of spec.questions) if (q.target) questionsByTarget.set(q.target, [...(questionsByTarget.get(q.target) ?? []), q])

  return {
    spec,
    refs,
    components: byId(spec.components),
    stories: byId(spec.stories),
    flows: byId(spec.flows),
    endpoints: byId(spec.endpoints),
    tables: new Map([...spec.data.tables, ...spec.data.buckets].map((t) => [t.name, t])),
    decisions: byId(spec.decisions),
    impacts: byId(spec.impacts),
    impactsFor: (id) => [...(impactsBy.get(id) ?? [])],
    columns,
    stateColumns: new Set(allBlocks(specBlocks(spec)).flatMap((b) => (b.type === "states" && b.column ? [b.column] : []))),
    questions: byId(spec.questions),
    zones: byId(spec.zones),
    raw,
    flowsOf: (id) => flowsOfStory.get(id) ?? [],
    backlinks,
    questionsFor: (id) => questionsByTarget.get(id) ?? [],
    review: new Map((spec.review?.items ?? []).map((r) => [r.target, r])),
    // 同じ場所を複数の所から指すときは、差分の付いたものを残す
    code: specCodes(spec)
      .map((x) => x.code)
      .reduce((m, c) => (m.get(codeKey(c))?.diff ? m : m.set(codeKey(c), c)), new Map<string, CodeRef>()),
    file,
    images,
    ...pageParts(spec),
  }
}

/** ページの並び・要素を置いたページ・降りる先。ページのない文書では最初のページだけ */
function pageParts(spec: Spec): Pick<Model, "pages" | "pageParents" | "page" | "placements" | "drills"> {
  const all = docPages(spec)
  const { order, parent } = all.length > 1 ? pageOrder(spec) : { order: [""], parent: new Map<string, string>() }
  const placements = new Map<string, string>()
  if (all.length > 1)
    // 同じページの中は、カードを先に(コンポーネントは全体の図にも中身の図にも描かれるので、カードのあるページを優先しない)
    for (const x of pagePlacements(spec)) for (const id of [...x.placed, ...x.drawn]) if (!placements.has(id)) placements.set(id, x.page)
  return { pages: order.map((id) => all.find((p) => p.id === id)!), pageParents: parent, page: "", placements, drills: drillPages(spec) }
}

/**
 * そのページを描くときの中身。spec.doc をそのページの文書にする(本文・目次・検索の見出しはどれも spec.doc を読む)。
 * 要素・データ・ページの並びは文書全体のまま。同じページには同じ中身を返す(図の配置を使い回せるように)
 */
const pageViews = new WeakMap<Model, Map<string, Model>>()
export function pageModel(m: Model, page: string): Model {
  const p = m.pages.find((x) => x.id === page)
  if (!p || !page) return m
  const views = pageViews.get(m) ?? new Map<string, Model>()
  pageViews.set(m, views)
  let v = views.get(page)
  if (!v) views.set(page, (v = { ...m, spec: { ...m.spec, doc: p.doc }, page }))
  return v
}

/** "components.2.zone" のような検証パスから要素IDを引く */
export function pathToId(spec: Spec, path: string): string | undefined {
  return elements(spec).find((x) => path === x.path || path.startsWith(`${x.path}.`))?.id
}

export interface Loaded {
  guide?: Guide
  model: Model
  validation: Validation
  /** どこから読んだか: serve の API / 埋め込み / 同梱サンプル */
  source: "api" | "embedded" | "sample"
  /** file は serve のときのファイル名(id が変わっても同じ文書を追う) */
  specs: SpecSummary[]
  currentId: string
  revision?: string
}

/** 同じ ID の別文書へ切り替わったときも、元の文書の描画や選択を引き継がない。 */
export const selectedFile = (data: Loaded, id = data.currentId) => data.specs.find((x) => x.id === id)?.file
export const documentKey = (data: Loaded) => selectedFile(data) ?? data.currentId

export const REVIEW_LABEL = { ok: "設計どおり", diff: "設計と違う", missing: "未実装" } as const
