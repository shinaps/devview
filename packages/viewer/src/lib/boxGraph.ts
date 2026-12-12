import type { ChangeKind } from "@shinaps/devview-schema"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { aimOptions, type Aim as FitAim, readCost, wireCost } from "./fit"
import type { Pt, Rect } from "./geom"
import { rem } from "./measure"
import { sectionPoints } from "./path"

/**
 * 箱と線の図(クラス図)の配置。箱の大きさは描く側が文字を測って決め、ここでは ELK の層の配置で
 * 位置と直交の線を求める。囲みは ELK の入れ子の箱にして中の箱と一緒に並べ、根のある囲み(集約)は中を別に並べる(sealedLayout)。
 * 線の札(関係の名前・多重度)も ELK に場所を取らせる(自分で置くと、密な所で札どうし・札と箱が重なる)
 */
const elk = new ELK()
type Aim = FitAim & { signal?: AbortSignal }

/** ports: 箱の縁の決まった位置から線を出す(集約の囲みの縁の、ルートの前の位置)。線の fromPort・toPort で指す */
export type GNode = { id: string; w: number; h: number; group?: string; layer?: "first"; ports?: { id: string; side: "SOUTH" | "NORTH" | "WEST" | "EAST"; x: number; y: number }[] }
/**
 * root を書いた囲み(集約の境界)は、囲みの外とつながる線がどれもその箱に入るなら、中を別に並べて、外からは1つの箱として並べる
 * (sealedLayout の説明)。書かなければ、中の箱を囲みの外の箱と一緒に並べる。label は囲みの左上の見出しの右端(線を見出しに重ねない)
 */
export type GGroup = { id: string; top: number; root?: string; label?: number }
/** at は書いた向きでの位置(tail は from の端、head は to の端)。flip は層を決めるときだけ向きを逆にする(親を上に置くためなど) */
type GLabel = { text: string; w: number; h: number; at: "center" | "head" | "tail" }
export type GEdge = { id: string; from: string; to: string; flip?: boolean; labels?: GLabel[]; fromPort?: string; toPort?: string }
/** plain は、線の交わりを数えずに選んでいたら選んだ、別の配置(交わりを数えて選び直したときだけ。縮図の data-thumb-cross で交わりの数を比べる) */
export type GLaid = {
  width: number
  height: number
  nodes: Map<string, Rect>
  groups: Map<string, Rect>
  edges: Map<string, { pts: Pt[]; labels: (Rect & { text: string; at: GLabel["at"] })[] }>
  plain?: GLaid
}

/** 図の外周の余白。札や曲がった線が枠に触れないように */
const PAD = rem(0.5)
/** 囲みの内側の余白 */
const GROUP_PAD = rem(1)
/** 同じ段の箱の間(ELK の spacing.nodeNode) */
const NODE_GAP = rem(1.5)

/**
 * 列の幅に入る配置を探す。縦に流すときは、1段に並べる箱の数(layerBound)を、箱の幅のめやすから決めた数から1つずつ減らして試し、
 * 囲みの中の箱が1段に並びきらなければ、囲みの中の箱を縦に積む(見えない線で順につなぐ)。最初に幅に入ったものを使い、
 * どれも入らなければいちばん幅の狭いものにする(最初の表示は縮めないので、はみ出すと横に動かさないと読めない)
 */
export async function layoutGraph(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim): Promise<GLaid> {
  const inGroup = (id: string) => nodes.find((n) => n.id === id)?.group
  // 囲みの外とつながる線が、どれも root の箱に入る囲み。ほかの箱に入る線があれば、その線を中の箱の脇に通せないので一緒に並べる
  const sealed = groups.filter(
    (g) =>
      g.root &&
      edges.every((e) => {
        const a = inGroup(e.from) === g.id,
          b = inGroup(e.to) === g.id
        return a === b || (a ? e.from : e.to) === g.root
      }),
  )
  if (!sealed.length) return fitLayout(nodes, groups, edges, aim)
  // 囲みを分けて並べた配置は、外の箱の並びに中の並びを組み合わせたもので、外の並びの別の候補(plain)は描ける配置ではないので渡さない
  const { plain: _, ...laid } = await sealedLayout(nodes, groups, edges, aim, sealed)
  return laid
}

/** 囲みの縁で、ルートへ入る線どうしの間と、ルートの角から離す分 */
const PORT_GAP = rem(1)

