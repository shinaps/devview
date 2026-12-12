/**
 * 構成図の配置の後始末。ELK の配置の後に、ELK に任せなかった線を引く。
 */
import { overlap, segRects, type Pt, type Rect } from "./geom"
import { routeWires, type Wire } from "./wire"

/** 平行に走る線どうしの最小の間隔。これより近いと、目でたどるときに隣の線へ移ってしまう */
export const PARALLEL_GAP = 24

/** 層の計算の決め方(layering.ts)。back は逆向きに数える線、side は層の計算に渡さない線(spec.connections の番号) */
/** 続きの手順図では、流れ全体で決めた段と並びにも従わせる: layers は段ごとのコンポーネント(段の中の並びの順)、pos は段の中の並び(layering.ts の flowOrder) */
export type Plan = { back: Set<number>; side: Set<number>; layers?: string[][]; pos?: Map<string, number> }

/** 2つの箱の低いほうの高さの3分の1(ずらす線の間を空けられる帯の上限) */
const r0 = (a: Rect, b: Rect) => Math.min(a.h, b.h) / 3
/**
 * 層の計算に渡さなかった線(side)を、コンポーネントを避けて直交の線で引き、paths に入れる。コンポーネントの左右の辺の真ん中どうしを結ぶ。
 * 道を探す範囲は両端のコンポーネントの周りに限る(図の外を大回りする線にしない)。
 * opts.obstacles は線が通らない所(ゾーンの見出しの帯など。コンポーネントの箱のほか)。opts.inset は、同じ2つのコンポーネントの間の線をずらすときに
 * 箱の上下に空けておく帯(角の札に線の端が刺さらないように)。opts.clear は箱の周りの線を通さない幅
 */
export function routeSide(
  conns: { from: string; to: string }[],
  side: Set<number>,
  boxById: Map<string, Rect>,
  paths: Pt[][],
  area: Rect,
  opts: { obstacles?: Rect[]; inset?: number; clear?: number } = {},
) {
  if (!side.size) return
  const ids = [...boxById.keys()]
  const rects = [...ids.map((id) => boxById.get(id)!), ...(opts.obstacles ?? [])]
  const wires: Wire[] = []
  // 同じ2つのコンポーネントの間の線(行きと戻りなど)は、辺の上の高さをずらして別々に引く(同じ高さから出すと1本に重なり、片方のラベルの置き場がなくなる)
  const pair = (i: number) => [conns[i].from, conns[i].to].sort().join("\n")
  const same = new Map<string, number[]>()
  for (const i of side) same.set(pair(i), [...(same.get(pair(i)) ?? []), i])
  for (const i of side) {
    const a = ids.indexOf(conns[i].from)
    const b = ids.indexOf(conns[i].to)
    if (a < 0 || b < 0) continue
    const group = same.get(pair(i))!
    // ずらすのは inset を渡したとき(塊を並べた配置)だけ。ほかの配置の後から引く線は、これまでどおり辺の真ん中から出す
    const inset = opts.inset === undefined ? undefined : Math.min(opts.inset, r0(rects[a], rects[b]))
    const at = (r: Rect) =>
      r.y + r.h / 2 + (inset === undefined ? 0 : (group.indexOf(i) - (group.length - 1) / 2) * Math.min(PARALLEL_GAP, (r.h - 2 * inset) / Math.max(1, group.length - 1)))
    wires.push({ id: String(i), group: String(i), from: { rect: a, y: at(rects[a]) }, to: { rect: b, y: at(rects[b]) } })
  }
  const out = routeWires(rects, wires, area, { stub: 16, detour: 48, gap: PARALLEL_GAP, lines: paths.filter((p, i) => !side.has(i) && p.length > 1), clear: opts.clear })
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
 * 1段に1つずつ縦に積む配置で、同じゾーンの中のコンポーネントを順につなぐ見えない線(層の計算にだけ使い、描かない)。
 * ゾーンの中のコンポーネントどうしに線がない(外のコンポーネントとだけつながる)と、段の数の上限を1にしても ELK は同じ段に横に並べ、
 * 列の幅をはみ出すため。groups はゾーンごとのコンポーネント(書いた順)、edges は層の計算に渡す線(向きは渡す向き)。
 * 既にある線と輪にならない組だけつなぐ(輪になると ELK が本物の線の向きを逆にする)
 */
export function chainEdges(groups: string[][], edges: [string, string][]): [string, string][] {
  const out = new Map<string, string[]>()
  const add = (a: string, b: string) => out.set(a, [...(out.get(a) ?? []), b])
  for (const [a, b] of edges) add(a, b)
  const reaches = (from: string, to: string) => {
    const seen = new Set([from])
    for (const stack = [from]; stack.length;)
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

/**
 * 出発点の近くにもラベルを置く線の長さ。ラベルは行き先の手前に置くので、これより長い線は出発点からラベルまでが1画面ほど離れ、
 * 出発点の側でどの線か分からなくなる
 */
const LONG_WIRE = 900
/** 出発点の近くのラベルを置く範囲(線の始まりからの長さ) */
const HEAD = 320

const length = (pts: Pt[]) => pts.slice(1).reduce((n, b, i) => n + Math.abs(b.x - pts[i].x) + Math.abs(b.y - pts[i].y), 0)

/** 線の始まりから len までの部分 */
function headOf(pts: Pt[], len: number): Pt[] {
  const out = [pts[0]]
  let left = len
  for (let i = 1; i < pts.length && left > 0; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const d = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const t = Math.min(1, left / Math.max(1, d))
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    left -= d
  }
  return out
}

/** 線の始まりから、ラベル(box)にいちばん近い所までの長さ */
function along(pts: Pt[], box: Rect): number {
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  let best = { d: Infinity, at: 0 }
  let run = 0
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const seg = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const t = seg ? Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (seg * seg))) : 0
    const d = Math.hypot(a.x + (b.x - a.x) * t - c.x, a.y + (b.y - a.y) * t - c.y)
    if (d < best.d) best = { d, at: run + seg * t }
    run += seg
  }
  return best.at
}

