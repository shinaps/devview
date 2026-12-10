import { z } from "zod"

/**
 * 箱と線の図(クラス図・ドメインモデル・オブジェクト図 / ユースケース図 / 要件図 / アクティビティの泳ぎ線)のデータ。
 * どれも1つの図を1つの要素(id)として書き、文書には ```devview <id> で置く。図の中の箱の id は図の中だけの名前
 * (文書の [[ID]] の名前空間を、クラス名や要件の番号で埋めないため)。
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
  "この箱に添付する図(`V-n`。複数なら配列)。箱の下に小さな印が付き、押すと全画面でその図が出る",
)

const Member = z.object({
  name: doc(Text, "属性名(enum なら値の名前。メソッドなら `place(items)` のように引数ごと)"),
  type: doc(Text.optional(), "型(メソッドなら戻り値の型)"),
  vis: doc(z.enum(["+", "-", "#", "~"]).optional(), "可視性。`+` 公開 / `-` 非公開 / `#` 継承先まで / `~` パッケージ内"),
  value: doc(Text.optional(), "オブジェクト図(kind: object)の、そのインスタンスでの値"),
  static: doc(z.boolean().optional(), "クラスに1つの属性・メソッドなら true(下線で描く)"),
  change: Change.optional(),
  before: doc(z.object({ name: Text, type: Text, vis: Text, value: Text }).partial().optional(), "変更(modified)の、変更前の値。変わった属性だけを書く"),
})

export const MODEL_KINDS = ["class", "interface", "abstract", "enum", "aggregate", "entity", "value", "object"] as const
export const MODEL_RELATIONS = ["inherits", "implements", "composition", "aggregation", "association", "dependency"] as const

const ModelBox = z.object({
  id: doc(Id, "図の中の名前(関係の from・to で指す)"),
  name: doc(Text.optional(), "箱に出す名前。省けば id。オブジェクト図ならインスタンス名"),
  kind: doc(
    z.enum(MODEL_KINDS).default("class"),
    "`class` 既定 / `interface` / `abstract` / `enum` / `aggregate`(集約ルート) / `entity` / `value`(値オブジェクト) / `object`(オブジェクト図のインスタンス)",
  ),
  of: doc(Text.optional(), "kind: object のとき、どのクラスのインスタンスか(「名前: クラス」と下線で出る)"),
  in: doc(Id.optional(), "その箱が属する集約のルート(kind: aggregate の箱の id)。集約の境界の囲みに入る"),
  desc: doc(Text.default(""), "1文。箱の見出しの下に出る"),
  attrs: doc(z.array(Member).default([]), "属性(enum なら値)"),
  methods: doc(z.array(Member).default([]), "メソッド(主なものだけ)"),
  change: Change.optional(),
  before: doc(z.object({ name: Text, kind: z.enum(MODEL_KINDS) }).partial().optional(), "変更(modified)の箱の、変更前の名前・種類"),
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
  before: doc(z.object({ kind: z.enum(MODEL_RELATIONS), label: Text, fromMult: Text, toMult: Text }).partial().optional(), "変更(modified)の関係の、変わった値の変更前"),
})

export const ClassModel = doc(
  z.object({
    id: doc(Id, "図の ID(英小文字。文書には devview の囲みの後ろにこの ID を書いて置く)"),
    title: doc(Text.optional(), "図の題"),
    boxes: z.array(ModelBox).min(1),
    relations: z.array(ModelRelation).default([]),
  }),
  "クラス図・ドメインモデル・オブジェクト図。集約ルート(kind: aggregate)と `in` で指した箱は集約の境界で囲む。change・before を書けば ER 図と同じ色で変更前後を描く",
)

export const USECASE_LINKS = ["association", "include", "extend", "generalization"] as const

const Named = z.object({ id: doc(Id, "図の中の名前"), name: doc(Text.optional(), "出す名前。省けば id"), change: Change.optional(), attach: Attach })

export const UseCaseDiagram = doc(
  z.object({
    id: doc(Id, "図の ID"),
    title: doc(Text.optional(), "図の題"),
    system: doc(Text.optional(), "システム境界の名前。書けばユースケースを囲む"),
    actors: doc(z.array(Named).default([]), "アクター(人の形で、境界の外に描く)。人でない外部システムもアクターに"),
    cases: doc(z.array(Named).min(1), "ユースケース(楕円)"),
    links: doc(
      z
        .array(
          z.object({
            from: doc(Id, "アクターかユースケースの id"),
            to: doc(Id, "アクターかユースケースの id"),
            kind: doc(
              z.enum(USECASE_LINKS).default("association"),
              "`association` アクターとユースケースの関連 既定 / `include`(from が to を必ず含む) / `extend`(from が to を条件つきで広げる) / `generalization`(from が to の特化。白抜きの三角)",
            ),
            change: Change.optional(),
          }),
        )
        .default([]),
      "関連",
    ),
  }),
  "ユースケース図",
)

export const REQ_KINDS = ["requirement", "functional", "interface", "performance", "physical", "design"] as const
export const REQ_LINKS = ["satisfies", "derives", "verifies", "refines", "traces", "contains", "copies"] as const

export const RequirementDiagram = doc(
  z.object({
    id: doc(Id, "図の ID"),
    title: doc(Text.optional(), "図の題"),
    items: doc(
      z
        .array(
          z.object({
            id: doc(Id, "要件の番号(例: REQ-1)"),
            name: doc(Text.optional(), "短い名前"),
            text: doc(Text, "要件の文(1〜2文)"),
            kind: doc(z.enum(REQ_KINDS).default("requirement"), "`requirement` 既定 / `functional` / `interface` / `performance` / `physical` / `design`"),
            risk: doc(z.enum(["low", "medium", "high"]).optional(), "リスク"),
            verify: doc(z.enum(["analysis", "inspection", "test", "demonstration"]).optional(), "検証方法(分析・検査・試験・実演)"),
            change: Change.optional(),
            attach: Attach,
          }),
        )
        .min(1),
      "要件",
    ),
    elements: doc(
      z.array(z.object({ id: doc(Id, "図の中の名前"), name: doc(Text.optional(), "出す名前。省けば id"), type: doc(Text.optional(), "種類(例: 部品・試験・画面)"), ref: doc(Text.optional(), "対応するもの(ファイルのパス・部品の id など)"), change: Change.optional(), attach: Attach })).default([]),
      "要件を満たす・検証するもの",
    ),
    links: doc(
      z
        .array(
          z.object({
            from: doc(Id, "要件か要素の id"),
            to: doc(Id, "要件か要素の id"),
            kind: doc(
              z.enum(REQ_LINKS),
              "`satisfies`(要素 from が要件 to を満たす) / `verifies`(要素 from が要件 to を検証する) / `derives`(要件 from が要件 to から導かれる) / `refines`(from が to を精緻化する) / `traces`(対応) / `contains`(要件 from が要件 to を含む) / `copies`(写し)",
            ),
            change: Change.optional(),
          }),
        )
        .default([]),
      "関係",
    ),
  }),
  "要件図",
)

export const ACTIVITY_NODES = ["action", "decision", "merge", "fork", "join", "start", "end"] as const

export const Activity = doc(
  z.object({
    id: doc(Id, "図の ID"),
    title: doc(Text.optional(), "図の題"),
    lanes: doc(z.array(z.object({ id: doc(Id, "レーンの名前(nodes の lane で指す)"), name: doc(Text.optional(), "出す名前。省けば id") })).min(1), "担当ごとのレーン(泳ぎ線)を並べる順に"),
    nodes: doc(
      z
        .array(
          z.object({
            id: doc(Id, "図の中の名前"),
            kind: doc(
              z.enum(ACTIVITY_NODES).default("action"),
              "`action` 手順 既定 / `decision` 分岐(菱形。出る線に label で条件) / `merge` 分岐の合流 / `fork` 並列の始まり(太い棒。出る線がそれぞれ同時に走る) / `join` 並列の合流(入る線が全部終わるまで待つ) / `start` 始まり / `end` 終わり",
            ),
            label: doc(Text.optional(), "手順の名前(action・decision に)。省けば id"),
            lane: doc(Id.optional(), "レーンの id。action・decision には書く。fork・join は省けばつながる手順のレーンにまたがる"),
            change: Change.optional(),
            attach: Attach,
          }),
        )
        .min(1),
      "手順・分岐・並列",
    ),
    edges: doc(
      z
        .array(
          z.object({
            from: doc(Id, "nodes の id"),
            to: doc(Id, "nodes の id"),
            label: doc(Text.optional(), "分岐の条件(例: 在庫あり)"),
            timer: doc(Text.optional(), "時刻・時間の条件(例: `5分たったら`・`毎日 03:00`)。待ってから進む・その時刻に起動する流れに書く。線に時計の印の札で出る"),
            change: Change.optional(),
          }),
        )
        .default([]),
      "流れ。書いた順に左から並ぶ",
    ),
  }),
  "アクティビティ図(泳ぎ線)。担当ごとのレーンに手順を置き、分岐(decision)と並列(fork / join)を描く",
)

export type ClassModel = z.infer<typeof ClassModel>
export type ModelBox = ClassModel["boxes"][number]
export type ModelRelation = ClassModel["relations"][number]
export type ModelMember = ModelBox["attrs"][number]
export type UseCaseDiagram = z.infer<typeof UseCaseDiagram>
export type RequirementDiagram = z.infer<typeof RequirementDiagram>
export type Activity = z.infer<typeof Activity>
export type ActivityNode = Activity["nodes"][number]

type Issue = { path: string; message: string }
type Diagrams = { models: ClassModel[]; usecases: UseCaseDiagram[]; requirements: RequirementDiagram[]; activities: Activity[] }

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
      if (b.in) need(boxes.get(b.in)?.kind === "aggregate", `${p}.in`, `集約のルート "${b.in}" がありません。in には kind: aggregate の箱の id を書きます`)
      if (b.kind === "aggregate" && b.in) warnings.push({ path: `${p}.in`, message: `集約のルート ${b.id} は、ほかの集約の中に入れられません(集約は入れ子にしない)。in を消してください` })
      if (b.of && b.kind !== "object") warnings.push({ path: `${p}.of`, message: "of は kind: object(オブジェクト図のインスタンス)にだけ書きます" })
      if (b.kind === "enum" && b.methods.length) warnings.push({ path: `${p}.methods`, message: "enum の値は attrs に書きます" })
      // 箱の名前・種類を変えずに属性やメソッドだけを変えたなら、それらの change だけで変わった所が描ける(ER 図のテーブルと同じ)。
      // 箱に modified を付けたくなるのはこの場合が多いので、before を求めるのではなく、箱の change を外す案内にする
      if (b.change === "modified" && !b.before && [...b.attrs, ...b.methods].some((a) => a.change))
        warnings.push({ path: `${p}.change`, message: `${b.id} の名前・種類を変えていないなら、属性・メソッドの change だけで変わった所が描けるので、箱の change は外してください(名前・種類を変えたなら before にその前の値を書きます)` })
      else unchanged(b, p, b.id)
      ;[...b.attrs.map((a, n) => [a, `${p}.attrs.${n}`] as const), ...b.methods.map((a, n) => [a, `${p}.methods.${n}`] as const)].forEach(([a, ap]) => unchanged(a, ap, `${b.id}.${a.name}`))
    })
    m.relations.forEach((r, k) => {
      const p = `${at}.relations.${k}`
      for (const end of ["from", "to"] as const) need(boxes.has(r[end]), `${p}.${end}`, `箱 "${r[end]}" がありません(書けるのは ${m.boxes.map((b) => b.id).join(" / ")})`)
      // 多重度は UML の書き方(1・0..1・1..*・*・2..5)。1..n のような書き方は図にそのまま出て、読み手によって意味がぶれる
      for (const end of ["fromMult", "toMult"] as const) {
        const v = r[end]
        if (v && !/^(\d+|\*)(\.\.(\d+|\*))?$/.test(v.trim()))
          warnings.push({ path: `${p}.${end}`, message: `多重度 "${v}" は読めません。1・0..1・1..*・* のように、数か * を .. でつないで書いてください${/[a-z]/i.test(v) ? `(多いを表すなら ${v.replace(/[a-z]+/gi, "*")})` : ""}` })
      }
      if (r.kind === "implements" && boxes.has(r.to) && boxes.get(r.to)!.kind !== "interface") warnings.push({ path: p, message: `実装(implements)の先 ${r.to} が interface ではありません。クラスを継ぐなら inherits にします` })
      unchanged(r, p, `${r.from} → ${r.to} の関係`)
    })
  })

  spec.usecases.forEach((u, i) => {
    const at = `usecases.${i}`
    unique([...u.actors.map((a, k) => ({ id: a.id, path: `${at}.actors.${k}.id` })), ...u.cases.map((c, k) => ({ id: c.id, path: `${at}.cases.${k}.id` }))])
    const actors = new Set(u.actors.map((a) => a.id))
    const cases = new Set(u.cases.map((c) => c.id))
    u.links.forEach((l, k) => {
      const p = `${at}.links.${k}`
      for (const end of ["from", "to"] as const) need(actors.has(l[end]) || cases.has(l[end]), `${p}.${end}`, `アクター・ユースケース "${l[end]}" がありません`)
      if ((l.kind === "include" || l.kind === "extend") && !(cases.has(l.from) && cases.has(l.to))) need(false, p, `${l.kind} はユースケースどうしの関係です。アクターとユースケースは association にします`)
      if (l.kind === "generalization" && actors.has(l.from) !== actors.has(l.to)) need(false, p, "汎化(generalization)は、アクターどうしか、ユースケースどうしにします")
      if (l.kind === "association" && actors.has(l.from) === actors.has(l.to)) warnings.push({ path: p, message: "association はアクターとユースケースを結ぶ線です。ユースケースどうしなら include か extend、同じ種類の特化なら generalization にします" })
    })
  })

  spec.requirements.forEach((r, i) => {
    const at = `requirements.${i}`
    unique([...r.items.map((x, k) => ({ id: x.id, path: `${at}.items.${k}.id` })), ...r.elements.map((x, k) => ({ id: x.id, path: `${at}.elements.${k}.id` }))])
    const items = new Set(r.items.map((x) => x.id))
    const els = new Set(r.elements.map((x) => x.id))
    r.links.forEach((l, k) => {
      const p = `${at}.links.${k}`
      for (const end of ["from", "to"] as const) need(items.has(l[end]) || els.has(l[end]), `${p}.${end}`, `要件・要素 "${l[end]}" がありません`)
      // 満たす・検証するのは要素から要件へ。逆に書くと矢印が逆を向き、何が何を満たすのかを読み違える
      if ((l.kind === "satisfies" || l.kind === "verifies") && !items.has(l.to)) need(false, p, `${l.kind} の to は要件にします(from が要素、to が満たす・検証する要件)`)
      if ((l.kind === "derives" || l.kind === "contains") && !(items.has(l.from) && items.has(l.to))) warnings.push({ path: p, message: `${l.kind} は要件どうしの関係です` })
    })
  })

  spec.activities.forEach((a, i) => {
    const at = `activities.${i}`
    unique([...a.nodes.map((n, k) => ({ id: n.id, path: `${at}.nodes.${k}.id` }))])
    unique(a.lanes.map((l, k) => ({ id: l.id, path: `${at}.lanes.${k}.id` })))
    const lanes = new Set(a.lanes.map((l) => l.id))
    const nodes = new Map(a.nodes.map((n) => [n.id, n]))
    a.edges.forEach((e, k) => {
      for (const end of ["from", "to"] as const) need(nodes.has(e[end]), `${at}.edges.${k}.${end}`, `手順 "${e[end]}" がありません`)
    })
    const out = (id: string) => a.edges.filter((e) => e.from === id).length
    const inn = (id: string) => a.edges.filter((e) => e.to === id).length
    a.nodes.forEach((n, k) => {
      const p = `${at}.nodes.${k}`
      if (n.lane) need(lanes.has(n.lane), `${p}.lane`, `レーン "${n.lane}" がありません(書けるのは ${a.lanes.map((l) => l.id).join(" / ")})`)
      else if (n.kind === "action" || n.kind === "decision") need(a.lanes.length === 1, `${p}.lane`, `${n.id} のレーン(lane)を書いてください`)
      if (n.kind === "fork" && out(n.id) < 2) warnings.push({ path: p, message: `並列の始まり(fork)${n.id} から出る線が ${out(n.id)} 本です。同時に走る手順へ2本以上引きます` })
      if (n.kind === "join" && inn(n.id) < 2) warnings.push({ path: p, message: `並列の合流(join)${n.id} に入る線が ${inn(n.id)} 本です。待ち合わせる手順から2本以上引きます` })
      if (n.kind === "decision" && out(n.id) < 2) warnings.push({ path: p, message: `分岐(decision)${n.id} から出る線が ${out(n.id)} 本です。枝ごとに条件(label)を付けて2本以上引きます` })
      if (n.kind === "decision" && a.edges.some((e) => e.from === n.id && !e.label && !e.timer)) warnings.push({ path: p, message: `分岐(decision)${n.id} から出る線に条件(label か timer)のないものがあります` })
      if (n.kind === "start" && inn(n.id)) warnings.push({ path: p, message: `始まり ${n.id} に入る線があります` })
      if (n.kind === "end" && out(n.id)) warnings.push({ path: p, message: `終わり ${n.id} から出る線があります` })
    })
  })
}

type DiagramSpec = { models: ClassModel[]; usecases: UseCaseDiagram[]; requirements: RequirementDiagram[]; activities: Activity[] }
/** 図(view)を添付できる箱の一覧(index.ts の ATTACHABLE の1行)。前後の移りのまとまりは図ごと */
export const diagramAttachables = (s: DiagramSpec): { group: string; path: string; attach?: string[] }[] => [
  ...s.models.flatMap((m, i) => m.boxes.map((b, j) => ({ group: m.id, path: `models.${i}.boxes.${j}.attach`, attach: b.attach }))),
  ...s.usecases.flatMap((u, i) => [...u.actors.map((a, j) => ({ group: u.id, path: `usecases.${i}.actors.${j}.attach`, attach: a.attach })), ...u.cases.map((c, j) => ({ group: u.id, path: `usecases.${i}.cases.${j}.attach`, attach: c.attach }))]),
  ...s.requirements.flatMap((r, i) => [...r.items.map((x, j) => ({ group: r.id, path: `requirements.${i}.items.${j}.attach`, attach: x.attach })), ...r.elements.map((x, j) => ({ group: r.id, path: `requirements.${i}.elements.${j}.attach`, attach: x.attach }))]),
  ...s.activities.flatMap((a, i) => a.nodes.map((n, j) => ({ group: a.id, path: `activities.${i}.nodes.${j}.attach`, attach: n.attach }))),
]
