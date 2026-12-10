import { SERIES_UNIT } from "./index.ts"

/**
 * 量と木の図(```mindmap・```wbs・```quadrant・```sankey・```pie・```treemap・```radar・```packet・```block)の読み方。
 * どれも1行に1つ、`|` で区切る(```chart と同じ流儀)。単位は値の見出し・系列名の末尾に `(万円)` と書く。
 * check とビューアが同じ読み方をするよう、ここだけで読み、書き間違いも読むときに集める(issues)
 */
export const FIGURE_LANGS = ["mindmap", "wbs", "quadrant", "sankey", "pie", "treemap", "radar", "packet", "block"] as const
export type FigureLang = (typeof FIGURE_LANGS)[number]
export const isFigureLang = (lang: string): lang is FigureLang => (FIGURE_LANGS as readonly string[]).includes(lang)

/** 画面の部品の名前(大きく見るボタンの読み上げにも使う) */
export const FIGURE_LABEL: Record<FigureLang, string> = {
  mindmap: "マインドマップ",
  wbs: "WBS",
  quadrant: "象限図",
  sankey: "サンキー",
  pie: "割合",
  treemap: "ツリーマップ",
  radar: "レーダー",
  packet: "パケット図",
  block: "ブロック図",
}

/** 書き間違い。line は囲みの中の行の番号(0 から。行に結び付かないものは省く)。error は描けないもの */
export type FigureIssue = { line?: number; message: string; error?: boolean }

/** 字下げの木の節。value はツリーマップの量(書いたときだけ)。note は WBS の補足 */
export type FigureNode = { name: string; note: string; value?: number; children: FigureNode[]; line: number }
export type QuadrantAxis = { name: string; low: string; high: string }
export type QuadrantPoint = { name: string; x: number; y: number }
export type SankeyLink = { from: string; to: string; value: number }
export type PieSlice = { name: string; value: number }
export type PacketField = { from: number; to: number; name: string }
export type BlockArrow = { from: string; to: string; label: string }

export type Figure =
  | { kind: "mindmap" | "wbs"; root: FigureNode | null }
  | { kind: "quadrant"; x: QuadrantAxis; y: QuadrantAxis; corners: { tr: string; tl: string; bl: string; br: string }; points: QuadrantPoint[] }
  | { kind: "sankey"; unit: string; links: SankeyLink[] }
  | { kind: "pie"; donut: boolean; title: string; unit: string; percent: boolean; slices: PieSlice[] }
  | { kind: "treemap"; title: string; unit: string; roots: FigureNode[] }
  | { kind: "radar"; head: string; series: string[]; max?: number; axes: { name: string; values: (number | null)[] }[] }
  | { kind: "packet"; bits: number; fields: PacketField[] }
  | { kind: "block"; rows: (string | null)[][]; arrows: BlockArrow[] }

/** ```pie の後ろに書ける言葉 */
export const PIE_WORDS = ["donut"] as const
/** 割合の区切りの上限。超えた分は小さい順に「その他」にまとめる(細い区切りは角度で比べられず、色も尽きる) */
export const PIE_MAX = 6
export const PIE_OTHER = "その他"
/** レーダーの軸と系列の数の目安。軸が少ないと形にならず、多いと角度が詰まる。系列が多いと面が重なって読めない */
export const RADAR_AXES = [4, 8] as const
export const RADAR_SERIES = 3
/** パケット図の1行のビット数として書ける値 */
export const PACKET_BITS = [8, 16, 32, 64] as const

const cellsOf = (l: string) => l.split("|").map((x) => x.trim())
/** 数。3桁の区切り・%・単位の文字は外して読む(「380万円」「46%」も書ける)。読めなければ null */
export const figureNum = (t: string | undefined) => {
  const s = (t ?? "").trim().replace(/[,_\s]/g, "").replace(/(%|％|[^\d.]+)$/u, "")
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}
const unitOf = (head: string) => SERIES_UNIT.exec(head)?.[1].trim() ?? ""

/** 割合の区切り。PIE_MAX を超えたら、大きい方から PIE_MAX-1 個を残し、残りを「その他」にまとめる(書いた順は保つ) */
export function pieSlices(slices: PieSlice[]): (PieSlice & { merged?: string[] })[] {
  if (slices.length <= PIE_MAX) return slices
  const keep = new Set([...slices].sort((a, b) => b.value - a.value).slice(0, PIE_MAX - 1))
  const rest = slices.filter((s) => !keep.has(s))
  return [...slices.filter((s) => keep.has(s)), { name: PIE_OTHER, value: rest.reduce((a, s) => a + s.value, 0), merged: rest.map((s) => s.name) }]
}

