import type { z } from "zod"
import { ASPECT_LABEL, Change, FocusAspect, Kind, KIND_ROLE, PROVIDERS, SERVICES, serviceProvider, Spec } from "./index"

/**
 * スキルに載せる文書とデータの早見表を、スキーマから作る(手で書くと、スキーマを変えたときにずれる)。
 * 項目の説明はスキーマの meta({ doc }) に書き、ここでは並べ方だけを決める。
 */

type Any = z.ZodType
/** like: ほかの行と同じ書き方の形(少しだけ緩めたもの)。中身は並べ直さず、doc の1文だけの行にする */
type Meta = { doc?: string; internal?: boolean; like?: string }

const meta = (s: Any): Meta => (s as unknown as { meta(): Meta | undefined }).meta() ?? {}
const def = (s: Any) =>
  (s as unknown as { def: { type: string; innerType?: Any; element?: Any; shape?: Record<string, Any>; entries?: Record<string, string>; getter?: () => Any } }).def

/** optional・default・lazy を外した中身と、その途中で付いた meta を返す */
function unwrap(s: Any): { inner: Any; required: boolean; m: Meta } {
  let required = true
  let m: Meta = { ...meta(s) }
  for (;;) {
    const d = def(s)
    if (d.type === "optional" || d.type === "default") {
      required = false
      s = d.innerType!
    } else if (d.type === "lazy") s = d.getter!()
    else break
    m = { ...meta(s), ...m }
  }
  return { inner: s, required, m }
}

const code = (s: string) => `\`${s}\``
const ID_HINT = /^[A-Z]+-n$/

/** 項目1つ分の書き方: 必須は太字、配列は []、説明か列挙の値を添える */
function field(name: string, s: Any, rows: Row[], path: string, seen: Map<Any, Row>, parent: Any): string | undefined {
  const { inner, required, m } = unwrap(s)
  if (m.internal) return
  let d = def(inner)
  let label = name
  let el: Any | undefined
  if (d.type === "array") {
    label += "[]"
    el = unwrap(d.element!).inner
    d = def(el)
  }
  let text = required ? `**${code(label)}**` : code(label)
  if (d.type === "object") {
    const shape = d.shape!
    if (el) {
      // 配列の要素がオブジェクトなら、別の行にする(同じ形はまとめる。入れ子の自分自身は行にしない)
      if (el !== parent) addRow(`${path}.${label}`, el, rows, seen)
    } else
      text = required
        ? `**${code(
            `${name} {${Object.keys(shape)
              .filter((k) => !unwrap(shape[k]).m.internal)
              .join(", ")}}`,
          )}**`
        : code(`${name} {${Object.keys(shape).join(", ")}}`)
    if (!el) for (const [k, v] of Object.entries(shape)) field(k, v, rows, `${path}.${name}`, seen, inner)
  }
  if (m.doc) text += ID_HINT.test(m.doc) ? ` ${code(m.doc)}` : `(${m.doc})`
  // kind・change・aspect は値ごとに説明が要るので、表の下にまとめて書く
  else if (d.type === "enum" && !["kind", "change", "aspect"].includes(name)) text += `(${Object.values(d.entries!).map(code).join(" / ")})`
  return text
}

type Row = { labels: string[]; schema: Any; cells: string[]; doc?: string }

function addRow(label: string, s: Any, rows: Row[], seen: Map<Any, Row>) {
  const hit = seen.get(s)
  if (hit) {
    hit.labels.push(label)
    return
  }
  const row: Row = { labels: [label], schema: s, cells: [], doc: meta(s).doc }
  seen.set(s, row)
  rows.push(row)
  if (meta(s).like) return
  const shape = def(s).shape!
  for (const [k, v] of Object.entries(shape)) {
    const t = field(k, v, rows, label, seen, s)
    if (t) row.cells.push(t)
  }
}

