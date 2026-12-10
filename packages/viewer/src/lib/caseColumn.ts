import type { GEdge, GGroup, GLaid, GNode } from "./boxGraph"
import type { Pt, Rect } from "./geom"
import { rem } from "./measure"

/**
 * 狭い列のユースケース図の配置(ELK を使わない)。使う人のアクターを左の列、呼ばれる側のアクター(served)を右の列に置き、
 * ユースケースを境界の中に1列に積む。ELK の層の配置では、ユースケースが include の深さごとの列や段に分かれ、狭い列に入らない。
 *
 * - ユースケースはアクターごとに、そのアクターの線の順に並べ、include などで受けるユースケースは元のすぐ後ろに置く(線を短くする)
 * - アクターはつながるユースケースの高さの真ん中に置く(線がまっすぐか短く折れて届く)
 * - 線は境界の左右の辺から入る。左のアクターの線は、アクターと境界の間の通り道で上下し、ユースケースの左の端へ入る。
 *   呼ばれる側への線はユースケースの右の端から出る。ユースケースどうしの線は、境界の中の右の通り道で上下し、
 *   右の端どうしを結ぶ(長い線ほど外側の通り道にして、線どうしが交わらないようにする)
 * - 線の札(«include» など)は、矢印の先のユースケースへ入る横の線の上に置く
 */

/** 図の外周の余白・境界の内側の余白(boxGraph と同じ) */
const PAD = rem(0.5)
const GROUP_PAD = rem(1)
/** ユースケースの段の間、通り道どうしの間、アクターと境界の間の最小の幅 */
const ROW_GAP = rem(1)
const STEP = rem(0.625)
const GAP = rem(1.5)
/** 矢印の印の長さ(札を矢印に重ねない) */
const ARROW = rem(1)

type Side = "left" | "right"

