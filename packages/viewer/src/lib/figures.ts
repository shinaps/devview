import { parseDoc, parseInlineSpec, type DocBlock } from "@shinaps/devview-schema"
import { docText, outline } from "./outline.ts"
import { FIGURES, firstFigure, planDoc, planEmbed, type DocPlan } from "./docPlan.ts"
import { buildModel, type Model } from "./model.ts"

/*
 * 画像にできる図(本文の [data-figure-part])を、描かずに文書のデータから求める。devview image --list は Chrome を起動せずにこれで一覧を出し、
 * 図1枚の書き出しは、図のあるページと選んで見る部品の項目だけを開く。図の判定・題・名前の付け方は、本文の部品の包み(doc/Doc.tsx の Part)と
 * 画像の名前(lib/capture の captureParts)もここを使う。ブロックを描く順と部品の対応は doc/Doc.tsx の Block と同じにする
 * (ずれると一覧と画面の図が食い違う。smoke が画面の list() と突き合わせて確かめる)
 */

/** 図の包みの見出し・題に使う、要素の題の長さの上限(文字数)。これより長い題はボタンの読み上げでは ID で読む */
const SHORT_TITLE = 16

/**
 * 並べた要素の題を「・」でつなぐ。コンポーネント・ゾーン・API は名前、ほかは題(なければ ID)。どれも ID のままなら題なし。
 * short はボタンの読み上げの名前用: 文のように長い題(未決事項の文など)は ID にする。「…を大きく見る」「…の画像をコピー」の前に未決事項の文が丸ごと読まれると、
 * どのボタンかを聞き取るまでが長すぎる(ID はカードに書いてあるので、画面と読み上げが対応する)
 */
export function partTitle(refs: Model["refs"], id: string, short = false): string | undefined {
  const ids = id.split(/\s+/).filter(Boolean)
  const names = ids.map((i) => {
    const r = refs.get(i)
    const name = (r && (r.kind === "component" || r.kind === "zone" || r.kind === "endpoint" ? r.label : r.title)) || i
    return short && name.length > SHORT_TITLE ? i : name
  })
  return names.some((n, k) => n !== ids[k]) ? names.join("・") : undefined
}

/** 部品の包みが図か。要素を並べる部品(embed・一覧)は、並べた要素の種類がどれも図なら図 */
export function isFigurePart(model: Pick<Model, "refs">, name: string, id?: string, items?: string[]): boolean {
  const kinds = items ?? (name === "embed" ? (id?.split(/\s+/).filter(Boolean) ?? []) : null)
  return kinds ? kinds.length > 0 && kinds.every((i) => FIGURES.has(model.refs.get(i)?.kind ?? "")) : FIGURES.has(name)
}

/** ファイル名に使えない文字と空白を - にする。題の終わりの句点は外す */
export const fileName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/[-。.]+$|^-/g, "")

/** 画像のファイル名の頭。文書の id で、続きのページでは <id>.<page>(ページのファイル <id>.<page>.md と同じ名前の付け方) */
export const figureDoc = (id: string, page: string) => (page ? `${id}.${page}` : id)

type Named = { ids: string[]; title: string; heading: string; item: string; block: string }
/**
 * 図の名前(同じ名前が続くときの番号は付けない)。1つの要素の部品はその題、いくつもの要素を並べた部品(構成図など)は前の見出し。
 * なければ要素の ID、部品の種類。選んで見る部品の項目の中の図は、項目の名前を後ろに付ける
 */
export function figureBase(doc: string, p: Named): string {
  const name = p.ids.length > 1 ? p.heading || p.title : p.title
  return fileName(`${doc}-${name || (p.ids.length ? p.ids.join("-") : p.heading || p.block || "table")}${p.item ? `-${p.item}` : ""}`)
}

