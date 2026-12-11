/**
 * 試算(```calc)の読み方・計算・数の出し方。
 *
 * 書き手(エージェント)は前提と式だけを書き、計算の結果は書かない。結果は devview が計算する。
 * 前提を変えたのに結論の数が古いまま、という手計算のずれと、作った数をなくすための部品(設計文書の容量の試算で実際に起きた)。
 *
 * 1行に1つ、`名前 = 右辺 | …` で書く:
 * - 前提: 右辺が数と単位(`DAU = 10万人 | 実測`)。後ろのセルは出どころ(実測・資料・仮定・未実測)とメモ。
 *   比べたい場合は値を「・」で並べる(`投稿率 = 10%・50% | 仮定`)。並べられる前提は1つの囲みに1つだけ(組み合わせが掛け算で増えると表が読めない)
 * - 式: 右辺がほかの名前を使った式(`週の投稿数 = DAU × WAU倍率 × 投稿率 | 件`)。後ろのセルは単位とメモ
 *
 * 式の文法は小さく安全にする(四則・括弧・べき・min/max だけ。eval は使わず、ここで読む)。
 * 単位は換算の倍率だけを持つ: バイト(B・KB・MB・GB・TB・PB は10進、KiB などは2進)と、万・億・兆・%。
 * 計算は換算した値(バイト・1倍の数)のまま丸めずに行い、出すときに書き手が書いた単位へ戻して丸める。
 * 時間(秒・週)は換算しない: 件/週 と 件 を掛け合わせたとき、時間の換算を黙って入れると、書き手の意図と違う数を作りうる(週と年の換算は式に × 52 と書かせる)。
 * 代わりに、バイトの次数(KB を何回掛けたか)だけを追い、足し算の両辺や書いた単位と食い違えば知らせる(KB と件を足した・GB と書いたのにバイトを含まない、など)
 */
import type { FigureIssue } from "./figures.ts"

/** 前提の出どころ。仮定・未実測は読み手が動かして確かめたい数、実測・資料は根拠のある数 */
export const CALC_SOURCES = ["実測", "資料", "仮定", "未実測"] as const
export type CalcSource = (typeof CALC_SOURCES)[number]

/** 単位。scale は書いた単位の1が、計算に使う値でいくつか(GB なら 1e9 バイト)。bytes はバイトの次数(KB/件 なら 1、件 なら 0) */
export type CalcUnit = { text: string; scale: number; bytes: number }

export type CalcNode =
  | { t: "num"; v: number; text: string }
  | { t: "name"; name: string }
  | { t: "op"; op: "+" | "-" | "*" | "/" | "^"; a: CalcNode; b: CalcNode }
  | { t: "neg"; a: CalcNode }
  | { t: "fn"; name: "min" | "max"; args: CalcNode[] }
  | { t: "paren"; a: CalcNode }

export type CalcInput = { kind: "input"; name: string; values: number[]; texts: string[]; unit: CalcUnit; source?: CalcSource; note: string; line: number }
export type CalcFormula = { kind: "formula"; name: string; expr: CalcNode; source: string; unit: CalcUnit; note: string; line: number }
export type CalcLine = CalcInput | CalcFormula
/** axis は値を並べた前提の名前(比べる場合の列)。order は式を計算できる順(輪や未定義の名前のある式は入らない) */
export type Calc = { lines: CalcLine[]; axis?: string; order: string[] }

// ---- 単位 ----

const BYTE: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 }
const KANJI: Record<string, number> = { 千: 1e3, 万: 1e4, 億: 1e8, 兆: 1e12 }

/** 単位の1語(/ で割った片方)。先頭の万・億(「万件」)と、バイトの単位を読む。ほかの語(件・人・秒・週)は倍率1の名札 */
function unitPart(s: string): { scale: number; bytes: number } {
  let scale = 1
  let rest = s.trim()
  const k = /^(千|万|億|兆)(.*)$/.exec(rest)
  if (k && k[2]) {
    scale *= KANJI[k[1]]
    rest = k[2]
  }
  if (rest === "%" || rest === "％") return { scale: scale * 0.01, bytes: 0 }
  const b = BYTE[rest]
  return b ? { scale: scale * b, bytes: 1 } : { scale, bytes: 0 }
}

