import type { Pt, Rect } from "./geom"

/**
 * 箱の左右の辺の決まった高さ(ER図の列の行)どうしを、直交の線で短く結ぶ。
 * 図を細かい升目に分け、箱を避けて A* で道を探す。先に引いた線と重なる升は高く、交わる升は少しだけ高くして、
 * 線どうしが重ならず、間隔を空けて並ぶようにする。同じ親の端(group)から出る線は、幹を共有してよい(印を1つにまとめられる)。
 * 道を探す範囲は、両端の箱を囲む矩形を detour だけ広げた中に限る(図の外周を大回りする線を作らないため)。
 * その中で道がなければ、図全体で探し直す
 */
/** 箱の辺。-1 が左、1 が右 */
export type Side = -1 | 1
/** side を書いた端は、その辺からだけ出る(ER図の左右に分けた箱で、片側にしかない列の行は、その列のある側の辺から出す) */
export type End = { rect: number; y: number; side?: Side }
export type Wire = { id: string; group: string; from: End; to: End }

/** 升の大きさ。線の間隔の最小になる */
const CELL = 8
/** 曲がり1回の重さ(升いくつ分の遠回りと同じか)。曲がりの少ない線ほど目でたどりやすい */
const BEND = 5
/** 別の線と同じ向きに重なる升。重なると、どの線か追えなくなるのでほぼ通らない */
const OVERLAP = 40
/** 別の線と交わる升 */
const CROSS = 2
/** 別の線のすぐ隣を並んで走る升。並ぶ線の間を1升以上空ける */
const NEAR = 4
/** ほかの端の、箱から出るまっすぐな部分。ここを横切ると、その箱に入る線に見える */
const STUB = 15
/** 同じ親から出る線が幹を共有する升 */
const SHARED = 0.25

const DX = [1, 0, -1, 0]
const DY = [0, 1, 0, -1]

class Heap {
  private k: number[] = []
  private v: number[] = []
  get size() {
    return this.k.length
  }
  push(key: number, val: number) {
    const k = this.k,
      v = this.v
    let i = k.length
    k.push(key)
    v.push(val)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (k[p] <= key) break
      k[i] = k[p]
      v[i] = v[p]
      i = p
    }
    k[i] = key
    v[i] = val
  }
  pop() {
    const k = this.k,
      v = this.v
    const top = v[0]
    const lk = k.pop()!,
      lv = v.pop()!
    if (k.length) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= k.length) break
        if (c + 1 < k.length && k[c + 1] < k[c]) c++
        if (k[c] >= lk) break
        k[i] = k[c]
        v[i] = v[c]
        i = c
      }
      k[i] = lk
      v[i] = lv
    }
    return top
  }
}

/**
 * area の中で、wires を順に引く。stub は線が箱からまっすぐ出る長さ(端の印と札を置く分)。
 * 戻り値は線ごとの点の列で、最初の点は親(from)の箱の辺、最後の点は子(to)の箱の辺
 */
/**
 * extra は升に入る重さを足す(升の中心の座標を受け取る)。構成図で、図の縁の通り道を避けさせるのに使う。
 * nearOnly なら両端の近く(detour)で道がない線は図全体で探し直さず、戻り値に入れない(引き直すかを選ぶだけの呼び出しで、図全体を探す時間を省く)。
 * weight は行き先までの見積もりに掛ける数。1 より大きいと最短の道は保証されないが、探す升が大きく減る(extra の重い升が広い図で、配置の候補ごとに引き直すとき)
 */
