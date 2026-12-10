import type { ChangeKind } from "@shinaps/devview-schema"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { aimOptions, type Aim } from "./fit"
import type { Pt, Rect } from "./geom"
import { rem } from "./measure"
import { sectionPoints } from "./path"

/**
 * 箱と線の図(クラス図・ユースケース図・要件図)の配置。箱の大きさは描く側が文字を測って決め、ここでは ELK の層の配置で
 * 位置と直交の線を求める。囲み(集約の境界・システム境界)は ELK の入れ子の箱にして、中の箱と一緒に並べる。
 * 線の札(関係の名前・多重度)も ELK に場所を取らせる(自分で置くと、密な所で札どうし・札と箱が重なる)
 */
const elk = new ELK()

export type GNode = { id: string; w: number; h: number; group?: string; layer?: "first" | "last" }
export type GGroup = { id: string; top: number }
/** at は書いた向きでの位置(tail は from の端、head は to の端)。flip は層を決めるときだけ向きを逆にする(親を上に置くためなど) */
export type GLabel = { text: string; w: number; h: number; at: "center" | "head" | "tail" }
export type GEdge = { id: string; from: string; to: string; flip?: boolean; labels?: GLabel[] }
export type GLaid = { width: number; height: number; nodes: Map<string, Rect>; groups: Map<string, Rect>; edges: Map<string, { pts: Pt[]; labels: (Rect & { text: string; at: GLabel["at"] })[] }> }

/** 図の外周の余白。札や曲がった線が枠に触れないように */
const PAD = rem(0.5)
/** 囲みの内側の余白 */
const GROUP_PAD = rem(1)

/**
 * 列の幅に入る配置を探す。縦に流すときは、1段に並べる箱の数(layerBound)を、箱の幅のめやすから決めた数から1つずつ減らして試し、
 * 囲みの中の箱が1段に並びきらなければ、囲みの中の箱を縦に積む(見えない線で順につなぐ)。最初に幅に入ったものを使い、
 * どれも入らなければいちばん幅の狭いものにする(最初の表示は縮めないので、はみ出すと横に動かさないと読めない)
 */
export async function layoutGraph(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim): Promise<GLaid> {
  if (aim.dir !== "DOWN") return layoutOnce(nodes, groups, edges, aim)
  const room = aim.width - 48
  const ws = nodes.map((n) => n.w).sort((a, b) => a - b)
  const typical = ws[Math.floor(ws.length / 2)] ?? rem(10)
  const first = Math.max(1, Math.floor(room / (typical + rem(2))))
  const tries: { bound: number; stack: boolean }[] = []
  // 段の数を減らすより先に、囲みの中を縦に積む(囲みの外の箱は横に並んだまま、図が低く保てる)
  for (let b = first; b >= 1; b--) tries.push({ bound: b, stack: false }, ...(groups.length ? [{ bound: b, stack: true }] : []))
  let best: GLaid | undefined
  for (const t of tries) {
    const laid = await layoutOnce(nodes, groups, edges, aim, t)
    if (laid.width <= room) return laid
    if (!best || laid.width < best.width) best = laid
  }
  return best!
}

