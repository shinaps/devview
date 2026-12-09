import { z } from "zod"

/**
 * 設計スペックのスキーマ。ビューアと CLI の両方がこれを使う。
 * スペックはチケットごとに作ってレビュー後に捨てるもので、保守や版管理はしない。
 */

export const Change = z.enum(["new", "modified", "removed"])
export const Kind = z.enum([
  "client",
  "worker",
  "r2",
  "d1",
  "kv",
  "queue",
  "durable-object",
  "postgres",
  "ai",
  "file",
  "cli",
  "browser",
  "agent",
  "external",
])

const Id = z.string().min(1)
const Text = z.string()

export const Zone = z.object({ id: Id, name: Text })

export const Component = z.object({
  id: Id,
  name: Text,
  kind: Kind,
  tech: Text.default(""),
  zone: Id.optional(),
  change: Change.optional(),
  layout: z.object({ col: z.number().int().min(0), row: z.number().int().min(0) }).optional(),
  desc: Text.default(""),
  /** 削除(removed)したとき、役目を引き継ぐ要素のID */
  replacedBy: Id.optional(),
})

export const Connection = z.object({
  from: Id,
  to: Id,
  label: Text.default(""),
  async: z.boolean().optional(),
  both: z.boolean().optional(),
  change: Change.optional(),
})

export const Story = z.object({
  id: Id,
  who: Text,
  want: Text,
  why: Text.default(""),
  acceptance: z.array(Text).default([]),
  refs: z.array(Id).default([]),
})

export const Step = z.object({
  from: Id,
  to: Id,
  label: Text,
  type: z.enum(["call", "return", "async"]).optional(),
  note: Text.optional(),
  /** このステップがどのストーリーを実現するか(ストーリーのID)。図では連続する同じストーリーのステップを帯でまとめる */
  story: Id.optional(),
  change: Change.optional(),
})

export const Flow = z.object({
  id: Id,
  title: Text,
  participants: z.array(Id).min(1),
  steps: z.array(Step).min(1),
})

/**
 * API の入出力のフィールド。オブジェクトや配列の要素の中身は fields に入れ子で書く
 * (名前に [] や「a / b」を付けて1行にまとめない)。配列であることは type(例: Story[])で示す。
 */
export const Field = z.object({
  name: Text,
  in: z.enum(["path", "query", "body", "header"]).optional(),
  type: Text,
  required: z.boolean().optional(),
  desc: Text.default(""),
  change: Change.optional(),
  get fields() {
    return z.array(Field).optional()
  },
})

export const Endpoint = z.object({
  id: Id,
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: Text,
  component: Id,
  summary: Text.default(""),
  auth: Text.default(""),
  /**
   * キャッシュのしかた(どこで・どれだけ・何で無効にするか)。キャッシュしないなら「しない」と書く。空なら未記入。
   * 特定の CDN やクラウドに寄せないよう自由記述にする(例: 「CDN 60秒、投稿で破棄」「ブラウザ no-store」)
   */
  cache: Text.default(""),
  /**
   * このエンドポイントの処理がたどる部品のつながり(呼び出し元 → このAPIの部品 → その先の部品)。API のビューで構成図として出す。
   * 書き方は connections と同じで、from を省くとこのAPIの部品(component)から出る線になる
   */
  calls: z.array(Connection.extend({ from: Id.optional() })).default([]),
  change: Change.optional(),
  replacedBy: Id.optional(),
  request: z.array(Field).default([]),
  response: z.object({ status: Text, fields: z.array(Field).default([]) }),
  errors: z.array(z.object({ status: Text, code: Text, desc: Text.default("") })).default([]),
})

/** データの列。書き方は Field と同じで、中身は fields に入れ子で書く */
export const Column = z.object({
  name: Text,
  type: Text,
  key: Text.default(""),
  desc: Text.default(""),
  change: Change.optional(),
  get fields() {
    return z.array(Column).optional()
  },
})