export function routeWires(
  rects: Rect[],
  wires: Wire[],
  area: Rect,
  opts: { stub: number; detour: number; gap?: number; lines?: Pt[][]; extra?: (x: number, y: number) => number; nearOnly?: boolean; weight?: number; clear?: number },
): Map<string, Pt[]> {
  // 並んで走る線との間を空ける升の数。gap(px)を渡せばその間隔まで、なければ1升
  const spread = Math.max(1, Math.ceil((opts.gap ?? CELL) / CELL) - 1)
  const cols = Math.ceil(area.w / CELL)
  const rows = Math.ceil(area.h / CELL)
  const n = cols * rows
  const cx = (i: number) => area.x + (i + 0.5) * CELL
  const cy = (j: number) => area.y + (j + 0.5) * CELL
  const ci = (x: number) => Math.floor((x - area.x) / CELL)
  const cj = (y: number) => Math.floor((y - area.y) / CELL)
  const blocked = new Uint8Array(n)
  const extra = opts.extra ? Float32Array.from({ length: n }, (_, c) => opts.extra!(cx(c % cols), cy(Math.floor(c / cols)))) : undefined
  // 箱は少し広げて塞ぐ(線が箱の縁に沿って走ると、箱の枠と見分けにくい)。広げる幅は clear(既定 4px)
  const m = opts.clear ?? 4
  for (const r of rects) {
    for (let j = Math.max(0, cj(r.y - m)); j <= Math.min(rows - 1, cj(r.y + r.h + m)); j++)
      for (let i = Math.max(0, ci(r.x - m)); i <= Math.min(cols - 1, ci(r.x + r.w + m)); i++) blocked[j * cols + i] = 1
  }
  // 端ごとに、左右の辺から出る所の升。stubOwner には箱から出るまっすぐな部分の持ち主(端の番号 + 1)を入れる
  const stubOwner = new Int32Array(n)
  const endKey = (e: End) => `${e.rect}:${Math.round(e.y)}`
  const sidesOf = (e: End): Side[] => (e.side ? [e.side] : [-1, 1])
  const endIds = new Map<string, number>()
  const portCell = (e: End, side: Side) => {
    const r = rects[e.rect]
    // 脇の狭い辺(図の幅いっぱいの広い箱)では、まっすぐ出す部分を脇に入るだけ短くする。図を広げて線を通すと、
    // 本文の列の幅をはみ出し、線が枠の外で切れるため
    const room = side === 1 ? area.x + area.w - (r.x + r.w) : r.x - area.x
    const len = Math.min(opts.stub, room - CELL)
    const x = side === 1 ? r.x + r.w + len : r.x - len
    const i = ci(x),
      j = cj(e.y)
    if (i < 0 || i >= cols || j < 0 || j >= rows || blocked[j * cols + i]) return -1
    return j * cols + i
  }
  /**
   * 端から出られる辺の升。脇の狭い辺はまっすぐな部分が短くなり、端の印と札(線に沿って stub の長さに置く)が曲がり角の先へはみ出す。
   * 反対の辺に stub の長さが入るなら、狭い辺からは出さない
   */
  const ports = (e: End) => {
    const all = sidesOf(e)
      .map((s) => ({ s, c: portCell(e, s) }))
      .filter((p) => p.c >= 0)
    const r = rects[e.rect]
    const full = all.filter((p) => (p.s === 1 ? area.x + area.w - (r.x + r.w) : r.x - area.x) >= opts.stub + CELL)
    return full.length ? full : all
  }
  for (const w of wires)
    for (const e of [w.from, w.to]) {
      const k = endKey(e)
      if (endIds.has(k)) continue
      endIds.set(k, endIds.size + 1)
      for (const side of sidesOf(e)) {
        const c = portCell(e, side)
        if (c < 0) continue
        const j = Math.floor(c / cols),
          i0 = c % cols
        for (let i = i0; i >= 0 && i < cols && !blocked[j * cols + i]; i -= side) stubOwner[j * cols + i] = endIds.get(k)!
      }
    }
  // 引いた線が通る升。値は group の番号 + 1
  const occH = new Int32Array(n)
  const occV = new Int32Array(n)
  const groups = new Map<string, number>()
  const out = new Map<string, Pt[]>()
  // 先に引いてある線(lines)の通る升。重ならず、間を空けて並ぶよう、自分の線と同じに記録する(番号は wires の group と重ならない大きな数)
  ;(opts.lines ?? []).forEach((line, li) => {
    const g = 1_000_000 + li
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]]
      const horiz = Math.abs(a.y - b.y) < 0.5
      const occ = horiz ? occH : occV
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL / 2)))
      for (let s = 0; s <= steps; s++) {
        const i = ci(a.x + ((b.x - a.x) * s) / steps),
          j = cj(a.y + ((b.y - a.y) * s) / steps)
        if (i >= 0 && i < cols && j >= 0 && j < rows) occ[j * cols + i] = occ[j * cols + i] || g
      }
    }
  })
  // 探すたびに配列を作り直さないよう、印(stamp)で今回の探索の値かを見分ける
  const N = n * 4
  const gScore = new Float64Array(N)
  const seen = new Uint32Array(N)
  const from = new Int32Array(N)
  let stamp = 0

  const search = (w: Wire, g: number, bound: { i0: number; i1: number; j0: number; j1: number }, own: number[]) => {
    stamp++
    const heap = new Heap()
    const starts = ports(w.from)
    const goals = ports(w.to)
    if (!starts.length || !goals.length) return null
    const goalAt = new Map(goals.map((p) => [p.c, p.s]))
    const gi = goals.map((p) => p.c % cols),
      gj = goals.map((p) => Math.floor(p.c / cols))
    const weight = opts.weight ?? 1
    const h = (c: number) => {
      const i = c % cols,
        j = (c - i) / cols
      let m = Infinity
      for (let k = 0; k < gi.length; k++) m = Math.min(m, Math.abs(i - gi[k]) + Math.abs(j - gj[k]))
      return m * weight
    }
    for (const p of starts) {
      // 外向き(右の辺なら右へ)に出る
      const st = p.c * 4 + (p.s === 1 ? 0 : 2)
      seen[st] = stamp
      gScore[st] = 0
      from[st] = -1
      heap.push(h(p.c), st)
    }
    let best = -1
    let bestCost = Infinity
    while (heap.size) {
      const st = heap.pop()
      const c = st >> 2,
        d = st & 3
      const gc = gScore[st]
      if (gc + h(c) >= bestCost) break
      const gs = goalAt.get(c)
      // 箱へは内向き(右の辺なら左へ)に入る。向きを変えて入るなら曲がり1回分。外向きに来たなら折り返しになるので入らない
      if (gs !== undefined && d !== (gs === 1 ? 0 : 2)) {
        const cost = gc + (d === (gs === 1 ? 2 : 0) ? 0 : BEND)
        if (cost < bestCost) {
          bestCost = cost
          best = st
        }
      }
      const i = c % cols,
        j = Math.floor(c / cols)
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3)) continue
        const ni = i + DX[nd],
          nj = j + DY[nd]
        if (ni < bound.i0 || ni > bound.i1 || nj < bound.j0 || nj > bound.j1) continue
        const nc = nj * cols + ni
        if (blocked[nc]) continue
        const horiz = nd === 0 || nd === 2
        const same = horiz ? occH : occV
        const other = horiz ? occV : occH
        let cost = same[nc] === g ? SHARED : 1
        if (same[nc] && same[nc] !== g) cost += OVERLAP
        if (other[nc] && other[nc] !== g) cost += CROSS
        // 並んで走る線との間を空ける(横に走るなら上下の升、縦に走るなら左右の升を見る)
        for (let s = 1; s <= spread; s++) {
          const a = horiz ? nj - s : ni - s,
            b = horiz ? nj + s : ni + s
          const ca = horiz ? a * cols + ni : nj * cols + a,
            cb = horiz ? b * cols + ni : nj * cols + b
          const lim = horiz ? rows : cols
          if ((a >= 0 && same[ca] && same[ca] !== g) || (b < lim && same[cb] && same[cb] !== g)) {
            cost += NEAR
            break
          }
        }
        if (stubOwner[nc] && !own.includes(stubOwner[nc])) cost += STUB
        if (nd !== d) cost += BEND
        if (extra) cost += extra[nc]
        const ns = nc * 4 + nd
        const ng = gc + cost
        if (seen[ns] === stamp && gScore[ns] <= ng) continue
        seen[ns] = stamp
        gScore[ns] = ng
        from[ns] = st
        heap.push(ng + h(nc), ns)
      }
    }
    if (best < 0) return null
    const cells: number[] = []
    for (let s = best; s >= 0; s = from[s]) cells.push(s)
    cells.reverse()
    const first = cells[0] >> 2
    const last = cells[cells.length - 1] >> 2
    return { cells, fromSide: starts.find((p) => p.c === first)!.s, toSide: goalAt.get(last)! }
  }

  const order = [...wires]
  for (const w of order) {
    if (!groups.has(w.group)) groups.set(w.group, groups.size + 1)
    const g = groups.get(w.group)!
    const a = rects[w.from.rect],
      b = rects[w.to.rect]
    const own = [endIds.get(endKey(w.from))!, endIds.get(endKey(w.to))!]
    const x0 = Math.min(a.x, b.x) - opts.detour,
      x1 = Math.max(a.x + a.w, b.x + b.w) + opts.detour
    const y0 = Math.min(a.y, b.y) - opts.detour,
      y1 = Math.max(a.y + a.h, b.y + b.h) + opts.detour
    const near = { i0: Math.max(0, ci(x0)), i1: Math.min(cols - 1, ci(x1)), j0: Math.max(0, cj(y0)), j1: Math.min(rows - 1, cj(y1)) }
    const all = { i0: 0, i1: cols - 1, j0: 0, j1: rows - 1 }
    const found = search(w, g, near, own) ?? (opts.nearOnly ? null : search(w, g, all, own))
    if (!found && opts.nearOnly) continue
    const px = (r: Rect, s: Side) => (s === 1 ? r.x + r.w : r.x)
    if (!found) {
      // 道がない(箱で囲まれている): 右の辺どうし(両端とも左の辺に決まっていれば左の辺どうし)をそのまま結ぶ
      const s: Side = w.from.side === -1 && w.to.side === -1 ? -1 : 1
      const x = s === 1 ? Math.min(area.x + area.w, Math.max(px(a, 1), px(b, 1)) + opts.stub) : Math.max(area.x, Math.min(px(a, -1), px(b, -1)) - opts.stub)
      out.set(w.id, [
        { x: px(a, s), y: w.from.y },
        { x, y: w.from.y },
        { x, y: w.to.y },
        { x: px(b, s), y: w.to.y },
      ])
      continue
    }
    // 通った升を記録する(次の線が重ならないように)。箱から出るまっすぐな部分も含める
    const cs = found.cells.map((s) => s >> 2)
    for (let k = 1; k < cs.length; k++) {
      const horiz = cs[k] - cs[k - 1] === 1 || cs[k] - cs[k - 1] === -1
      const occ = horiz ? occH : occV
      occ[cs[k]] = occ[cs[k]] || g
      occ[cs[k - 1]] = occ[cs[k - 1]] || g
    }
    for (const [s, c] of [
      [found.fromSide, cs[0]],
      [found.toSide, cs[cs.length - 1]],
    ] as const) {
      const j = Math.floor(c / cols)
      for (let i = c % cols; i >= 0 && i < cols && !blocked[j * cols + i]; i -= s) occH[j * cols + i] = occH[j * cols + i] || g
    }
    // 升の中心の列を、曲がり角だけの点にする。最初と最後の横の部分は、列の行の高さにそろえる(升の中心とは数 px ずれるため)
    const bends: Pt[] = []
    for (let k = 0; k < cs.length; k++) {
      const p = { x: cx(cs[k] % cols), y: cy(Math.floor(cs[k] / cols)) }
      if (k === 0 || k === cs.length - 1) {
        bends.push(p)
        continue
      }
      const d1 = cs[k] - cs[k - 1],
        d2 = cs[k + 1] - cs[k]
      if (d1 !== d2) bends.push(p)
    }
    const sy = w.from.y,
      ty = w.to.y
    const pts = [{ x: px(a, found.fromSide), y: sy }, ...bends, { x: px(b, found.toSide), y: ty }]
    out.set(w.id, snap(pts))
  }
  return out
}

