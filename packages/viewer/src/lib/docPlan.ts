import { allBlocks, embedGroups, LIST_KINDS, type DocBlock, type Flow, type ListKind } from "@shinaps/devview-schema"
// CLI(devview image の図の一覧)からも読むので、相対の import は拡張子まで書き、@/ の別名と DOM に頼るものを使わない
import type { Model } from "./model.ts"

/**
 * 図の操作のボタン(画像をコピー・画像で保存・大きく見る)を付ける部品。図と言えるもの(配置を持つ図とグラフ)だけにする。
 * コードブロック・差分・表・注記・チェックリスト・API やイベントのカード・文章の部品・指標のカードには付けない(画像や大きく見る画面にしても、本文と同じものが並ぶだけ)。
 * スクリーンショットは押すと大きく見る画面で開くので、ボタンは付けない。
 * 部品の名前(Part の name)と、並べた要素(embed・一覧)の要素の種類を、この1つの一覧で決める
 */
export const FIGURES = new Set([
  // 配置を持つ図
  "arch",
  "er",
  "states",
  "trace",
  "calendar",
  "gantt",
  "journey",
  "gitgraph",
  "timeline",
  // グラフ
  "chart",
  "pie",
  "sankey",
  // 並べた要素(embed)のうち図になるもの: ストーリー・手順図・クラス図・添付の図・構成図のコンポーネント
  "story",
  "flow",
  "model",
  "view",
  "component",
  "zone",
])

const CARD_KINDS = new Set(["story", "flow", "endpoint", "table", "bucket", "impact", "decision", "question"])
/** カードとして描く要素か(レビューの注目点は refs にない) */
const isCard = (model: Model, id: string) => CARD_KINDS.has(model.refs.get(id)?.kind ?? "") || !!model.spec.review?.focus.some((f) => f.id === id)

export type StoryPlan = { chips: Flow[]; fresh: Flow[] }
type Groups = ReturnType<typeof embedGroups>
export type Plan = { groups: Groups; again: string[]; stories: Map<string, StoryPlan> }

/**
 * カードは初出で描き、以降はチップにする。構成図と ER 図は強調の対象が違うので何度でも描く。
 * 既出の全 ID をカードごとに複製せず、ストーリーが参照した手順図の判定だけを残す。
 */
function planGroups(model: Model, groups: Groups, seen: Set<string>): Plan {
  const again: string[] = []
  const stories = new Map<string, StoryPlan>()
  const visible: Groups = []
  for (const group of groups) {
    if (group.kind !== "cards") {
      visible.push(group)
      continue
    }
    const fresh = new Set<string>()
    for (const id of group.ids) {
      if (isCard(model, id)) {
        if (seen.has(id)) {
          again.push(id)
          continue
        }
        seen.add(id)
        if (model.stories.has(id)) {
          const story: StoryPlan = { chips: [], fresh: [] }
          for (const flow of model.flowsOf(id)) {
            if (seen.has(flow.id)) story.chips.push(flow)
            else story.fresh.push(flow)
            seen.add(flow.id)
          }
          stories.set(id, story)
        }
      }
      fresh.add(id)
    }
    if (fresh.size) visible.push({ kind: "cards", ids: [...fresh] })
  }
  return { groups: visible, again, stories }
}

export function planEmbed(model: Model, ids: string[], seen = new Set<string>()) {
  return planGroups(model, embedGroups(model.spec, ids), seen)
}

function planList(model: Model, what: ListKind, seen: Set<string>) {
  const ids = what === "review" ? [] : LIST_KINDS[what].ids(model.spec)
  // ストーリーと一緒に描く手順図を単独でも描かない。
  const included = new Set(what === "stories" ? model.spec.stories.flatMap((st) => model.flowsOf(st.id).map((f) => f.id)) : [])
  return planGroups(model, [{ kind: "cards", ids: ids.filter((id) => model.refs.has(id) && !included.has(id)) }], seen)
}

/** 図の操作は最初の図の見出しに置く。すべての手順図がチップになったストーリーには付けない。 */
export function firstFigure(model: Model, ids: string[], stories: Plan["stories"]) {
  return ids.findIndex((id) => FIGURES.has(model.refs.get(id)?.kind ?? "") && stories.get(id)?.fresh.length !== 0)
}

/**
 * 文書全体の並べ方。ブロックを描く順(比較の左右・レビューへの対応の指摘と答えの中まで)にたどり、並べるブロックごとの Plan を決める。
 * 入れ子の中も数えないと、同じカードが対応の中で2回描かれる。
 * 前提を描くブロックは、上の段の最初の ```devview assumptions だけ(schema の autoSections と同じく上の段しか見ない。
 * 比較・対応の中の前提を数えると、終わりに足す前提の節と2回出たり、上の段の前提が入れ子の中の前提に負けて消えたりする)。
 * planOf は Doc が作ったブロックの Plan を返す。Plan のないブロックは Doc の外で描いたもので、黙って空の並びにせず落とす
 */
export type DocPlan = { planOf: (b: DocBlock) => Plan; assumptions?: DocBlock }
export function planDoc(model: Model, blocks: DocBlock[]): DocPlan {
  const plans = new Map<DocBlock, Plan>()
  let seen = new Set<string>()
  const walk = (b: DocBlock) => {
    if (b.type === "compare") b.parts.flat().forEach(walk)
    else if (b.type === "select") {
      // 項目はどれか1つだけを描く(並びではなく選ぶもの)。どの項目も select の前までに描いたカードから数え始め、
      // 項目どうしではチップにしない(前の項目のカードは、その項目を選んでいないときは描かれていない)。select の後ろは、どれかの項目で描いたカードを描いたことにする
      const start = seen
      const after = new Set(seen)
      for (const x of b.items) {
        seen = new Set(start)
        x.parts.forEach(walk)
        seen.forEach((id) => after.add(id))
      }
      seen = after
    } else if (b.type === "replies") b.items.forEach((x) => [...x.quote, ...x.parts].forEach(walk))
    else if (b.type === "embed" || b.type === "list") {
      const plan = b.type === "embed" ? planEmbed(model, b.ids, seen) : planList(model, b.what, seen)
      plans.set(b, plan)
    }
  }
  blocks.forEach(walk)
  return { planOf: (b) => plans.get(b) ?? noPlan(), assumptions: blocks.find((b) => b.type === "assumptions") }
}
export const noPlan = (): never => {
  throw new Error("並べるブロックの Plan がありません(文書の外で描いた)")
}

/** チップから移動する先は、実際にそのカードや図が描かれる項目だけ。チップに置き換えた ID は含めない。 */
export function itemRefs(model: Model, parts: DocBlock[], planOf: DocPlan["planOf"]) {
  const refs = new Set<string>()
  for (const block of allBlocks(parts)) {
    if (block.type === "embed" || block.type === "list") {
      const { groups, stories } = planOf(block)
      // ER 図のテーブル名はコピー用で、移動先の data-ref はテーブルカードにだけ付く。
      for (const group of groups) if (group.kind !== "er") for (const id of group.ids) refs.add(id)
      for (const story of stories.values()) for (const flow of story.fresh) refs.add(flow.id)
    } else if (block.type === "arch" && block.inline === undefined) {
      for (const id of block.ids.length ? block.ids : model.spec.components.map((c) => c.id)) refs.add(id)
    }
  }
  return refs
}
