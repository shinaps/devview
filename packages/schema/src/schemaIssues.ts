/**
 * データ(JSON)のスキーマの誤りを、書き手に読める日本語にする。Zod の文("Invalid input: expected object, received undefined")は
 * どの項目に何を書けばよいかを言わないので、項目の説明(meta の doc)・書ける値・形をスキーマからたどって添える。
 * あわせて、誤りの所を仮の値で埋めて検証を続けるための値も作る(1回の check で、参照の誤りや文書の誤りまでまとめて出すため)
 */
import type { z } from "zod"

type Any = z.ZodType
type Def = {
  type: string
  innerType?: Any
  element?: Any
  shape?: Record<string, Any>
  entries?: Record<string, string>
  getter?: () => Any
  options?: Any[]
  values?: unknown[]
  in?: Any
  out?: Any
}
const def = (s: Any) => (s as unknown as { def: Def }).def
const docOf = (s: Any): string | undefined => (s as unknown as { meta(): { doc?: string } | undefined }).meta()?.doc

/**
 * optional・default・lazy・pipe を外した中身と、途中で付いた説明。
 * pipe は、in が transform(z.preprocess の前処理)なら out をたどる。前処理は値を書き換えるだけで形を持たないので、
 * in をたどると書ける形も仮の値も分からず、誤りを仮の値で埋められない(要素ごと外れ、別の所に偽の参照切れが出る)
 */
function unwrap(s: Any): { inner: Any; required: boolean; doc?: string } {
  let required = true
  let doc = docOf(s)
  for (;;) {
    const d = def(s)
    if (d.type === "optional" || d.type === "default" || d.type === "nullable" || d.type === "prefault") {
      required &&= d.type === "nullable"
      s = d.innerType!
    } else if (d.type === "lazy") s = d.getter!()
    else if (d.type === "pipe") s = def(d.in!).type === "transform" ? d.out! : d.in!
    else break
    doc ??= docOf(s)
  }
  return { inner: s, required, doc }
}

/** スキーマを path にそってたどる。たどれなければ undefined(union は path の先を持つ最初の候補) */
export function schemaAt(root: Any, path: PropertyKey[]): { schema: Any; doc?: string } | undefined {
  let cur: Any = root
  let doc: string | undefined
  for (const seg of path) {
    const { inner } = unwrap(cur)
    const d = def(inner)
    if (d.type === "array" && typeof seg === "number") cur = d.element!
    else if (d.type === "object" && typeof seg === "string" && d.shape![seg]) cur = d.shape![seg]
    else if (d.type === "union") {
      const hit = d.options!.map((o) => schemaAt(o, [seg])).find(Boolean)
      if (!hit) return undefined
      cur = hit.schema
    } else return undefined
    doc = unwrap(cur).doc
  }
  return { schema: cur, doc }
}

const q = (s: string) => `"${s}"`
/** 書ける形を短く言う(何を書けばよいか) */
function shapeText(s: Any): string {
  const { inner } = unwrap(s)
  const d = def(inner)
  switch (d.type) {
    case "string":
      return "文字列"
    case "number":
    case "int":
      return "数"
    case "boolean":
      return "true か false"
    case "enum":
      return `${Object.values(d.entries!).map(q).join(" / ")} のどれか`
    case "literal":
      return d.values!.map((v) => JSON.stringify(v)).join(" / ")
    case "array": {
      const el = unwrap(d.element!).inner
      return def(el).type === "object" ? `[ ${shapeText(el)}, … ] の配列` : `${shapeText(el)}の配列`
    }
    case "object": {
      const keys = Object.entries(d.shape!).filter(([, v]) => unwrap(v).required && !(v as unknown as { meta(): { internal?: boolean } | undefined }).meta()?.internal)
      return keys.length ? `{ ${keys.map(([k]) => `${q(k)}: …`).join(", ")} } のオブジェクト` : "{ } のオブジェクト"
    }
    case "union":
      return [...new Set(d.options!.map(shapeText))].join(" か ")
    case "record":
      return "{ 名前: 値 } のオブジェクト"
    default:
      return "決まった形の値"
  }
}
const typeName = (v: unknown) =>
  v === null
    ? "null"
    : Array.isArray(v)
      ? "配列"
      : typeof v === "string"
        ? "文字列"
        : typeof v === "number"
          ? "数"
          : typeof v === "boolean"
            ? "true / false"
            : typeof v === "object"
              ? "オブジェクト"
              : "値"

const valueAt = (raw: unknown, path: PropertyKey[]) => path.reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<PropertyKey, unknown>)[k] : undefined), raw)

type ZIssue = z.core.$ZodIssue

