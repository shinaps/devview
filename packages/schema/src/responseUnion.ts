import { z } from "zod"

const name = z.string().trim().min(1)
const property = z.strictObject({
  name,
  type: z.enum(["string", "number", "integer", "boolean"]),
  required: z.boolean(),
  null: z.boolean().optional(),
  values: z.array(z.string()).min(1).optional(),
  desc: z.string().optional(),
})

export const ResponseUnion = z
  .strictObject({
    name: z.string().regex(/^[A-Z][A-Za-z0-9_]*$/, "大文字で始まる型名を書いてください"),
    discriminator: name,
    common: z.array(property).default([]),
    variants: z.array(z.strictObject({ value: name, fields: z.array(property), example: z.record(z.string(), z.json()) })).min(2),
  })
  .superRefine(({ discriminator, common, variants }, ctx) => {
    const error = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message })
    const seen = new Set<string>()
    const properties = (fields: typeof common, path: (string | number)[], names: Set<string>) =>
      fields.forEach((f, i) => {
        if (names.has(f.name)) error([...path, i, "name"], "判別キーやほかの項目と名前が重なっています")
        names.add(f.name)
        if (f.values && (f.type !== "string" || new Set(f.values).size !== f.values.length))
          error([...path, i, "values"], "values は string の項目に重複しない文字列で指定してください")
      })
    const base = new Set([discriminator])
    properties(common, ["common"], base)
    variants.forEach(({ value, fields, example }, i) => {
      const at = ["variants", i]
      if (seen.has(value)) error([...at, "value"], "分岐ごとに異なる判別値を書いてください")
      seen.add(value)
      const names = new Set(base)
      properties(fields, [...at, "fields"], names)
      const check = (key: string, message: string) => error([...at, "example", key], message)
      if (example[discriminator] !== value) check(discriminator, `例の ${discriminator} は ${JSON.stringify(value)} にしてください`)
      for (const key of Object.keys(example)) if (!names.has(key)) check(key, "この分岐にない項目です。定義か例を確認してください")
      for (const f of [...common, ...fields]) {
        if (!Object.hasOwn(example, f.name)) {
          if (f.required) check(f.name, "例に必須項目を含めてください")
          continue
        }
        const x = example[f.name]
        if (x === null && f.null) continue
        if (!(f.type === "integer" ? Number.isInteger(x) : typeof x === f.type)) check(f.name, `例に ${f.type} の値を書いてください`)
        else if (f.values && !f.values.includes(String(x))) check(f.name, "values に含まれる値を書いてください")
      }
    })
  })
export type ResponseUnion = z.infer<typeof ResponseUnion>

const key = (s: string) => (/^[a-zA-Z_$][\w$]*$/.test(s) ? s : JSON.stringify(s))

// 判別キーをすべての分岐の先頭に置き、型名をたどらずに値と項目を対応づけられるようにする。
export function unionType(u: ResponseUnion) {
  const branches = u.variants.map((v) => {
    const rows = [...u.common, ...v.fields].map((f) => {
      const type = f.values?.map((s) => JSON.stringify(s)).join(" | ") ?? (f.type === "integer" ? "number" : f.type)
      const note = [f.type === "integer" ? "整数" : "", f.desc]
        .filter(Boolean)
        .join("、")
        .replace(/[\r\n\u2028\u2029]+/g, " ")
      return `      ${key(f.name)}${f.required ? "" : "?"}: ${type}${f.null ? " | null" : ""}${note ? "  // " + note : ""}`
    })
    return ["  | {", `      ${key(u.discriminator)}: ${JSON.stringify(v.value)}`, ...rows, "    }"].join("\n")
  })
  return [`type ${u.name} =`, ...branches].join("\n")
}

export const unionAdvice =
  "判別可能なユニオン（discriminatedUnion）は response.union に書いてください。name と discriminator を指定し、共通項目は common、分岐は variants に value・fields・example を全種類分書きます。response.fields と response.example は外してください"

/** 列挙値だけでは型が変わるとは限らない。応答直下の別の項目がその値に依存するときだけ分岐を求める。 */
export function responseShape(fields: { name: string; type: string; desc: string; in?: string; change?: string }[]) {
  const body = fields.filter((f) => f.in !== "header" && f.change !== "removed")
  const keys = new Map(body.map((f) => [f.name, f]))
  for (const field of body) {
    const text = field.desc.replace(/[`"'「」]/g, "")
    const conditions = text.matchAll(
      /(?:^|[\s（(。、])([a-zA-Z_][\w-]*)\s*(?:={1,3}|が|は)\s*([\w.-]+)\s*(?:の(?:場合|とき|時)|なら)?\s*(?:のみ|だけ|に限り|にだけ|の場合に限り)\s*(?:返(?:す|される)|含(?:む|まれる)|付く|(?:返却|存在|付与|出現|必須)(?:する|される|です|[。、\s]|$))/g,
    )
    for (const [, k, v] of conditions) {
      const key = keys.get(k)
      if (!key || field === key) continue
      const literals = key.type.split("|").map((s) => s.trim())
      if (key.type === "string" || (literals.length > 1 && literals.some((s) => s === '"' + v + '"' || s === "'" + v + "'"))) return { key: k, field: field.name }
    }
  }
}