/**
 * 根のある囲み(集約)を、中と外に分けて並べる。囲みの中の箱を外の箱と一緒に並べると、外の箱へ向かう線が囲みの中の箱の脇を通って
 * 長く回り込み、ほかの線と交差する。そこで囲みの中だけを先に並べて1つの箱にし、外の箱と並べる。
 *
 * 外とつながる線は、どれもルートの縁から囲みの縁へまっすぐ抜ける(囲みの縁に沿って走らせない)。そのためルートの、外の箱へ向く辺と
 * 囲みの縁のあいだを空けておく。横に流すときは、外の箱は左右の段に来るので、中はルートを上・中の箱を下に並べる(ルートの左右が縁に面する)。
 * 縦に流すときは、外の箱は上下の段に来る。上だけならルートを上・中の箱を下に並べ、下にも来るならルートを左・中の箱を右に並べる(ルートの
 * 上下が縁に面する)。左右に並べた囲みが列の幅に入らなければ(狭い列)、ルートを上・中の箱を下に並べ、下の箱への線はルートの左右の辺から
 * 出して中の箱の脇を通す(囲みの下の縁から出すと中の箱を横切る。下の箱をどれも上に回すと上の段が何段にも積まれ、線が段の間を長く走る)。
 *
 * 外の箱が、囲みへの線のほかに何ともつながらないなら、線の向きによらず囲みの前(上・左)に置く。関係の多い集約ルートの周りで、
 * 1本だけでつながる箱(列挙型・別の集約など)が後ろの段に回り、継承の木などと一緒に下に積まれて線が長くなるのを防ぐ
 * (前に置けばルートの縁から1段で届く)。
 *
 * 関係のいちばん多い囲み(集約ルート)に1本だけでつながる塊(継承の木・列挙型・別の集約など)は、塊ごとに先に並べて1つの箱にし、
 * 線の届く箱の縁から出す。外の段に並ぶ箱が少なくなり、ELK がどの塊も囲みの縁の点の正面に置ける(箱を1つずつ並べると、
 * 塊の中の箱どうしが同じ段で押し合い、塊がルートの正面からずれて線が曲がる)。線の届く箱の、囲みに向く辺が塊の中の箱でふさがれていれば
 * (囲みの上に置いた継承の木の親など)、その箱の横の辺から出す。
 */