/** 単位の文字(「KB/件」「件/秒」「GB」「%」)を倍率とバイトの次数にする。/ の後ろは割る */
export function parseUnit(text: string): CalcUnit {
  const t = text.trim()
  if (!t) return { text: "", scale: 1, bytes: 0 }
  const [num, ...den] = t.split("/")
  const n = unitPart(num)
  let scale = n.scale
  let bytes = n.bytes
  for (const d of den) {
    const p = unitPart(d)
    scale /= p.scale
    bytes -= p.bytes
  }
  return { text: t, scale, bytes }
}

// ---- 数の出し方 ----

/** 有効数字3桁。100 以上は整数に丸める(58.5週・7.25 GB・208要求/秒・4,167件) */
function round3(x: number): string {
  const a = Math.abs(x)
  if (a === 0) return "0"
  if (a >= 100) return Math.round(x).toLocaleString("ja-JP")
  const digits = Math.max(0, 2 - Math.floor(Math.log10(a)))
  return String(+x.toFixed(digits))
}

/**
 * 書いた単位での値を、日本語で読みやすい数にする。1万以上は万・億・兆で区切り(104万・1.2億)、それ未満は有効数字3桁。
 * 丸めは出すときだけ(計算は丸めない)
 */
export function calcNumber(x: number): string {
  if (!Number.isFinite(x)) return "—"
  const a = Math.abs(x)
  for (const [k, v] of [["兆", 1e12], ["億", 1e8], ["万", 1e4]] as const) if (a >= v) return `${round3(x / v)}${k}`
  return round3(x)
}

/** 単位を数に添える。英字で始まる単位(KB・GB)は空白を挟み、日本語の単位(件・人・週)と % は続けて書く */
export const withCalcUnit = (num: string, unit: string) => (!unit ? num : /^[A-Za-z]/.test(unit) ? `${num} ${unit}` : `${num}${unit}`)

/** 計算に使う値(バイト・1倍の数)を、単位を付けた読みやすい数にする */
export function calcValue(v: number, unit: CalcUnit): string {
  if (!Number.isFinite(v)) return "—"
  if (unit.text === "%" || unit.text === "％") return `${round3(v * 100)}%`
  return withCalcUnit(calcNumber(v / unit.scale), unit.text)
}

// ---- 式の読み方 ----

/** 名前に使えない字(演算子・括弧・区切り・空白)。名前はこれ以外の字の連なり */
const STOP = /[\s+\-−×*·÷/^(),（）=|]/
/** 数の書き方。3桁の区切りの , は後ろにちょうど3桁が続くときだけ(min(1,2) の , を区切りと読まない) */
const NUM = /^\d+(?:,\d{3}(?!\d))*(?:\.\d+)?(?:千|万|億|兆)?%?/

type Tok = { k: "num"; v: number; text: string } | { k: "name"; text: string } | { k: "op"; text: string }

function numberOf(text: string): number {
  const m = /^([\d,]+(?:\.\d+)?)(千|万|億|兆)?(%)?$/.exec(text)!
  let v = Number(m[1].replace(/,/g, ""))
  if (m[2]) v *= KANJI[m[2]]
  if (m[3]) v /= 100
  return v
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (STOP.test(c)) {
      const op = c === "−" ? "-" : c === "×" || c === "·" ? "*" : c === "÷" ? "/" : c === "（" ? "(" : c === "）" ? ")" : c
      if (op === "=" || op === "|") throw new Error(`式の中に「${c}」は書けません`)
      out.push({ k: "op", text: op })
      i++
      continue
    }
    const rest = src.slice(i)
    const n = NUM.exec(rest)
    // 数のすぐ後ろに名前の字が続けば、全体が名前(「1件あたり容量」「8GB到達週」)
    if (n && (n[0].length === rest.length || STOP.test(rest[n[0].length]))) {
      out.push({ k: "num", v: numberOf(n[0]), text: n[0] })
      i += n[0].length
      continue
    }
    let j = i
    while (j < src.length && !STOP.test(src[j])) j++
    out.push({ k: "name", text: src.slice(i, j) })
    i = j
  }
  return out
}