/**
 * 升の中心でできた点の列を、両端の高さにそろえる。最初の横の部分は親の行の高さに、最後の横の部分は子の行の高さに合わせる。
 * 1本の横の線で両端の高さが違うときは、真ん中で縦に折る
 */
function snap(pts: Pt[]): Pt[] {
  const p = pts.map((q) => ({ ...q }))
  const last = p.length - 1
  const sy = p[0].y,
    ty = p[last].y
  let a = 1
  while (a < last && Math.abs(p[a].y - p[1].y) < 0.5) a++
  // p[1..a-1] が最初の横の部分
  let b = last - 1
  while (b > 0 && Math.abs(p[b].y - p[last - 1].y) < 0.5) b--
  // p[b+1..last-1] が最後の横の部分
  if (a > b + 1) {
    // 全部が1本の横の線: 真ん中で縦に折る
    const mx = (p[0].x + p[last].x) / 2
    return clean([p[0], { x: mx, y: sy }, { x: mx, y: ty }, p[last]])
  }
  for (let k = 1; k < a; k++) p[k].y = sy
  for (let k = b + 1; k < last; k++) p[k].y = ty
  return clean(p)
}

/** 同じ点と、まっすぐ並んだ途中の点を除く */
function clean(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const q of pts) {
    const l = out[out.length - 1]
    if (l && Math.abs(l.x - q.x) < 0.5 && Math.abs(l.y - q.y) < 0.5) continue
    out.push(q)
  }
  for (let k = out.length - 2; k > 0; k--) {
    const a = out[k - 1],
      b = out[k],
      c = out[k + 1]
    if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5)) out.splice(k, 1)
  }
  return out
}