async function sealedLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, sealed: GGroup[]): Promise<GLaid> {
  const down = aim.dir === "DOWN"
  const room = aim.width - 48
  const sealedOf = new Map<string, GGroup>()
  for (const g of sealed) for (const n of nodes) if (n.group === g.id) sealedOf.set(n.id, g)
  const enclosure = (id: string) => (sealedOf.has(id) ? `sealed:${sealedOf.get(id)!.id}` : id)
  const links = edges.filter((e) => enclosure(e.from) !== enclosure(e.to))
  const degree = new Map<string, number>()
  for (const e of links) for (const u of [enclosure(e.from), enclosure(e.to)]) degree.set(u, (degree.get(u) ?? 0) + 1)

  // 囲みの中の並べ方。stack はルートを上・中の箱を下、beside はルートを左・中の箱を右
  const width = aim.width - 2 * GROUP_PAD
  const insides = (g: GGroup) => {
    const ns = nodes.filter((n) => n.group === g.id).map((n) => ({ ...n, group: undefined, layer: n.id === g.root ? ("first" as const) : undefined }))
    // ルートにつながる線は、どれもルートを層の元にする(先頭の段に置く制約と食い違わないように)
    const es = edges.filter((e) => sealedOf.get(e.from) === g && sealedOf.get(e.to) === g).map((e) => ((e.flip ? e.from : e.to) === g.root ? { ...e, flip: !e.flip } : e))
    return { ns, es }
  }
  // 上下に並べる中の箱は左に寄せて詰めるだけにする(線をまっすぐ通す置き方では、ルートから出る線ごとに中の箱が階段に並んで背が伸びる)
  const stack = (g: GGroup) => fitLayout(insides(g).ns, [], insides(g).es, { ...aim, dir: "DOWN", width }, ["SIMPLE"])
  const beside = (g: GGroup) => fitLayout(insides(g).ns, [], insides(g).es, { ...aim, dir: "RIGHT", width })
  const fitsRoom = (L: GLaid) => L.width + 2 * GROUP_PAD <= room

  // 線の向き(層で前の端が上・左)
  const sourceOf = (e: GEdge) => (e.flip ? e.to : e.from)
  const targetOf = (e: GEdge) => (e.flip ? e.from : e.to)
  // 1本だけでつながる外の箱(相手の囲みはほかにもつながる)
  const single = (e: GEdge) => {
    const [s, t] = [sourceOf(e), targetOf(e)]
    return (sealedOf.has(s) || sealedOf.has(t)) && degree.get(enclosure(t)) === 1 && degree.get(enclosure(s))! > 1
  }

  type Side = GNode["ports"] extends (infer P)[] | undefined ? (P extends { side: infer S } ? S : never) : never
  const facing = (after: boolean): Side => (down ? (after ? "SOUTH" : "NORTH") : after ? "EAST" : "WEST")
  // 関係のいちばん多い囲み(集約ルート)と、そこへ1本だけでつながる塊。塊の中の並びは線の向きによらないので、先に1度だけ並べる
  const hub = sealed.map((g) => `sealed:${g.id}`).reduce<string | undefined>((a, u) => ((degree.get(u) ?? 0) > (a ? degree.get(a)! : 1) ? u : a), undefined)
  const comps: { start: string; edge: GEdge; anchor: string; ids: Set<string>; laid: GLaid }[] = []
  if (hub) {
    const seen = new Set([hub])
    for (const start of new Set(nodes.map((n) => enclosure(n.id)))) {
      if (seen.has(start)) continue
      const comp = new Set([start])
      for (const u of comp)
        for (const e of links)
          for (const [a, b] of [
            [e.from, e.to],
            [e.to, e.from],
          ])
            if (enclosure(a) === u && enclosure(b) !== hub) comp.add(enclosure(b))
      comp.forEach((u) => seen.add(u))
      const toHub = links.filter((e) => [e.from, e.to].some((x) => enclosure(x) === hub) && [e.from, e.to].some((x) => comp.has(enclosure(x))))
      if (toHub.length !== 1) continue
      const edge = toHub[0]
      const ids = new Set(nodes.filter((n) => comp.has(enclosure(n.id))).map((n) => n.id))
      const laid = await layoutGraph(
        nodes.filter((n) => ids.has(n.id)),
        groups.filter((g) => nodes.some((n) => n.group === g.id && ids.has(n.id))),
        edges.filter((e) => ids.has(e.from) && ids.has(e.to)),
        aim,
      )
      comps.push({ start, edge, anchor: comp.has(enclosure(edge.from)) ? edge.from : edge.to, ids, laid })
    }
  }
  // 囲みの中の並びも線の向きによらないので、1度だけ並べて使い回す
  const once = <T>(f: () => Promise<T>) => {
    let p: Promise<T> | undefined
    return () => (p ??= f())
  }
  const besides = new Map(sealed.map((g) => [g.id, once(() => beside(g))]))
  const stacks = new Map(sealed.map((g) => [g.id, once(() => stack(g))]))
  const compound = once(() => fitLayout(nodes, groups, edges, aim))

  /**
   * 塊ごとに、集約ルートの前(上・左)と後ろ(下・右)のどちらに置くかを決めて並べる(before[i] が comps[i] を前に置くか)。
   * 塊をどれも同じ側に置くと、その側に塊が何段にも積まれ、ルートから遠い段の塊への線が、近い段の塊の脇を図の縁に沿って長く走る。
   * ルートを真ん中にして両側の隣の段に分けると、どの塊もルートの縁から1段で届く。どの分け方がよいかは並べて比べる
   */
  const arrangeWith = async (before: boolean[]): Promise<{ first: GLaid; finish: () => Promise<GLaid> }> => {
    const pick = new Map(comps.map((c, i) => [c.edge.id, before[i]]))
    const oriented = new Map(
      edges.map((e) => {
        const b = pick.get(e.id)
        if (b !== undefined) return [e.id, b === (enclosure(targetOf(e)) === hub) ? e : { ...e, flip: !e.flip }]
        return [e.id, single(e) ? { ...e, flip: !e.flip } : e]
      }),
    )
    const inner = new Map<string, GLaid>()
    const lateral = new Map<string, "WEST" | "EAST">()
    for (const g of sealed) {
      const u = `sealed:${g.id}`
      const outward = links.filter((e) => enclosure(sourceOf(oriented.get(e.id)!)) === u)
      if (!down || !outward.length || insides(g).ns.length < 2) continue
      const L = await besides.get(g.id)!()
      if (fitsRoom(L)) inner.set(g.id, L)
      // 左右に交互に振り分け、片側の脇を何本も並んで通らないようにする
      else outward.forEach((e, i) => lateral.set(e.id, i % 2 ? "EAST" : "WEST"))
    }
    const source = (e: GEdge) => (oriented.get(e.id)!.flip ? "to" : "from")

    const unitOf = new Map(nodes.map((n) => [n.id, enclosure(n.id)]))
    const blocks = new Map<string, { anchor: string; laid: GLaid; side: Side }>()
    for (const { start, edge, anchor, ids, laid } of comps) {
      // 線の届く箱(別の集約ならその囲み)から塊の縁までにほかの箱がない辺から出す。囲みに向く辺、だめなら横の辺。どれもだめなら1つの箱にしない
      const g = sealedOf.get(anchor)
      const A = (g && laid.groups.get(g.id)) || laid.nodes.get(anchor)!
      const free = (s: Side) =>
        ![...laid.nodes].some(([id, r]) => {
          if (id === anchor) return false
          const across = s === "NORTH" || s === "SOUTH" ? r.x < A.x + A.w && A.x < r.x + r.w : r.y < A.y + A.h && A.y < r.y + r.h
          return across && (s === "NORTH" ? r.y < A.y : s === "SOUTH" ? r.y + r.h > A.y + A.h : s === "WEST" ? r.x < A.x : r.x + r.w > A.x + A.w)
        })
      const front = facing(source(edge) === (edge.from === anchor ? "from" : "to"))
      const mid = (r: Rect) => (down ? r.x + r.w / 2 : r.y + r.h / 2)
      const toward: Side[] = down ? (mid(A) < laid.width / 2 ? ["WEST", "EAST"] : ["EAST", "WEST"]) : mid(A) < laid.height / 2 ? ["NORTH", "SOUTH"] : ["SOUTH", "NORTH"]
      const side = [front, ...toward].find(free)
      if (!side) continue
      const id = `block:${start}`
      blocks.set(id, { anchor, laid, side })
      ids.forEach((n) => unitOf.set(n, id))
    }
    const unit = (id: string) => unitOf.get(id)!
    const boxed = (id: string) => unit(id) !== id
    const crossing = edges.filter((e) => unit(e.from) !== unit(e.to) && (boxed(e.from) || boxed(e.to))).map((e) => oriented.get(e.id)!)
    /** 囲み・塊の縁から出る線の端。other は相手の端の箱 */
    type End = { key: string; unit: string; other: string; side: Side }
    // 層で前の端(線の元)は後ろの辺(下・右)から、後の端は前の辺(上・左)から出る
    const ends: End[] = crossing.flatMap((e) =>
      (["from", "to"] as const)
        .filter((k) => boxed(e[k]))
        .map((k) => ({
          key: `${e.id}:${k}`,
          unit: unit(e[k]),
          other: k === "from" ? e.to : e.from,
          side: blocks.get(unit(e[k]))?.side ?? ((sealedOf.has(e[k]) && lateral.get(e.id)) || facing(source(e) === k)),
        })),
    )

    for (const g of sealed) if (unit(g.root!) === `sealed:${g.id}` && !inner.has(g.id)) inner.set(g.id, await stacks.get(g.id)!())
    const own = sealed.filter((g) => unit(g.root!) === `sealed:${g.id}`)
    const size = (g: GGroup) => {
      const L = inner.get(g.id)!
      const R = L.nodes.get(g.root!)!
      const ox = GROUP_PAD - PAD,
        oy = g.top - PAD
      return { w: L.width - 2 * PAD + 2 * GROUP_PAD, h: L.height - 2 * PAD + g.top + GROUP_PAD, ox, oy, root: { ...R, x: R.x + ox, y: R.y + oy } }
    }
    // 囲みが単独で列の幅を超えるなら、中と外を一緒に並べる
    if (down && own.some((g) => size(g).w + 2 * PAD > room)) {
      const whole = await compound()
      return { first: whole, finish: async () => whole }
    }
    /** 一度並べた配置での、箱の真ん中(縦に流すときは横の位置、横に流すときは縦の位置) */
    const centerIn = (first: GLaid, id: string) => {
      const u = unit(id)
      const U = first.nodes.get(u)!
      const b = blocks.get(u)
      const g = sealedOf.get(id)
      const r = b ? b.laid.nodes.get(id)! : g && u === `sealed:${g.id}` ? size(g).root : undefined
      const at = r ? { x: U.x + r.x - (b ? PAD : 0), y: U.y + r.y - (b ? PAD : 0), w: r.w, h: r.h } : U
      return down ? at.x + at.w / 2 : at.y + at.h / 2
    }
    /**
     * 囲みの縁の、線の出る点(囲みの左上から)。置き方は辺ごとに2通り: 一度並べた配置で相手の箱が来た位置の正面(並べ直しても箱はほぼ
     * 同じ所に来るので線がまっすぐになる)と、相手の箱を来た順に間を空けて詰めた並びをルートの真ん中に寄せたときの、線の届く箱の正面
     * (相手の箱が小さければ、どれもルートの正面に並べられる)。packed[0] が前の辺、packed[1] が後ろの辺。どちらがよいかは並べて比べる。
     * ルートの幅(横に流すときは高さ)に入らない点は縁に寄せ、同じ辺の点どうしは PORT_GAP より近づけない
     */
    const portsOf = (g: GGroup, first: GLaid, packed: boolean[]) => {
      const S = size(g)
      const R = S.root
      const G = first.nodes.get(`sealed:${g.id}`)!
      return [false, true]
        .flatMap((after) => {
          const at = (r: Rect) => (down ? r.x : r.y)
          const xs = ends
            .filter((x) => x.unit === `sealed:${g.id}` && x.side === facing(after))
            .map((x) => {
              const U = first.nodes.get(unit(x.other))!
              const c = centerIn(first, x.other)
              return { x, c: c - at(G), off: c - at(U), w: down ? U.w : U.h }
            })
            .sort((a, b) => a.c - b.c)
          // 縦に流すとき、上の辺の点は囲みの見出し(集約の名前)を避ける
          const lo = down ? Math.max(R.x, after ? 0 : (g.label ?? 0)) + PORT_GAP : R.y + PORT_GAP
          const hi = Math.max(lo, (down ? R.x + R.w : R.y + R.h) - PORT_GAP)
          if (packed[Number(after)] && xs.length) {
            // 相手の箱を詰めて並べたときの、線の届く箱の真ん中。同じ相手への2本目からは、相手の箱の中で間を空ける
            let left = 0
            xs.forEach((x, i) => {
              if (i && unit(xs[i - 1].x.other) === unit(x.x.other)) return void (x.c = xs[i - 1].c + PORT_GAP)
              if (i) left += xs[i - 1].w + NODE_GAP
              x.c = left + x.off
            })
            const row = left + xs[xs.length - 1].w
            const span = down ? S.w : S.h
            // 並びの真ん中をルートの真ん中に寄せる。並びが囲みの幅に入るなら囲みの幅の中に、入らなければ囲みの真ん中に置く(並びが囲みの外へ
            // はみ出すと、図が列の幅を超える)
            const ideal = (down ? R.x + R.w / 2 : R.y + R.h / 2) - (xs[0].c + xs[xs.length - 1].c) / 2
            const shift = row <= span ? Math.min(Math.max(ideal, 0), span - row) : (span - row) / 2
            xs.forEach((x) => (x.c += shift))
          }
          const ts = xs.map(({ c }) => Math.min(hi, Math.max(lo, c)))
          for (let i = 1; i < ts.length; i++) ts[i] = Math.max(ts[i], ts[i - 1] + PORT_GAP)
          for (let i = ts.length - 2; i >= 0; i--) ts[i] = Math.min(ts[i], ts[i + 1] - PORT_GAP)
          return xs.map(({ x }, i) => ({ id: x.key, side: x.side, x: down ? ts[i] : after ? S.w : 0, y: down ? (after ? S.h : 0) : ts[i] }))
        })
        .concat(
          (["WEST", "EAST"] as const).flatMap((sd) => {
            const xs = ends.filter((x) => x.unit === `sealed:${g.id}` && x.side === sd)
            return xs.map((x, i) => ({ id: x.key, side: sd, x: sd === "WEST" ? 0 : S.w, y: R.y + ((i + 1) * R.h) / (xs.length + 1) }))
          }),
        )
    }
    /** 塊の縁の、線の届く箱の真ん中の点 */
    const blockNode = (id: string): GNode => {
      const { laid, anchor, side } = blocks.get(id)!
      const w = laid.width - 2 * PAD,
        h = laid.height - 2 * PAD
      const A = laid.nodes.get(anchor)!
      const across = side === "NORTH" || side === "SOUTH"
      const x = across ? A.x + A.w / 2 - PAD : side === "EAST" ? w : 0
      const y = across ? (side === "SOUTH" ? h : 0) : A.y + A.h / 2 - PAD
      return { id, w, h, ports: ends.filter((e) => e.unit === id).map((e) => ({ id: e.key, side, x, y })) }
    }
    const arrange = (first?: GLaid, packed: boolean[] = []) =>
      fitLayout(
        [
          ...nodes.filter((n) => !boxed(n.id)),
          ...own.map((g) => ({ id: `sealed:${g.id}`, w: size(g).w, h: size(g).h, ports: first && portsOf(g, first, packed) })),
          ...[...blocks.keys()].map(blockNode),
        ],
        groups.filter((g) => nodes.some((n) => n.group === g.id && !boxed(n.id))),
        [
          ...edges.filter((e) => !boxed(e.from) && !boxed(e.to)),
          ...crossing.map((e) => ({
            ...e,
            from: unit(e.from),
            to: unit(e.to),
            fromPort: boxed(e.from) && (first || blocks.has(unit(e.from))) ? `${e.id}:from` : undefined,
            toPort: boxed(e.to) && (first || blocks.has(unit(e.to))) ? `${e.id}:to` : undefined,
          })),
        ],
        aim,
        // 囲み・塊を縁の点の正面に置くには、線をまっすぐ通す置き方が要る。BRANDES_KOEPF は NETWORK_SIMPLEX ほど横に広げずに線をそろえる
        // (箱の少ない外の段では、NETWORK_SIMPLEX は線をそろえるために段を左右にずらして列の幅を超えやすい)
        ["BRANDES_KOEPF", "NETWORK_SIMPLEX", "SIMPLE"],
      )
    const first = await arrange()
    const finish = async () => {
      const tries = await Promise.all(
        [
          [false, false],
          [true, false],
          [false, true],
          [true, true],
        ].map((packed) => arrange(first, packed)),
      )
      const fits = tries.filter((l) => l.width <= room)
      const outer = (fits.length ? fits : tries).reduce((a, b) => (cost(b) < cost(a) ? b : a))
      const nodesOut = new Map(outer.nodes)
      const groupsOut = new Map(outer.groups)
      const edgesOut = new Map(outer.edges)
      const put = (L: GLaid, ox: number, oy: number) => {
        const move = (p: Pt) => ({ x: p.x + ox, y: p.y + oy })
        for (const [id, r] of L.nodes) nodesOut.set(id, { ...r, ...move(r) })
        for (const [id, r] of L.groups) groupsOut.set(id, { ...r, ...move(r) })
        for (const [id, e] of L.edges) edgesOut.set(id, { pts: e.pts.map(move), labels: e.labels.map((l) => ({ ...l, ...move(l) })) })
      }
      for (const g of own) {
        const G = outer.nodes.get(`sealed:${g.id}`)!
        const S = size(g)
        nodesOut.delete(`sealed:${g.id}`)
        groupsOut.set(g.id, G)
        put(inner.get(g.id)!, G.x + S.ox, G.y + S.oy)
      }
      for (const [id, b] of blocks) {
        const B = outer.nodes.get(id)!
        nodesOut.delete(id)
        put(b.laid, B.x - PAD, B.y - PAD)
      }
      // 縁の点から、線の届く箱(囲みならルート)の縁までまっすぐ
      const reach = (p: Pt, k: "from" | "to", e: GEdge): Pt => {
        const R = nodesOut.get(e[k])!
        const side = ends.find((x) => x.key === `${e.id}:${k}`)!.side
        return side === "NORTH" ? { x: p.x, y: R.y } : side === "SOUTH" ? { x: p.x, y: R.y + R.h } : side === "WEST" ? { x: R.x, y: p.y } : { x: R.x + R.w, y: p.y }
      }
      for (const e of crossing) {
        const laid = edgesOut.get(e.id)
        if (!laid?.pts.length) continue
        let pts = laid.pts
        if (boxed(e.to)) pts = [...pts, reach(pts[pts.length - 1], "to", e)]
        if (boxed(e.from)) pts = [reach(pts[0], "from", e), ...pts]
        edgesOut.set(e.id, { ...laid, pts })
      }
      return { ...outer, nodes: nodesOut, groups: groupsOut, edges: edgesOut }
    }
    return { first, finish }
  }
  // 塊が多いと分け方が増えるので、4つまでは全部を比べ、それより多ければ書いた向きのまま(1本だけでつながる箱は前)にする
  const usual = comps.map((c) => enclosure(targetOf(single(c.edge) ? { ...c.edge, flip: !c.edge.flip } : c.edge)) === hub)
  const choices = comps.length && comps.length <= 4 ? Array.from({ length: 2 ** comps.length }, (_, m) => comps.map((_, i) => !!(m & (1 << i)))) : [usual]
  // 分け方ごとに縁の点を決めずに1度並べて比べ、よいほうの3つだけ縁の点を決めて並べ直す(全部を並べ直すと時間がかかる)
  const firsts = await Promise.all(choices.map(arrangeWith))
  const inRoom = firsts.filter((x) => x.first.width <= room)
  const ranked = (inRoom.length ? inRoom : firsts).sort((a, b) => cost(a.first) - cost(b.first))
  const all = await Promise.all(ranked.slice(0, 3).map((x) => x.finish()))
  const fit = all.filter((l) => l.width <= room)
  const laid = fit.length ? fit.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : all.reduce((a, b) => (b.width < a.width ? b : a))
  // 外の箱の段が列の幅をはみ出すなら、中と外を一緒に並べたものと比べて狭いほうにする
  if (!down || laid.width <= room) return laid
  const other = await compound()
  return other.width < laid.width ? other : laid
}