/** ツリーマップの節の量。子があれば子の和(親に書いた値は確かめにだけ使う) */
export const nodeValue = (n: FigureNode): number => (n.children.length ? n.children.reduce((a, c) => a + nodeValue(c), 0) : Math.max(0, n.value ?? 0))

/**
 * 字下げの木(マインドマップ・WBS・ツリーマップ)。2文字で1段。字下げが2文字ずつでない行・親より2段以上深い行は知らせ、
 * 1段深い所に置いて描く(書き手の意図に一番近い形で、描くのはやめない)
 */
function parseTree(body: string[], issues: FigureIssue[], skip: (l: string, k: number) => boolean = () => false) {
  const rows = body.map((raw, k) => ({ raw: raw.replace(/\t/g, "  "), k })).filter((r) => r.raw.trim() && !skip(r.raw, r.k))
  const base = Math.min(...rows.map((r) => r.raw.length - r.raw.trimStart().length))
  const roots: FigureNode[] = []
  const stack: FigureNode[] = []
  for (const { raw, k } of rows) {
    const indent = raw.length - raw.trimStart().length - base
    if (indent % 2) issues.push({ line: k, message: "字下げは2文字ずつにしてください(1段 = 空白2つ)" })
    let depth = Math.round(indent / 2)
    if (depth > stack.length) {
      issues.push({ line: k, message: "親の行より2段以上深く字下げしています。1段(空白2つ)ずつ深くしてください" })
      depth = stack.length
    }
    const [name = "", ...rest] = cellsOf(raw.trim())
    const node: FigureNode = { name, note: rest.join(" | "), children: [], line: k }
    stack.length = depth
    if (depth === 0) roots.push(node)
    else stack[depth - 1].children.push(node)
    stack.push(node)
  }
  return roots
}

/** 見出しの行か(2つ目のセルが数でない)。値の見出しの単位を「費用(万円)」のように書く所 */
const isHead = (l: string) => {
  const c = cellsOf(l)
  return c.length >= 2 && figureNum(c[1]) === null
}

function parseMind(kind: "mindmap" | "wbs", body: string[], issues: FigureIssue[]): Figure {
  const roots = parseTree(body, issues)
  if (!roots.length) issues.push({ error: true, message: `\`\`\`${kind} の中に、中心(根)の行と、2文字ずつ字下げした枝の行を書いてください` })
  // 根は1つ。2つ目からの根は1つ目の子として描き、知らせる(中心が2つある図は描けない)
  roots.slice(1).forEach((r) => issues.push({ line: r.line, message: `${kind === "wbs" ? "最上位の作業" : "中心"}は1つだけにしてください。この行を字下げして、1行目の下に入れてください` }))
  const root = roots[0] ? { ...roots[0], children: [...roots[0].children, ...roots.slice(1)] } : null
  return { kind, root }
}

const CORNER: Record<string, "tr" | "tl" | "bl" | "br"> = { 右上: "tr", 左上: "tl", 左下: "bl", 右下: "br" }
const AXIS: Record<string, "x" | "y"> = { 横: "x", x: "x", 縦: "y", y: "y" }

