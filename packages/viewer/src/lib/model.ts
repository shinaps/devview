import { CHANGE_LABEL, elements, endpointLinks, specCodes, type Bucket, type CodeRef, type Component, type Decision, type ElementKind, type Endpoint, type Flow, type Impact, type Question, type ReviewItem, type Spec, type Story, type Table, type Validation } from "@shinaps/devview-schema"

export { CHANGE_LABEL }

export type View = "doc" | "overview" | "impacts" | "stories" | "api" | "data" | "review"
/** 並びはサイドバーの順。文書があればいちばん上で、最初に開くページになる(viewsFor の先頭) */
export const VIEWS: View[] = ["doc", "overview", "impacts", "stories", "api", "data", "review"]
/**
 * ビューごとの件数(サイドバーに出す)。0 のビューは出さない: エージェントは作業範囲の分だけ書くので、API やデータのない依頼もある。
 * 概要はいつも出す。フローはストーリーのビューで、関わるストーリーの中に出す
 */
export const viewCounts = (spec: Spec): Record<View, number | undefined> => ({
  // 文書は1枚なので件数は出さない(出すかどうかは viewsFor で決める)
  doc: undefined,
  overview: spec.components.length,
  impacts: spec.impacts.length,
  stories: spec.stories.length || spec.flows.length,
  api: spec.endpoints.length,
  data: spec.data.tables.length + spec.data.buckets.length,
  // 見るべき所がなければ、照合した要素の数
  review: spec.review ? spec.review.focus.length || spec.review.items.length : 0,
})
export const viewsFor = (spec: Spec): View[] => {
  const n = viewCounts(spec)
  return VIEWS.filter((v) => v === "overview" || (v === "doc" ? !!spec.doc?.trim() : (n[v] ?? 0) > 0))
}

export type RefKind = ElementKind

/**
 * 種類ごとの呼び名・開くビュー・タイトルで出すか(ID より中身の文が大事な種類)。
 * コピーの文・検索・インスペクタ・概要の見出しで同じ言葉を使う
 */
export const KIND: Record<RefKind, { label: string; view: View; titled?: boolean }> = {
  zone: { label: "ゾーン", view: "overview" },
  component: { label: "部品", view: "overview" },
  story: { label: "ストーリー", view: "stories", titled: true },
  flow: { label: "フロー", view: "stories", titled: true },
  endpoint: { label: "API", view: "api" },
  table: { label: "テーブル", view: "data" },
  bucket: { label: "バケット", view: "data" },
  decision: { label: "判断", view: "overview", titled: true },
  impact: { label: "影響", view: "impacts", titled: true },
  question: { label: "未決事項", view: "overview", titled: true },
}

export interface Ref {
  id: string
  kind: RefKind
  view: View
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
  questions: Map<string, Question>
  zones: Map<string, Spec["zones"][number]>
  /** IDから元の要素(更新の差分検出・置き換え先の参照用) */
  raw: Map<string, { replacedBy?: string }>
  /** ストーリーとフローの所属(refs で指したものと、ステップの帯で示したもの) */
  flowsOf: (storyId: string) => Flow[]
  /** ある要素を参照している要素のID */
  backlinks: Map<string, Set<string>>
  questionsFor: (id: string) => Spec["questions"]
  /** 実装レビューの結果(対象の要素IDで引く)。レビュー前は空 */
  review: Map<string, ReviewItem>
  /** 実装レビューが指すコードの場所(codeKey で引く)。インスペクタでその場に開く */
  code: Map<string, CodeRef>
  /** 書き出しのときに埋め込んだ、コードの場所のファイルの中身(パスで引く) */
  sources: Record<string, string>
  /** コードの path の基準(書き出した手元のリポジトリの絶対パス)。エディタで開くときに使う */
  root?: string
  /** スペックのファイル(root からの相対パス)。コピーする文で、どのスペックの話かを示す */
  file?: string
}

/**
 * コードの場所を選択として持つときのキー。要素のIDと同じ選択の仕組み(インスペクタ・閉じる・戻る)に乗せるため文字列にする。
 * 要素のIDは "code:" で始まらない前提。
 */