/** 端どうしを縦横にまっすぐ結ぶより長い分(回り込み) */
const detour = (ps: Pt[]) =>
  ps.length < 2
    ? 0
    : ps.slice(1).reduce((d, p, i) => d + Math.abs(p.x - ps[i].x) + Math.abs(p.y - ps[i].y), 0) - Math.abs(ps[ps.length - 1].x - ps[0].x) - Math.abs(ps[ps.length - 1].y - ps[0].y)
/**
 * 配置の比べ方。線の長さ・曲がり(wireCost)に、回り込みの分を重く足す(合計が少し短くても、1本が大きく回り込む配置は、
 * その線を目で追えない)。図の高さも足す(線をまっすぐにするため箱を1段に1つずつ積むと、横が空いたまま縦に長くなる)。
 * 線の交わりも ER図・構成図と同じ重みで足す(段の割り当てと置き方の候補は、交わりの数が違うことがある。readCost)。cross を false にすると交わりを数えない(今までの比べ方)
 */
const cost = (l: GLaid, cross = true) => {
  const ls = [...l.edges.values()].map((e) => e.pts)
  return (cross ? readCost(ls) : wireCost(ls)) + 2 * ls.reduce((d, ps) => d + detour(ps), 0) + l.height
}

type Place = "NETWORK_SIMPLEX" | "SIMPLE" | "BRANDES_KOEPF"
async function fitLayout(nodes: GNode[], groups: GGroup[], edges: GEdge[], aim: Aim, places: Place[] = ["NETWORK_SIMPLEX", "SIMPLE"]): Promise<GLaid> {
  if (aim.dir !== "DOWN") return layoutOnce(nodes, groups, edges, aim)
  const room = aim.width - 48
  const ws = nodes.map((n) => n.w).sort((a, b) => a - b)
  const typical = ws[Math.floor(ws.length / 2)] ?? rem(10)
  const first = Math.max(1, Math.min(nodes.length, Math.floor(room / (typical + rem(2)))))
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
  const packs = [1, 0.75, 0.55, 0.4, 0.3]
    .flatMap((f) => packLayers(nodes, edges, (room - 2 * PAD) * f))
    .filter((l) => {
      // ELK は箱の順で層を読む。Map への追加順だけが異なる候補を重ねて試さない。
      const key = nodes.map((n) => l.get(n.id)).join(",")
      return !seen.has(key) && !!seen.add(key)
    })
  const laid = await Promise.all(packs.flatMap((layers) => places.map((place) => layoutOnce(nodes, groups, edges, aim, undefined, { layers, place }))))
  fits.push(...laid.filter((l) => l.width <= room))
  if (!fits.length) return best!
  const least = (by: (l: GLaid) => number) => fits.reduce((a, b) => (by(b) < by(a) ? b : a))
  const chosen = least(cost)
  const plain = least((l) => cost(l, false))
  return plain === chosen ? chosen : { ...chosen, plain }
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
  const pack = (rank: (id: string, ready: number, from: number) => number[]) => {
    const layer = new Map<string, number>()
    const readyAt = new Map<string, number>()
    // 箱へ入る線の元の箱(札を挟む線は札の元)の、いちばん上の段。上から長く届いている線の箱を先に置くと、線が短く済む
    const from = (id: string) => Math.min(...preds.get(id)!.map((p) => layer.get(p.startsWith("tag:") ? preds.get(p)![0] : p)!), Infinity)
    const cmp = (a: GNode, b: GNode) => {
      const x = rank(a.id, readyAt.get(a.id)!, from(a.id)),
        y = rank(b.id, readyAt.get(b.id)!, from(b.id))
      return x.reduce((d, v, i) => d || v - y[i], 0)
    }
    for (let k = 0; layer.size < all.length; k++) {
      // 置けない箱が残る(1段目に置く箱に元があるなど)ときは、この割り当てを諦める
      if (k > all.length) return undefined
      const ready = all.filter((n) => !layer.has(n.id) && preds.get(n.id)!.every((p) => (layer.get(p) ?? k) < k) && (n.layer !== "first" || k === 0))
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

async function layoutOnce(
  nodes: GNode[],
  groups: GGroup[],
  edges: GEdge[],
  aim: Aim,
  opt?: { bound: number; stack: boolean },
  fixed?: { layers: Map<string, number>; place: Place },
): Promise<GLaid> {
  const layers = fixed?.layers
  // INTERACTIVE の層の配置は、流れの向きの位置で段を分ける
  const at = (k: number) => (aim.dir === "DOWN" ? { x: 0, y: k * 1000 } : { x: k * 1000, y: 0 })
  // 1段に並べる数は、aimOptions に渡す箱の幅のめやすで決まる
  const nodeW = opt ? Math.max(1, (aim.width - 48) / opt.bound - rem(2) - 1) : Math.max(rem(8), ...nodes.map((n) => n.w))
  // 囲みの中の箱を縦に積むときは、書いた順に見えない線でつなぐ(層の配置は線の向きに段を分ける)
  const stack = opt?.stack
    ? groups.flatMap((g) => {
        const ns = nodes.filter((n) => n.group === g.id)
        return ns.slice(1).map((n, i) => ({ id: `stack:${g.id}:${i}`, sources: [ns[i].id], targets: [n.id] }))
      })
    : []
  // 段を決めてあれば、ELK の INTERACTIVE の層の配置に、段ごとの縦の位置として渡す(層の配置は箱の置いてある位置で段を分ける)
  const leaf = (n: GNode): ElkNode => ({
    id: n.id,
    width: n.w,
    height: n.h,
    ...(layers ? at(layers.get(n.id)!) : {}),
    ports: n.ports?.map((p) => ({ id: p.id, x: p.x, y: p.y, width: 0, height: 0, layoutOptions: { "elk.port.side": p.side } })),
    layoutOptions: {
      ...(n.layer && !layers ? { "elk.layered.layering.layerConstraint": "FIRST" } : {}),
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
      "elk.spacing.nodeNode": String(NODE_GAP),
      "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(3.5)),
      "elk.spacing.edgeNode": String(rem(1)),
      "elk.spacing.edgeEdge": String(rem(0.75)),
      // 箱から最初の曲がり角までを、線の角の丸め(roundedPath の既定の半径 14px)2つ分空ける。既定の 10px では丸みが 5px に縮み、急に折れて見える
      "elk.layered.spacing.edgeNodeBetweenLayers": "28",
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
        ...(layers ? at(Math.min(...nodes.filter((n) => n.group === g.id).map((n) => layers.get(n.id)!))) : {}),
        layoutOptions: { "elk.padding": `[top=${g.top},left=${GROUP_PAD},bottom=${GROUP_PAD},right=${GROUP_PAD}]` },
        children: nodes.filter((n) => n.group === g.id).map(leaf),
      })),
      ...nodes.filter((n) => !n.group || !groups.some((g) => g.id === n.group)).map(leaf),
    ],
    edges: edges
      .map((e) => ({
        id: e.id,
        sources: [e.flip ? (e.toPort ?? e.to) : (e.fromPort ?? e.from)],
        targets: [e.flip ? (e.fromPort ?? e.from) : (e.toPort ?? e.to)],
        labels: (e.labels ?? []).map((l, i) => {
          // 層の向きを逆にした線は、ELK から見た頭と尾が入れ替わる
          const at = e.flip && l.at !== "center" ? (l.at === "head" ? "tail" : "head") : l.at
          // 中ほどの札(関係の名前)は線の上に重ねて置く(線の脇に置くと、並んだ線のあいだに札が並び、どの線のものか読めない)
          return {
            id: `${e.id}#${i}`,
            text: l.text,
            width: l.w,
            height: l.h,
            layoutOptions: { "elk.edgeLabels.placement": at.toUpperCase(), ...(at === "center" ? { "elk.edgeLabels.inline": "true" } : {}) },
          }
        }),
      }))
      .concat(stack.map((x) => ({ ...x, labels: [] }))),
  }
  // クラス図は数百の並びを比較する。ページを離れたら後続の候補をキューに積まない。
  aim.signal?.throwIfAborted()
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
function endFrame(pts: Pt[], end: "start" | "end") {
  // 向きは端から最初に離れた点で決める(配置の道筋は端と同じ点を重ねて返すことがあり、隣の点で測ると向きがなく、印が潰れて消える)
  const seq = end === "start" ? pts : [...pts].reverse()
  const p = seq[0]
  const q = seq.find((a) => Math.hypot(a.x - p.x, a.y - p.y) > 0.5) ?? seq[1]
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }
  return (d: number, n = 0) => ({ x: p.x + u.x * d - u.y * n, y: p.y + u.y * d + u.x * n })
}

/** 線の端の印の形。UML の矢じり(白抜きの三角・菱形・開いた矢印) */
export type EndMark = "none" | "triangle" | "diamond" | "diamond-filled" | "arrow"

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
  }
}