function parseQuadrant(body: string[], issues: FigureIssue[]): Figure {
  const f = { kind: "quadrant" as const, x: { name: "", low: "", high: "" }, y: { name: "", low: "", high: "" }, corners: { tr: "", tl: "", bl: "", br: "" }, points: [] as QuadrantPoint[] }
  const seen = { x: false, y: false }
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const c = cellsOf(raw.trim())
    const axis = AXIS[c[0].toLowerCase()]
    if (axis) {
      f[axis] = { name: c[1] ?? "", low: c[2] ?? "", high: c[3] ?? "" }
      seen[axis] = true
      // 低い側・高い側のラベルがないと、軸の端のどちらが良いのか読めない
      const miss = [!c[2] && "低い側", !c[3] && "高い側"].filter(Boolean)
      if (miss.length) issues.push({ line: k, message: `${axis === "x" ? "横" : "縦"}の軸に${miss.join("と")}のラベルがありません。「${axis === "x" ? "横 | 工数 | 小さい | 大きい" : "縦 | 効果 | 低い | 高い"}」のように、軸の名前の後ろに低い側・高い側を書いてください` })
    } else if (CORNER[c[0]]) f.corners[CORNER[c[0]]] = c[1] ?? ""
    else {
      const x = figureNum(c[1])
      const y = figureNum(c[2])
      // 割合で考えた書き手は 20% と書く。位置は 0〜1 の数なので、書き直す値をそのまま出す
      const pct = [c[1], c[2]].map((v) => /^\s*(-?\d+(?:\.\d+)?)\s*%\s*$/.exec(v ?? "")?.[1])
      if (pct.some((v) => v !== undefined))
        issues.push({ line: k, message: `「${c[0]}」の位置は % ではなく 0〜1 の数で書いてください(${[c[1], c[2]].map((v, i) => (pct[i] !== undefined ? `${v} は ${+(Number(pct[i]) / 100).toFixed(4)}` : "")).filter(Boolean).join("、")})` })
      if (x === null || y === null) return void issues.push({ line: k, message: "点の行は「名前 | 横の位置 | 縦の位置」の形で、位置を 0〜1 の数で書いてください(軸は「横 | 名前 | 低い | 高い」、象限は「右上 | 名前」)" })
      if ((x < 0 || x > 1 || y < 0 || y > 1) && !pct.some((v) => v !== undefined)) issues.push({ line: k, message: `「${c[0]}」の位置 ${x}, ${y} が 0〜1 の外です。端に寄せて描きます` })
      f.points.push({ name: c[0], x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) })
    }
  })
  for (const a of ["x", "y"] as const) if (!seen[a]) issues.push({ message: `${a === "x" ? "横" : "縦"}の軸の行「${a === "x" ? "横 | 工数 | 小さい | 大きい" : "縦 | 効果 | 低い | 高い"}」を書いてください(軸の名前と、低い側・高い側のラベル)` })
  if (!f.points.length) issues.push({ error: true, message: "```quadrant の中に、点の行「名前 | 横の位置 | 縦の位置」(0〜1)を書いてください" })
  return f
}

function parseSankey(body: string[], issues: FigureIssue[]): Figure {
  const links: SankeyLink[] = []
  // 流れの行の、囲みの中の行(知らせを書いた行に付ける)
  const lineOf = new Map<SankeyLink, number>()
  let unit = ""
  let head = false
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const c = cellsOf(raw.trim())
    if (!head && !links.length && c.length >= 3 && figureNum(c[2]) === null) {
      head = true
      unit = unitOf(c[2])
      return
    }
    const v = figureNum(c[2])
    if (!c[0] || !c[1] || v === null) return void issues.push({ line: k, message: "流れの行は「元 | 先 | 量」の形で、量を数で書いてください" })
    if (v <= 0) return void issues.push({ line: k, message: `「${c[0]} → ${c[1]}」の量 ${v} は 0 より大きくしてください(流れの幅にならない)` })
    if (c[0] === c[1]) return void issues.push({ line: k, message: `「${c[0]}」から自分自身への流れは描けません` })
    const l = { from: c[0], to: c[1], value: v }
    links.push(l)
    lineOf.set(l, k)
  })
  if (!links.length) issues.push({ error: true, message: "```sankey の中に「元 | 先 | 量」の行を書いてください(1行目を「元 | 先 | 費用(万円)」の見出しにすると単位が出ます)" })
  // 輪になった流れは左から右へ並べられない。輪を閉じる流れを知らせ、描くときは外す(sankeyLayers)
  const { kept, dropped } = sankeyLayers(links)
  for (const l of dropped) issues.push({ message: `「${l.from} → ${l.to}」で流れが輪になります。サンキーは左から右へ流れる向きにしか描けないので、この流れは描きません` })
  // 間の節で、出る量が入る量より多いのは書き間違い(費用の内訳なら合計が合わない)
  const ins = new Map<string, number>()
  const outs = new Map<string, number>()
  for (const l of kept) {
    outs.set(l.from, (outs.get(l.from) ?? 0) + l.value)
    ins.set(l.to, (ins.get(l.to) ?? 0) + l.value)
  }
  for (const [n, o] of outs) {
    const i = ins.get(n)
    if (i !== undefined && o > i * 1.005) issues.push({ message: `「${n}」から出る量(${+o.toFixed(6)})が、入る量(${+i.toFixed(6)})より多くなっています` })
  }
  // 行き先のない節に、いくつもの元から流れが入ると、同じ名前の行き先が1つの節にまとまる(環境ごとの「計算」など、分けたつもりの行き先が混ざり、帯が交差する)
  for (const n of ins.keys()) {
    if (outs.has(n)) continue
    const into = kept.filter((l) => l.to === n)
    const from = [...new Set(into.map((l) => l.from))]
    if (from.length > 1) issues.push({ line: lineOf.get(into[1]), message: `「${n}」には ${from.join("・")} からの流れが1つの節にまとまって入ります。元ごとに分けるなら「${from[0]}/${n}」のように、元の名前と / を前に付けます(図には「${n}」と出ます)` })
  }
  return { kind: "sankey", unit, links }
}

