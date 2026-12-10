import type { ChangeKind } from "@shinaps/devview-schema"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { aimOptions, type Aim, wireCost } from "./fit"
import type { Pt, Rect } from "./geom"
import { rem } from "./measure"
import { sectionPoints } from "./path"

/**
 * 箱と線の図(クラス図・ユースケース図・要件図)の配置。箱の大きさは描く側が文字を測って決め、ここでは ELK の層の配置で
 * 位置と直交の線を求める。囲み(システム境界など)は ELK の入れ子の箱にして中の箱と一緒に並べ、根のある囲み(集約)は中を別に並べる(sealedLayout)。
 * 線の札(関係の名前・多重度)も ELK に場所を取らせる(自分で置くと、密な所で札どうし・札と箱が重なる)
 */
const elk = new ELK()

/** ports: 箱の縁の決まった位置から線を出す(集約の囲みの下の辺の、左右の通り道の位置)。線の fromPort・toPort で指す */
export type GNode = { id: string; w: number; h: number; group?: string; layer?: "first" | "last"; ports?: { id: string; side: "SOUTH" | "NORTH"; x: number; y: number }[] }
/**
 * root を書いた囲み(集約の境界)は、囲みの外とつながる線がどれもその箱に入るなら、中を別に並べて、外からは1つの箱として並べる
 * (layoutGraph の説明)。書かなければ、中の箱を囲みの外の箱と一緒に並べる
 */
export type GGroup = { id: string; top: number; root?: string }
/** at は書いた向きでの位置(tail は from の端、head は to の端)。flip は層を決めるときだけ向きを逆にする(親を上に置くためなど) */
export type GLabel = { text: string; w: number; h: number; at: "center" | "head" | "tail" }
export type GEdge = { id: string; from: string; to: string; flip?: boolean; labels?: GLabel[]; fromPort?: string; toPort?: string }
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

/** 集約の囲みの中で、外とつながる線を通す縦の通り道の間隔 */
const LANE = rem(0.75)

/**
 * 根のある囲み(集約)を、中と外に分けて並べる。囲みの中の箱を外の箱と一緒に並べると、外の箱へ向かう線が囲みの中の部品の脇を通って
 * 長く回り込み、ほかの線と交差する。そこで囲みの中だけを先に並べて1つの箱の大きさにする。中はルートを一番上に置き(上から読むと、
 * 集約の入口のルートが先に来る)、部品はその下に並べる。外の箱とつながる線は、ルートの横から出て、囲みの左右の内側の通り道を下り、
 * 囲みの下の辺から出る(中の部品の脇を通らず、外の箱は囲みの下に並ぶ)。左右のどちらを通すかは、一度並べて相手の箱が囲みのどちら側に
 * 来たかで決めて並べ直す。同じ側の線は、外の相手ほど外側の通り道を通り、ルートの高い所に入れて交差させない
 */
