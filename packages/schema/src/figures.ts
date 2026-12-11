import { hasKey, SERIES_UNIT } from "./basics.ts"

/**
 * 量の図(```quadrant・```sankey・```pie)の読み方。
 * どれも1行に1つ、`|` で区切る(```chart と同じ流儀)。単位は値の見出し・系列名の末尾に `(万円)` と書く。
 * check とビューアが同じ読み方をするよう、ここだけで読み、書き間違いも読むときに集める(issues)
 */
export const FIGURE_LANGS = ["quadrant", "sankey", "pie"] as const
export type FigureLang = (typeof FIGURE_LANGS)[number]
export const isFigureLang = (lang: string): lang is FigureLang => (FIGURE_LANGS as readonly string[]).includes(lang)

/** 画面の部品の名前(大きく見るボタンの読み上げにも使う) */
export const FIGURE_LABEL: Record<FigureLang, string> = {
  quadrant: "象限図",
  sankey: "サンキー",
  pie: "円グラフ",
}

/** 書き間違い。line は囲みの中の行の番号(0 から。行に結び付かないものは省く)。error は描けないもの */
export type FigureIssue = { line?: number; message: string; error?: boolean }

export type QuadrantAxis = { name: string; low: string; high: string }
export type QuadrantPoint = { name: string; x: number; y: number }
export type SankeyLink = { from: string; to: string; value: number }
export type PieSlice = { name: string; value: number }

export type Figure =
  | { kind: "quadrant"; x: QuadrantAxis; y: QuadrantAxis; corners: { tr: string; tl: string; bl: string; br: string }; points: QuadrantPoint[] }
  | { kind: "sankey"; title: string; unit: string; links: SankeyLink[] }
  | { kind: "pie"; donut: boolean; title: string; unit: string; percent: boolean; slices: PieSlice[] }

/** ```pie の後ろに書ける言葉 */
export const PIE_WORDS = ["donut"] as const
/** 割合の区切りの上限。超えた分は小さい順に「その他」にまとめる(細い区切りは角度で比べられず、色も尽きる) */
export const PIE_MAX = 6
export const PIE_OTHER = "その他"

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

/** 見出しの行か(2つ目のセルが数でない)。値の見出しの単位を「費用(万円)」のように書く所 */
const isHead = (l: string) => {
  const c = cellsOf(l)
  return c.length >= 2 && figureNum(c[1]) === null
}

const CORNER: Record<string, "tr" | "tl" | "bl" | "br"> = { 右上: "tr", 左上: "tl", 左下: "bl", 右下: "br" }
const AXIS: Record<string, "x" | "y"> = { 横: "x", x: "x", 縦: "y", y: "y" }

function parseQuadrant(body: string[], issues: FigureIssue[]): Figure {
  const f = { kind: "quadrant" as const, x: { name: "", low: "", high: "" }, y: { name: "", low: "", high: "" }, corners: { tr: "", tl: "", bl: "", br: "" }, points: [] as QuadrantPoint[] }
  const seen = { x: false, y: false }
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const c = cellsOf(raw.trim())
    const axis = hasKey(AXIS, c[0].toLowerCase()) ? AXIS[c[0].toLowerCase()] : undefined
    if (axis) {
      f[axis] = { name: c[1] ?? "", low: c[2] ?? "", high: c[3] ?? "" }
      seen[axis] = true
      // 低い側・高い側のラベルがないと、軸の端のどちらが良いのか読めない
      const miss = [!c[2] && "低い側", !c[3] && "高い側"].filter(Boolean)
      if (miss.length) issues.push({ line: k, message: `${axis === "x" ? "横" : "縦"}の軸に${miss.join("と")}のラベルがありません。「${axis === "x" ? "横 | 工数 | 小さい | 大きい" : "縦 | 効果 | 低い | 高い"}」のように、軸の名前の後ろに低い側・高い側を書いてください` })
    } else if (hasKey(CORNER, c[0])) f.corners[CORNER[c[0]]] = c[1] ?? ""
    else {
      const x = figureNum(c[1])
      const y = figureNum(c[2])
      // 割合で考えた書き手は 20% と書く。位置は 0〜1 の数なので、書き直す値をそのまま出す
      const pct = [c[1], c[2]].map((v) => /^\s*(-?\d+(?:\.\d+)?)\s*%\s*$/.exec(v ?? "")?.[1])
      if (pct.some((v) => v !== undefined))
        issues.push({ line: k, message: `「${c[0]}」の位置は % ではなく 0〜1 の数で書いてください(${[c[1], c[2]].map((v, i) => (pct[i] !== undefined ? `${v} は ${+(Number(pct[i]) / 100).toFixed(4)}` : "")).filter(Boolean).join("、")})` })
      if (x === null || y === null) return void issues.push({ line: k, message: "点の行は「名前 | 横の位置 | 縦の位置」の形で、位置を 0〜1 の数で書いてください(軸は「横 | 名前 | 低い | 高い」、象限は「右上 | 名前」)" })
      if ((x < 0 || x > 1 || y < 0 || y > 1) && !pct.some((v) => v !== undefined)) issues.push({ line: k, message: `「${c[0]}」の位置 ${x}, ${y} が 0〜1 の外です。端に寄せて描きます` })
      // ちょうど 0.5 の点は十字の線の上に乗り、どちらの象限の案か図から読めない(描くときは右・上の象限として扱う)
      if (x === 0.5 || y === 0.5) issues.push({ line: k, message: `「${c[0]}」は象限の境の上です(位置 0.5)。どちらの象限の案か読めるよう、0.5 から少しずらしてください` })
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
  let title = ""
  let head = false
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const c = cellsOf(raw.trim())
    if (!head && !links.length && c.length >= 3 && figureNum(c[2]) === null) {
      head = true
      unit = unitOf(c[2])
      // 見出しの量の列の名前(「費用(万円)」の「費用」)は、図の名前(読み上げ)に使う
      title = c[2].replace(SERIES_UNIT, "").trim()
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
  return { kind: "sankey", title, unit, links }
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

/** サンキーの節の列(左から何列目か)。元のない節が0列目、ほかは元の列の一番右の次(行き先のない節も同じ)。輪を閉じる流れは dropped に返し、列を決めるのに使わない */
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
  // 行き先のない節も、その深さ(元の列の次)に置く。右端にそろえると、そこへの帯が途中の列を飛ばし、途中の節を経由した流れに読める
  nodes.forEach(at)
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
    if (!c[0] || v === null) return void issues.push({ line: k, message: "円グラフの行は「名前 | 値」の形で、値を数で書いてください(46% のように % を付けてもよい)" })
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

export function parseFigure(lang: FigureLang, body: string[], words: string[]): { figure: Figure; issues: FigureIssue[] } {
  const issues: FigureIssue[] = []
  const figure =
    lang === "quadrant"
      ? parseQuadrant(body, issues)
      : lang === "sankey"
        ? parseSankey(body, issues)
        : parsePie(body, words, issues)
  return { figure, issues }
}