/**
 * サンキーの節の出す名前。「本番/計算」のように、ほかの節の名前と / を前に付けた節は、同じ名前の別の節として並べ、図には / の後ろだけを出す
 * (「CI/CD」のように、前がどの節の名前でもなければそのまま出す)
 */
export function sankeyLabel(name: string, nodes: Iterable<string>) {
  const i = name.indexOf("/")
  if (i <= 0 || i === name.length - 1) return name
  return new Set(nodes).has(name.slice(0, i)) ? name.slice(i + 1) : name
}

/** サンキーの節の列(左から何列目か)。元のない節が0列目、ほかは元の列の一番右の次。輪を閉じる流れは dropped に返し、列を決めるのに使わない */
export function sankeyLayers(links: SankeyLink[]) {
  const nodes = [...new Set(links.flatMap((l) => [l.from, l.to]))]
  const kept: SankeyLink[] = []
  const dropped: SankeyLink[] = []
  const reach = (a: string, b: string): boolean => {
    const seen = new Set<string>()
    const go = (n: string): boolean => n === b || (!seen.has(n) && (seen.add(n), kept.some((l) => l.from === n && go(l.to))))
    return go(a)
  }
  for (const l of links) (reach(l.to, l.from) ? dropped : kept).push(l)
  const layer = new Map<string, number>()
  const at = (n: string): number => {
    const hit = layer.get(n)
    if (hit !== undefined) return hit
    const v = Math.max(0, ...kept.filter((l) => l.to === n).map((l) => at(l.from) + 1))
    layer.set(n, v)
    return v
  }
  nodes.forEach(at)
  // 行き先のない節(最後の受け手)は一番右の列にそろえる(費用の内訳の行き先が途中の列に浮かないように)
  const last = Math.max(0, ...layer.values())
  for (const n of nodes) if (!kept.some((l) => l.from === n) && kept.some((l) => l.to === n)) layer.set(n, last)
  return { nodes, layer, kept, dropped }
}

function parsePie(body: string[], words: string[], issues: FigureIssue[]): Figure {
  const slices: PieSlice[] = []
  let title = ""
  let unit = ""
  const marks: boolean[] = []
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    if (!slices.length && !title && isHead(raw)) {
      const c = cellsOf(raw.trim())
      title = c[1].replace(SERIES_UNIT, "").trim()
      unit = unitOf(c[1])
      return
    }
    const c = cellsOf(raw.trim())
    const v = figureNum(c[1])
    if (!c[0] || v === null) return void issues.push({ line: k, message: "割合の行は「名前 | 値」の形で、値を数で書いてください(46% のように % を付けてもよい)" })
    if (v <= 0) return void issues.push({ line: k, message: `「${c[0]}」の値 ${v} は 0 より大きくしてください(0 以下は円に描けません)` })
    if (slices.some((s) => s.name === c[0])) issues.push({ line: k, message: `「${c[0]}」が2回あります。1行にまとめてください` })
    marks.push(/[%％]\s*$/.test(c[1]))
    slices.push({ name: c[0], value: v })
  })
  const percent = marks.length > 0 && marks.every(Boolean)
  if (marks.some(Boolean) && !percent) issues.push({ message: "% を付けた値と付けない値が混ざっています。全部を % の割合で書くか、全部を量で書いてください(量なら割合は自動で出ます)" })
  const total = slices.reduce((a, s) => a + s.value, 0)
  if (percent && Math.abs(total - 100) > 0.5) issues.push({ message: `割合の合計が ${+total.toFixed(2)}% で、100% になりません。足りない分は「その他」の行に書いてください` })
  if (!slices.length) issues.push({ error: true, message: "```pie の中に「名前 | 値」の行を書いてください(1行目を「項目 | 費用(万円)」の見出しにすると単位が出ます)" })
  const unknown = words.filter((w) => !(PIE_WORDS as readonly string[]).includes(w))
  if (unknown.length) issues.push({ message: `\`\`\`pie の後ろの ${unknown.map((w) => `"${w}"`).join("・")} は読めません(書けるのは ${PIE_WORDS.join(" / ")})` })
  return { kind: "pie", donut: words.includes("donut"), title, unit: percent ? "%" : unit, percent, slices }
}