async function sealedLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, sealed: GGroup[]): Promise<GLaid> {
  const sealedOf = new Map<string, GGroup>()
  for (const g of sealed) for (const n of nodes) if (n.group === g.id) sealedOf.set(n.id, g)
  const inner = new Map<string, GLaid>()
  const layInner = async (g: GGroup, width: number) => {
    const ns = nodes.filter((n) => n.group === g.id).map((n) => ({ ...n, group: undefined, layer: n.id === g.root ? ("first" as const) : undefined }))
    // ルートにつながる線は、どれもルートを層の元(上)にする(一番上の段に置く制約と食い違わないように)
    const es = edges
      .filter((e) => sealedOf.get(e.from) === g && sealedOf.get(e.to) === g)
      .map((e) => ((e.flip ? e.from : e.to) === g.root ? { ...e, flip: !e.flip } : e))
    // 中の箱は左に寄せて詰めるだけにする(線をまっすぐ通す置き方では、ルートから出る線ごとに部品が階段に並んで背が伸びる)
    inner.set(g.id, await fitLayout(ns, [], es, { ...aim, width }, ["SIMPLE"]))
  }
  for (const g of sealed) await layInner(g, aim.width - 2 * GROUP_PAD - 2 * LANE)
  const end = (id: string) => (sealedOf.has(id) ? `sealed:${sealedOf.get(id)!.id}` : id)
  const crossing = edges.filter((e) => !(sealedOf.has(e.from) && sealedOf.get(e.from) === sealedOf.get(e.to)) && (sealedOf.has(e.from) || sealedOf.has(e.to)))
  type Lane = { side: "W" | "E" | "N"; k: number }
  /** 囲みごとの左右の通り道の数と、左右の内側の余白 */
  const pads = (g: GGroup, lanes: Map<string, Lane>) => {
    const n = (side: Lane["side"]) => crossing.flatMap((e) => (["from", "to"] as const).filter((k) => sealedOf.get(e[k]) === g && lanes.get(`${e.id}:${k}`)?.side === side)).length
    const w = n("W"), e = n("E")
    return { w, e, left: Math.max(GROUP_PAD, rem(0.5) + w * LANE), right: Math.max(GROUP_PAD, rem(0.5) + e * LANE) }
  }
  const geometry = (g: GGroup, lanes: Map<string, Lane>) => {
    const L = inner.get(g.id)!
    const p = pads(g, lanes)
    const R = L.nodes.get(g.root!)!
    const w = L.width - 2 * PAD + p.left + p.right
    const h = L.height - 2 * PAD + g.top + GROUP_PAD
    // 通り道 k(0 が内側)の x と、ルートに入る高さ(囲みの左上から)
    const north = crossing.filter((e) => (["from", "to"] as const).some((k) => sealedOf.get(e[k]) === g && lanes.get(`${e.id}:${k}`)?.side === "N")).length
    const laneX = (l: Lane) => (l.side === "N" ? p.left - PAD + R.x + R.w / 2 + (l.k - (north - 1) / 2) * LANE : l.side === "W" ? p.left - rem(0.5) - l.k * LANE + LANE / 2 : w - p.right + rem(0.5) + l.k * LANE - LANE / 2)
    const count = (l: Lane) => (l.side === "W" ? p.w : p.e)
    const laneY = (l: Lane) => R.y - PAD + g.top + R.h / 2 + ((count(l) - 1) / 2 - l.k) * Math.min(LANE, (R.h - rem(1)) / Math.max(1, count(l)))
    return { w, h, left: p.left, laneX, laneY }
  }
  const arrange = (lanes?: Map<string, Lane>) => {
    const outerNodes: GNode[] = [
      ...nodes.filter((n) => !sealedOf.has(n.id)),
      ...sealed.map((g) => {
        if (!lanes) {
          const L = inner.get(g.id)!
          return { id: `sealed:${g.id}`, w: L.width - 2 * PAD + 2 * GROUP_PAD, h: L.height - 2 * PAD + g.top + GROUP_PAD }
        }
        const G = geometry(g, lanes)
        const ports = crossing.flatMap((e) =>
          (["from", "to"] as const)
            .filter((k) => sealedOf.get(e[k]) === g)
            .map((k) => {
              const l = lanes.get(`${e.id}:${k}`)!
              return { id: `${e.id}:${k}`, side: l.side === "N" ? ("NORTH" as const) : ("SOUTH" as const), x: G.laneX(l), y: l.side === "N" ? 0 : G.h }
            }),
        )
        return { id: `sealed:${g.id}`, w: G.w, h: G.h, ports }
      }),
    ]
    const outerEdges = edges
      .filter((e) => !(sealedOf.has(e.from) && sealedOf.get(e.from) === sealedOf.get(e.to)))
      // 囲みとつながる線は、囲みを層の元(上)にする。両端とも囲みなら書いた向きのまま
      .map((e) => ({
        ...e,
        from: end(e.from),
        to: end(e.to),
        fromPort: lanes && sealedOf.has(e.from) ? `${e.id}:from` : undefined,
        toPort: lanes && sealedOf.has(e.to) ? `${e.id}:to` : undefined,
        flip: sealedOf.has(e.from) !== sealedOf.has(e.to) ? sealedOf.has(e.to) : e.flip,
      }))
    return fitLayout(outerNodes, groups.filter((g) => !sealed.includes(g)), outerEdges, aim)
  }
  const first = await arrange()
  const cx = (id: string) => { const r = first.nodes.get(end(id))!; return r.x + r.w / 2 }
  const lanes = new Map<string, Lane>()
  // 層の向きで囲みが線の先になる端(両端とも囲みの線の下の囲み)は、上の辺からルートへまっすぐ入れる
  const elkTarget = (e: GEdge, k: "from" | "to") => (sealedOf.has(e.from) && sealedOf.has(e.to) && e.flip ? "from" : "to") === k && sealedOf.has(e.from) && sealedOf.has(e.to)
  for (const g of sealed) {
    const ends = crossing.flatMap((e) => (["from", "to"] as const).filter((k) => sealedOf.get(e[k]) === g).map((k) => ({ key: `${e.id}:${k}`, x: cx(k === "from" ? e.to : e.from), top: elkTarget(e, k) })))
    const mid = cx(g.root!)
    ends.filter((x) => x.top).sort((a, b) => a.x - b.x).forEach((x, k) => lanes.set(x.key, { side: "N", k }))
    const west = ends.filter((x) => !x.top && x.x < mid).sort((a, b) => b.x - a.x)
    const east = ends.filter((x) => !x.top && x.x >= mid).sort((a, b) => a.x - b.x)
    west.forEach((x, k) => lanes.set(x.key, { side: "W", k }))
    east.forEach((x, k) => lanes.set(x.key, { side: "E", k }))
  }
  // 通り道の数で囲みの左右の余白が決まったので、その分を引いた幅で中を並べ直す(通り道の分だけ囲みが列の幅をはみ出さないように)
  for (const g of sealed) {
    const p = pads(g, lanes)
    await layInner(g, aim.width - p.left - p.right)
  }
  const outer = await arrange(lanes)
  const nodesOut = new Map(outer.nodes)
  const groupsOut = new Map(outer.groups)
  const edgesOut = new Map(outer.edges)
  for (const g of sealed) {
    const G = outer.nodes.get(`sealed:${g.id}`)!
    const geo = geometry(g, lanes)
    nodesOut.delete(`sealed:${g.id}`)
    groupsOut.set(g.id, G)
    const ox = G.x + geo.left - PAD
    const oy = G.y + g.top - PAD
    const L = inner.get(g.id)!
    for (const [id, r] of L.nodes) nodesOut.set(id, { ...r, x: r.x + ox, y: r.y + oy })
    for (const [id, e] of L.edges) edgesOut.set(id, { pts: e.pts.map((p) => ({ x: p.x + ox, y: p.y + oy })), labels: e.labels.map((l) => ({ ...l, x: l.x + ox, y: l.y + oy })) })
  }
  // 囲みの下の辺の出口から、通り道を上ってルートの横の縁まで(返す点は出口の次から)
  const reach = (key: string, g: GGroup): Pt[] => {
    const l = lanes.get(key)!
    const G = groupsOut.get(g.id)!
    const geo = geometry(g, lanes)
    const R = nodesOut.get(g.root!)!
    const x = G.x + geo.laneX(l), y = G.y + geo.laneY(l)
    if (l.side === "N") return [{ x, y: R.y }]
    return [{ x, y }, { x: l.side === "W" ? R.x : R.x + R.w, y }]
  }
  for (const e of crossing) {
    const laid = edgesOut.get(e.id)
    if (!laid?.pts.length) continue
    let pts = laid.pts
    if (sealedOf.has(e.to)) pts = [...pts, ...reach(`${e.id}:to`, sealedOf.get(e.to)!)]
    if (sealedOf.has(e.from)) pts = [...reach(`${e.id}:from`, sealedOf.get(e.from)!).reverse(), ...pts]
    edgesOut.set(e.id, { ...laid, pts })
  }
  return { ...outer, nodes: nodesOut, groups: groupsOut, edges: edgesOut }
}