/**
 * 出発点の近くにもラベルを置く線の、ラベルを置く部分(出発点の側の HEAD だけ。逆向きにして、ラベルの置き方が出発点に近い所から試すようにする)。
 * LONG_WIRE より長く、置いたラベルが出発点から LONG_WIRE / 2 より離れている線だけ。ほかは undefined
 */
export function headParts(paths: Pt[][], boxes: (Rect | undefined)[]): (Pt[] | undefined)[] {
  return paths.map((p, i) => {
    const b = boxes[i]
    if (!b || p.length < 2 || length(p) < LONG_WIRE || along(p, b) < LONG_WIRE / 2) return undefined
    return headOf(p, HEAD).reverse()
  })
}

/** 直交の線の区間 k(pts[k] → pts[k+1])が縦か。横なら false */
const vertical = (pts: Pt[], k: number) => Math.abs(pts[k].x - pts[k + 1].x) < 0.5
/** 区間の、走る向きの範囲と、それに直交する位置 */
const span = (pts: Pt[], k: number) => {
  const v = vertical(pts, k)
  const [a, b] = [pts[k], pts[k + 1]]
  return { v, at: v ? a.x : a.y, lo: v ? Math.min(a.y, b.y) : Math.min(a.x, b.x), hi: v ? Math.max(a.y, b.y) : Math.max(a.x, b.x) }
}
/** 平行に並ぶとみなす重なりの長さ。これより短く並ぶ所(曲がり角の近くなど)は、隣の線と取り違えない */
const RUN = 30
/** PARALLEL_GAP まで空けられない所で、最低限空ける間隔 */
const MIN_GAP = 20

/**
 * 別々の線の平行な区間(と、線の端でないコンポーネントの辺)が PARALLEL_GAP より近く並ぶとき、片方の区間を相手から離れる向きに PARALLEL_GAP の位置までずらす。
 * ELK は線の間を空けて引くが、階層の境目の段差を消す処理(straighten)が区間を最大 10px 寄せるため、14px ほどで並ぶ線が残る。
 * 線の端の区間は、端の点がコンポーネントの同じ辺の上に残る範囲でだけずらす。どこにも PARALLEL_GAP 空けられない線の束の中では、MIN_GAP か両隣の真ん中まで空ける。
 * ずらした区間と前後の区間が、コンポーネント・ゾーンの枠に触れる・ほかの線と交わる数が増える・コンポーネントとゾーンの範囲の外へ出るならずらさない(曲がりの数は変えない)
 */
