import type { ChangeKind } from "@shinaps/devview-schema"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { aimOptions, type Aim } from "./fit"
import type { Pt, Rect } from "./geom"
import { rem } from "./measure"
import { sectionPoints } from "./path"

/**
 * 箱と線の図(クラス図・ユースケース図・要件図)の配置。箱の大きさは描く側が文字を測って決め、ここでは ELK の層の配置で
 * 位置と直交の線を求める。囲み(システム境界など)は ELK の入れ子の箱にして中の箱と一緒に並べ、根のある囲み(集約)は中を別に並べる(sealedLayout)。
 * 線の札(関係の名前・多重度)も ELK に場所を取らせる(自分で置くと、密な所で札どうし・札と箱が重なる)
 */
const elk = new ELK()

export type GNode = { id: string; w: number; h: number; group?: string; layer?: "first" | "last" }
/**
 * root を書いた囲み(集約の境界)は、囲みの外とつながる線がどれもその箱に入るなら、中を別に並べて、外からは1つの箱として並べる
 * (layoutGraph の説明)。書かなければ、中の箱を囲みの外の箱と一緒に並べる
 */
export type GGroup = { id: string; top: number; root?: string }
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
  const inGroup = (id: string) => nodes.find((n) => n.id === id)?.group
  // 囲みの外とつながる線が、どれも root の箱に入る囲み。ほかの箱に入る線があれば、その線を中の箱の脇に通せないので一緒に並べる
  const sealed = groups.filter((g) => g.root && edges.every((e) => {
    const a = inGroup(e.from) === g.id, b = inGroup(e.to) === g.id
    return a === b || (a ? e.from : e.to) === g.root
  }))
  if (!sealed.length) return fitLayout(nodes, groups, edges, aim)
  return sealedLayout(nodes, groups, edges, aim, sealed)
}

/**
 * 根のある囲み(集約)を、中と外に分けて並べる。囲みの中の箱を外の箱と一緒に並べると、外の箱へ向かう線が囲みの中の部品の脇を通って
 * 長く回り込み、ほかの線と交差する。そこで囲みの中だけを先に並べて1つの箱の大きさにする。中はルートを一番下に置き(部品はその上)、
 * 外の箱と並べるときは囲みを線の元にする: 外の箱は囲みのすぐ下の段に並び、線はルートの下の辺から囲みの下の辺を抜けてまっすぐ届く
 * (ルートを上に置くと、外の箱がすべて囲みの上に来て、そこから囲みまでの長い線が段ごとに場所を取り、列の幅に入らない)
 */
