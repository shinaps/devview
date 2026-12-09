/**
 * 構成図の配置の後始末。ELK の配置の後に、ELK に任せなかった線を引く。
 */
import { routeWires, type Pt, type Rect, type Wire } from "./wire"

/** 層の計算の決め方(layering.ts)。back は逆向きに数える線、side は層の計算に渡さない線(spec.connections の番号) */
export type Plan = { back: Set<number>; side: Set<number> }

/**
 * 層の計算に渡さなかった線(side)を、部品を避けて直交の線で引き、paths に入れる。部品の左右の辺の真ん中どうしを結ぶ。
 * 道を探す範囲は両端の部品の周りに限る(図の外を大回りする線にしない)
 */
export function routeSide(conns: { from: string; to: string }[], side: Set<number>, boxById: Map<string, Rect>, paths: Pt[][], area: Rect) {
  if (!side.size) return
  const ids = [...boxById.keys()]
  const rects = ids.map((id) => boxById.get(id)!)
  const wires: Wire[] = []
  for (const i of side) {
    const a = ids.indexOf(conns[i].from)
    const b = ids.indexOf(conns[i].to)
    if (a < 0 || b < 0) continue
    wires.push({ id: String(i), group: String(i), from: { rect: a, y: rects[a].y + rects[a].h / 2 }, to: { rect: b, y: rects[b].y + rects[b].h / 2 } })
  }
  const out = routeWires(rects, wires, area, { stub: 16, detour: 48 })
  for (const [id, pts] of out) paths[Number(id)] = pts
}

/**
 * ゾーンの枠線(上下左右の辺)を、線のラベルの置き場所の障害物にする細い矩形。
 * ラベルが枠線をまたぐと、破線の枠がラベルの文字を横切って読みにくく、どちらのゾーンの線かも分かりにくくなるため
 */
export function zoneEdges(zones: Rect[]): Rect[] {
  return zones.flatMap((z) => [
    { x: z.x, y: z.y, w: z.w, h: 1 },
    { x: z.x, y: z.y + z.h - 1, w: z.w, h: 1 },
    { x: z.x, y: z.y, w: 1, h: z.h },
    { x: z.x + z.w - 1, y: z.y, w: 1, h: z.h },
  ])
}

/**
 * 1段に1つずつ縦に積む配置で、同じゾーンの中の部品を順につなぐ見えない線(層の計算にだけ使い、描かない)。
 * ゾーンの中の部品どうしに線がない(外の部品とだけつながる)と、段の数の上限を1にしても ELK は同じ段に横に並べ、
 * 列の幅をはみ出すため。groups はゾーンごとの部品(書いた順)、edges は層の計算に渡す線(向きは渡す向き)。
 * 既にある線と輪にならない組だけつなぐ(輪になると ELK が本物の線の向きを逆にする)
 */
export function chainEdges(groups: string[][], edges: [string, string][]): [string, string][] {
  const out = new Map<string, string[]>()
  const add = (a: string, b: string) => out.set(a, [...(out.get(a) ?? []), b])
  for (const [a, b] of edges) add(a, b)
  const reaches = (from: string, to: string) => {
    const seen = new Set([from])
    for (const stack = [from]; stack.length; )
      for (const n of out.get(stack.pop()!) ?? []) {
        if (n === to) return true
        if (seen.has(n)) continue
        seen.add(n)
        stack.push(n)
      }
    return false
  }
  const chain: [string, string][] = []
  for (const g of groups)
    for (let i = 1; i < g.length; i++) {
      const [a, b] = [g[i - 1], g[i]]
      if (reaches(b, a) || reaches(a, b)) continue
      add(a, b)
      chain.push([a, b])
    }
  return chain
}