/** 式を読む。+ − < × ÷ < 単項の − < ^(右から)の順に強い。関数は min・max だけ */
export function parseExpr(src: string): CalcNode {
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const isOp = (s: string) => peek()?.k === "op" && peek()!.text === s
  const expect = (s: string) => {
    if (!isOp(s)) throw new Error(`「${s}」がありません`)
    p++
  }
  const sum = (): CalcNode => {
    let a = term()
    while (isOp("+") || isOp("-")) {
      const op = toks[p++].text as "+" | "-"
      a = { t: "op", op, a, b: term() }
    }
    return a
  }
  const term = (): CalcNode => {
    let a = unary()
    while (isOp("*") || isOp("/")) {
      const op = toks[p++].text as "*" | "/"
      a = { t: "op", op, a, b: unary() }
    }
    return a
  }
  const unary = (): CalcNode => {
    if (isOp("-")) {
      p++
      return { t: "neg", a: unary() }
    }
    return power()
  }
  const power = (): CalcNode => {
    const a = primary()
    if (isOp("^")) {
      p++
      return { t: "op", op: "^", a, b: unary() }
    }
    return a
  }
  const primary = (): CalcNode => {
    const t = peek()
    if (!t) throw new Error("式が途中で終わっています")
    if (t.k === "num") {
      p++
      return { t: "num", v: t.v, text: t.text }
    }
    if (t.k === "op" && t.text === "(") {
      p++
      const a = sum()
      expect(")")
      return { t: "paren", a }
    }
    if (t.k === "name") {
      p++
      if (isOp("(")) {
        if (t.text !== "min" && t.text !== "max") throw new Error(`関数「${t.text}」は使えません(使えるのは min・max)`)
        p++
        const args = [sum()]
        while (isOp(",")) {
          p++
          args.push(sum())
        }
        expect(")")
        return { t: "fn", name: t.text, args }
      }
      return { t: "name", name: t.text }
    }
    throw new Error(`「${t.text}」の位置が読めません`)
  }
  const out = sum()
  if (p < toks.length) throw new Error(`「${toks[p].text}」から後ろが読めません`)
  return out
}

/** 式に出てくる名前(書いた順・重なりなし) */
export function exprNames(n: CalcNode, out: string[] = []): string[] {
  if (n.t === "name") {
    if (!out.includes(n.name)) out.push(n.name)
  } else if (n.t === "op") {
    exprNames(n.a, out)
    exprNames(n.b, out)
  } else if (n.t === "neg" || n.t === "paren") exprNames(n.a, out)
  else if (n.t === "fn") n.args.forEach((a) => exprNames(a, out))
  return out
}

// ---- 囲みの読み方 ----