export function spreadParallel(paths: Pt[][], boxes: Rect[], zones: Rect[]): void {
  const walls = zoneEdges(zones)
  const on = (p: Pt, b: Rect) => p.x >= b.x - 1 && p.x <= b.x + b.w + 1 && p.y >= b.y - 1 && p.y <= b.y + b.h + 1
  // コンポーネントの辺。線の端でないコンポーネントの脇を沿って走る線も、コンポーネントの枠の一部に見えてどこへ行く線か追えないので、ほかの線と同じだけ離す
  const sides = boxes.map((b) => [
    { v: true, at: b.x, lo: b.y, hi: b.y + b.h },
    { v: true, at: b.x + b.w, lo: b.y, hi: b.y + b.h },
    { v: false, at: b.y, lo: b.x, hi: b.x + b.w },
    { v: false, at: b.y + b.h, lo: b.x, hi: b.x + b.w },
  ])
  // 区間 (i, k) の近くに並ぶ、ほかの線の平行な区間と、線の端でないコンポーネントの辺
  const crowd = (i: number, k: number, pts: Pt[], gap = PARALLEL_GAP) => {
    const s = span(pts, k)
    const out: { at: number }[] = []
    const near = (t: { v: boolean; at: number; lo: number; hi: number }) => t.v === s.v && Math.abs(t.at - s.at) < gap - 0.5 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > RUN
    // 同じコンポーネントから出る線にぴったり重なる区間は、1本の幹にまとめた線(rerouteRim)なので離さない
    const from = boxes.find((b) => on(pts[0], b))
    paths.forEach((q, j) => {
      if (j === i) return
      const trunk = !!from && q.length > 0 && on(q[0], from)
      for (let m = 0; m + 1 < q.length; m++) if (near(span(q, m)) && !(trunk && Math.abs(span(q, m).at - s.at) < 0.5)) out.push(span(q, m))
    })
    boxes.forEach((b, n) => {
      if (on(pts[0], b) || on(pts[pts.length - 1], b)) return
      for (const t of sides[n]) if (near(t)) out.push(t)
    })
    return out
  }
  const moveTo = (pts: Pt[], k: number, at: number): Pt[] => {
    const next = pts.map((p) => ({ ...p }))
    const key = vertical(pts, k) ? "x" : "y"
    next[k][key] = next[k + 1][key] = at
    return next
  }
  // ずらした線の、変わった3区間(前・自分・後)がコンポーネント・ゾーンの枠に触れず、近くに並ぶ線も増えない。
  // 前後の区間が線の端なら、端のコンポーネントには接してよい(コンポーネントの辺から出入りする所)
  // 線 i がほかの線と交わる数(交わりを増やしてまで離すと、かえって追いにくい)
  const crossings = (i: number, pts: Pt[]) => {
    let n = 0
    for (let k = 0; k + 1 < pts.length; k++) {
      const s = span(pts, k)
      paths.forEach((q, j) => {
        if (j === i) return
        for (let m = 0; m + 1 < q.length; m++) {
          const t = span(q, m)
          if (t.v !== s.v && t.at > s.lo + 0.5 && t.at < s.hi - 0.5 && s.at > t.lo + 0.5 && s.at < t.hi - 0.5) n++
        }
      })
    }
    return n
  }
  // コンポーネントとゾーンの範囲。ずらした区間はこの外へ出さない(図の範囲が片側へ広がると、コンポーネントが枠の真ん中からずれ、図の外を回る線にもなる)
  const all = [...boxes, ...zones]
  const x0 = Math.min(...all.map((r) => r.x)),
    x1 = Math.max(...all.map((r) => r.x + r.w))
  const y0 = Math.min(...all.map((r) => r.y)),
    y1 = Math.max(...all.map((r) => r.y + r.h))
  const inArea = (p: Pt) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1
  const fits = (i: number, k: number, prev: Pt[], next: Pt[], gap = PARALLEL_GAP) => {
    if (!inArea(next[k]) || !inArea(next[k + 1])) return false
    if (crossings(i, next) > crossings(i, prev)) return false
    const last = next.length - 1
    const ends = boxes.filter((b) => on(prev[0], b) || on(prev[last], b))
    // 線の端の区間をずらすときは、端の点がコンポーネントの同じ辺の上に、角の丸みと矢じりにかからない所(角から 12px)で残る
    for (const e of [k === 0 ? 0 : -1, k + 1 === last ? last : -1].filter((x) => x >= 0)) {
      const b = ends.find((r) => on(prev[e], r))
      const p = next[e]
      if (!b || !(vertical(next, k) ? p.x >= b.x + 12 && p.x <= b.x + b.w - 12 : p.y >= b.y + 12 && p.y <= b.y + b.h - 12)) return false
    }
    return [k - 1, k, k + 1]
      .filter((m) => m >= 0 && m < last)
      .every((m) => {
        const r = segRects(next.slice(m, m + 2))[0]
        const own = m === 0 || m + 1 === last
        // ゾーンの枠は、ずらした区間が枠に沿って走らないかだけ見る(前後の区間は枠を横切ってよい)
        return (
          !boxes.some((b) => !(own && ends.includes(b)) && overlap(r, b, 6)) &&
          !(m === k && walls.some((w) => (vertical(next, k) ? w.w : w.h) <= 1 && overlap(r, w, 4))) &&
          crowd(i, m, next, m === k ? gap : PARALLEL_GAP).length <= (m === k ? 0 : crowd(i, m, prev).length)
        )
      })
  }
  for (let pass = 0; pass < 3; pass++) {
    let moved = false
    paths.forEach((_, i) => {
      for (let k = 0; k + 1 < paths[i].length; k++) {
        const pts = paths[i]
        const near = crowd(i, k, pts)
        if (!near.length) continue
        const s = span(pts, k)
        // 近い区間すべてから PARALLEL_GAP 離れる位置。片側にしか相手がいなければ、その反対へ
        const up = Math.max(...near.map((t) => t.at)) + PARALLEL_GAP
        const down = Math.min(...near.map((t) => t.at)) - PARALLEL_GAP
        // ちょうど離した所がコンポーネントなどで塞がっていれば、さらに半分・1つ分離した所も試す(近い所から)
        const tries = [0, 0.5, 1].flatMap((f) => [up + f * PARALLEL_GAP, down - f * PARALLEL_GAP]).sort((a, b) => Math.abs(a - s.at) - Math.abs(b - s.at))
        // どこにも PARALLEL_GAP 空けられないとき、いまより広い MIN_GAP までは空ける(線の束の中で、両隣とも近い所)
        const gap = Math.min(...near.map((t) => Math.abs(t.at - s.at)))
        const partial =
          gap < MIN_GAP - 0.5
            ? [Math.max(...near.map((t) => t.at)) + MIN_GAP, Math.min(...near.map((t) => t.at)) - MIN_GAP].sort((a, b) => Math.abs(a - s.at) - Math.abs(b - s.at))
            : []
        // 両隣に近い線があり、その外へも出せないときは、両隣の真ん中に置く(片側だけ近いより読みやすい)
        const lo = Math.max(...near.filter((t) => t.at < s.at).map((t) => t.at)),
          hi = Math.min(...near.filter((t) => t.at > s.at).map((t) => t.at))
        const middle = Number.isFinite(lo) && Number.isFinite(hi) && (hi - lo) / 2 > gap + 1 ? [[(lo + hi) / 2, (hi - lo) / 2]] : []
        for (const [at, g] of [...tries.map((t) => [t, PARALLEL_GAP]), ...partial.map((t) => [t, MIN_GAP]), ...middle]) {
          const next = moveTo(pts, k, at)
          if (!fits(i, k, pts, next, g)) continue
          paths[i] = next
          moved = true
          break
        }
      }
    })
    if (!moved) break
  }
}

/** 線の折れの数(向きの変わる点の数) */
export const bendCount = (pts: Pt[]) => {
  let n = 0
  for (let k = 1; k + 1 < pts.length; k++) {
    const [a, b, c] = [pts[k - 1], pts[k], pts[k + 1]]
    if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1) n++
  }
  return n
}
/** 線の端を箱の角から離す幅(角の丸みと矢じりにかからない所。spreadParallel と同じ) */
const CORNER = 12
/** 線の端の、箱の辺から真っすぐ出る・入る部分の長さの下限(矢じりの分) */
const STUB = 16
/** 線の端でない箱から、線を離す幅。これより近く通ると箱の枠に沿う線に見える(ArchCanvas の hugs の HUG_GAP と同じ) */
const BOX_CLEAR = 16
/** 試す位置の刻み(8px) */
const STEP = 8
/** 直線を隣の平行な線から離したい間(1行のラベルの高さと、ラベルと線の間) */
const ROOM = 2 * PARALLEL_GAP