async function sealedLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, sealed: GGroup[]): Promise<GLaid> {
  const sealedOf = new Map<string, GGroup>()
  for (const g of sealed) for (const n of nodes) if (n.group === g.id) sealedOf.set(n.id, g)
  const inner = new Map<string, GLaid>()
  for (const g of sealed) {
    const ns = nodes.filter((n) => n.group === g.id).map((n) => ({ ...n, group: undefined, layer: n.id === g.root ? ("last" as const) : undefined }))
    // ルートにつながる線は、どれもルートを層の先(下)にする(一番下の段に置く制約と食い違わないように)
    const es = edges
      .filter((e) => sealedOf.get(e.from) === g && sealedOf.get(e.to) === g)
      .map((e) => ((e.flip ? e.to : e.from) === g.root ? { ...e, flip: !e.flip } : e))
    inner.set(g.id, await fitLayout(ns, [], es, { ...aim, width: aim.width - 2 * GROUP_PAD }))
  }
  const box = (g: GGroup) => ({ w: inner.get(g.id)!.width - 2 * PAD + 2 * GROUP_PAD, h: inner.get(g.id)!.height - 2 * PAD + g.top + GROUP_PAD })
  const outerNodes: GNode[] = [...nodes.filter((n) => !sealedOf.has(n.id)), ...sealed.map((g) => ({ id: `sealed:${g.id}`, ...box(g) }))]
  const end = (id: string) => (sealedOf.has(id) ? `sealed:${sealedOf.get(id)!.id}` : id)
  const outerEdges = edges
    .filter((e) => !(sealedOf.has(e.from) && sealedOf.get(e.from) === sealedOf.get(e.to)))
    // 囲みとつながる線は、囲みを層の元(上)にする。両端とも囲みなら書いた向きのまま
    .map((e) => ({ ...e, from: end(e.from), to: end(e.to), flip: sealedOf.has(e.from) !== sealedOf.has(e.to) ? sealedOf.has(e.to) : e.flip }))
  const outer = await fitLayout(outerNodes, groups.filter((g) => !sealed.includes(g)), outerEdges, aim)
  const nodesOut = new Map(outer.nodes)
  const groupsOut = new Map(outer.groups)
  const edgesOut = new Map(outer.edges)
  for (const g of sealed) {
    const G = outer.nodes.get(`sealed:${g.id}`)!
    nodesOut.delete(`sealed:${g.id}`)
    groupsOut.set(g.id, G)
    const ox = G.x + GROUP_PAD - PAD
    const oy = G.y + g.top - PAD
    const L = inner.get(g.id)!
    for (const [id, r] of L.nodes) nodesOut.set(id, { ...r, x: r.x + ox, y: r.y + oy })
    for (const [id, e] of L.edges) edgesOut.set(id, { pts: e.pts.map((p) => ({ x: p.x + ox, y: p.y + oy })), labels: e.labels.map((l) => ({ ...l, x: l.x + ox, y: l.y + oy })) })
  }
  /**
   * 囲みの縁で止まった線を、中のルートの箱まで延ばす(返す点は縁の点の次から、ルートの縁まで)。
   * 下の辺の点は、ルートの真下ならまっすぐ上げ、外れていればルートのすぐ下で横に寄せる。
   * 上や横の辺の点(両端とも囲みの線で、下の囲みに入る線)は、中の部品を横切らないよう、囲みの内側の余白を通ってルートの横から入る
   */
  const reach = (b: Pt, g: GGroup): Pt[] => {
    const G = groupsOut.get(g.id)!
    const R = nodesOut.get(g.root!)!
    if (b.y >= G.y + G.h - 1) {
      const x = Math.min(Math.max(b.x, R.x + rem(0.75)), R.x + R.w - rem(0.75))
      const y = R.y + R.h
      return x === b.x ? [{ x, y }] : [{ x: b.x, y: y + rem(0.5) }, { x, y: y + rem(0.5) }, { x, y }]
    }
    const left = b.x < R.x + R.w / 2
    const sx = left ? G.x + GROUP_PAD / 2 : G.x + G.w - GROUP_PAD / 2
    const y = R.y + rem(1.25)
    const top = b.y <= G.y + 1 ? [{ x: b.x, y: G.y + GROUP_PAD / 2 }, { x: sx, y: G.y + GROUP_PAD / 2 }] : [{ x: sx, y: b.y }]
    return [...top, { x: sx, y }, { x: left ? R.x : R.x + R.w, y }]
  }
  for (const e of edges) {
    const laid = edgesOut.get(e.id)
    if (!laid?.pts.length || (sealedOf.has(e.from) && sealedOf.get(e.from) === sealedOf.get(e.to))) continue
    let pts = laid.pts
    if (sealedOf.has(e.to)) pts = [...pts, ...reach(pts[pts.length - 1], sealedOf.get(e.to)!)]
    if (sealedOf.has(e.from)) pts = [...reach(pts[0], sealedOf.get(e.from)!).reverse(), ...pts]
    edgesOut.set(e.id, { ...laid, pts })
  }
  return { ...outer, nodes: nodesOut, groups: groupsOut, edges: edgesOut }
}

async function fitLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim): Promise<GLaid> {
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