/** 前提の右辺: 数(万・億・% も)と単位。単位に演算子・空白は入らない */
const VALUE = /^(-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(千|万|億|兆)?\s*(%|％)?\s*([^\s+\-−×*·÷^(),（）=|\d/][^\s+\-−×*·÷^(),（）=|]*)?$/

function parseValue(text: string): { v: number; unit: string } | null {
  const m = VALUE.exec(text.trim())
  if (!m) return null
  let v = Number(m[1].replace(/,/g, ""))
  if (m[2]) v *= KANJI[m[2]]
  if (m[3]) {
    if (m[4]) return null
    return { v: v / 100, unit: "%" }
  }
  const unit = parseUnit(m[4] ?? "")
  return { v: v * unit.scale, unit: unit.text }
}

/**
 * 読み手が打ち込んだ前提の値を、計算に使う値にする。単位は省いてよく(省けば前提の単位)、書くなら前提と同じ単位の仲間(KB の前提に「16 KB」「0.016 MB」)。
 * 読めなければ null
 */
export function parseCalcValue(text: string, unit: CalcUnit): number | null {
  const r = parseValue(text.replace(/\s+/g, " "))
  if (!r) return null
  if (!r.unit) return unit.text === "%" || unit.text === "％" ? r.v / 100 : r.v * unit.scale
  if (r.unit === "%") return unit.text === "%" || unit.text === "％" ? r.v : null
  return parseUnit(r.unit).bytes === unit.bytes ? r.v : null
}

/** 式のバイトの次数。読めない組み合わせ(足し算の両辺が違う)は mismatch に入れる */
function bytesOf(n: CalcNode, env: Map<string, number>, mismatch: string[]): number {
  switch (n.t) {
    case "num":
      return 0
    case "name":
      return env.get(n.name) ?? 0
    case "neg":
    case "paren":
      return bytesOf(n.a, env, mismatch)
    case "fn": {
      const bs = n.args.map((a) => bytesOf(a, env, mismatch))
      if (new Set(bs).size > 1) mismatch.push(`${n.name} の引数`)
      return bs[0]
    }
    case "op": {
      const a = bytesOf(n.a, env, mismatch)
      const b = bytesOf(n.b, env, mismatch)
      if (n.op === "+" || n.op === "-") {
        if (a !== b) mismatch.push("足し引きの両辺")
        return a
      }
      if (n.op === "*") return a + b
      if (n.op === "/") return a - b
      return n.b.t === "num" ? a * n.b.v : a
    }
  }
}

export function parseCalc(body: string[]): { calc: Calc; issues: FigureIssue[] } {
  const issues: FigureIssue[] = []
  const lines: CalcLine[] = []
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const cells = l.split("|").map((x) => x.trim())
    const eq = cells[0].indexOf("=")
    if (eq < 0) return void issues.push({ line: k, error: true, message: "試算の行は「名前 = 値 | 出どころ」(前提)か「名前 = 式 | 単位」(式)の形で書いてください" })
    const name = cells[0].slice(0, eq).trim()
    const right = cells[0].slice(eq + 1).trim()
    if (!name) return void issues.push({ line: k, error: true, message: "= の前に名前を書いてください" })
    if (STOP.test(name) || /^\d+(?:\.\d+)?(?:千|万|億|兆)?%?$/.test(name))
      return void issues.push({ line: k, error: true, message: `名前「${name}」には空白・演算子(+ − × ÷ / ^)・括弧・, を使えず、数だけの名前にもできません(「WAU / DAU」なら「WAU倍率」のように)` })
    if (lines.some((x) => x.name === name)) return void issues.push({ line: k, error: true, message: `「${name}」が2回あります。名前は1つの囲みの中で一意にしてください` })
    const parts = right.split("・").map((x) => x.trim())
    const vals = parts.map(parseValue)
    if (right && vals.every(Boolean)) {
      const units = new Set(vals.map((x) => x!.unit))
      if (units.size > 1) return void issues.push({ line: k, error: true, message: `「${name}」の比べる値の単位がそろっていません(${[...units].map((u) => u || "単位なし").join("・")})` })
      const unit = parseUnit(vals[0]!.unit === "%" ? "%" : vals[0]!.unit)
      const src = cells[1] && (CALC_SOURCES as readonly string[]).includes(cells[1]) ? (cells[1] as CalcSource) : undefined
      const note = (src ? cells.slice(2) : cells.slice(1)).filter(Boolean).join(" ")
      if (!unit.text) issues.push({ line: k, message: `前提「${name}」の値に単位がありません。数のあとに単位を書いてください(数だけの比なら「2倍」、件数なら「1件」のように)` })
      if (!src) issues.push({ line: k, message: `前提「${name}」の出どころを、値の後ろの「|」のあとに ${CALC_SOURCES.join("・")} のどれかで書いてください(読み手がどの数を疑えばよいか分かるように)` })
      lines.push({ kind: "input", name, values: vals.map((x) => x!.v), texts: parts, unit, ...(src ? { source: src } : {}), note, line: k })
      return
    }
    let expr: CalcNode
    try {
      expr = parseExpr(right)
    } catch (e) {
      return void issues.push({ line: k, error: true, message: `「${name}」の式が読めません: ${(e as Error).message}(使えるのは + − × ÷ ^ と括弧、min・max)` })
    }
    const unit = parseUnit(cells[1] ?? "")
    if (!unit.text) issues.push({ line: k, message: `式「${name}」の単位がありません。式の後ろの「|」のあとに単位を書いてください(件・GB・要求/秒 など。比なら「倍」)` })
    lines.push({ kind: "formula", name, expr, source: right, unit, note: cells.slice(2).filter(Boolean).join(" "), line: k })
  })
  if (!lines.length) issues.push({ error: true, message: "```calc の中に「名前 = 値 | 出どころ」(前提)と「名前 = 式 | 単位」(式)の行を書いてください" })

  const byName = new Map(lines.map((x) => [x.name, x]))
  const axes = lines.filter((x): x is CalcInput => x.kind === "input" && x.values.length > 1)
  if (axes.length > 1)
    issues.push({ line: axes[1].line, error: true, message: `値を「・」で並べて比べられる前提は1つの囲みに1つだけです(${axes.map((x) => x.name).join("・")})。組み合わせを比べるなら囲みを分けてください` })

  // 未定義の名前と、式の輪。計算できる順(order)は、輪にも未定義にもかからない式だけ
  const formulas = lines.filter((x): x is CalcFormula => x.kind === "formula")
  for (const f of formulas)
    for (const n of exprNames(f.expr)) if (!byName.has(n)) issues.push({ line: f.line, error: true, message: `式「${f.name}」の「${n}」は、前提にも式にもありません(名前は = の前と同じ字で書きます)` })
  const order: string[] = []
  const state = new Map<string, "doing" | "done" | "bad">()
  const visit = (name: string, path: string[]): boolean => {
    const x = byName.get(name)
    if (!x) return false
    if (x.kind === "input") return true
    const s = state.get(name)
    if (s === "done") return true
    if (s === "bad") return false
    if (s === "doing") {
      const loop = [...path.slice(path.indexOf(name)), name]
      issues.push({ line: x.line, error: true, message: `式が輪になっています(${loop.join(" → ")})。どれかを前提にしてください` })
      return false
    }
    state.set(name, "doing")
    let ok = true
    for (const n of exprNames(x.expr)) if (!visit(n, [...path, name])) ok = false
    state.set(name, ok ? "done" : "bad")
    if (ok) order.push(name)
    return ok
  }
  for (const f of formulas) visit(f.name, [])

  // バイトの次数(書いた単位と、式が計算する値が食い違わないか)
  const bytes = new Map<string, number>()
  for (const x of lines) if (x.kind === "input") bytes.set(x.name, x.unit.bytes)
  for (const name of order) {
    const f = byName.get(name) as CalcFormula
    const mismatch: string[] = []
    const b = bytesOf(f.expr, bytes, mismatch)
    bytes.set(name, f.unit.text ? f.unit.bytes : b)
    if (mismatch.length) issues.push({ line: f.line, message: `式「${name}」の${mismatch[0]}で、バイトの単位(KB・GB など)を持つ値と持たない値を混ぜています` })
    else if (f.unit.text && b !== f.unit.bytes)
      issues.push({ line: f.line, message: `式「${name}」の単位「${f.unit.text}」と、式が計算する値が合いません(${b ? "式はバイトの量になります。単位を KB・GB などにしてください" : "式はバイトの量になりません。容量の単位をやめるか、容量の前提を掛けてください"})` })
  }

  // 使われていない前提(書いたのに結論に効かない数は、読み手が動かしても何も変わらない)
  const used = new Set(formulas.flatMap((f) => exprNames(f.expr)))
  for (const x of lines) if (x.kind === "input" && formulas.length && !used.has(x.name)) issues.push({ line: x.line, message: `前提「${x.name}」はどの式にも使われていません。結論に効かない前提は消してください` })

  const calc: Calc = { lines, order, ...(axes.length === 1 ? { axis: axes[0].name } : {}) }
  // 計算できない結果(0 で割るなど)
  if (!issues.some((x) => x.error)) {
    const r = evalCalc(calc)
    for (const name of order) {
      if (r.values.get(name)!.some((v) => !Number.isFinite(v))) issues.push({ line: byName.get(name)!.line, message: `式「${name}」の結果が数になりません(0 で割っているなど)` })
    }
  }
  return { calc, issues }
}