export function caseColumn(nodes: GNode[], groups: GGroup[], edges: GEdge[], actors: Set<string>): GLaid {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const isCase = (id: string) => !actors.has(id)
  const served = (id: string) => byId.get(id)?.layer === "last"
  const left = nodes.filter((n) => actors.has(n.id) && !served(n.id))
  const right = nodes.filter((n) => actors.has(n.id) && served(n.id))
  // 層の向き(include の元 → 受ける側。extend は広げられる側が元)
  const src = (e: GEdge) => (e.flip ? e.to : e.from)
  const dst = (e: GEdge) => (e.flip ? e.from : e.to)
  const inner = edges.filter((e) => isCase(e.from) && isCase(e.to))

  // ユースケースの並び
  const order: string[] = []
  const put = (id: string) => void (order.includes(id) || order.push(id))
  for (const a of left) {
    const start = order.length
    for (const e of edges) if ((e.from === a.id && isCase(e.to)) || (e.to === a.id && isCase(e.from))) put(e.from === a.id ? e.to : e.from)
    // アクターのユースケースを続けて並べてから、それらが受け渡すユースケースを後ろに足す(アクターの線が短く、ひとまとまりに届く)
    for (let i = start; i < order.length; i++) for (const e of inner) if (src(e) === order[i]) put(dst(e))
  }
  for (const n of nodes) if (isCase(n.id)) put(n.id)
  // 呼ばれる側のアクターにつながるユースケースは下に寄せる。ユースケースどうしの線は右の通り道で上下するので、
  // その途中にあると、アクターへの横の線が通り道を横切る
  const toRight = (id: string) => edges.some((e) => (e.from === id && right.some((a) => a.id === e.to)) || (e.to === id && right.some((a) => a.id === e.from)))
  order.sort((a, b) => Number(toRight(a)) - Number(toRight(b)))

  const label = (e: GEdge) => e.labels?.find((l) => l.at === "center")
  const labelW = Math.max(0, ...inner.map((e) => label(e)?.w ?? 0))
  const caseW = Math.max(0, ...order.map((id) => byId.get(id)!.w))
  const leftW = Math.max(0, ...left.map((n) => n.w))
  const rightW = Math.max(0, ...right.map((n) => n.w))
  const actorLines = (a: GNode) => edges.filter((e) => (e.from === a.id || e.to === a.id) && isCase(e.from === a.id ? e.to : e.from)).length
  const leftRoom = Math.max(GAP, STEP * (Math.max(0, ...left.map(actorLines)) + 1))
  const rightRoom = Math.max(GAP, STEP * (Math.max(0, ...right.map(actorLines)) + 1))
  // 境界の中の右の通り道: 札と矢印が入る横の線の長さと、線の数だけの通り道
  const laneRoom = inner.length ? labelW + ARROW + STEP * (inner.length + 1) : 0
  const system = groups[0]
  const top = system?.top ?? 0
  const gx = PAD + leftW + (left.length ? leftRoom : 0)
  const cx = gx + (system ? GROUP_PAD : 0) + caseW / 2
  const caseRight = cx + caseW / 2
  const gw = (system ? 2 * GROUP_PAD : 0) + caseW + laneRoom
  const rx = gx + gw + (right.length ? rightRoom : 0)

  const rects = new Map<string, Rect>()
  let y = PAD + top
  for (const id of order) {
    const n = byId.get(id)!
    rects.set(id, { x: cx - n.w / 2, y, w: n.w, h: n.h })
    y += n.h + ROW_GAP
  }
  const bottom = y - ROW_GAP + (system ? GROUP_PAD : 0)
  // アクターは、つながるユースケースの真ん中の高さに、上から重ならないように置く
  const placeActors = (list: GNode[], x: (n: GNode) => number) => {
    let floor = PAD
    for (const a of list) {
      const ys = edges.filter((e) => e.from === a.id || e.to === a.id).map((e) => (e.from === a.id ? e.to : e.from)).filter(isCase).map((id) => rects.get(id)!.y + rects.get(id)!.h / 2)
      const want = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 - a.h / 2 : floor
      const at = Math.max(floor, want)
      rects.set(a.id, { x: x(a), y: at, w: a.w, h: a.h })
      floor = at + a.h + ROW_GAP
    }
  }
  placeActors(left, (a) => PAD + (leftW - a.w) / 2)
  placeActors(right, (a) => rx + (rightW - a.w) / 2)

  const R = (id: string) => rects.get(id)!
  const mid = (r: Rect) => r.y + r.h / 2
  /** 楕円の左右の端の、真ん中から dy の高さの点 */
  const rim = (id: string, side: Side, dy: number): Pt => {
    const r = R(id)
    const k = Math.sqrt(Math.max(0, 1 - (dy / (r.h / 2)) ** 2))
    return { x: r.x + r.w / 2 + (side === "right" ? 1 : -1) * (r.w / 2) * k, y: mid(r) + dy }
  }
  /**
   * 楕円・アクターの左右の端に線を並べる(order の順に上から)。札のある線の入口は札の高さだけ離す。
   * 並べる順は、通り道で上下する線どうしが交わらない順: アクターの端では相手の高さの順(遠い相手ほどアクターに近い通り道を通る)。
   * ユースケースの右の端では、上の相手への線を上に、下の相手への線を下に置き、それぞれ相手の高さの逆の順(外側の通り道を通る遠い線ほど、
   * 内側の線の縦の線をまたがない側から出る)。呼ばれる側のアクターへの線はその間
   */
  const ports = new Map<string, Pt>()
  const spread = (id: string, side: Side, ends: { key: string; other: number; tall: boolean }[], key: (e: { other: number }) => number[] = (e) => [e.other]) => {
    const r = R(id)
    ends.sort((a, b) => key(a).reduce((d, v, i) => d || v - key(b)[i], 0))
    const gaps = ends.slice(1).map((e, i) => (e.tall || ends[i].tall ? rem(1.375) : STEP * 1.5))
    const span = gaps.reduce((s, g) => s + g, 0)
    const lim = r.h / 2 - rem(0.375)
    const k = span > 2 * lim ? (2 * lim) / span : 1
    let dy = -(span * k) / 2
    ends.forEach((e, i) => {
      if (i) dy += gaps[i - 1] * k
      ports.set(e.key, isCase(id) ? rim(id, side, dy) : { x: side === "right" ? r.x + r.w : r.x, y: mid(r) + dy })
    })
  }
  // 左のアクターの線は、つながるユースケースの高さにまっすぐ届くなら、その高さから出す
  const actorEnd = (a: string, other: string) => ({ key: `${a}>${other}`, other: mid(R(other)), tall: false })
  for (const a of [...left, ...right]) {
    const others = edges.filter((e) => (e.from === a.id || e.to === a.id) && isCase(e.from === a.id ? e.to : e.from)).map((e) => (e.from === a.id ? e.to : e.from))
    spread(a.id, served(a.id) ? "left" : "right", others.map((o) => actorEnd(a.id, o)))
    const r = R(a.id)
    for (const o of others) if (mid(R(o)) > r.y + rem(0.5) && mid(R(o)) < r.y + r.h - rem(0.5)) ports.set(`${a.id}>${o}`, { x: served(a.id) ? r.x : r.x + r.w, y: mid(R(o)) })
  }
  for (const id of order) {
    const touching = edges.filter((e) => e.from === id || e.to === id)
    const other = (e: GEdge) => (e.from === id ? e.to : e.from)
    spread(id, "left", touching.filter((e) => left.some((a) => a.id === other(e))).map((e) => ({ key: `${id}<${e.id}`, other: mid(R(other(e))), tall: false })))
    const m = mid(R(id))
    spread(
      id,
      "right",
      touching.filter((e) => (isCase(other(e)) && other(e) !== id) || right.some((a) => a.id === other(e))).map((e) => ({ key: `${id}<${e.id}`, other: actors.has(other(e)) ? m : mid(R(other(e))), tall: !!label(e) && e.to === id })),
      (e) => [Math.sign(e.other - m), -e.other],
    )
  }
  // ユースケースどうしの線の通り道: 上下の幅の短い線ほど内側
  const span = (e: GEdge) => Math.abs(mid(R(e.from)) - mid(R(e.to)))
  const lane = new Map([...inner].sort((a, b) => span(a) - span(b)).map((e, i) => [e.id, caseRight + labelW + ARROW + STEP * (i + 1)]))
  // アクターの通り道: 遠いユースケースへの線ほどアクターの近く(手前の線の横の線が、奥の線の縦の線と交わらないように)
  const actorLane = new Map<string, number>()
  for (const a of [...left, ...right]) {
    const r = R(a.id)
    const mine = edges.filter((e) => (e.from === a.id || e.to === a.id) && isCase(e.from === a.id ? e.to : e.from))
    const far = (e: GEdge) => Math.abs(mid(R(e.from === a.id ? e.to : e.from)) - mid(r))
    ;[...mine].sort((p, q) => far(q) - far(p)).forEach((e, i) => actorLane.set(e.id, served(a.id) ? r.x - STEP * (i + 1) : r.x + r.w + STEP * (i + 1)))
  }

  const laid: GLaid["edges"] = new Map()
  const orth = (a: Pt, b: Pt, x: number): Pt[] => (Math.abs(a.y - b.y) < 0.5 ? [a, b] : [a, { x, y: a.y }, { x, y: b.y }, b])
  for (const e of edges) {
    const [f, t] = [e.from, e.to]
    let pts: Pt[]
    if (actors.has(f) && actors.has(t)) {
      // アクターどうし(汎化): 2人が横に重なればまっすぐ、重ならなければ間の高さで折る
      const a = R(f), b = R(t)
      const up = b.y < a.y
      const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w)
      const ya = up ? a.y : a.y + a.h, yb = up ? b.y + b.h : b.y
      pts = lo + 4 < hi ? [{ x: (lo + hi) / 2, y: ya }, { x: (lo + hi) / 2, y: yb }] : [{ x: a.x + a.w / 2, y: ya }, { x: a.x + a.w / 2, y: (ya + yb) / 2 }, { x: b.x + b.w / 2, y: (ya + yb) / 2 }, { x: b.x + b.w / 2, y: yb }]
    } else if (actors.has(f) || actors.has(t)) {
      const [a, c] = actors.has(f) ? [f, t] : [t, f]
      const p = ports.get(`${a}>${c}`)!, q = ports.get(`${c}<${e.id}`)!
      const line = orth(p, q, actorLane.get(e.id)!)
      pts = a === f ? line : line.reverse()
    } else {
      const p = ports.get(`${f}<${e.id}`)!, q = ports.get(`${t}<${e.id}`)!
      pts = [p, { x: lane.get(e.id)!, y: p.y }, { x: lane.get(e.id)!, y: q.y }, q]
    }
    const l = label(e)
    // 札は矢印の先へ入る横の線の上(矢印の印に重ねない)
    const end = pts[pts.length - 1], before = pts[pts.length - 2]
    const labels = l && before ? [{ text: l.text, at: "center" as const, w: l.w, h: l.h, x: Math.min(end.x, before.x) + (Math.abs(end.x - before.x) - l.w + (end.x < before.x ? ARROW : -ARROW)) / 2, y: end.y - l.h / 2 }] : []
    laid.set(e.id, { pts, labels })
  }
  const height = Math.max(bottom, ...[...rects.values()].map((r) => r.y + r.h)) + PAD
  const width = (right.length ? rx + rightW : gx + gw) + PAD
  return { width, height, nodes: rects, groups: new Map(system ? [[system.id, { x: gx, y: PAD, w: gw, h: bottom - PAD }]] : []), edges: laid }
}
