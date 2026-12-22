import { z } from "zod"

/**
 * 箱と線の図(クラス図・ドメインモデル)のデータ。
 * 1つの図を1つの要素(id)として書き、文書には ```devview <id> で置く。図の中の箱の id は図の中だけの名前
 * (文書の [[ID]] の名前空間を、クラス名で埋めないため)。
 * index.ts から読む側なので、index.ts のものは使わない(読み込みが輪になると、片方の定数がまだない所で読まれる)
 */
const Id = z.string().min(1)
const Text = z.string()
const doc = <T extends z.ZodType>(s: T, text: string) => s.meta({ doc: text })
const Change = z.enum(["new", "modified", "removed"])
/**
 * 段階に添付する図(view)。index.ts の Attach と同じ形(index.ts がこのファイルを読むので、そちらから読むと循環する)。
 * 添付先の check と前後の移りは index.ts の ATTACHABLE が diagramAttachables から作る
 */
const Attach = doc(
  z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(Id)).optional(),
  "この箱に添付する図(図の id。複数なら配列)。箱の下に小さな印が付き、押すと全画面でその図が出る",
)

const Member = z.object({
  name: doc(Text, "属性名(enum なら値の名前。メソッドなら `place(items)` のように引数ごと)"),
  type: doc(Text.optional(), "型(メソッドなら戻り値の型)"),
  vis: doc(z.enum(["+", "-", "#", "~"]).optional(), "可視性。`+` 公開 / `-` 非公開 / `#` 継承先まで / `~` パッケージ内"),
  static: doc(z.boolean().optional(), "クラスに1つの属性・メソッドなら true(下線で描く)"),
  change: Change.optional(),
  before: doc(z.object({ name: Text, type: Text, vis: Text }).partial().optional(), "変更(modified)の、変更前の値。変わった属性だけを書く"),
})

export const MODEL_KINDS = ["class", "interface", "abstract", "enum", "aggregate", "entity", "value"] as const
export const MODEL_RELATIONS = ["inherits", "implements", "composition", "aggregation", "association", "dependency"] as const

const ModelBox = z.object({
  id: doc(Id, "図の中の名前(関係の from・to で指す)"),
  name: doc(Text.optional(), "箱に出す名前。省けば id"),
  kind: doc(z.enum(MODEL_KINDS).default("class"), "`class` 既定 / `interface` / `abstract` / `enum` / `aggregate`(集約ルート) / `entity` / `value`(値オブジェクト)"),
  in: doc(Id.optional(), "その箱が属する集約のルート(kind: aggregate の箱の id)。集約の境界の囲みに入る"),
  desc: doc(Text.default(""), "1文。箱の見出しの下に出る"),
  attrs: doc(z.array(Member).default([]), "属性(enum なら値)"),
  methods: doc(z.array(Member).default([]), "メソッド(主なものだけ)"),
  change: Change.optional(),
  before: doc(
    z
      .object({ name: Text, kind: z.enum(MODEL_KINDS) })
      .partial()
      .optional(),
    "変更(modified)の箱の、変更前の名前・種類",
  ),
  attach: Attach,
})

const ModelRelation = z.object({
  from: doc(Id, "箱の id。継承・実装は子の側、合成・集約は全体(持つ側)、関連・依存は使う側"),
  to: doc(Id, "箱の id。継承・実装は親の側、合成・集約は部分(持たれる側)、関連・依存は使われる側"),
  kind: doc(
    z.enum(MODEL_RELATIONS).default("association"),
    "`inherits` 継承(白抜きの三角) / `implements` 実装(破線と白抜きの三角) / `composition` 合成(黒い菱形) / `aggregation` 集約(白い菱形) / `association` 関連 既定(矢印) / `dependency` 依存(破線の矢印)",
  ),
  label: doc(Text.optional(), "関係の名前(短い動詞)"),
  fromMult: doc(Text.optional(), "from の端の多重度(`1` / `0..1` / `1..*` / `*`)"),
  toMult: doc(Text.optional(), "to の端の多重度"),
  change: Change.optional(),
  before: doc(
    z
      .object({ kind: z.enum(MODEL_RELATIONS), label: Text, fromMult: Text, toMult: Text })
      .partial()
      .optional(),
    "変更(modified)の関係の、変わった値の変更前",
  ),
})

export const ClassModel = doc(
  z.object({
    id: doc(Id, "図の ID(英小文字。文書には devview の囲みの後ろにこの ID を書いて置く)"),
    title: doc(Text.optional(), "図の題"),
    boxes: z.array(ModelBox).min(1),
    relations: z.array(ModelRelation).default([]),
  }),
  "クラス図・ドメインモデル。集約ルート(kind: aggregate)と `in` で指した箱は集約の境界で囲む。change・before を書けば ER図と同じ色で変更前後を描く",
)

export type ClassModel = z.infer<typeof ClassModel>
export type ModelBox = ClassModel["boxes"][number]
export type ModelRelation = ClassModel["relations"][number]
export type ModelMember = ModelBox["attrs"][number]