/** 端どうしを縦横にまっすぐ結ぶより長い分(回り込み) */
const detour = (ps: Pt[]) =>
  ps.length < 2 ? 0 : ps.slice(1).reduce((d, p, i) => d + Math.abs(p.x - ps[i].x) + Math.abs(p.y - ps[i].y), 0) - Math.abs(ps[ps.length - 1].x - ps[0].x) - Math.abs(ps[ps.length - 1].y - ps[0].y)
/**
 * 配置の比べ方。線の長さ・曲がり(wireCost)に、回り込みの分を重く足す(合計が少し短くても、1本が大きく回り込む配置は、
 * その線を目で追えない)。図の高さも足す(線をまっすぐにするため箱を1段に1つずつ積むと、横が空いたまま縦に長くなる)
 */
const cost = (l: GLaid) => {
  const ls = [...l.edges.values()].map((e) => e.pts)
  return wireCost(ls) + 2 * ls.reduce((d, ps) => d + detour(ps), 0) + l.height
}

type Place = "NETWORK_SIMPLEX" | "SIMPLE"
async function fitLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, places: Place[] = ["NETWORK_SIMPLEX", "SIMPLE"]): Promise<GLaid> {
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
    if (!best || laid.width < best.width) best = laid
    if (laid.width <= room) break
  }
  if (groups.length) return best!
  // 段を自分で決めた配置(packLayers)も試し、Coffman-Graham の配置と合わせて、列の幅に入ったうち線を短く・曲がり少なくたどれるものを使う。
  // 段の中の箱の置き方は2通り: 線をまっすぐ通す(NETWORK_SIMPLEX。広くなりやすい)と、左に寄せる(SIMPLE。狭いが、段を飛ぶ線が横に回り込みやすい)。
  // 段の間を通る線と外周の余白の分だけ図は箱の幅の合計より広がるので、1段に詰める幅を何段階か狭めて詰め、入ったものをすべて比べる
  // (はみ出した分だけ狭めると、列の幅のわずかな違いで試す詰め方が変わり、配置が揺れる)
  const fits = best!.width <= room ? [best!] : []
  const seen = new Set<string>()
  const packs = [1, 0.75, 0.55, 0.4, 0.3].flatMap((f) => packLayers(nodes, edges, (room - 2 * PAD) * f)).filter((l) => {
    const key = JSON.stringify([...l])
    return !seen.has(key) && !!seen.add(key)
  })
  const laid = await Promise.all(packs.flatMap((layers) => places.map((place) => layoutOnce(nodes, groups, edges, aim, undefined, { layers, place }))))
  fits.push(...laid.filter((l) => l.width <= room))
  return fits.length ? fits.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : best!
}

