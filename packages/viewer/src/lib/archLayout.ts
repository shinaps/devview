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

const hit = (a: Rect, b: Rect, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m
const segRects = (pts: Pt[]): Rect[] => pts.slice(1).map((b, i) => ({ x: Math.min(pts[i].x, b.x), y: Math.min(pts[i].y, b.y), w: Math.abs(b.x - pts[i].x), h: Math.abs(b.y - pts[i].y) }))

/**
 * 背の高いラベル(2行以上: 手順の説明など)に自分以外の線が接する・くぐるとき、ラベルを横か自分の線に沿って少しずらし、線の当たらない所へ動かす。
 * 背の高い箱は線の束の間に置かれやすく、隣の線が箱の縁をなぞると、どの線の説明か読み違えるため。
 * 動かした先でも自分の線は箱を通る(線とラベルの対応を保つ)。部品・見出し・ゾーンの縁・ほかのラベルにも重ならない所だけにする。動かせなければそのまま
 */
export function nudgeLabels(boxes: (Rect | undefined)[], paths: Pt[][], obstacles: Rect[], tall: number): void {
  const segsOf = paths.map(segRects)
  const touched = (b: Rect, i: number) => segsOf.some((ss, j) => j !== i && ss.some((s) => hit(s, b, 1.5)))
  boxes.forEach((b, i) => {
    if (!b || b.h <= tall || !touched(b, i)) return
    const own = segsOf[i] ?? []
    const others = boxes.filter((o, j): o is Rect => !!o && j !== i)
    const ok = (c: Rect) => own.some((s) => hit(s, c)) && !touched(c, i) && !obstacles.some((o) => hit(o, c, 4)) && !others.some((o) => hit(o, c, 4))
    // 近い所から試す(元の位置から大きく離れると、線の束のどこの説明か追いにくい)
    const steps = [...Array(Math.ceil(b.w / 8))].map((_, k) => (k + 1) * 8)
    for (const d of steps)
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
        const c = { ...b, x: b.x + dx, y: b.y + dy }
        if (!ok(c)) continue
        boxes[i] = c
        return
      }
  })
}