async function layoutOnce(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, opt?: { bound: number; stack: boolean }): Promise<GLaid> {
  // 1段に並べる数は、aimOptions に渡す箱の幅のめやすで決まる
  const nodeW = opt ? Math.max(1, (aim.width - 48) / opt.bound - rem(2) - 1) : Math.max(rem(8), ...nodes.map((n) => n.w))
  // 囲みの中の箱を縦に積むときは、書いた順に見えない線でつなぐ(層の配置は線の向きに段を分ける)
  const stack = opt?.stack ? groups.flatMap((g) => { const ns = nodes.filter((n) => n.group === g.id); return ns.slice(1).map((n, i) => ({ id: `stack:${g.id}:${i}`, sources: [ns[i].id], targets: [n.id] })) }) : []
  const leaf = (n: GNode): ElkNode => ({
    id: n.id,
    width: n.w,
    height: n.h,
    layoutOptions: n.layer ? { "elk.layered.layering.layerConstraint": n.layer === "first" ? "FIRST" : "LAST" } : undefined,
  })
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      ...aimOptions(aim, nodeW, rem(2)),
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.json.edgeCoords": "ROOT",
      "elk.json.shapeCoords": "PARENT",
      "elk.spacing.nodeNode": String(rem(1.5)),
      "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(3.5)),
      "elk.spacing.edgeNode": String(rem(1)),
      "elk.spacing.edgeEdge": String(rem(0.75)),
      "elk.spacing.edgeLabel": String(rem(0.25)),
      "elk.spacing.labelLabel": String(rem(0.25)),
      // 線は1本ずつ別の経路にする(幹にまとめると、どの端の印・多重度がどの線のものか読めない)
      "elk.layered.mergeEdges": "false",
      "elk.layered.thoroughness": "50",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.padding": `[top=${PAD},left=${PAD},bottom=${PAD},right=${PAD}]`,
    },
    children: [
      ...groups.map((g) => ({
        id: `group:${g.id}`,
        layoutOptions: { "elk.padding": `[top=${g.top},left=${GROUP_PAD},bottom=${GROUP_PAD},right=${GROUP_PAD}]` },
        children: nodes.filter((n) => n.group === g.id).map(leaf),
      })),
      ...nodes.filter((n) => !n.group || !groups.some((g) => g.id === n.group)).map(leaf),
    ],
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.flip ? e.to : e.from],
      targets: [e.flip ? e.from : e.to],
      labels: (e.labels ?? []).map((l, i) => {
        // 層の向きを逆にした線は、ELK から見た頭と尾が入れ替わる
        const at = e.flip && l.at !== "center" ? (l.at === "head" ? "tail" : "head") : l.at
        return { id: `${e.id}#${i}`, text: l.text, width: l.w, height: l.h, layoutOptions: { "elk.edgeLabels.placement": at.toUpperCase() } }
      }),
    })).concat(stack.map((x) => ({ ...x, labels: [] }))),
  }
  const out = await elk.layout(graph)
  const rects = new Map<string, Rect>()
  const groupRects = new Map<string, Rect>()
  const place = (ns: ElkNode[], ox: number, oy: number) => {
    for (const n of ns) {
      const r = { x: ox + (n.x ?? 0), y: oy + (n.y ?? 0), w: n.width ?? 0, h: n.height ?? 0 }
      if (n.id.startsWith("group:")) {
        groupRects.set(n.id.slice(6), r)
        place(n.children ?? [], r.x, r.y)
      } else rects.set(n.id, r)
    }
  }
  place(out.children ?? [], 0, 0)
  const raw = new Map<string, ElkExtendedEdge>()
  const walk = (n: ElkNode) => {
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) raw.set(e.id, e)
    n.children?.forEach(walk)
  }
  walk(out)
  const laidEdges = new Map<string, { pts: Pt[]; labels: (Rect & { text: string; at: GLabel["at"] })[] }>()
  for (const e of edges) {
    const r = raw.get(e.id)
    const pts = (r?.sections ?? []).flatMap((s, i) => (i ? sectionPoints(s).slice(1) : sectionPoints(s)))
    if (e.flip) pts.reverse()
    const labels = (r?.labels ?? []).map((l, i) => ({ x: l.x ?? 0, y: l.y ?? 0, w: l.width ?? 0, h: l.height ?? 0, text: l.text ?? "", at: e.labels![i].at }))
    laidEdges.set(e.id, { pts, labels })
  }
  return { width: out.width ?? 0, height: out.height ?? 0, nodes: rects, groups: groupRects, edges: laidEdges }
}

/** 線の端から線に沿って d、横へ n だけ進んだ点(端の印を線の向きに合わせて描く) */
export function endFrame(pts: Pt[], end: "start" | "end") {
  const [p, q] = end === "start" ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]]
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }
  return (d: number, n = 0) => ({ x: p.x + u.x * d - u.y * n, y: p.y + u.y * d + u.x * n })
}

/** 線の端の印の形。UML の矢じり(白抜きの三角・菱形・開いた矢印)と、要件図の「含む」の丸に十字 */
export type EndMark = "none" | "triangle" | "diamond" | "diamond-filled" | "arrow" | "circle-plus"

const S = rem(0.75)
/** 端の印の path と、塗るか(filled は線の色、白抜きは地の色で塗って、下を通る線を隠す) */
export function endMark(pts: Pt[], end: "start" | "end", mark: EndMark): { d: string; fill: "line" | "panel" | "none" } | null {
  if (pts.length < 2 || mark === "none") return null
  const at = endFrame(pts, end)
  const P = (a: Pt) => `${a.x},${a.y}`
  switch (mark) {
    case "triangle":
      return { d: `M${P(at(0))} L${P(at(S * 1.2, S * 0.65))} L${P(at(S * 1.2, -S * 0.65))} Z`, fill: "panel" }
    case "diamond":
    case "diamond-filled":
      return { d: `M${P(at(0))} L${P(at(S * 0.9, S * 0.5))} L${P(at(S * 1.8))} L${P(at(S * 0.9, -S * 0.5))} Z`, fill: mark === "diamond" ? "panel" : "line" }
    case "arrow":
      return { d: `M${P(at(S, S * 0.55))} L${P(at(0))} L${P(at(S, -S * 0.55))}`, fill: "none" }
    case "circle-plus": {
      const c = at(S * 0.55)
      const r = S * 0.55
      return { d: `M${c.x - r},${c.y} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 M${c.x - r},${c.y} L${c.x + r},${c.y} M${c.x},${c.y - r} L${c.x},${c.y + r}`, fill: "panel" }
    }
  }
}

/** 文字を、実際に描くのと同じ組み方・幅で置いて高さを測る(折り返す説明・要件の文の箱の高さを、ELK に渡す前に決める) */
export function measureText(text: string, width: number, className: string) {
  const el = document.createElement("div")
  el.className = className
  el.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;width:${width}px`
  el.textContent = text
  document.body.append(el)
  const h = el.getBoundingClientRect().height
  el.remove()
  return h
}

/** 新規・変更・削除の箱の縁(ER 図の箱と同じ色) */
export const BOX_TONE = (c?: ChangeKind) => (c === "new" ? "border-new/60" : c === "removed" ? "border-dashed border-err/50" : c === "modified" ? "border-mod/60" : "border-line-2")
/** 新規・変更・削除の線の色(ER 図の線と同じ) */
export const LINE_TONE = { new: "text-new", modified: "text-mod", removed: "text-err" } as const