export const Table = z.object({
  store: Id,
  name: Text,
  file: Text.optional(),
  change: Change.optional(),
  replacedBy: Id.optional(),
  accessedBy: z.array(Id).default([]),
  columns: z.array(Column).default([]),
})

export const Bucket = z.object({
  store: Id,
  name: Text,
  key: Text.default(""),
  change: Change.optional(),
  replacedBy: Id.optional(),
  rules: z.array(Text).default([]),
})

export const Decision = z.object({
  id: Id,
  title: Text,
  why: Text.default(""),
  alt: Text.default(""),
  targets: z.array(Id).default([]),
})

export const Question = z.object({ id: Id, target: Id, text: Text })

/**
 * 影響(波及・副作用)。ある操作やデータの変更が、別のデータ・処理・費用に波及すること
 * (例: 列を更新すると AI で作った内容が消え、次のアクセスで作り直される)。細部を読まないと見落とすので、概要の先頭と対象の要素に出す。
 * targets は要素ID か、テーブルの列(「テーブル名.列名」)。きっかけ側と、影響を受ける側の両方を入れる
 */
export const Impact = z.object({
  id: Id,
  /** きっかけ(どの操作・どのデータの変更で) */
  when: Text,
  /** 起きること(何が消える・作り直される・無効になる・増えるか) */
  then: Text,
  /** なぜそうするか。見送った案があれば書く */
  why: Text.default(""),
  /** 範囲: どのデータの何件に効くか(例: 「既存の全ユーザーの要約、約12万件」) */
  scope: Text.default(""),
  /** 元に戻せるか。false(消えたら戻せない)は強い色で出す。わからなければ書かない */
  reversible: z.boolean().optional(),
  /** 費用・負荷: AI や外部 API の呼び出し回数、再生成、転送量などの増え方。書いたものは強い色で出す */
  cost: Text.default(""),
  targets: z.array(Id).default([]),
})

/**
 * 実装レビュー。承認した設計で実装したあと、エージェントが要素ごとに設計どおりかを書き足す。
 * 照合はコードの解析ではなくエージェント(LLM)の読みで行う。特定の言語やクラウドに寄せないため。
 */
export const ReviewStatus = z.enum(["ok", "diff", "missing"])
/** コードの場所。diff は差分の一部(unified 形式の行: 先頭が + - 空白、@@ の見出しも可)で、ビューアがそのまま色付きで出す */
export const CodeRef = z.object({ path: Text, line: z.number().int().positive().optional(), diff: Text.optional() })
export const ReviewItem = z.object({
  target: Id,
  status: ReviewStatus,
  /** diff なら設計とどう違うか、missing なら何が残っているか */
  note: Text.default(""),
  code: z.array(CodeRef).default([]),
})
/** 人が重点的に見るべき観点。impact は、設計の impacts に書いていない影響(波及・副作用)がコードにあったもの */
export const FocusAspect = z.enum(["ux", "design", "extensibility", "performance", "security", "data", "reliability", "cleanup", "impact"])
/**
 * 差分全体から、人が重点的に見るべき所だけを抜き出したもの。
 * コメントや整形のような判断の要らない変更は入れず、体験・設計・拡張性・性能などに効く所だけを選ぶ。
 */
export const Focus = z.object({
  id: Id,
  title: Text,
  aspect: FocusAspect,
  /** なぜ見るべきか(何に効くか) */
  why: Text.default(""),
  /** 人に判断してほしいこと。なければ省く */
  ask: Text.optional(),
  /** 関係する設計の要素 */
  targets: z.array(Id).default([]),
  code: z.array(CodeRef).default([]),
})
export const Review = z.object({
  updated: Text.default(""),
  /** レビューした実装(ブランチ、コミット、PR など) */
  source: Text.optional(),
  /** 実装の全体像を1〜2文で */
  summary: Text.optional(),
  /** 重点的に見るべき所。大事な順 */
  focus: z.array(Focus).default([]),
  /** 見なくてよいとして外した変更の要約(例: コメント・型の整理、テストの整形) */
  omitted: Text.optional(),
  items: z.array(ReviewItem).default([]),
})