function parseTreemap(body: string[], issues: FigureIssue[]): Figure {
  let title = ""
  let unit = ""
  // 1行目が「項目 | 費用(万円)」(2つ目が数でない)なら、量の見出し(単位)。区画の行は「名前 | 量」、まとまりの行は名前だけ
  const first = body.findIndex((l) => l.trim())
  const headAt = first >= 0 && isHead(body[first]) ? first : -1
  if (headAt >= 0) {
    const c = cellsOf(body[headAt].trim())
    title = c[1].replace(SERIES_UNIT, "").trim()
    unit = unitOf(c[1])
  }
  const roots = parseTree(body, issues, (_, k) => k === headAt)
  const walk = (n: FigureNode) => {
    const cell = n.note.split("|")[0]
    const v = cell.trim() ? figureNum(cell) : null
    if (cell.trim() && v === null) issues.push({ line: n.line, message: `「${n.name}」の量が数として読めません` })
    if (v !== null) n.value = v
    n.note = ""
    n.children.forEach(walk)
    if (!n.children.length && (n.value === undefined || n.value <= 0)) issues.push({ line: n.line, message: `「${n.name}」に量を「${n.name} | 120」のように 0 より大きい数で書いてください(量のない区画は描けません)` })
    if (n.children.length && n.value !== undefined) {
      const sum = nodeValue(n)
      if (Math.abs(sum - n.value) > Math.max(1e-9, Math.abs(n.value) * 0.005)) issues.push({ line: n.line, message: `「${n.name}」の量 ${n.value} が、中の区画の合計 ${+sum.toFixed(6)} と合いません(中の合計で描きます)` })
    }
  }
  roots.forEach(walk)
  if (!roots.length) issues.push({ error: true, message: "```treemap の中に「名前 | 量」の行を書いてください(2文字の字下げで入れ子にすると、まとまりの中に区画が入ります)" })
  return { kind: "treemap", title, unit, roots }
}

function parseRadar(body: string[], issues: FigureIssue[]): Figure {
  const f = { kind: "radar" as const, head: "", series: [] as string[], max: undefined as number | undefined, axes: [] as { name: string; values: (number | null)[] }[] }
  let head = false
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    if (l.startsWith("=")) {
      const v = figureNum(cellsOf(l.slice(1))[0])
      if (v === null || v <= 0) issues.push({ line: k, message: "「= 5」の形で、目盛りの最大(満点)を 0 より大きい数で書いてください" })
      else f.max = v
      return
    }
    const c = cellsOf(l)
    if (!head) {
      head = true
      f.head = c[0]
      f.series = c.slice(1)
      return
    }
    const values = f.series.map((_, i) => figureNum(c[i + 1]))
    if (values.some((v) => v === null)) issues.push({ line: k, message: "軸の行は「軸の名前 | 値 | 値」の形で、系列の数だけ値を数で書いてください" })
    if (values.some((v) => v !== null && v < 0)) issues.push({ line: k, message: "レーダーの値は 0 以上にしてください(中心が 0 です)" })
    if (f.max !== undefined && values.some((v) => v !== null && v > f.max!)) issues.push({ line: k, message: `「${c[0]}」の値が最大 ${f.max} を超えています` })
    f.axes.push({ name: c[0], values })
  })
  if (!f.series.length || f.axes.length < 3) issues.push({ error: true, message: "```radar の1行目に「軸 | 系列 | 系列」の見出し、続けて「軸の名前 | 値 | 値」の行を3行以上書いてください" })
  else {
    if (f.axes.length < RADAR_AXES[0] || f.axes.length > RADAR_AXES[1]) issues.push({ message: `軸が ${f.axes.length} 本あります。レーダーの軸は ${RADAR_AXES[0]}〜${RADAR_AXES[1]} 本にしてください(少ないと形にならず、多いと角度が詰まって読めません。多いなら表か棒にします)` })
    if (f.series.length > RADAR_SERIES) issues.push({ message: `系列が ${f.series.length} つあります。レーダーの面は ${RADAR_SERIES} つまでにしてください(重なって読めません)` })
  }
  return f
}