/** 同じ名前の部品が複数あるときは、2つ目から番号を付けて上書きしない(画面の上から順に数える) */
export function numbered<T extends { base: string }>(parts: T[]): (T & { name: string })[] {
  const used = new Map<string, number>()
  return parts.map((p) => {
    const n = (used.get(p.base) ?? 0) + 1
    used.set(p.base, n)
    return { ...p, name: n > 1 ? `${p.base}-${n}` : p.base }
  })
}

/** 箇条書きの項目の行(字下げした続きの行は、直前の項目に含める) */
const ITEM = /^\s*([-*]|\d+[.)])\s+/
/**
 * 比較の片側を、行に並べる単位に分ける。箇条書きだけなら項目ごと、そうでなければ空行で区切った塊ごと。
 * 番号付きの箇条書きは、項目ごとに分けても番号が 1 に戻らないよう、元の番号のまま渡す
 */
export function compareUnits(md: string): string[] {
  const lines = md.split("\n").filter((l) => l.trim())
  if (lines.length && ITEM.test(lines[0]) && lines.every((l) => ITEM.test(l) || /^\s+\S/.test(l))) {
    const out: string[] = []
    for (const l of lines) {
      if (ITEM.test(l)) out.push(l)
      else out[out.length - 1] += `\n${l}`
    }
    return out
  }
  return md
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
}
/** 前後の比較の片側の、行に並べる単位。文は compareUnits で項目・塊に分け、trace・chart などの囲みは1つの部品で1単位 */
export const sideUnits = (blocks: DocBlock[]): (string | DocBlock)[] => blocks.flatMap((b): (string | DocBlock)[] => (b.type === "md" ? compareUnits(b.text) : [b]))
/** 比較の左右を行ごとに並べるか。左右の単位の数が同じ(2つ以上)なら行ごと、違えば対応が決められないので左右をそれぞれ上から積む */
export const compareRows = (left: unknown[], right: unknown[]) => left.length > 1 && left.length === right.length
/** 比較の中のブロックを描く順(doc/Blocks.tsx の Compare と同じ並び)。行ごとなら左・右の順、そうでなければ左を全部描いてから右 */
export function compareOrder(parts: DocBlock[][]): DocBlock[] {
  const [left = [], right = []] = parts.map(sideUnits)
  const units = compareRows(left, right) ? left.flatMap((u, r) => [u, right[r]]) : [...left, ...right]
  return units.filter((u): u is DocBlock => typeof u !== "string")
}

/** 画像にできる図。pick は図が入っている一番外の select とその項目("<番号>:<項目>")、外なら "" */
export type FigurePart = Named & { name: string; pick: string }

/**
 * 1つのページ(model はそのページの Model)で、本文に描かれる図を上から順に。choose は一番外の select の番号 → 選んだ項目(なければ最初の項目)。
 * selects は一番外の select ごとの項目の数
 */