export const Spec = z.object({
  specVersion: z.string().optional(),
  feature: z.object({
    id: Id,
    title: Text,
    summary: Text.default(""),
    updated: Text.default(""),
    source: Text.optional(),
    /** Linear などのイシュー */
    ticket: z.object({ id: Text, url: Text.optional() }).optional(),
  }),
  zones: z.array(Zone).default([]),
  components: z.array(Component).default([]),
  connections: z.array(Connection).default([]),
  stories: z.array(Story).default([]),
  flows: z.array(Flow).default([]),
  endpoints: z.array(Endpoint).default([]),
  data: z.object({ tables: z.array(Table).default([]), buckets: z.array(Bucket).default([]) }).default({ tables: [], buckets: [] }),
  decisions: z.array(Decision).default([]),
  impacts: z.array(Impact).default([]),
  questions: z.array(Question).default([]),
  assumptions: z.array(Text).default([]),
  review: Review.optional(),
})

export type Spec = z.infer<typeof Spec>
export type Component = z.infer<typeof Component>
export type Connection = z.infer<typeof Connection>
export type Story = z.infer<typeof Story>
export type Flow = z.infer<typeof Flow>
export type Step = z.infer<typeof Step>
export type Endpoint = z.infer<typeof Endpoint>
export type Field = z.infer<typeof Field>
export type Column = z.infer<typeof Column>
export type Table = z.infer<typeof Table>
export type Bucket = z.infer<typeof Bucket>
export type Decision = z.infer<typeof Decision>
export type Impact = z.infer<typeof Impact>
export type Question = z.infer<typeof Question>
export type ReviewItem = z.infer<typeof ReviewItem>
export type ReviewStatusKind = z.infer<typeof ReviewStatus>
export type Focus = z.infer<typeof Focus>
export type FocusAspectKind = z.infer<typeof FocusAspect>
export type CodeRef = z.infer<typeof CodeRef>
export type ChangeKind = z.infer<typeof Change>
export type ComponentKind = z.infer<typeof Kind>

export interface Issue {
  path: string
  message: string
}

export interface Validation {
  ok: boolean
  spec?: Spec
  errors: Issue[]
  warnings: Issue[]
}

/** スペック内のすべてのIDを集める。参照チェックとコメント先の検証に使う。 */
export function collectIds(spec: Spec): Set<string> {
  const ids = new Set<string>()
  for (const list of [spec.components, spec.stories, spec.flows, spec.endpoints, spec.decisions, spec.impacts, spec.questions, spec.zones])
    for (const x of list) ids.add(x.id)
  for (const t of [...spec.data.tables, ...spec.data.buckets]) ids.add(t.name)
  return ids
}

/**
 * スキーマにない項目を拾う。スキーマは知らない項目を黙って捨てるので、綴りを間違えた項目(storys など)がビューアから消えたことに気づけない。
 * 読んだ元のデータと検証後のデータを並べてたどり、検証後に残らなかったキーを注意として返す。
 */
function unknownKeys(raw: unknown, parsed: unknown, path: string, out: Issue[]) {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    raw.forEach((x, i) => unknownKeys(x, parsed[i], path ? `${path}.${i}` : String(i), out))
    return
  }
  if (!raw || !parsed || typeof raw !== "object" || typeof parsed !== "object" || Array.isArray(raw)) return
  for (const k of Object.keys(raw)) {
    const p = path ? `${path}.${k}` : k
    if (k in parsed) unknownKeys((raw as Record<string, unknown>)[k], (parsed as Record<string, unknown>)[k], p, out)
    else if (k !== "$schema") out.push({ path: p, message: `"${k}" はスキーマにない項目なので表示されません(綴りを確かめてください)` })
  }
}