type Issue = { path: string; message: string }
type Diagrams = { models: ClassModel[] }

/** 図の中の名前が重ならない・線の両端が図の中にある、など。check が知らせる */
export function checkDiagrams(spec: Diagrams, errors: Issue[], warnings: Issue[]) {
  const need = (ok: boolean, path: string, message: string) => ok || errors.push({ path, message })
  /** 図の中の名前は一意(線の from・to がどれか決まらない) */
  const unique = (ids: { id: string; path: string }[]) => {
    const seen = new Set<string>()
    for (const x of ids) {
      need(!seen.has(x.id), x.path, `図の中の名前 "${x.id}" が重なっています。線の from・to がどれを指すか決まらないので、別の名前にしてください`)
      seen.add(x.id)
    }
  }
  const unchanged = (x: { change?: string; before?: object }, path: string, what: string) => {
    if (x.change === "modified" && !x.before) warnings.push({ path, message: `${what} は変更(modified)ですが、変更前の値(before)がありません。何が変わったかを描けません` })
  }

  spec.models.forEach((m, i) => {
    const at = `models.${i}`
    unique(m.boxes.map((b, k) => ({ id: b.id, path: `${at}.boxes.${k}.id` })))
    const boxes = new Map(m.boxes.map((b) => [b.id, b]))
    m.boxes.forEach((b, k) => {
      const p = `${at}.boxes.${k}`
      need(!!(b.name ?? b.id).trim(), p, "クラス図の箱に表示する名前を書いてください")
      for (const key of ["attrs", "methods"] as const) b[key].forEach((m, j) => need(!!m.name.trim(), `${p}.${key}.${j}.name`, "属性やメソッドの名前を書いてください"))
      if (b.in) need(boxes.get(b.in)?.kind === "aggregate", `${p}.in`, `集約のルート "${b.in}" がありません。in には kind: aggregate の箱の id を書きます`)
      if (b.kind === "aggregate" && b.in)
        warnings.push({ path: `${p}.in`, message: `集約のルート ${b.id} は、ほかの集約の中に入れられません(集約は入れ子にしない)。in を消してください` })
      if (b.kind === "enum" && b.methods.length) warnings.push({ path: `${p}.methods`, message: "enum の値は attrs に書きます" })
      // 箱の名前・種類を変えずに属性やメソッドだけを変えたなら、それらの change だけで変わった所が描ける(ER図のテーブルと同じ)。
      // 箱に modified を付けたくなるのはこの場合が多いので、before を求めるのではなく、箱の change を外す案内にする
      if (b.change === "modified" && !b.before && [...b.attrs, ...b.methods].some((a) => a.change))
        warnings.push({
          path: `${p}.change`,
          message: `${b.id} の名前・種類を変えていないなら、属性・メソッドの change だけで変わった所が描けるので、箱の change は外してください(名前・種類を変えたなら before にその前の値を書きます)`,
        })
      else unchanged(b, p, b.id)
      ;[...b.attrs.map((a, n) => [a, `${p}.attrs.${n}`] as const), ...b.methods.map((a, n) => [a, `${p}.methods.${n}`] as const)].forEach(([a, ap]) =>
        unchanged(a, ap, `${b.id}.${a.name}`),
      )
    })
    m.relations.forEach((r, k) => {
      const p = `${at}.relations.${k}`
      for (const end of ["from", "to"] as const) need(boxes.has(r[end]), `${p}.${end}`, `箱 "${r[end]}" がありません(書けるのは ${m.boxes.map((b) => b.id).join(" / ")})`)
      // 多重度は UML の書き方(1・0..1・1..*・*・2..5)。1..n のような書き方は図にそのまま出て、読み手によって意味がぶれる
      for (const end of ["fromMult", "toMult"] as const) {
        const v = r[end]
        if (v && !/^(\d+|\*)(\.\.(\d+|\*))?$/.test(v.trim()))
          warnings.push({
            path: `${p}.${end}`,
            message: `多重度 "${v}" は読めません。1・0..1・1..*・* のように、数か * を .. でつないで書いてください${/[a-z]/i.test(v) ? `(多いを表すなら ${v.replace(/[a-z]+/gi, "*")})` : ""}`,
          })
      }
      if (r.kind === "implements" && boxes.has(r.to) && boxes.get(r.to)!.kind !== "interface")
        warnings.push({ path: p, message: `実装(implements)の先 ${r.to} が interface ではありません。クラスを継ぐなら inherits にします` })
      unchanged(r, p, `${r.from} → ${r.to} の関係`)
    })
  })
}

/** 図(view)を添付できる箱の一覧(index.ts の ATTACHABLE の1行)。前後の移りのまとまりは図ごと */
export const diagramAttachables = (s: Diagrams): { group: string; path: string; attach?: string[] }[] =>
  s.models.flatMap((m, i) => m.boxes.map((b, j) => ({ group: m.id, path: `models.${i}.boxes.${j}.attach`, attach: b.attach })))