export function dataReference(): string {
  const rows: Row[] = []
  const seen = new Map<Any, Row>()
  for (const [k, v] of Object.entries(def(Spec).shape!)) {
    const { inner, m } = unwrap(v)
    if (m.internal) continue
    const d = def(inner)
    if (d.type === "array") {
      const el = unwrap(d.element!).inner
      if (def(el).type === "object") addRow(`${k}[]`, el, rows, seen)
      else rows.push({ labels: [`${k}[]`], schema: el, cells: [], doc: m.doc ?? "文字列" })
    } else if (d.type !== "object") rows.push({ labels: [k], schema: inner, cells: [], doc: m.doc ?? "文字列" })
    else if (k === "data") for (const [dk, dv] of Object.entries(d.shape!)) addRow(`data.${dk}[]`, unwrap(def(unwrap(dv).inner).element!).inner, rows, seen)
    else {
      const at = rows.length
      addRow(k, inner, rows, seen)
      rows[at].doc ??= m.doc
    }
  }
  const services = Object.keys(PROVIDERS)
    .map(
      (p) =>
        `${PROVIDERS[p as keyof typeof PROVIDERS]}は ${Object.entries(SERVICES)
          .filter(([k]) => k.startsWith(`${p}/`))
          .map(([k, v]) => `${code(k)}(${v.kind})`)
          .join("・")}`,
    )
    .concat(
      `クラウドに属さないもの(名前だけで書く)は ${Object.entries(SERVICES)
        .filter(([k]) => !serviceProvider(k))
        .map(([k, v]) => `${code(k)}(${v.kind})`)
        .join("・")}`,
    )
  const kinds = Kind.options.map((x) => `${code(x)}(${KIND_ROLE[x]})`).join("・")
  // 1行は LINE_MAX 字まで: エージェントの読み取り(Codex のシェルの出力など)は長い行や大きなファイルを途中で切るので、表の1行にせず、
  // セクションごとの見出しと項目ごとの箇条書きにし、長い説明は文の切れ目で続きの行に折る(Markdown では同じ項目の続き)
  const sections = rows.flatMap((r) => [
    `### ${r.labels.map(code).join("・")}`,
    "",
    ...(r.doc ? [r.doc, ""] : []),
    ...r.cells.map((c) => `- ${c}`),
    ...(r.cells.length ? [""] : []),
  ])
  const servicesBullets = [
    `- \`service\`(使っているサービス)に書ける値。一覧にないサービスは \`tech\` に名前だけ書く。クラウドごとに、サービスと合う \`kind\`:`,
    ...services.map((x) => `  - ${x}。`),
  ]
  return [
    ...sections,
    "### 値の一覧",
    "",
    `- \`change\` は ${Change.options.map(code).join(" / ")}。既存のままなら付けない。`,
    `- \`aspect\`(注目点の観点)は ${FocusAspect.options.map((x) => `${code(x)}(${ASPECT_LABEL[x]})`).join("・")}。`,
    `- \`kind\` は役割で選ぶ(アイコンと色だけに効く。サービス名は \`service\` か \`tech\` に)。どのクラウドでも役割の近いものを選ぶ: ${kinds}。`,
    ...servicesBullets,
  ]
    .flatMap((l) => wrap(l))
    .join("\n")
}

/** 生成する手引きの1行の上限(字) */
export const LINE_MAX = 300

/**
 * LINE_MAX を超える行を、文の切れ目(。、なければ ・ 、 ) の後ろ)で続きの行に折る。続きの行は箇条書きの中身の位置に字下げする
 */
export function wrap(line: string, max = LINE_MAX): string[] {
  const chars = [...line]
  if (chars.length <= max) return [line]
  const indent = " ".repeat((/^(\s*(?:[-*]|\d+\.)?\s*)/.exec(line)?.[1] ?? "").length)
  const out: string[] = []
  let rest = chars
  let first = true
  while (rest.length > (first ? max : max - indent.length)) {
    const limit = (first ? max : max - indent.length) - 1
    const at = (marks: string) => {
      for (let i = limit; i > limit / 3; i--) if (marks.includes(rest[i])) return i + 1
      return -1
    }
    let cut = at("。")
    if (cut < 0) cut = at("・、)")
    if (cut < 0) cut = limit
    out.push((first ? "" : indent) + rest.slice(0, cut).join("").trimEnd())
    rest = rest.slice(cut)
    while (rest[0] === " ") rest = rest.slice(1)
    first = false
  }
  if (rest.length) out.push((first ? "" : indent) + rest.join(""))
  return out
}