/**
 * 縦に流すときの段の割り当ての候補。ELK の Coffman-Graham は、線を受けない箱(下に何もつながない箱)を一番下の段にまとめるので、
 * 上の箱から1本でつながるだけの箱が図の底に落ち、線が図の高さいっぱいに回り込む。そこで、上の段から順に、元の箱がすべて置けた箱を
 * cap の幅に入るだけ詰める(入らない箱は次の段へ。早く置けるようになった箱が先)。同じ段に置ける箱のどれを先に詰めるかで線の長さが
 * 変わるので、書いた順・下に長くつながる箱から・上から長く届く線の箱から、の3通りを返し、実際に並べて比べる。線が輪になっていれば返さない(Coffman-Graham に任せる)
 */
function packLayers(nodes: GNode[], edges: GEdge[], cap: number): Map<string, number>[] {
  const GAP = rem(1.5)
  const ids = new Set(nodes.map((n) => n.id))
  // 線の中ほどの札(関係の名前)は、ELK が線の途中の段に札の幅の場所を取って置く。その段も箱と同じに数えて詰める
  const tags: GNode[] = []
  const links: [string, string][] = []
  for (const e of edges) {
    const [s, t] = e.flip ? [e.to, e.from] : [e.from, e.to]
    if (s === t || !ids.has(s) || !ids.has(t)) continue
    const mid = e.labels?.find((l) => l.at === "center")
    if (!mid) links.push([s, t])
    else {
      tags.push({ id: `tag:${e.id}`, w: mid.w, h: mid.h })
      links.push([s, `tag:${e.id}`], [`tag:${e.id}`, t])
    }
  }
  const all = [...nodes, ...tags]
  const preds = new Map(all.map((n) => [n.id, [] as string[]]))
  const succs = new Map(all.map((n) => [n.id, [] as string[]]))
  for (const [s, t] of links) {
    preds.get(t)!.push(s)
    succs.get(s)!.push(t)
  }
  // 下へつながる最も長い道の段数(輪があれば求まらない)
  const depth = new Map<string, number>()
  const busy = new Set<string>()
  const down = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!
    if (busy.has(id)) throw new Error("cycle")
    busy.add(id)
    const d = Math.max(0, ...succs.get(id)!.map((s) => down(s) + 1))
    busy.delete(id)
    depth.set(id, d)
    return d
  }
  try {
    all.forEach((n) => down(n.id))
  } catch {
    return []
  }
  const order = new Map(all.map((n, i) => [n.id, i]))
  // 最後の段に置く箱(使う人など)は、ほかの箱をすべて置いてから詰める
  const last = (n: GNode) => n.layer === "last"
  const pack = (rank: (id: string, ready: number, from: number) => number[]) => {
    const layer = new Map<string, number>()
    const readyAt = new Map<string, number>()
    // 箱へ入る線の元の箱(札を挟む線は札の元)の、いちばん上の段。上から長く届いている線の箱を先に置くと、線が短く済む
    const from = (id: string) => Math.min(...preds.get(id)!.map((p) => layer.get(p.startsWith("tag:") ? preds.get(p)![0] : p)!), Infinity)
    const cmp = (a: GNode, b: GNode) => {
      const x = rank(a.id, readyAt.get(a.id)!, from(a.id)), y = rank(b.id, readyAt.get(b.id)!, from(b.id))
      return x.reduce((d, v, i) => d || v - y[i], 0)
    }
    for (let k = 0; layer.size < all.length; k++) {
      // 置けない箱が残る(1段目に置く箱に元がある・最後の段の箱から線が出るなど)ときは、この割り当てを諦める
      if (k > all.length) return undefined
      const rest = all.filter((n) => !layer.has(n.id))
      const pool = rest.some((n) => !last(n)) ? rest.filter((n) => !last(n)) : rest
      const ready = pool.filter((n) => preds.get(n.id)!.every((p) => (layer.get(p) ?? k) < k) && (n.layer !== "first" || k === 0))
      for (const n of ready) if (!readyAt.has(n.id)) readyAt.set(n.id, k)
      // 段の先頭の箱は、幅に入らなくても置く(置かないと先へ進めない)。1段目に置く箱は、幅に入らなくても1段目に置く
      let used = -GAP
      for (const n of ready.sort(cmp)) {
        if (used > 0 && used + GAP + n.w > cap && n.layer !== "first") continue
        used += GAP + n.w
        layer.set(n.id, k)
      }
    }
    for (const t of tags) layer.delete(t.id)
    return layer
  }
  return [
    pack((id, ready) => [ready, order.get(id)!]),
    pack((id, ready) => [ready, -depth.get(id)!, order.get(id)!]),
    pack((id, ready, from) => [ready, from, order.get(id)!]),
  ].filter((l): l is Map<string, number> => !!l)
}