function parsePacket(body: string[], words: string[], issues: FigureIssue[]): Figure {
  const w = words[0] ? Number(words[0]) : 32
  const bits = (PACKET_BITS as readonly number[]).includes(w) ? w : 32
  if (words[0] && bits !== w) issues.push({ message: `\`\`\`packet の後ろの "${words[0]}" は読めません(1行のビット数として書けるのは ${PACKET_BITS.join(" / ")})` })
  const fields: PacketField[] = []
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const [range = "", name = ""] = cellsOf(raw.trim())
    const next = fields.length ? fields[fields.length - 1].to + 1 : 0
    const plus = /^\+(\d+)$/.exec(range)
    const m = /^(\d+)(?:\s*[-–〜~]\s*(\d+))?$/.exec(range)
    const span = plus ? [next, next + Number(plus[1]) - 1] : m ? [Number(m[1]), Number(m[2] ?? m[1])] : null
    if (!span || !name || (plus && Number(plus[1]) < 1)) return void issues.push({ line: k, message: "パケット図の行は「0-15 | フィールド名」(ビットの範囲)か「+8 | フィールド名」(前の続きから 8 ビット)の形で書いてください" })
    const [from, to] = span
    if (from > to) return void issues.push({ line: k, message: `ビットの範囲 ${from}-${to} は、小さい方を先に書いてください` })
    if (from < next) issues.push({ line: k, message: `「${name}」(${from}〜${to})が、前のフィールド(〜${next - 1})と重なっています` })
    else if (from > next) issues.push({ line: k, message: `${next}〜${from - 1} ビットが空いています。予約などのフィールドとして書いてください` })
    if (from >= next) fields.push({ from, to, name })
  })
  if (!fields.length) issues.push({ error: true, message: "```packet の中に「0-15 | フィールド名」の行を書いてください" })
  return { kind: "packet", bits, fields }
}

const ARROW = /^(.+?)\s*-+>\s*(.+?)(?:\s*:\s*(.*))?$/

function parseBlock(body: string[], issues: FigureIssue[]): Figure {
  const rows: (string | null)[][] = []
  const arrows: BlockArrow[] = []
  const lineOf = new Map<string, number>()
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const a = ARROW.exec(raw.trim())
    if (a) return void arrows.push({ from: a[1], to: a[2], label: a[3]?.trim() ?? "" })
    // 空のセル(と「-」)は格子の空き。行の頭の「| 」で左を空けられる。行の終わりの空きは描く所がないだけで害はない
    const cells = cellsOf(raw.trim()).map((c) => (c === "" || c === "-" ? null : c))
    for (const c of cells) {
      if (!c) continue
      if (lineOf.has(c)) issues.push({ line: k, message: `ブロック「${c}」が2つあります。矢印でどちらを指すか決まらないので、名前を分けてください` })
      else lineOf.set(c, k)
    }
    rows.push(cells)
  })
  arrows.forEach((a) => {
    const missing = [a.from, a.to].filter((n) => !lineOf.has(n))
    if (missing.length) issues.push({ message: `矢印「${a.from} -> ${a.to}」の ${missing.map((n) => `「${n}」`).join("・")} が、並べたブロックにありません` })
  })
  if (!lineOf.size) issues.push({ error: true, message: "```block の中に、ブロックを `|` で区切って並べた行(1行が格子の1段)と、「元 -> 先: ラベル」の矢印の行を書いてください" })
  return { kind: "block", rows, arrows: arrows.filter((a) => lineOf.has(a.from) && lineOf.has(a.to)) }
}

export function parseFigure(lang: FigureLang, body: string[], words: string[]): { figure: Figure; issues: FigureIssue[] } {
  const issues: FigureIssue[] = []
  const figure =
    lang === "mindmap" || lang === "wbs"
      ? parseMind(lang, body, issues)
      : lang === "quadrant"
        ? parseQuadrant(body, issues)
        : lang === "sankey"
          ? parseSankey(body, issues)
          : lang === "pie"
            ? parsePie(body, words, issues)
            : lang === "treemap"
              ? parseTreemap(body, issues)
              : lang === "radar"
                ? parseRadar(body, issues)
                : lang === "packet"
                  ? parsePacket(body, words, issues)
                  : parseBlock(body, issues)
  return { figure, issues }
}