/**
 * 無駄に折れ曲がった線を、折れの少ない線に引き直す。ELK は箱の辺の上に線の端を散らして置き、箱どうしの高さ(縦に流す図では横の位置)が
 * 重なって真っすぐ引ける所でも、段の間で1度横へずれる線(折れ2つ)にすることが多い。辺の真ん中から真ん中へ線を引くので、背の違う箱の間でも同じ。
 * 折れの少ない形から試す: 向かい合う辺の重なる範囲を通る1本の直線(折れ0)。折れが3つ以上なら、続けて1回だけ曲がる線(折れ1) → 間で1度ずれる線(折れ2)。
 * 次のどれかに当たる形は使わない(元の線のまま): 端でない箱に BOX_CLEAR より近づく・端の箱の中を通る・ゾーンの枠に沿う・
 * ほかの線との交わりが増える・ほかの線と平行に PARALLEL_GAP より近く並ぶ所が増える・線の端がほかの線の端に PARALLEL_GAP より近い。
 * skip は引き直さない線(引き直すとほかの線のラベルの下をくぐったか、ELK が場所を取ったラベルを置き直せなかった線)。戻り値は引き直した線
 */
export function fewerBends(paths: Pt[][], boxes: Rect[], zones: Rect[], skip: (i: number) => boolean = () => false): number[] {
  const changed = new Set<number>()
  const walls = zoneEdges(zones)
  const on = (p: Pt, b: Rect) => p.x >= b.x - 1 && p.x <= b.x + b.w + 1 && p.y >= b.y - 1 && p.y <= b.y + b.h + 1
  const inner = (b: Rect): Rect => ({ x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 })
  const crossOf = (i: number, pts: Pt[]) => {
    let n = 0
    for (let k = 0; k + 1 < pts.length; k++) {
      const s = span(pts, k)
      paths.forEach((q, j) => {
        if (j === i) return
        for (let m = 0; m + 1 < q.length; m++) {
          const t = span(q, m)
          if (t.v !== s.v && t.at > s.lo + 0.5 && t.at < s.hi - 0.5 && s.at > t.lo + 0.5 && s.at < t.hi - 0.5) n++
        }
      })
    }
    return n
  }
  // 折れを3つ以上重ねた線どうしは、並んで回り込んでいるので片方だけでは引き直せない(引き直した線が、もう片方の回り込む区間に近く並ぶ)。
  // まだ引き直していない、折れ3つ以上の線とは近く並んでもよいことにし、そちらも引き直す(引き直せず残った所は、後の spreadParallel が離す)
  const crowdOf = (i: number, pts: Pt[]) => {
    let n = 0
    for (let k = 0; k + 1 < pts.length; k++) {
      const s = span(pts, k)
      paths.forEach((q, j) => {
        if (j === i || (bendCount(q) >= 3 && bendCount(paths[i]) >= 3)) return
        for (let m = 0; m + 1 < q.length; m++) {
          const t = span(q, m)
          if (t.v === s.v && Math.abs(t.at - s.at) < PARALLEL_GAP - 0.5 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > RUN) n++
        }
      })
    }
    return n
  }
  const all = [...boxes, ...zones]
  const x0 = Math.min(...all.map((r) => r.x)),
    x1 = Math.max(...all.map((r) => r.x + r.w))
  const y0 = Math.min(...all.map((r) => r.y)),
    y1 = Math.max(...all.map((r) => r.y + r.h))
  const ok = (i: number, a: Rect, b: Rect, prev: Pt[], next: Pt[]) => {
    const last = next.length - 1
    if (next.some((p) => p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1)) return false
    // 端の区間は矢じりの分だけ真っすぐ
    const len = (k: number) => Math.abs(next[k + 1].x - next[k].x) + Math.abs(next[k + 1].y - next[k].y)
    if (len(0) < STUB || len(last - 1) < STUB) return false
    const segs = segRects(next)
    for (const [k, r] of segs.entries()) {
      if (boxes.some((x) => x !== a && x !== b && overlap(r, x, BOX_CLEAR))) return false
      if (overlap(r, inner(a)) || overlap(r, inner(b))) return false
      if (walls.some((w) => (vertical(next, k) ? w.w : w.h) <= 1 && overlap(r, w, 4))) return false
    }
    // 線の端は、ほかの線の端に近づけない(同じ辺に矢じりが2つ並んで、どちらの線の端か分からなくなる)
    const same = (p: Pt, q: Pt) => Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5
    for (const [e, was, start] of [
      [next[0], prev[0], true],
      [next[last], prev[prev.length - 1], false],
    ] as const) {
      if (same(e, was)) continue
      // 同じ点から出る線どうし(1本の幹にまとめた線)は重なってよい
      const near = (p: Pt, other: boolean) => !(start && other && same(p, e)) && Math.hypot(p.x - e.x, p.y - e.y) < PARALLEL_GAP - 0.5
      if (paths.some((q, j) => j !== i && q.length > 1 && (near(q[0], true) || near(q[q.length - 1], false)))) return false
    }
    return crossOf(i, next) <= crossOf(i, prev) && crowdOf(i, next) <= crowdOf(i, prev)
  }
  // 直線 pts と、ほかの線の平行に並ぶ区間との間(ROOM まで)
  const roomOf = (i: number, pts: Pt[]) => {
    const s = span(pts, 0)
    let room = ROOM
    paths.forEach((q, j) => {
      if (j === i) return
      for (let m = 0; m + 1 < q.length; m++) {
        const t = span(q, m)
        if (t.v === s.v && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > RUN) room = Math.min(room, Math.abs(t.at - s.at))
      }
    })
    return room
  }
  // lo..hi の範囲で試す位置。先に want(元の線の端の位置など)、次に真ん中、そのあと真ん中から近い順に STEP ずつ
  const tries = (lo: number, hi: number, want: number[]) => {
    if (lo > hi) return []
    const mid = (lo + hi) / 2
    // 元の線の端の位置は、ELK が角の近くに置いていても(角から 8px まで)そのまま使える
    const out = [...want.filter((v) => v >= lo - CORNER / 3 && v <= hi + CORNER / 3), mid]
    for (let d = STEP; d <= (hi - lo) / 2; d += STEP) out.push(mid - d, mid + d)
    return out
  }
  // 箱 r の、軸 v(true: 縦の位置 y)の範囲のうち、線の端を置ける所
  const range = (r: Rect, y: boolean): [number, number] => (y ? [r.y + CORNER, r.y + r.h - CORNER] : [r.x + CORNER, r.x + r.w - CORNER])
  const candidates = function* (a: Rect, b: Rect, s: Pt, e: Pt, bends: number): Generator<Pt[]> {
    // 折れ0: 向かい合う辺の重なる範囲を通る直線。横に並ぶ箱(左右の辺)と縦に並ぶ箱(上下の辺)
    for (const y of [true, false]) {
      const [ax, aw, bx, bw] = y ? [a.x, a.w, b.x, b.w] : [a.y, a.h, b.y, b.h]
      const right = ax + aw + STUB <= bx,
        left = bx + bw + STUB <= ax
      if (!right && !left) continue
      const [alo, ahi] = range(a, y),
        [blo, bhi] = range(b, y)
      const from = right ? ax + aw : ax,
        to = right ? bx : bx + bw
      for (const v of tries(Math.max(alo, blo), Math.min(ahi, bhi), y ? [s.y, e.y] : [s.x, e.x]))
        yield y
          ? [
              { x: from, y: v },
              { x: to, y: v },
            ]
          : [
              { x: v, y: from },
              { x: v, y: to },
            ]
    }
    // 間で1度ずれる線(折れ2)は、直線にできなければそのまま。流れの向き(縦に流す図なら下の辺から出て上の辺へ入る)を保っていて、
    // 1回だけ曲がる線に替えると、行き先の箱の横の辺へ入る線になり、流れの向きが読みにくくなる。空いていた角を線が取り、再生の吹き出しの置き場もなくなる
    if (bends <= 2) return
    // 折れ1: 箱 a の辺から出て、箱 b の、向きの変わった辺へ入る線
    for (const y of [true, false]) {
      // y: a の左右の辺から横に出て、b の上下の辺へ縦に入る
      const [alo, ahi] = range(a, y),
        [blo, bhi] = range(b, !y)
      const along = (p: Pt) => (y ? p.y : p.x),
        across = (p: Pt) => (y ? p.x : p.y)
      const ac = y ? a.y + a.h / 2 : a.x + a.w / 2,
        bc = y ? b.x + b.w / 2 : b.y + b.h / 2
      for (const u of tries(alo, ahi, [along(s), ac]).slice(0, 4))
        for (const w of tries(blo, bhi, [across(e), bc]).slice(0, 4)) {
          // 曲がる所 (w, u)(y のとき)。a の辺の外、b の辺の外にあること
          const [aLo, aHi] = y ? [a.x, a.x + a.w] : [a.y, a.y + a.h]
          const [bLo, bHi] = y ? [b.y, b.y + b.h] : [b.x, b.x + b.w]
          const fromSide = w >= aHi + STUB ? aHi : w <= aLo - STUB ? aLo : undefined
          const toSide = u <= bLo - STUB ? bLo : u >= bHi + STUB ? bHi : undefined
          if (fromSide === undefined || toSide === undefined) continue
          yield y
            ? [
                { x: fromSide, y: u },
                { x: w, y: u },
                { x: w, y: toSide },
              ]
            : [
                { x: u, y: fromSide },
                { x: u, y: w },
                { x: toSide, y: w },
              ]
        }
    }
    // 折れ2: 向かい合う辺の間で1度ずれる線。端の位置は元の線の端(向かい合う辺にあれば)か辺の真ん中
    for (const y of [true, false]) {
      const [ax, aw, bx, bw] = y ? [a.x, a.w, b.x, b.w] : [a.y, a.h, b.y, b.h]
      const right = ax + aw + 2 * STUB <= bx,
        left = bx + bw + 2 * STUB <= ax
      if (!right && !left) continue
      const from = right ? ax + aw : ax,
        to = right ? bx : bx + bw
      const [alo, ahi] = range(a, y),
        [blo, bhi] = range(b, y)
      const along = (p: Pt) => (y ? p.y : p.x)
      const u = tries(alo, ahi, [along(s)])[0],
        w = tries(blo, bhi, [along(e)])[0]
      for (const m of tries(Math.min(from, to) + STUB, Math.max(from, to) - STUB, []))
        yield y
          ? [
              { x: from, y: u },
              { x: m, y: u },
              { x: m, y: w },
              { x: to, y: w },
            ]
          : [
              { x: u, y: from },
              { x: u, y: m },
              { x: w, y: m },
              { x: w, y: to },
            ]
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    let moved = false
    const order = paths
      .map((p, i) => ({ i, n: p.length > 1 ? bendCount(p) : 0 }))
      .filter((x) => x.n > 0 && !skip(x.i))
      .sort((p, q) => q.n - p.n)
    for (const { i, n } of order) {
      const p = paths[i]
      const a = boxes.find((r) => on(p[0], r)),
        b = boxes.find((r) => on(p[p.length - 1], r))
      if (!a || !b || a === b) continue
      // 直線は、引ける位置のうち隣に平行に並ぶ線からいちばん離れた所にする(ROOM まで)。線のラベルは線をまたいで置くので、
      // 隣の線にぴったり PARALLEL_GAP で並べると、隣の線のラベルと場所を取り合って置けなくなる
      let best: { pts: Pt[]; room: number } | undefined
      for (const next of candidates(a, b, p[0], p[p.length - 1], n)) {
        const bends = bendCount(next)
        if (bends >= n || (best && bends > 0)) break
        if (!ok(i, a, b, p, next)) continue
        const room = bends ? 0 : roomOf(i, next)
        if (!best || room > best.room) best = { pts: next, room }
        if (bends || room >= ROOM) break
      }
      if (best) {
        paths[i] = best.pts
        changed.add(i)
        moved = true
      }
    }
    if (!moved) break
  }
  return [...changed]
}

/** 背の高いラベルの縁から、自分の線が通っても縁に沿うとみなす幅(nudgeLabels) */
const PIERCE_IN = 8
/** 背の高いラベルの箱 b に、i 番目の線より外の線が接する・くぐるか(segsOf は線ごとの区間の矩形) */
const touchedByOthers = (b: Rect, i: number, segsOf: Rect[][]) => segsOf.some((ss, j) => j !== i && ss.some((s) => overlap(s, b, 1.5)))

/**
 * 背の高いラベル(2行以上: 手順の説明など)に自分以外の線が接する・くぐるとき、ラベルを横か自分の線に沿って少しずらし、線の当たらない所へ動かす。
 * 背の高い箱は線の束の間に置かれやすく、隣の線が箱の縁をなぞると、どの線の説明か読み違えるため。
 * 動かした先でも自分の線は箱を通る(線とラベルの対応を保つ)。コンポーネント・見出し・ゾーンの縁・ほかのラベルにも重ならない所だけにする。動かせなければそのまま。
 * always は、1行でも動かすラベル(手順図の手順のラベル)。番号つきの1行のラベルが平行な線の束にまたがると、どの線の手順か読み違えるため
 */
export function nudgeLabels(boxes: (Rect | undefined)[], paths: Pt[][], obstacles: Rect[], tall: number, always: (i: number) => boolean = () => false): void {
  const segsOf = paths.map(segRects)
  const touched = (b: Rect, i: number) => touchedByOthers(b, i, segsOf)
  // 背の高いラベルは、自分の線にも中を貫かせない(線は箱の縁に沿わせる)。箱の中ほどを線が縦に貫くと、注記の囲みを線が突き抜けて見え、
  // 線とその説明の箱の境目が読めない。縁から PIERCE_IN の内側までは縁に沿うとみなす(ほかの線を避けて 8px おきに試す位置でも、縁に沿う位置を飛ばさない幅)
  const pierced = (b: Rect, i: number) =>
    b.h > tall && (segsOf[i] ?? []).some((s) => overlap(s, { x: b.x + PIERCE_IN, y: b.y + PIERCE_IN, w: b.w - 2 * PIERCE_IN, h: b.h - 2 * PIERCE_IN }))
  boxes.forEach((b, i) => {
    if (!b || (b.h <= tall && !always(i)) || !(touched(b, i) || pierced(b, i))) return
    const own = segsOf[i] ?? []
    const others = boxes.filter((o, j): o is Rect => !!o && j !== i)
    const ok = (c: Rect) => own.some((s) => overlap(s, c)) && !touched(c, i) && !pierced(c, i) && !obstacles.some((o) => overlap(o, c, 4)) && !others.some((o) => overlap(o, c, 4))
    // 自分の線に貫かれているだけなら、まず線が縁に沿う所までだけずらす(縁の内側 PIERCE_IN へ。数 px で済み、場所がほとんど変わらないので、
    // 再生の吹き出しなど、ラベルの場所から決めるものの置き場所も変わらない)
    const exact = touched(b, i)
      ? []
      : own.flatMap((s) =>
          s.w < 1
            ? [s.x - (b.x + b.w - PIERCE_IN) - 0.5, s.x - (b.x + PIERCE_IN) + 0.5].map((dx) => [dx, 0])
            : s.h < 1
              ? [s.y - (b.y + b.h - PIERCE_IN) - 0.5, s.y - (b.y + PIERCE_IN) + 0.5].map((dy) => [0, dy])
              : [],
        )
    exact.sort((p, q) => Math.abs(p[0] + p[1]) - Math.abs(q[0] + q[1]))
    // 近い所から試す(元の位置から大きく離れると、線の束のどこの説明か追いにくい)
    const steps = [...Array(Math.ceil(b.w / 8))].map((_, k) => (k + 1) * 8)
    for (const [dx, dy] of exact) {
      const c = { ...b, x: b.x + dx, y: b.y + dy }
      if (!ok(c)) continue
      boxes[i] = c
      return
    }
    for (const d of steps)
      for (const [dx, dy] of [
        [d, 0],
        [-d, 0],
        [0, d],
        [0, -d],
      ]) {
        const c = { ...b, x: b.x + dx, y: b.y + dy }
        if (!ok(c)) continue
        boxes[i] = c
        return
      }
  })
}

/**
 * 縦に流す配置で、何も置かれていない横の帯を keep の高さまで詰める y の写し方。詰める所がなければ undefined。
 * ELK は兄弟のゾーンの間の段に、ゾーンをまたぐ線の曲がる所の分の通り道を取り、ゾーンを詰めた(tighten)後にはその帯が 300px ほど空いたまま残る。
 * blocks は詰めてはいけない縦の範囲(コンポーネント・ゾーンの上下の枠・横の線の区間・ELK が置いたラベル)。帯を通るのは縦の線だけなので、縦の線は縮むだけで形は変わらない。
 * 帯の真ん中を削り、上下の物から keep / 2 ずつは空けたままにする。pad のある物(横の線の区間)は、その物の側だけ pad を空ける:
 * 線の曲がる所は、続きの手順図などで線ごとに段をずらして何本も並び、間が keep に届かないまま Web と API の間に 300px ほど並んでいた
 * (部品カタログの F-9)。線どうしの間はラベル1つを縦の線に置ける高さだけ残せばよい
 */
export function closeGaps(blocks: { lo: number; hi: number; pad?: number }[], keep: number): ((y: number) => number) | undefined {
  const sorted = [...blocks].sort((a, b) => a.lo - b.lo)
  const cuts: { at: number; d: number }[] = []
  let end = -Infinity
  let endPad = keep / 2
  for (const b of sorted) {
    const room = endPad + (b.pad ?? keep / 2)
    if (Number.isFinite(end) && b.lo - end > room) cuts.push({ at: end + endPad, d: b.lo - end - room })
    if (b.hi >= end) [end, endPad] = [b.hi, b.hi === end ? Math.max(endPad, b.pad ?? keep / 2) : (b.pad ?? keep / 2)]
  }
  if (!cuts.length) return undefined
  return (y) => {
    let out = y
    for (const c of cuts) if (y > c.at) out -= Math.min(c.d, y - c.at)
    return out
  }
}

/** 縁を走るとみなす縦の区間の長さの下限(コンポーネントの箱2つ分と段の間ほど)。引き直す線を選ぶのに使う */
const RIM_MIN = 320
/**
 * 図の縁の通り道を長く走る線の長さの合計。縦の区間で、長さが min 以上、その高さの範囲にあるコンポーネントの箱がすべて片側にあるもの(図の外側を回る線)。
 * 縁を走る線は、出発点と行き先が離れ、隣に並ぶ線と見分けにくいまま図の半分ほどの高さを追うことになる。配置を選ぶときの減点に使う
 */
function rimLength(paths: Pt[][], boxes: Rect[], min = RIM_MIN): number {
  return rimSegs(paths, boxes, min).reduce((n, s) => n + s.len, 0)
}

/** 縁を走る縦の区間(rimLength の数える区間)。x は区間の横の位置 */
function rimSegs(paths: Pt[][], boxes: Rect[], min = RIM_MIN): { x: number; len: number }[] {
  const out: { x: number; len: number }[] = []
  for (const p of paths)
    for (let k = 0; k + 1 < p.length; k++) {
      const [a, b] = [p[k], p[k + 1]]
      const len = Math.abs(b.y - a.y)
      if (Math.abs(a.x - b.x) > 0.5 || len < min) continue
      const [lo, hi] = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
      const beside = boxes.filter((r) => r.y < hi && r.y + r.h > lo)
      if (beside.length && (beside.every((r) => r.x > a.x) || beside.every((r) => r.x + r.w < a.x))) out.push({ x: a.x, len })
    }
  return out
}

/** 引き直すとき、縁の升1つ(8px)に足す重さ。曲がり(5)より重くし、コンポーネントの間に道があればそちらを通す */
const RIM_CELL = 6
/** 引き直した線の長さの上限(元の線の何倍まで)。縁を走る線はコンポーネントの間を通すと曲がりが増えて少し長くなるが、隣の線と取り違えずに追える */
const REROUTE_LONGER = 1.3
/** 1つの配置で引き直す縁の線の数の上限(縁を長く走る順)。線ごとにコンポーネントを避ける道を探すのは重く、配置の候補ごとに行うので、縁の線が数十本ある図で表示が遅れる */
const REROUTE_MAX = 8
/** 引き直す遠回りの長さの下限。コンポーネントやゾーンをよける小さな回り込みは引き直さない */
const DETOUR = 240
/** 線 p の、縁を走る縦の区間の長さの合計(rimLength と同じ数え方) */
const rimOf = (p: Pt[], boxes: Rect[]) => rimLength([p], boxes)

/**
 * 縦に流す配置で、図の縁の通り道を長く走る線を、コンポーネントの間の通り道へ引き直す。ELK は段をまたぐ長い線を、段の中のコンポーネントの並びを崩さないよう
 * 図の外側へ回すことが多く、出発点と行き先が縦に近くても図の縁を図の半分ほどの高さにわたって平行に走る線の束になるため。
 * 引き直しはコンポーネントを避ける直交の線(routeWires)で、縦横を入れ替えてコンポーネントの上下の辺どうしを結ぶ(線の端の位置は変えない)。
 * 縁を走る長さが減り、線が REROUTE_LONGER 倍より長くならず、いちばん長い縦の区間が延びないときだけ替える。
 * style は線の描き方(非同期の破線など)。描き方の違う線は1本の幹にまとめない。戻り値は引き直した線
 */
export function rerouteRim(paths: Pt[][], boxes: Rect[], style: string[] = []): number[] {
  const swapR = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w })
  const rects = boxes.map(swapR)
  const on = (p: Pt, b: Rect) => p.x >= b.x - 1 && p.x <= b.x + b.w + 1 && p.y >= b.y - 1 && p.y <= b.y + b.h + 1
  const all = [...boxes, ...paths.flat().map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))]
  const x0 = Math.min(...all.map((r) => r.x)),
    x1 = Math.max(...all.map((r) => r.x + r.w))
  const y0 = Math.min(...all.map((r) => r.y)),
    y1 = Math.max(...all.map((r) => r.y + r.h))
  const area = swapR({ x: x0 - 2 * PARALLEL_GAP, y: y0 - 2 * PARALLEL_GAP, w: x1 - x0 + 4 * PARALLEL_GAP, h: y1 - y0 + 4 * PARALLEL_GAP })
  // 縁の升(その高さのコンポーネントがすべて片側にある所)。縦横を入れ替える前の座標で見る
  // 升ごとにコンポーネントを見ると、図の升の数 × コンポーネントの数になって配置の候補ごとに重いので、8px の帯ごとのコンポーネントの左右の端を先に求める
  const band = (y: number) => Math.floor((y - y0) / 8)
  const lo = new Float64Array(band(y1) + 1).fill(Infinity),
    hi = new Float64Array(band(y1) + 1).fill(-Infinity)
  for (const r of boxes)
    for (let k = Math.max(0, band(r.y)); k <= Math.min(lo.length - 1, band(r.y + r.h)); k++) {
      lo[k] = Math.min(lo[k], r.x)
      hi[k] = Math.max(hi[k], r.x + r.w)
    }
  const rimAt = (x: number, y: number) => {
    const k = band(y)
    return k >= 0 && k < lo.length && lo[k] <= hi[k] && (x < lo[k] || x > hi[k])
  }
  const route = (wires: Wire[], lines: Pt[][]) => {
    const out = routeWires(rects, wires, area, {
      stub: 16,
      detour: 96,
      gap: PARALLEL_GAP,
      lines: lines.map((q) => q.map((pt) => ({ x: pt.y, y: pt.x }))),
      extra: (x, y) => (rimAt(y, x) ? RIM_CELL : 0),
      nearOnly: true,
      weight: 2,
    })
    return new Map([...out].map(([k, q]) => [k, q.map((pt) => ({ x: pt.y, y: pt.x }))]))
  }
  // 線の端のコンポーネントと、上下の辺のどちらから出入りするか(縦横を入れ替えた図では右・左の辺)
  const side = (q: Pt, r: Rect) => (q.y > r.y + r.h / 2 ? 1 : -1) as 1 | -1
  const wireOf = (i: number): Wire | undefined => {
    const p = paths[i]
    const [s, t] = [p[0], p[p.length - 1]]
    const a = boxes.findIndex((b) => on(s, b)),
      b = boxes.findIndex((r) => on(t, r))
    if (a < 0 || b < 0 || a === b) return undefined
    return { id: String(i), group: `${a}:${style[i] ?? ""}`, from: { rect: a, y: s.x, side: side(s, boxes[a]) }, to: { rect: b, y: t.x, side: side(t, boxes[b]) } }
  }
  const tallest = (p: Pt[]) => Math.max(0, ...p.slice(1).map((q, k) => (Math.abs(q.x - p[k].x) < 0.5 ? Math.abs(q.y - p[k].y) : 0)))
  // 遠回りの長さ(線の長さと、両端の縦横の距離の差)。ゾーンの枠の間を縫う線は、元と行き先が近くても蛇行してほかの線と何度も交わる
  const detour = (p: Pt[]) => length(p) - Math.abs(p[0].x - p[p.length - 1].x) - Math.abs(p[0].y - p[p.length - 1].y)
  const bends = (p: Pt[]) => p.length - 2
  // 縁を長く走る線と、大きく遠回りする線を、縁の長さ・遠回りの大きい順に
  const order = paths
    .map((p, i) => ({ i, rim: p.length > 1 ? rimOf(p, boxes) : 0, far: p.length > 1 ? detour(p) : 0 }))
    .filter((x) => x.rim > 0 || x.far > DETOUR)
    .sort((a, b) => b.rim - a.rim || b.far - a.far)
  // 良くなったか: 縁を走る長さが減る(線が REROUTE_LONGER 倍まで長くなってよい)か、縁を走る長さを増やさずに遠回りが DETOUR / 2 以上減り、曲がりも増えない
  // 縁の線をコンポーネントの間へ移すときは、いちばん長い縦の区間が延びないこと(コンポーネントの間でも長く追う線になる)。遠回りを減らすときは、縦にまっすぐ届く線になるので問わない。
  // 遠回りを減らした線が縁を走るなら替えない(配置を選ぶときの縁の減点で、背の高い配置が選ばれる)
  const better = (p: Pt[], next: Pt[]) =>
    (rimOf(next, boxes) < rimOf(p, boxes) && length(next) <= length(p) * REROUTE_LONGER && tallest(next) <= tallest(p)) ||
    (rimOf(next, boxes) <= rimOf(p, boxes) && detour(next) <= detour(p) - DETOUR / 2 && bends(next) <= bends(p))
  // 縁を走る線をまとめて1回で引き直し(線ごとに図全体の升を作り直すと、配置の候補ごとに重い)、線ごとに良くなったものだけ替える。
  // 替えなかった線の元の道を避けずに引いているので、替えなかった線があれば、替える線だけをもう一度、元の道を避けて引き直す
  const moved = new Set<number>()
  let todo = order
    .slice(0, REROUTE_MAX)
    .map((x) => x.i)
    .filter((i) => wireOf(i))
  for (let round = 0; round < 5 && todo.length; round++) {
    const wires = todo.map((i) => ({ ...wireOf(i)!, group: String(i) }))
    const out = route(
      wires,
      paths.filter((q, j) => !todo.includes(j) && q.length > 1),
    )
    const good = todo.filter((i) => {
      const next = out.get(String(i))
      return !!next && next.length > 1 && better(paths[i], next)
    })
    if (good.length === todo.length) {
      good.forEach((i) => {
        paths[i] = out.get(String(i))!
        moved.add(i)
      })
      break
    }
    todo = good
  }
  // コンポーネントが1列に並ぶ配置では縁しか通り道がなく、コンポーネントの間へ移せない。縁に残った線は、同じコンポーネントから出る同じ描き方の線を1本の幹にまとめて引き直し、
  // 縁に並ぶ平行な線の本数を減らす。縁を走る線の通る横の位置の数が減り、線の長さの合計が REROUTE_LONGER 倍を越えないときだけ替える。
  // 2列の配置ではコンポーネントの間に通り道があり、幹にまとめると長い縦の線が増えるのでしない
  const byY = [...boxes].sort((a, b) => a.y - b.y)
  if (byY.some((b, k) => k > 0 && b.y < byY[k - 1].y + byY[k - 1].h)) return [...moved]
  const rest = paths.flatMap((p, i) => (p.length > 1 && rimOf(p, boxes) > 0 ? [i] : []))
  const wires = rest.flatMap((i) => wireOf(i) ?? []).sort((a, b) => (a.group < b.group ? -1 : a.group > b.group ? 1 : 0))
  if (new Set(wires.map((w) => w.group)).size === wires.length) return [...moved]
  const out = route(
    wires,
    paths.filter((q, j) => !rest.includes(j) && q.length > 1),
  )
  const ids = wires.map((w) => Number(w.id))
  if (ids.some((i) => !out.get(String(i)) || out.get(String(i))!.length < 2)) return [...moved]
  const lanes = (ps: Pt[][]) => new Set(rimSegs(ps, boxes).map((s) => Math.round(s.x / PARALLEL_GAP))).size
  const before = ids.map((i) => paths[i]),
    after = ids.map((i) => out.get(String(i))!)
  if (lanes(after) >= lanes(before) || after.reduce((n, q) => n + length(q), 0) > before.reduce((n, q) => n + length(q), 0) * REROUTE_LONGER) return [...moved]
  ids.forEach((i, k) => (paths[i] = after[k]))
  return [...new Set([...moved, ...ids])]
}
