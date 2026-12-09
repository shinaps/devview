import type { Bucket, CodeRef, Component, Decision, Endpoint, Flow, Impact, Question, ReviewItem, Spec, Story, Table, Validation } from "@specview/schema"

export type View = "overview" | "stories" | "api" | "data" | "review"
export const VIEWS: View[] = ["overview", "stories", "api", "data", "review"]
/**
 * スペックに中身のあるビューだけ。エージェントは作業範囲の分だけ書くので、API やデータのない依頼もある(空のビューを並べない)。
 * フローはストーリーのビューで、関わるストーリーの中に出す
 */
export const viewsFor = (spec: Spec): View[] => {
  const has: Record<View, unknown> = {
    overview: true,
    stories: spec.stories.length || spec.flows.length,
    api: spec.endpoints.length,
    data: spec.data.tables.length || spec.data.buckets.length,
    review: spec.review,
  }
  return VIEWS.filter((v) => has[v])
}

export type RefKind = "component" | "story" | "flow" | "endpoint" | "table" | "decision" | "impact" | "question" | "zone"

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
export const codeKey = (c: CodeRef) => `${CODE_PREFIX}${c.path}${c.line ? `:${c.line}` : ""}`

const add = (m: Map<string, Set<string>>, k: string, v: string) => {
  if (!m.has(k)) m.set(k, new Set())
  m.get(k)!.add(v)
}

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))

export function buildModel(spec: Spec, sources: Record<string, string> = {}, root?: string, file?: string): Model {
  const refs = new Map<string, Ref>()
  for (const z of spec.zones) refs.set(z.id, { id: z.id, kind: "zone", view: "overview", label: z.name })
  for (const c of spec.components) refs.set(c.id, { id: c.id, kind: "component", view: "overview", label: c.name, title: c.tech })
  for (const s of spec.stories) refs.set(s.id, { id: s.id, kind: "story", view: "stories", label: s.id, title: s.want })
  for (const f of spec.flows) refs.set(f.id, { id: f.id, kind: "flow", view: "stories", label: f.id, title: f.title })
  for (const e of spec.endpoints) refs.set(e.id, { id: e.id, kind: "endpoint", view: "api", label: `${e.method} ${e.path}`, title: e.summary })
  for (const t of [...spec.data.tables, ...spec.data.buckets]) refs.set(t.name, { id: t.name, kind: "table", view: "data", label: t.name })
  for (const d of spec.decisions) refs.set(d.id, { id: d.id, kind: "decision", view: "overview", label: d.id, title: d.title })
  for (const x of spec.impacts) refs.set(x.id, { id: x.id, kind: "impact", view: "overview", label: x.id, title: x.when })
  for (const q of spec.questions) refs.set(q.id, { id: q.id, kind: "question", view: "overview", label: q.id, title: q.text })

  const backlinks = new Map<string, Set<string>>()
  for (const s of spec.stories) s.refs.forEach((r) => add(backlinks, r, s.id))
  for (const d of spec.decisions) d.targets.forEach((t) => add(backlinks, t, d.id))
  const columns = new Map<string, string>(spec.data.tables.flatMap((t) => t.columns.map((c) => [`${t.name}.${c.name}`, t.name] as const)))
  const impactsBy = new Map<string, Set<Impact>>()
  for (const x of spec.impacts)
    for (const t of x.targets) {
      // 列を指す影響は、テーブルにも出す(テーブルを見たときに見落とさないため)
      const table = refs.has(t) ? undefined : columns.get(t)
      for (const k of table ? [t, table] : [t]) impactsBy.set(k, (impactsBy.get(k) ?? new Set()).add(x))
    }
  for (const f of spec.flows) f.participants.forEach((p) => add(backlinks, p, f.id))
  for (const f of spec.flows) f.steps.forEach((st) => st.story && add(backlinks, f.id, st.story))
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
    backlinks,
    questionsFor: (id) => questionsByTarget.get(id) ?? [],
    review: new Map((spec.review?.items ?? []).map((r) => [r.target, r])),
    // 同じ場所を複数の所から指すときは、差分の付いたものを残す
    code: [...(spec.review?.focus ?? []), ...(spec.review?.items ?? [])]
      .flatMap((x) => x.code)
      .reduce((m, c) => (m.get(codeKey(c))?.diff ? m : m.set(codeKey(c), c)), new Map<string, CodeRef>()),
    sources,
    root,
    file,
  }
}

/** IDから元の要素を引く(更新の差分検出用) */
export function findRaw(m: Model, id: string): unknown {
  return m.components.get(id) ?? m.stories.get(id) ?? m.flows.get(id) ?? m.endpoints.get(id) ?? m.decisions.get(id) ?? m.impacts.get(id) ?? m.questions.get(id) ?? m.tables.get(id)
}

/** 参照先の表示名。ストーリーやフローはIDでなくタイトルを出す */
export function refTitle(m: Model, id: string): string {
  const r = m.refs.get(id)
  if (!r) return id
  if (r.kind === "story" || r.kind === "flow" || r.kind === "decision" || r.kind === "impact" || r.kind === "question") return r.title ?? r.label
  return r.label
}

/** "components.2" のような検証パスから要素IDを引く */
export function pathToId(spec: Spec, path: string): string | undefined {
  const [key, idx, sub] = path.split(".")
  // data.tables.0 / data.buckets.0 はテーブル・バケットの名前
  if (key === "data") return (idx === "tables" ? spec.data.tables : idx === "buckets" ? spec.data.buckets : [])[Number(sub)]?.name
  const i = Number(idx)
  const lists: Record<string, { id: string }[]> = {
    components: spec.components,
    stories: spec.stories,
    flows: spec.flows,
    endpoints: spec.endpoints,
    decisions: spec.decisions,
    impacts: spec.impacts,
    questions: spec.questions,
  }
  return lists[key]?.[i]?.id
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

export const CHANGE_LABEL = { new: "新規", modified: "変更", removed: "削除" } as const
export const REVIEW_LABEL = { ok: "設計どおり", diff: "設計と違う", missing: "未実装" } as const

/**
 * API ごとの構成図に描くスペック。calls に出てくる部品とそのつながりだけにする(ゾーンは、その部品が入るものだけ)。
 * calls の from を省いた線は、その API の部品から出る
 */
export function endpointSpec(spec: Spec, e: Endpoint): Spec {
  const connections = e.calls.map((k) => ({ ...k, from: k.from ?? e.component }))
  const ids = new Set([e.component, ...connections.flatMap((k) => [k.from, k.to])])
  const components = spec.components.filter((c) => ids.has(c.id))
  const zones = spec.zones.filter((z) => components.some((c) => c.zone === z.id))
  return { ...spec, components, zones, connections }
}