// ---- 計算 ----

function evalNode(n: CalcNode, env: Map<string, number>): number {
  switch (n.t) {
    case "num":
      return n.v
    case "name":
      return env.get(n.name) ?? NaN
    case "neg":
      return -evalNode(n.a, env)
    case "paren":
      return evalNode(n.a, env)
    case "fn": {
      const vs = n.args.map((a) => evalNode(a, env))
      return n.name === "min" ? Math.min(...vs) : Math.max(...vs)
    }
    case "op": {
      const a = evalNode(n.a, env)
      const b = evalNode(n.b, env)
      return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : n.op === "/" ? a / b : a ** b
    }
  }
}

/** 比べる場合の数(値を並べた前提がなければ1) */
export const calcCases = (c: Calc) => (c.axis ? (c.lines.find((x) => x.name === c.axis) as CalcInput).values.length : 1)

/**
 * 全部の名前の値を、場合ごとに計算する。overrides は読み手が変えた前提の値(計算に使う値で、場合ごと)。
 * 値は丸めない(丸めは出すときだけ)
 */
export function evalCalc(c: Calc, overrides: ReadonlyMap<string, readonly number[]> = new Map()): { values: Map<string, number[]> } {
  const n = calcCases(c)
  const values = new Map<string, number[]>()
  for (const x of c.lines) if (x.kind === "input") values.set(x.name, [...Array(n).keys()].map((i) => (overrides.get(x.name) ?? x.values)[x.values.length > 1 ? i : 0]))
  for (const name of c.order) {
    const f = c.lines.find((x) => x.name === name) as CalcFormula
    values.set(name, [...Array(n).keys()].map((i) => evalNode(f.expr, new Map([...values].map(([k, v]) => [k, v[i]])))))
  }
  return { values }
}