export function figureParts(model: Model, choose: ReadonlyMap<number, number> = new Map()): { parts: FigurePart[]; selects: number[] } {
  const blocks = parseDoc(docText(model.spec))
  const plan = planDoc(model, blocks)
  const heads = outline(model)
  const doc = figureDoc(model.spec.feature.id, model.page)
  const found: (Named & { base: string; pick: string })[] = []
  const selects: number[] = []
  let heading = ""
  /** 部品の包み(Part)を1つ足す。図でなければ足さない */
  const part = (m: Pick<Model, "refs">, block: string, pick: string, item: string, o: { id?: string; items?: string[] } = {}) => {
    if (!isFigurePart(m, block, o.id, o.items)) return
    const ids = (o.id ?? "").split(/\s+/).filter(Boolean)
    const title = (o.id && partTitle(m.refs, o.id)) || ""
    const p = { ids, title, heading, item, block }
    found.push({ ...p, base: figureBase(doc, p), pick })
  }
  /** 埋め込みの部品の並び(doc/Doc.tsx の Embeds): 構成図・ER図・カードの組 */
  const embeds = (plan: Pick<ReturnType<DocPlan["planOf"]>, "groups" | "stories">, pick: string, item: string) => {
    for (const g of plan.groups) {
      if (g.kind === "arch") part(model, "arch", pick, item, { id: g.ids.join(" ") })
      else if (g.kind === "er") part(model, "er", pick, item, { id: g.ids.join(" ") })
      else {
        const at = firstFigure(model, g.ids, plan.stories)
        part(model, "embed", pick, item, { id: g.ids.join(" "), items: at < 0 ? [] : g.ids })
        cards(g.ids, pick, item)
      }
    }
  }
  /**
   * カードの中に描かれる図。ID の並びの添付の図(view.ids)は、カードの中にその ID の部品をもう一度並べる(doc/Doc.tsx の ViewBody)。
   * スナップショットの図(ids のない view)は部品の包みを使わないので数えない
   */
  const cards = (ids: string[], pick: string, item: string) => {
    for (const id of ids) {
      const view = model.refs.get(id)?.kind === "view" ? model.spec.views.find((v) => v.id === id) : undefined
      if (view?.ids) embeds(planEmbed(model, view.ids), pick, item)
    }
  }
  const walk = (b: DocBlock, planOf: DocPlan["planOf"], pick: string, item: string) => {
    const nested = (x: DocBlock) => walk(x, planOf, pick, item)
    switch (b.type) {
      case "arch": {
        if (b.inline === undefined) return part(model, "arch", pick, item, { id: b.ids.join(" ") })
        const r = parseInlineSpec(b.inline, model.spec)
        if ("error" in r) return
        const scoped = buildModel({ ...r.spec, feature: model.spec.feature, views: model.spec.views })
        if (r.kind === "flow") {
          const shown = (b.ids.length ? r.spec.flows.filter((f) => b.ids.includes(f.id)) : r.spec.flows).map((f) => f.id)
          return part(scoped, "embed", pick, item, { id: shown.join(" "), items: shown })
        }
        return part(scoped, "arch", pick, item, { id: b.ids.join(" ") })
      }
      case "chart":
      case "trace":
      case "timeline":
      case "states":
      case "tree":
      case "stats":
      case "gantt":
      case "journey":
      case "gitgraph":
      case "calendar":
      case "diff":
      case "code":
        return part(model, b.type, pick, item)
      case "figure":
        return part(model, b.figure.kind, pick, item)
      case "er":
        return part(model, "er", pick, item, { id: b.ids.join(" ") })
      case "compare":
        part(model, "compare", pick, item)
        return compareOrder(b.parts).forEach(nested)
      case "replies":
        part(model, "replies", pick, item)
        return b.items.forEach((x) => [...x.quote, ...x.parts].forEach(nested))
      case "list": {
        const { groups, stories } = planOf(b)
        const ids = groups[0]?.ids ?? []
        const at = firstFigure(model, ids, stories)
        if (b.what === "review" || ids.length > 0) part(model, "list", pick, item, { items: at < 0 ? [] : ids })
        if (b.what !== "review") cards(ids, pick, item)
        return
      }
      case "embed":
        return embeds(planOf(b), pick, item)
      case "select": {
        // 一番外の select だけを選べる(中の select は外の項目と一緒に入れ替わり、最初の項目のまま)
        const outer = !pick
        const n = outer ? selects.push(b.items.length) - 1 : -1
        const k = outer ? (choose.get(n) ?? 0) : 0
        const x = b.items[k] ?? b.items[0]
        if (!x) return
        return x.parts.forEach((y) => walk(y, planOf, outer ? `${n}:${k}` : pick, x.name))
      }
    }
  }
  blocks.forEach((b, i) => {
    // 本文の見出し(と自動で足す未決事項の見出し)は、そのブロックの部品より前に描かれる。md のブロックは部品を持たない
    const h = heads.filter((x) => x.block === i).at(-1)
    if (h) heading = h.text
    walk(b, plan.planOf, "", "")
  })
  return { parts: numbered(found).map(({ base: _, ...p }) => p), selects }
}