/** スキーマ検証と参照チェックをまとめて行う。 */
/**
 * 本物の環境変数のファイル(.env、.env.local、production.env、.envrc など)か。中身は書き出しに入れず、差分の値は伏せさせる。
 * 見本として共有する名前(.env.example など)だけは、入れてよいものとして扱う。
 */
export function isSecretEnv(path: string): boolean {
  // realpath は OS の区切りで返るので、どちらの区切りでも名前を取る
  const name = (path.split(/[\\/]/).pop() ?? "").toLowerCase()
  if (!name.startsWith(".env") && !name.endsWith(".env")) return false
  return !/[.\-_](example|sample|template|dist)$/.test(name)
}

/** 見るべき所は、人が判断すべき所だけに絞る(多いと大事な所が埋もれる) */
const MAX_FOCUS = 7
/** 差分は判断に要る部分だけ。1か所がこれより長いと、要点を探す手間が増える */
const MAX_DIFF_LINES = 40

export function validate(raw: unknown): Validation {
  const parsed = Spec.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      warnings: [],
    }
  }
  const spec = parsed.data
  const errors: Issue[] = []
  const warnings: Issue[] = []
  const comps = new Set(spec.components.map((c) => c.id))
  const zones = new Set(spec.zones.map((z) => z.id))
  const all = collectIds(spec)
  const storyIds = new Set(spec.stories.map((s) => s.id))
  const linkable = new Set([...spec.flows.map((f) => f.id), ...spec.endpoints.map((e) => e.id), ...comps])
  const need = (ok: boolean, path: string, message: string) => ok || errors.push({ path, message })

  const seen = new Map<string, string>()
  const kinds: [string, { id: string }[]][] = [
    ["components", spec.components],
    ["stories", spec.stories],
    ["flows", spec.flows],
    ["endpoints", spec.endpoints],
    ["decisions", spec.decisions],
    ["impacts", spec.impacts],
    ["questions", spec.questions],
  ]
  // 参照は名前空間を分けずに1つのIDで引くので、ゾーン・テーブル・バケットの名前も含めて重ならないようにする
  const named: [string, { id: string }[]][] = [
    ["zones", spec.zones],
    ["data.tables", spec.data.tables.map((t) => ({ id: t.name }))],
    ["data.buckets", spec.data.buckets.map((b) => ({ id: b.name }))],
  ]
  for (const [kind, list] of [...kinds, ...named])
    list.forEach((x, i) => {
      const prev = seen.get(x.id)
      const at = kind.startsWith("data.") ? `${kind}.${i}.name` : `${kind}.${i}.id`
      if (prev) errors.push({ path: at, message: `ID "${x.id}" が ${prev} と重複しています(参照先が決まらないので、別の名前にしてください)` })
      else seen.set(x.id, `${kind}.${i}`)
    })

  unknownKeys(raw, spec, "", warnings)

  spec.components.forEach((c, i) => c.zone && need(zones.has(c.zone), `components.${i}.zone`, `zone "${c.zone}" がありません`))
  spec.connections.forEach((k, i) => {
    need(comps.has(k.from), `connections.${i}.from`, `部品 "${k.from}" がありません`)
    need(comps.has(k.to), `connections.${i}.to`, `部品 "${k.to}" がありません`)
  })
  spec.stories.forEach((s, i) => s.refs.forEach((r, j) => need(linkable.has(r), `stories.${i}.refs.${j}`, `参照 "${r}" がありません`)))
  spec.flows.forEach((f, i) => {
    const ps = new Set(f.participants)
    f.participants.forEach((p, j) => need(comps.has(p), `flows.${i}.participants.${j}`, `部品 "${p}" がありません`))
    f.steps.forEach((s, j) => {
      need(ps.has(s.from), `flows.${i}.steps.${j}.from`, `"${s.from}" が participants にありません`)
      need(ps.has(s.to), `flows.${i}.steps.${j}.to`, `"${s.to}" が participants にありません`)
      if (s.story) need(storyIds.has(s.story), `flows.${i}.steps.${j}.story`, `ストーリー "${s.story}" がありません`)
    })
  })
  spec.endpoints.forEach((e, i) => {
    need(comps.has(e.component), `endpoints.${i}.component`, `部品 "${e.component}" がありません`)
    e.calls.forEach((k, j) => {
      if (k.from) need(comps.has(k.from), `endpoints.${i}.calls.${j}.from`, `部品 "${k.from}" がありません`)
      need(comps.has(k.to), `endpoints.${i}.calls.${j}.to`, `部品 "${k.to}" がありません`)
    })
    // 新規・変更した API は、どの部品をたどるかがわからないと設計を判断できない
    if ((e.change === "new" || e.change === "modified") && !e.calls.length)
      warnings.push({ path: `endpoints.${i}.calls`, message: `${e.id} は${e.change === "new" ? "新規" : "変更"}ですが、たどる部品(calls)がありません` })
  })
  spec.data.tables.forEach((t, i) => {
    need(comps.has(t.store), `data.tables.${i}.store`, `ストア "${t.store}" が部品にありません`)
    t.accessedBy.forEach((a, j) => need(comps.has(a), `data.tables.${i}.accessedBy.${j}`, `部品 "${a}" がありません`))
  })
  spec.data.buckets.forEach((b, i) => need(comps.has(b.store), `data.buckets.${i}.store`, `ストア "${b.store}" が部品にありません`))
  spec.decisions.forEach((d, i) => d.targets.forEach((t, j) => need(all.has(t), `decisions.${i}.targets.${j}`, `参照 "${t}" がありません`)))
  const columns = new Set(spec.data.tables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}`)))
  spec.impacts.forEach((x, i) => x.targets.forEach((t, j) => need(all.has(t) || columns.has(t), `impacts.${i}.targets.${j}`, `参照 "${t}" がありません(要素ID か「テーブル名.列名」)`)))
  spec.questions.forEach((q, i) => need(all.has(q.target), `questions.${i}.target`, `参照 "${q.target}" がありません`))

  // フィールドは1行に1つ。配列は type で示し、中身は fields に入れ子で書く(ビューアが木で描く)
  const checkFields = (fs: { name: string; fields?: { name: string; fields?: unknown[] }[] }[] | undefined, path: string) => {
    const names = new Set<string>()
    fs?.forEach((f, i) => {
      const p = `${path}.${i}`
      if (/\[\]$|\s\/\s|\./.test(f.name)) warnings.push({ path: p, message: `"${f.name}" は1行に1つのフィールドにし、配列は type(例: Item[])で示してください` })
      if (names.has(f.name)) errors.push({ path: p, message: `フィールド "${f.name}" が重複しています` })
      names.add(f.name)
      checkFields(f.fields as typeof fs, `${p}.fields`)
    })
  }
  spec.endpoints.forEach((e, i) => {
    checkFields(e.request, `endpoints.${i}.request`)
    checkFields(e.response.fields, `endpoints.${i}.response.fields`)
  })
  spec.data.tables.forEach((t, i) => checkFields(t.columns, `data.tables.${i}.columns`))

  // 置き換え先は削除した要素にだけ書く
  ;[...spec.components, ...spec.endpoints, ...spec.data.tables, ...spec.data.buckets].forEach((x) => {
    if (!x.replacedBy) return
    const id = "id" in x ? x.id : x.name
    need(all.has(x.replacedBy), `replacedBy`, `${id} の置き換え先 "${x.replacedBy}" がありません`)
    if (x.change !== "removed") warnings.push({ path: "replacedBy", message: `${id} は削除(removed)ではないのに replacedBy があります` })
  })

  if (spec.review) {
    const seenTargets = new Set<string>()
    spec.review.items.forEach((r, i) => {
      need(all.has(r.target), `review.items.${i}.target`, `参照 "${r.target}" がありません`)
      if (seenTargets.has(r.target)) errors.push({ path: `review.items.${i}.target`, message: `"${r.target}" のレビューが重複しています` })
      seenTargets.add(r.target)
      if (r.status !== "ok" && !r.note) warnings.push({ path: `review.items.${i}.note`, message: `${r.target} の note に、何が違うか・何が残っているかを書いてください` })
    })
    const focusIds = new Set<string>()
    spec.review.focus.forEach((f, i) => {
      if (focusIds.has(f.id) || all.has(f.id)) errors.push({ path: `review.focus.${i}.id`, message: `ID "${f.id}" が重複しています` })
      focusIds.add(f.id)
      f.targets.forEach((t, j) => need(all.has(t), `review.focus.${i}.targets.${j}`, `参照 "${t}" がありません`))
      if (!f.code.length) warnings.push({ path: `review.focus.${i}.code`, message: `${f.id} に見るべきコード(code)がありません` })
    })
    if (spec.review.focus.length > MAX_FOCUS)
      warnings.push({ path: "review.focus", message: `見るべき所が ${spec.review.focus.length} 件あります。人が判断すべき所だけ、${MAX_FOCUS} 件までに絞ってください` })
    // 書いた差分はそのまま HTML に入る。本物の .env の差分に値が見えていたら伏せさせる
    const codes = [...spec.review.focus.flatMap((f, i) => f.code.map((k, j) => [k, `review.focus.${i}.code.${j}`] as const)), ...spec.review.items.flatMap((r, i) => r.code.map((k, j) => [k, `review.items.${i}.code.${j}`] as const))]
    for (const [k, p] of codes) {
      const lines = k.diff?.split("\n") ?? []
      if (lines.length > MAX_DIFF_LINES) warnings.push({ path: `${p}.diff`, message: `${k.path} の差分が ${lines.length} 行あります。判断に要る部分だけ(${MAX_DIFF_LINES} 行まで)にしてください` })
      if (isSecretEnv(k.path) && lines.some((l) => /^[+\- ]\s*[\w.]+\s*=\s*(?!x+\s*$|\*+\s*$|$)\S/i.test(l)))
        warnings.push({ path: `${p}.diff`, message: `${k.path} の差分に値が見えています。HTML に入るので xxx などに伏せてください` })
    }
    // 新規・変更した要素は、どれもレビューで確かめる
    // 削除も、実際に消えたかを確かめる
    const changed = [...spec.components, ...spec.endpoints, ...spec.data.tables, ...spec.data.buckets].filter((x) => x.change)
    changed.forEach((x) => {
      const id = "id" in x ? x.id : x.name
      if (!seenTargets.has(id)) warnings.push({ path: "review.items", message: `${id} は${{ new: "新規", modified: "変更", removed: "削除" }[x.change!]}ですが、実装レビューにありません` })
    })
    spec.stories.forEach((st) => seenTargets.has(st.id) || warnings.push({ path: "review.items", message: `${st.id} が実装レビューにありません` }))
  }

  const referenced = new Set(spec.stories.flatMap((s) => s.refs))
  spec.flows.forEach((f, i) => referenced.has(f.id) || warnings.push({ path: `flows.${i}`, message: `${f.id} はどのストーリーにも紐づいていません` }))
  spec.endpoints.forEach((e, i) => referenced.has(e.id) || e.change === "removed" || warnings.push({ path: `endpoints.${i}`, message: `${e.id} はどのストーリーにも紐づいていません` }))
  const used = new Set([...spec.flows.flatMap((f) => f.participants), ...spec.endpoints.flatMap((e) => [e.component, ...e.calls.flatMap((k) => [k.from ?? e.component, k.to])])])
  spec.components.forEach((c, i) => {
    if (c.change && c.change !== "removed" && !used.has(c.id))
      warnings.push({ path: `components.${i}`, message: `${c.name} は${c.change === "new" ? "新規" : "変更"}ですが、どのフローにもAPIにも出てきません` })
  })

  return { ok: errors.length === 0, spec, errors, warnings }
}