/** ある名前が使う名前(式をたどった先の前提・式まで)と、それを使う名前。指を置いた行と関わる行を光らせるのに使う */
export function calcRelated(c: Calc, name: string): Set<string> {
  const uses = new Map(c.lines.map((x) => [x.name, x.kind === "formula" ? exprNames(x.expr) : []]))
  const out = new Set([name])
  const up = (n: string) => uses.get(n)?.forEach((m) => !out.has(m) && (out.add(m), up(m)))
  const down = (n: string) => c.lines.forEach((x) => uses.get(x.name)?.includes(n) && !out.has(x.name) && (out.add(x.name), down(x.name)))
  up(name)
  down(name)
  return out
}

// ---- 組版(MathML) ----

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const PREC = { "+": 1, "-": 1, "*": 2, "/": 3, "^": 4 } as const

/**
 * 式を MathML にする。割り算は分数、掛け算は ×。value を渡すと、名前を値(単位付き)に置き換えた形にする(10万人 × 2倍 × 10%)。
 * 名前の要素には data-ref を付ける(指を置いた前提の出てくる所を光らせる)。
 * LaTeX を通さずに木から直接組むのは、日本語の名前を \text{} で包む・LaTeX の特別な字を逃がす手間がなく、名前ごとの印を付けられるため
 */
export function calcMathML(n: CalcNode, value?: (name: string) => string): string {
  const go = (n: CalcNode, inFrac = false): string => {
    switch (n.t) {
      case "num":
        return `<mn>${esc(n.text)}</mn>`
      case "name": {
        // 名前は1字でも立てた字にする(1字の <mi> は斜体になり、「率」のような日本語の名前が傾く)
        if (!value) return `<mi mathvariant="normal" data-ref="${esc(n.name)}">${esc(n.name)}</mi>`
        const v = value(n.name)
        // 数と単位を分ける(数は数字の字、単位は立てた字)。英字の単位(KB)だけ空ける(withCalcUnit と同じ)
        const m = /^(-?[\d,.]+(?:千|万|億|兆)?%?)\s*(.*)$/.exec(v)
        return `<mrow data-ref="${esc(n.name)}">${m ? `<mn>${esc(m[1])}</mn>${m[2] ? `${/^[A-Za-z]/.test(m[2]) ? `<mspace width="0.2em"></mspace>` : ""}<mtext>${esc(m[2])}</mtext>` : ""}` : `<mtext>${esc(v)}</mtext>`}</mrow>`
      }
      case "neg":
        return `<mrow><mo form="prefix">−</mo>${go(n.a)}</mrow>`
      case "paren":
        // 分数の分子・分母の括弧は、線が括弧の代わりになるので外す
        return inFrac ? go(n.a) : `<mrow><mo>(</mo>${go(n.a)}<mo>)</mo></mrow>`
      case "fn":
        return `<mrow><mi>${n.name}</mi><mo>(</mo>${n.args.map((a) => go(a)).join("<mo separator=\"true\">,</mo>")}<mo>)</mo></mrow>`
      case "op": {
        if (n.op === "/") return `<mfrac><mrow>${go(n.a, true)}</mrow><mrow>${go(n.b, true)}</mrow></mfrac>`
        if (n.op === "^") return `<msup><mrow>${go(n.a)}</mrow><mrow>${go(n.b)}</mrow></msup>`
        // 書き手の括弧(paren)はそのまま出す。木の形で要る括弧(a − (b − c) を括弧なしで書くことはできない)は読むときに paren になっている
        const side = (x: CalcNode, right: boolean) => {
          const need = x.t === "op" && x.op !== "/" && x.op !== "^" && (PREC[x.op] < PREC[n.op] || (right && PREC[x.op] === PREC[n.op] && n.op === "-"))
          return need ? `<mrow><mo>(</mo>${go(x)}<mo>)</mo></mrow>` : go(x)
        }
        return `<mrow>${side(n.a, false)}<mo>${n.op === "*" ? "×" : n.op === "-" ? "−" : "+"}</mo>${side(n.b, true)}</mrow>`
      }
    }
  }
  return go(n)
}
