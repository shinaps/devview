// devview outline: 文書をレビューする側(devview-review のスキル)が全体をつかむための、機械で取れる事実の一覧。
// 書くのは事実だけ(節ごとの部品・地の文の字数、同じ部品の続き)。どの部品が合うかの判断は診る側がする。
// 部品の名前は手引きと同じキー(states・flow など)にする(診る側が手引きの早見表をそのキーで引けるように)
import { liveFence, docBodyProse, parseDoc, parseInlineSpec, type DocBlock, type Spec } from "@shinaps/devview-schema"

type Part = { key: string; line: number; note?: string }
type Section = { page: string; heading: string; line: number; prose: number; parts: Part[] }

/** データの ID から部品のキーへ(```devview <ID> の囲みが描く部品は、ID の種類で決まる) */
function idKinds(spec: Spec): Map<string, string> {
  const m = new Map<string, string>()
  const put = (id: string | undefined, key: string) => id && !m.has(id) && m.set(id, key)
  for (const z of spec.zones ?? []) put(z.id, "architecture")
  for (const x of spec.components ?? []) put(x.id, "architecture")
  for (const t of spec.data?.tables ?? []) put(t.name, "table")
  for (const b of spec.data?.buckets ?? []) put(b.name, "table")
  for (const s of spec.stories ?? []) put(s.id, "story")
  for (const f of spec.flows ?? []) put(f.id, "flow")
  for (const e of spec.endpoints ?? []) put(e.id, "api")
  for (const i of spec.impacts ?? []) put(i.id, "impact")
  for (const d of spec.decisions ?? []) put(d.id, "decision")
  for (const q of spec.questions ?? []) put(q.id, "question")
  for (const f of spec.review?.focus ?? []) put(f.id, "review-focus")
  for (const v of spec.views ?? []) put(v.id, "stage-views")
  for (const x of spec.models ?? []) put(x.id, "class")
  return m
}

const ROW = /^\s*\|.*\|\s*$/

/** 地の文のかたまりの中の部品(表・チェックリスト・注記・画像)。行の番号は文書の行 */
function mdParts(lines: string[], first: number): Part[] {
  const out: Part[] = []
  let inTable = false
  let inCallout = false
  lines.forEach((l, i) => {
    const line = first + i
    const table = ROW.test(l)
    if (table && !inTable && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const body = lines.slice(i + 2)
      const end = body.findIndex((x) => !ROW.test(x))
      out.push({ key: "md-table", line, note: `${end < 0 ? body.length : end}行` })
    }
    inTable = table
    const callout = /^\s*>\s*\[!(\w+)\]/.exec(l)
    if (callout && !inCallout) out.push({ key: "callout", line, note: callout[1] })
    inCallout = callout ? true : inCallout && /^\s*>/.test(l)
    if (/^\s*[-*+] \[[ xX]\] /.test(l) && !/^\s*[-*+] \[[ xX]\] /.test(lines[i - 1] ?? "")) out.push({ key: "checklist", line })
    for (const _ of l.matchAll(/!\[[^\]]*\]\([^)\s]+\)/g)) out.push({ key: "image", line })
  })
  return out
}

/** 囲みのブロック1つを部品にする(前後の比較・項目のまとまりは、中の部品の種類を添える) */
function blockPart(b: DocBlock, ids: Map<string, string>): Part[] {
  const at = { line: b.line }
  switch (b.type) {
    case "md":
      return []
    case "embed": {
      const keys = [...new Set(b.ids.map((id) => ids.get(id) ?? (id.includes(".") ? "table" : "?")))]
      return keys.map((key) => ({ key, ...at, note: b.ids.join(" ") }))
    }
    case "arch": {
      // その場の囲みは、flows があれば手順図だけを描く(components は参加者の定義)。手順図を構成図と数えると、診る人が流れを構成図の流用と取り違える
      if (b.inline === undefined) return [{ key: "architecture", ...at, note: b.ids.join(" ") }]
      const fig = parseInlineSpec(b.inline)
      return "error" in fig || fig.kind === "arch"
        ? [{ key: "architecture", ...at, note: "その場の図" }]
        : [{ key: "flow", ...at, note: `その場の図 ${(fig.spec.flows ?? []).map((f) => f.id).join(" ")}` }]
    }
    case "er":
      return [{ key: "er", ...at }]
    case "list":
      return [{ key: "list", ...at, note: b.what }]
    case "flowchart":
      return [{ key: b.type, ...at, note: `条件 ${b.checks.length}` }]
    case "states":
      return [{ key: "states", ...at, note: `遷移 ${b.edges.length}${b.column ? `・${b.column}` : ""}` }]
    case "chart":
      return [{ key: "chart", ...at, note: b.chart.waterfall ? "waterfall" : b.chart.stacked ? "stacked" : undefined }]
    case "figure":
      return [{ key: b.figure.kind, ...at }]
    case "image-notes":
      return [{ key: "image", ...at, note: "注釈" }]
    case "code":
      return [{ key: liveFence(b.lang) ? "live" : "code", ...at, note: b.lang || undefined }]
    case "compare":
    case "select": {
      const inner = (b.type === "compare" ? b.parts : b.items.map((x) => x.parts)).flat().flatMap((x) => blockPart(x, ids))
      if (b.type === "select" && !b.presentation) return inner
      return [{ key: b.type === "select" ? (b.presentation ?? b.type) : b.type, ...at, note: inner.length ? inner.map((p) => p.key).join("・") : undefined }]
    }
    default:
      return [{ key: b.type, ...at }]
  }
}