async function layoutOnce(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, opt?: { bound: number; stack: boolean }, fixed?: { layers: Map<string, number>; place: Place }): Promise<GLaid> {
  const layers = fixed?.layers
  // 1段に並べる数は、aimOptions に渡す箱の幅のめやすで決まる
  const nodeW = opt ? Math.max(1, (aim.width - 48) / opt.bound - rem(2) - 1) : Math.max(rem(8), ...nodes.map((n) => n.w))
  // 囲みの中の箱を縦に積むときは、書いた順に見えない線でつなぐ(層の配置は線の向きに段を分ける)
  const stack = opt?.stack ? groups.flatMap((g) => { const ns = nodes.filter((n) => n.group === g.id); return ns.slice(1).map((n, i) => ({ id: `stack:${g.id}:${i}`, sources: [ns[i].id], targets: [n.id] })) }) : []
  // 段を決めてあれば、ELK の INTERACTIVE の層の配置に、段ごとの縦の位置として渡す(層の配置は箱の置いてある位置で段を分ける)
  const leaf = (n: GNode): ElkNode => ({
    id: n.id,
    width: n.w,
    height: n.h,
    ...(layers ? { x: 0, y: layers.get(n.id)! * 1000 } : {}),
    ports: n.ports?.map((p) => ({ id: p.id, x: p.x, y: p.y, width: 0, height: 0, layoutOptions: { "elk.port.side": p.side } })),
    layoutOptions: {
      ...(n.layer && !layers ? { "elk.layered.layering.layerConstraint": n.layer === "first" ? "FIRST" : "LAST" } : {}),
      ...(n.ports ? { "elk.portConstraints": "FIXED_POS" } : {}),
    },
  })
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      ...aimOptions(aim, nodeW, rem(2)),
      ...(fixed ? { "elk.layered.layering.strategy": "INTERACTIVE", "elk.layered.nodePlacement.strategy": fixed.place } : {}),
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
      sources: [e.flip ? (e.toPort ?? e.to) : (e.fromPort ?? e.from)],
      targets: [e.flip ? (e.fromPort ?? e.from) : (e.toPort ?? e.to)],
      labels: (e.labels ?? []).map((l, i) => {
        // 層の向きを逆にした線は、ELK から見た頭と尾が入れ替わる
        const at = e.flip && l.at !== "center" ? (l.at === "head" ? "tail" : "head") : l.at
        // 中ほどの札(関係の名前)は線の上に重ねて置く(線の脇に置くと、並んだ線のあいだに札が並び、どの線のものか読めない)
        return { id: `${e.id}#${i}`, text: l.text, width: l.w, height: l.h, layoutOptions: { "elk.edgeLabels.placement": at.toUpperCase(), ...(at === "center" ? { "elk.edgeLabels.inline": "true" } : {}) } }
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