export const CODE_PREFIX = "code:"
/** コードの場所の書き方(path:line)。表示・コピー・選択のキーで同じ形にする */
export const codeText = (c: CodeRef) => (c.line ? `${c.path}:${c.line}` : c.path)
export const codeKey = (c: CodeRef) => `${CODE_PREFIX}${codeText(c)}`

/** 「テーブル名.列名」の参照なら、そのテーブル名(影響の対象は列も指せる) */
export const columnTable = (m: Pick<Model, "refs" | "columns">, id: string): string | undefined => (m.refs.has(id) ? undefined : m.columns.get(id))

export type ImpactFact = { label: string; value: string; note?: string; severe: boolean; text: string }
const fact = (label: string, value: string, severe: boolean, note?: string): ImpactFact => ({ label, value, note, severe, text: `${label}: ${value}` })
/**
 * 影響の性質。判断に効く順に並べ、戻せない・費用増は severe(強い色で出す)。
 * 「元に戻せない」だけでは何が戻らないのか読めないので、問いの形の見出しと、意味の説明(note)を添える
 */
export const impactFacts = (x: Impact) =>
  [
    x.reversible === false && fact("元に戻せるか", "戻せない", true, "起きた結果は、変更を取り消しても元に戻らない"),
    x.reversible === true && fact("元に戻せるか", "戻せる", false, "変更を取り消せば、元どおりになる"),
    x.cost && fact("費用・負荷", x.cost, true),
    x.scope && fact("範囲", x.scope, false),
  ].filter((f): f is ImpactFact => !!f)
/** 強く知らせる性質の札の言葉(概要の要約と影響のカードで同じにする) */
export const severeLabel = (f: ImpactFact) => (f.label === "元に戻せるか" ? "元に戻せない" : "費用・負荷が増える")

const add = (m: Map<string, Set<string>>, k: string, v: string) => {
  if (!m.has(k)) m.set(k, new Set())
  m.get(k)!.add(v)
}

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))

export function buildModel(spec: Spec, sources: Record<string, string> = {}, root?: string, file?: string): Model {
  const raw = new Map<string, { replacedBy?: string }>()
  const all = elements(spec)
  for (const e of all) raw.set(e.id, e.item)
  const refs = new Map<string, Ref>()
  for (const e of all) {
    const x = e.item as Record<string, string>
    const label = e.kind === "endpoint" ? `${x.method} ${x.path}` : e.kind === "component" || e.kind === "zone" ? x.name : e.id
    const title = { component: x.tech, story: x.want, flow: x.title, endpoint: x.summary, decision: x.title, impact: x.when, question: x.text }[e.kind as string]
    refs.set(e.id, { id: e.id, kind: e.kind, view: KIND[e.kind].view, label, title })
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
  for (const q of spec.questions) questionsByTarget.set(q.target, [...(questionsByTarget.get(q.target) ?? []), q])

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
    sources,
    root,
    file,
  }
}

/** 参照先の表示名。ストーリーやフローはIDでなくタイトルを出す */
export function refTitle(m: Model, id: string): string {
  const r = m.refs.get(id)
  if (!r) return id
  return KIND[r.kind].titled ? (r.title ?? r.label) : r.label
}

/** "components.2.zone" のような検証パスから要素IDを引く */
export function pathToId(spec: Spec, path: string): string | undefined {
  return elements(spec).find((x) => path === x.path || path.startsWith(`${x.path}.`))?.id
}

export interface Loaded {
  model: Model
  validation: Validation
  /** どこから読んだか: serve の API / 埋め込み / 同梱サンプル */
  source: "api" | "embedded" | "sample"
  /** file は serve のときのファイル名(保存の通知と突き合わせる) */
  specs: { id: string; title: string; errors: number; file?: string }[]
  currentId: string
}

export const REVIEW_LABEL = { ok: "設計どおり", diff: "設計と違う", missing: "未実装" } as const

/**
 * API ごとの構成図に描くスペック。calls に出てくる部品とそのつながりだけにする(ゾーンは、その部品が入るものだけ)。
 * calls の from を省いた線は、その API の部品から出る
 */
export function endpointSpec(spec: Spec, e: Endpoint): Spec {
  const { links: connections, components: ids } = endpointLinks(e)
  const components = spec.components.filter((c) => ids.has(c.id))
  const zones = spec.zones.filter((z) => components.some((c) => c.zone === z.id))
  return { ...spec, components, zones, connections }
}