/** 1ページの本文を、見出し(#〜###### の行)で節に分ける。見出しの前は「(冒頭)」 */
function sections(doc: string, page: string, ids: Map<string, string>): Section[] {
  const out: Section[] = [{ page, heading: "(冒頭)", line: 1, prose: 0, parts: [] }]
  const md: string[][] = [[]]
  for (const b of parseDoc(doc)) {
    if (b.type !== "md") {
      out.at(-1)!.parts.push(...blockPart(b, ids))
      continue
    }
    const lines = b.text.split("\n")
    let from = 0
    const flush = (to: number) => {
      const chunk = lines.slice(from, to)
      md.at(-1)!.push(...chunk)
      out.at(-1)!.parts.push(...mdParts(chunk, b.line + from))
    }
    lines.forEach((l, i) => {
      const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
      if (!h) return
      flush(i)
      from = i + 1
      out.push({ page, heading: `${h[1]} ${h[2]}`, line: b.line + i, prose: 0, parts: [] })
      md.push([])
    })
    flush(lines.length)
  }
  out.forEach((s, i) => (s.prose = docBodyProse(md[i].join("\n"))))
  // 中身のない冒頭は出さない(題の直後に見出しが来る文書)
  return out.filter((s, i) => i > 0 || s.prose > 0 || s.parts.length > 0)
}

export type Outline = {
  sections: Section[]
  counts: [string, number][]
  /** 地の文を挟んでも、見出しをまたいでも、部品だけを順に並べたときに同じキーが2つ以上続く所 */
  runs: { key: string; count: number; lines: string[] }[]
}

export function outline(spec: Spec): Outline {
  const ids = idKinds(spec)
  const all = [{ id: "", doc: spec.doc ?? "" }, ...(spec.pages ?? []).map((p) => ({ id: p.id, doc: p.doc }))].flatMap((p) => sections(p.doc, p.id, ids))
  const seq = all.flatMap((s) => s.parts.map((p) => ({ ...p, at: `${s.page ? `${s.page}:` : ""}${p.line}` })))
  const counts = new Map<string, number>()
  for (const p of seq) counts.set(p.key, (counts.get(p.key) ?? 0) + 1)
  const runs: Outline["runs"] = []
  for (let i = 0; i < seq.length;) {
    let j = i
    while (j + 1 < seq.length && seq[j + 1].key === seq[i].key) j++
    if (j > i) runs.push({ key: seq[i].key, count: j - i + 1, lines: seq.slice(i, j + 1).map((p) => p.at) })
    i = j + 1
  }
  return { sections: all, counts: [...counts].sort((a, b) => b[1] - a[1]), runs }
}

/** 人と診る側のエージェントが読む形。行の番号は .md の行(続きのページは「ページ:行」) */
export function outlineLines(o: Outline): string[] {
  const out: string[] = []
  out.push(`部品の数: ${o.counts.length ? o.counts.map(([k, n]) => `${k} ${n}`).join("・") : "なし"}`)
  out.push(`同じ部品の続き: ${o.runs.length ? o.runs.map((r) => `${r.key} ×${r.count}(${r.lines.join("・")} 行目)`).join("、") : "なし"}`)
  out.push("節:")
  for (const s of o.sections) {
    out.push(`  ${s.page ? `[${s.page}] ` : ""}${s.heading}  ${s.line}行目  地の文 ${s.prose}字`)
    for (const p of s.parts) out.push(`    ${p.key}  ${p.line}行目${p.note ? `  ${p.note}` : ""}`)
  }
  return out
}