/** 文字を、実際に描くのと同じ組み方・幅で置いて高さを測る(折り返す説明の箱の高さを、ELK に渡す前に決める) */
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

/** 測る文。文字列か、測る要素に中身を入れる関数(折れない塊のチップを、同じ幅の inline-block で置き換えるときなど) */
type Content = string | ((el: HTMLElement) => void)

/** 折り返した文の行の数と、最後の行の幅 */
function lastLine(text: Content, width: number, className: string) {
  const el = document.createElement("div")
  el.className = className
  el.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;width:${width}px`
  if (typeof text === "string") el.textContent = text
  else text(el)
  document.body.append(el)
  const range = document.createRange()
  range.selectNodeContents(el)
  const rects = [...range.getClientRects()].filter((r) => r.width > 0)
  const tops = [...new Set(rects.map((r) => Math.round(r.top)))].sort((a, b) => a - b)
  const last = rects.filter((r) => Math.round(r.top) === tops.at(-1)).reduce((s, r) => s + r.width, 0)
  const size = parseFloat(getComputedStyle(el).fontSize)
  el.remove()
  return { lines: tops.length, last, size }
}

/**
 * 説明の文の幅。最後の行に 1〜2 字だけが落ちる(「使\nう。」)幅なら、1行少なく収まる所まで広げる(limit まで)。
 * 文の流し込み方(行末まで流し込む・文節で折らない)は変えず、箱の幅の側で直す。広げても収まらなければそのまま
 */
export function orphanFreeWidth(text: Content, width: number, className: string, limit: number) {
  const r = lastLine(text, width, className)
  if (r.lines < 2 || r.last >= r.size * 3) return width
  const wider = Math.ceil(width + r.last / (r.lines - 1) + r.size)
  return wider <= limit && lastLine(text, wider, className).lines < r.lines ? wider : width
}

/** 新規・変更・削除の箱の縁(ER図の箱と同じ色) */
export const BOX_TONE = (c?: ChangeKind) => (c === "new" ? "border-new/60" : c === "removed" ? "border-dashed border-err/50" : c === "modified" ? "border-mod/60" : "border-line-2")
/** 新規・変更・削除の線の色(ER図の線と同じ) */
export const LINE_TONE = { new: "text-new", modified: "text-mod", removed: "text-err" } as const