/** Zod の誤り1つを、項目の名前・説明・書ける形を添えた日本語の文にする */
export function issueText(root: Any, raw: unknown, i: ZIssue): string {
  const at = schemaAt(root, i.path)
  const key = [...i.path].reverse().find((k) => typeof k === "string") as string | undefined
  const name = key ? `${q(key)}${at?.doc && at.doc.length <= 40 ? `(${at.doc})` : ""}` : "データ"
  const want = at ? shapeText(at.schema) : undefined
  const v = valueAt(raw, i.path)
  switch (i.code) {
    case "invalid_type":
      if (v === undefined) return `${name} がありません。${want ?? i.expected}で書いてください`
      return `${name} に${typeName(v)}が書かれています。${want ?? i.expected}で書いてください`
    case "invalid_value":
      if (v === undefined) return `${name} がありません。書けるのは ${i.values.map((x) => JSON.stringify(x)).join(" / ")}`
      return `${name} の ${JSON.stringify(v)} は書けません。書けるのは ${i.values.map((x) => JSON.stringify(x)).join(" / ")}`
    case "too_small":
      if (i.origin === "string") return `${name} が空です。${want ?? "文字列"}で書いてください`
      if (i.origin === "array") return `${name} に少なくとも ${i.minimum} つ書いてください`
      return `${name} は ${i.minimum} 以上にしてください`
    case "too_big":
      return `${name} は ${i.maximum}${i.origin === "array" ? " つ" : ""}以下にしてください`
    case "invalid_union":
      return `${name} の形が違います。${want ?? "決まった形の値"}で書いてください`
    case "invalid_format":
      return `${name} の書き方が違います(${i.format})`
    case "unrecognized_keys":
      return `${i.keys.map(q).join("・")} はスキーマにない項目です`
    default:
      return `${name}: ${i.message}`
  }
}

/** 仮の値に使う文字列。検証を続けた結果のうち、この値が出てくる文は書き手の誤りの言い換えなので捨てる */
export const PLACEHOLDER = "⁣devview-placeholder⁣"

/** スキーマに合う仮の値(必須の項目だけを埋めたもの) */
function placeholder(s: Any): unknown {
  const { inner } = unwrap(s)
  const d = def(inner)
  switch (d.type) {
    case "string":
      return PLACEHOLDER
    case "number":
    case "int":
      return 0
    case "boolean":
      return false
    case "enum":
      return Object.values(d.entries!)[0]
    case "literal":
      return d.values![0]
    case "array":
      return []
    case "object":
      return Object.fromEntries(Object.entries(d.shape!).flatMap(([k, v]) => (unwrap(v).required ? [[k, placeholder(v)]] : [])))
    case "union":
      return placeholder(d.options![0])
    case "record":
      return {}
    default:
      return undefined
  }
}

/**
 * 誤りの所を仮の値で埋めたデータの写しを返す(埋めた所の path も)。仮の値で埋められない所は、その所を含む配列の要素ごと外す。
 * 埋めても通らなければ undefined
 */
export function repairData(root: Any, raw: unknown): { data: unknown; repaired: string[] } | undefined {
  const data = structuredClone(raw) as Record<string, unknown>
  const repaired: string[] = []
  for (let round = 0; round < 6; round++) {
    const r = root.safeParse(data)
    if (r.success) return { data, repaired }
    let progressed = false
    for (const i of r.error.issues) {
      const at = schemaAt(root, i.path)
      const value = at ? placeholder(at.schema) : undefined
      const parentPath = i.path.slice(0, -1)
      const parent = valueAt(data, parentPath)
      const last = i.path.at(-1)
      if (value !== undefined && parent && typeof parent === "object" && last !== undefined) {
        ;(parent as Record<PropertyKey, unknown>)[last] = value
        repaired.push(i.path.join("."))
        progressed = true
        continue
      }
      // 埋められない所: 一番近い配列の要素を外す
      const k = i.path.map((x) => typeof x === "number").lastIndexOf(true)
      if (k < 0) continue
      const arr = valueAt(data, i.path.slice(0, k))
      if (Array.isArray(arr)) {
        arr.splice(i.path[k] as number, 1, undefined)
        repaired.push(i.path.slice(0, k + 1).join("."))
        progressed = true
      }
    }
    // 外した要素は undefined で場所を残している(同じ回のほかの誤りの path がずれないように)。ここで詰める
    const compact = (v: unknown): unknown =>
      Array.isArray(v) ? v.filter((x) => x !== undefined).map(compact) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, compact(b)])) : v
    Object.assign(data, compact(data))
    if (!progressed) return undefined
  }
  return root.safeParse(data).success ? { data, repaired } : undefined
}
