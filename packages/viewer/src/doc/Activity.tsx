import type { Activity, ActivityNode } from "@shinaps/devview-schema"
import { Clock } from "lucide-react"
import { Change, STRUCK } from "../components/parts"
import { AttachMark, viewTitle } from "../components/ViewModal"
import { useSpecData } from "../lib/store"
import { attachWidth } from "./ArchCanvas"
import { useFitLayout, ZoomPane } from "../components/ZoomPane"
import { BOX_TONE, endMark, LINE_TONE, measureText } from "../lib/boxGraph"
import type { Aim } from "../lib/fit"
import type { Pt, Rect } from "../lib/geom"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { roundedPath } from "../lib/path"
import { cn } from "../lib/utils"

/**
 * アクティビティ図(泳ぎ線)。担当ごとのレーンを列(縦に流すとき)か行(横に流すとき)に並べ、手順を流れの順の段に置く。
 * 段は「始まりからの最長の道のり」で決める(並列の枝は同じ段に並び、合流は一番遅い枝の次の段に来る)。
 * 並列の始まり・合流(fork / join)の棒は、つながる手順のレーンにまたがる。線は直交で、途中の段の手順を避けて
 * レーンの端の通り道を通す(手順の箱を横切る線は、どこへ行くのか読めない)。
 * ELK を使わないのは、レーンの中に手順を留めたまま流れの順に段を揃える配置を、ELK の層の配置では決められないため
 */

/**
 * 手順の箱の文字の最大の幅(これより長い名前は折り返す)。レーンが列の幅に入らなければ、狭い幅から順に試す
 * (折り返して箱を細くすれば、レーンを並べたまま列に入る。縮めて表示すると図の文字が本文より小さくなる)
 */
const FITS = [
  { max: rem(11), pad: rem(1.25), min: rem(10) },
  { max: rem(9), pad: rem(1.25), min: rem(10) },
  { max: rem(7.5), pad: rem(1), min: rem(7) },
  { max: rem(6), pad: rem(0.75), min: rem(6) },
  { max: rem(4.5), pad: rem(0.5), min: rem(5) },
]
type Fit = (typeof FITS)[number]
const ACT_PX = rem(0.75)
const ACT_PY = rem(0.5)
// 折り返すときは行の長さをそろえる(「注文を確定す / る」のように1字だけ次の行に落ちると読みにくい)
const ACT_TEXT = "text-sm font-medium leading-snug text-ink text-center text-balance whitespace-normal wrap-anywhere"
const PILL_H = rem(1.375)
/** 添付した図の印(AttachMark)の行の高さ。手順の名前の下に置く */
const ATTACH_H = rem(1.5)
/** 分岐・合流の菱形(条件の文がないとき)の大きさ */
const DIAMOND = rem(2)
/** 並列の棒の太さと、つながる手順の外へはみ出す長さ */
const BAR = rem(0.375)
const BAR_OVER = rem(1.25)
const START = rem(1.25)
const END = rem(1.5)
/** 同じ段の同じレーンに並ぶ手順の間(レーンの内側の余白(線の通り道)と最小の幅は FITS) */
const SLOT_GAP = rem(1.25)
/** レーンの見出しの帯の高さ(縦に流すとき) */
const HEAD = rem(2.25)
/** 段の間の基本の幅と、同じ段の間を通る横の線どうしの間 */
const GAP = rem(2)
const LANE_STEP = rem(0.5)
const LABEL_H = rem(1.25)
const LABEL_PAD = rem(0.5)
/** 時刻・時間の条件(timer)の時計の印の大きさと、後ろの文字との間 */
const CLOCK = FONT.fine
const CLOCK_GAP = 2
/** 線の札の文字: 時刻の条件と分岐の条件を1つの札に並べる(時刻の条件は時計の印を頭に付けて見分ける) */
const edgeText = (e: Activity["edges"][number]) => [e.timer, e.label].filter(Boolean).join(" ")
const edgeLabelWidth = (e: Activity["edges"][number]) => textWidth(edgeText(e), FONT.fine, 600) + LABEL_PAD + (e.timer ? CLOCK + CLOCK_GAP : 0)
/** 線と、通り道の判定で避ける箱との間 */
const CLEAR = rem(0.5)

type Kind = ActivityNode["kind"]
const isBar = (k: Kind) => k === "fork" || k === "join"

/** 置いた手順。u はレーンを並べる向き、v は流れの向き(縦に流すなら u が横・v が縦) */
type Placed = { n: ActivityNode; lane: number; row: number; cu: number; u0: number; u1: number; v0: number; v1: number; w: number; h: number; text: string }
type Laid = {
  width: number
  height: number
  dir: Aim["dir"]
  lanes: { id: string; name: string; rect: Rect; head: Rect }[]
  nodes: (Placed & { rect: Rect })[]
  edges: { i: number; from: string; to: string; pts: Pt[]; label?: { text: string; clock: boolean } & Rect; change?: Activity["edges"][number]["change"] }[]
}

/** 手順の画面での大きさ(幅・高さ)。並列の棒は配置のあとで長さを決める */
function size(n: ActivityNode, max: number, titles: (id: string) => string): { w: number; h: number; text: string } {
  const text = n.label ?? (n.kind === "action" || n.kind === "decision" ? n.id : "")
  if (n.kind === "start") return { w: START, h: START, text }
  if (n.kind === "end") return { w: END, h: END, text }
  if (isBar(n.kind)) return { w: 0, h: BAR, text }
  if ((n.kind === "decision" || n.kind === "merge") && !text) return { w: DIAMOND, h: DIAMOND, text }
  const marks = (n.attach ?? []).reduce((w, id) => w + attachWidth(titles(id)) + rem(0.25), 0)
  const inner = Math.max(marks, Math.min(max, textWidth(text, FONT.sm, 500) + 2))
  const th = measureText(text, inner, ACT_TEXT) + (n.change ? PILL_H : 0) + (marks ? ATTACH_H : 0)
  // 条件の文のある分岐は、左右の尖った六角形にする(菱形に文を入れると、文の倍の大きさになる)
  const px = n.kind === "decision" || n.kind === "merge" ? ACT_PX + rem(1) : ACT_PX
  return { w: Math.ceil(inner + 2 * px + 2), h: Math.ceil(th + 2 * ACT_PY + 2), text }
}

/** 書いた順の深さ優先で、たどっている途中の手順へ戻る線(繰り返し)を見つける。残りの線で段を決める */
function backEdges(a: Activity): Set<number> {
  const out = new Map(a.nodes.map((n) => [n.id, a.edges.map((e, i) => ({ e, i })).filter(({ e }) => e.from === n.id)]))
  const back = new Set<number>()
  const state = new Map<string, "open" | "done">()
  const visit = (id: string) => {
    state.set(id, "open")
    for (const { e, i } of out.get(id) ?? []) {
      if (state.get(e.to) === "open") back.add(i)
      else if (!state.has(e.to)) visit(e.to)
    }
    state.set(id, "done")
  }
  const roots = [...a.nodes.filter((n) => n.kind === "start"), ...a.nodes.filter((n) => !a.edges.some((e) => e.to === n.id)), ...a.nodes]
  for (const n of roots) if (!state.has(n.id)) visit(n.id)
  return back
}

function layout(a: Activity, dir: Aim["dir"], { max, pad, min }: Fit, titles: (id: string) => string): Laid {
  const down = dir === "DOWN"
  const ids = new Set(a.nodes.map((n) => n.id))
  const edges = a.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  const back = backEdges({ ...a, edges })
  const fwd = edges.filter((_, i) => !back.has(i))
  // 段: 始まりからの最長の道のり
  const rank = new Map(a.nodes.map((n) => [n.id, 0]))
  const indeg = new Map(a.nodes.map((n) => [n.id, fwd.filter((e) => e.to === n.id).length]))
  const queue = a.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id)
  while (queue.length) {
    const id = queue.shift()!
    for (const e of fwd.filter((x) => x.from === id)) {
      rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1))
      indeg.set(e.to, indeg.get(e.to)! - 1)
      if (indeg.get(e.to) === 0) queue.push(e.to)
    }
  }
  // 並列の棒は、同じ段のほかの手順と別の行にする(棒はレーンにまたがるので、同じ行の手順と重なる)
  const ranks = [...new Set(rank.values())].sort((x, y) => x - y)
  const rowOf = new Map<string, number>()
  let row = 0
  for (const r of ranks) {
    const at = a.nodes.filter((n) => rank.get(n.id) === r)
    const plain = at.filter((n) => !isBar(n.kind))
    const bars = at.filter((n) => isBar(n.kind))
    if (plain.length) plain.forEach((n) => rowOf.set(n.id, row))
    if (plain.length && bars.length) row++
    bars.forEach((n) => rowOf.set(n.id, row))
    row++
  }
  const rows = row
  // レーン: 書いたレーン。書いていない始まり・終わり・棒は、つながる手順のレーン
  const laneIdx = new Map(a.lanes.map((l, i) => [l.id, i]))
  const laneOf = new Map<string, number>()
  const near = (id: string, seen = new Set<string>()): number | undefined => {
    const n = a.nodes.find((x) => x.id === id)!
    if (n.lane && laneIdx.has(n.lane)) return laneIdx.get(n.lane)
    seen.add(id)
    const next = n.kind === "end" || n.kind === "join" ? edges.filter((e) => e.to === id).map((e) => e.from) : edges.filter((e) => e.from === id).map((e) => e.to)
    const other = n.kind === "end" || n.kind === "join" ? edges.filter((e) => e.from === id).map((e) => e.to) : edges.filter((e) => e.to === id).map((e) => e.from)
    for (const m of [...next, ...other]) if (!seen.has(m)) {
      const l = near(m, seen)
      if (l !== undefined) return l
    }
    return undefined
  }
  for (const n of a.nodes) laneOf.set(n.id, near(n.id) ?? 0)

  const sizes = new Map(a.nodes.map((n) => [n.id, size(n, max, titles)]))
  // u はレーンを並べる向きの大きさ、v は流れの向きの大きさ
  const cross = (id: string) => (down ? sizes.get(id)!.w : sizes.get(id)!.h)
  const main = (id: string) => (down ? sizes.get(id)!.h : sizes.get(id)!.w)
  const slots = (lane: number, r: number) => a.nodes.filter((n) => !isBar(n.kind) && laneOf.get(n.id) === lane && rowOf.get(n.id) === r)
  const laneName = (i: number) => a.lanes[i].name ?? a.lanes[i].id
  const headMain = down ? HEAD : Math.max(...a.lanes.map((_, i) => textWidth(laneName(i), FONT.sm, 600))) + 2 * pad
  const laneSize = a.lanes.map((_, i) => {
    const inner = Math.max(0, ...Array.from({ length: rows }, (_, r) => slots(i, r).reduce((s, n, k) => s + cross(n.id) + (k ? SLOT_GAP : 0), 0)))
    return Math.max(min, inner + 2 * pad, down ? textWidth(laneName(i), FONT.sm, 600) + 2 * pad : HEAD + rem(1))
  })
  const laneStart = laneSize.map((_, i) => laneSize.slice(0, i).reduce((s, x) => s + x, 0))
  const total = laneSize.reduce((s, x) => s + x, 0)
  // レーンの中の位置(u)
  const placed = new Map<string, Placed>()
  for (let i = 0; i < a.lanes.length; i++)
    for (let r = 0; r < rows; r++) {
      const ns = slots(i, r)
      const span = ns.reduce((s, n, k) => s + cross(n.id) + (k ? SLOT_GAP : 0), 0)
      let u = laneStart[i] + (laneSize[i] - span) / 2
      for (const n of ns) {
        placed.set(n.id, { n, lane: i, row: r, cu: u + cross(n.id) / 2, u0: u, u1: u + cross(n.id), v0: 0, v1: 0, ...sizes.get(n.id)! })
        u += cross(n.id) + SLOT_GAP
      }
    }
  // 並列の棒: つながる手順(fork は行き先、join は来る元)の中心と自分のレーンの中心にまたがる
  for (const n of a.nodes.filter((x) => isBar(x.kind))) {
    const others = (n.kind === "fork" ? edges.filter((e) => e.from === n.id).map((e) => e.to) : edges.filter((e) => e.to === n.id).map((e) => e.from)).map((id) => placed.get(id)?.cu ?? laneStart[laneOf.get(id)!] + laneSize[laneOf.get(id)!] / 2)
    const own = laneStart[laneOf.get(n.id)!] + laneSize[laneOf.get(n.id)!] / 2
    const u0 = Math.min(own, ...others) - BAR_OVER
    const u1 = Math.max(own, ...others) + BAR_OVER
    placed.set(n.id, { n, lane: laneOf.get(n.id)!, row: rowOf.get(n.id)!, cu: (u0 + u1) / 2, u0, u1, v0: 0, v1: 0, w: 0, h: BAR, text: sizes.get(n.id)!.text })
  }
  const P = (id: string) => placed.get(id)!
  // 線の端: 出る所は箱の下(流れの向きの先)、入る所は箱の上。棒は相手の手順の中心にそろえる
  const clampTo = (p: Placed, u: number) => Math.max(p.u0 + rem(0.375), Math.min(p.u1 - rem(0.375), u))
  const outU = (e: (typeof edges)[number]) => (isBar(P(e.from).n.kind) ? clampTo(P(e.from), P(e.to).cu) : P(e.from).cu)
  const inU = (e: (typeof edges)[number]) => (isBar(P(e.to).n.kind) ? clampTo(P(e.to), P(e.from).cu) : P(e.to).cu)

  // 段の間を通る横の線の組。出る線は元ごと、遠くから入る線は行き先ごとにまとめ(同じ元から分かれる線は幹を共有する)、組ごとに高さをずらす
  const labelMain = (e: Activity["edges"][number]) => (down ? LABEL_H : edgeLabelWidth(e))
  const isBack = (i: number) => back.has(i)
  const jump = (i: number) => rowOf.get(edges[i].to)! - rowOf.get(edges[i].from)!
  const gapGroups = Array.from({ length: rows + 1 }, () => new Map<string, number>())
  const gapLabel = Array<number>(rows + 1).fill(0)
  edges.forEach((e, i) => {
    const r = rowOf.get(e.from)!
    const g = gapGroups[r + 1]
    if (!g.has(`o:${e.from}`)) g.set(`o:${e.from}`, g.size)
    if (e.label || e.timer) gapLabel[r + 1] = Math.max(gapLabel[r + 1], labelMain(e))
    if (isBack(i) || jump(i) > 1) {
      const t = rowOf.get(e.to)!
      const g2 = gapGroups[t]
      if (!g2.has(`i:${e.to}`)) g2.set(`i:${e.to}`, g2.size)
    }
  })
  const gapSize = gapGroups.map((g, k) => GAP + Math.max(0, g.size - 1) * LANE_STEP + (gapLabel[k] ? gapLabel[k] + rem(0.5) : 0))
  // 行の位置(v)
  const rowMain = Array.from({ length: rows }, (_, r) => Math.max(0, ...a.nodes.filter((n) => rowOf.get(n.id) === r).map((n) => (isBar(n.kind) ? BAR : main(n.id)))))
  const rowTop: number[] = []
  let v = headMain + gapSize[0]
  for (let r = 0; r < rows; r++) {
    rowTop.push(v)
    v += rowMain[r] + gapSize[r + 1]
  }
  const totalMain = v
  for (const p of placed.values()) {
    const m = isBar(p.n.kind) ? BAR : main(p.n.id)
    p.v0 = rowTop[p.row] + (rowMain[p.row] - m) / 2
    p.v1 = p.v0 + m
  }
  /** 段 r の後ろの間で、組 key の横の線の高さ */
  const gapLine = (r: number, key: string) => {
    const g = gapGroups[r + 1]
    const start = r < 0 ? headMain : rowTop[r] + rowMain[r]
    return start + GAP / 2 + (g.get(key) ?? 0) * LANE_STEP
  }

  // 線を通す縦の通り道(u)が空いているか: 段 r0〜r1 の箱(端の箱は除く)と、すでに通した線から離れているか
  const used: { u: number; a: number; b: number }[] = []
  const free = (u: number, va: number, vb: number, skip: Set<string>) =>
    [...placed.values()].every((p) => skip.has(p.n.id) || p.v1 + CLEAR < Math.min(va, vb) || p.v0 - CLEAR > Math.max(va, vb) || u < p.u0 - CLEAR || u > p.u1 + CLEAR) &&
    used.every((x) => Math.abs(x.u - u) >= LANE_STEP - 0.5 || x.b < Math.min(va, vb) || x.a > Math.max(va, vb))
  /** inOrder: prefer を書いた順に試す(書かなければ、空いた所のうち prefer[0] に近い所) */
  const channel = (prefer: number[], va: number, vb: number, skip: Set<string>, inOrder = false) => {
    const bounds = [0, ...laneStart.slice(1), total]
    const cands = [
      ...prefer,
      ...bounds.flatMap((b) => [1, 2, 3, 4].flatMap((k) => [b + k * LANE_STEP, b - k * LANE_STEP])).filter((u) => u > 0 && u < total),
    ]
    const near = cands.filter((u) => free(u, va, vb, skip)).sort((x, y) => Math.abs(x - prefer[0]) - Math.abs(y - prefer[0]))
    const ok = inOrder ? [...prefer.filter((u) => free(u, va, vb, skip)), ...near] : near
    // どこも空かなければ図の右の外を回る
    const u = ok[0] ?? total + LANE_STEP * (1 + used.filter((x) => x.u > total).length)
    used.push({ u, a: Math.min(va, vb), b: Math.max(va, vb) })
    return u
  }

  /**
   * 分岐(decision)の枝の出口。枝が段の間の1本の横の線を共有すると、どの条件の札がどの枝のものか読めないので、枝ごとに出口を分ける。
   * 行き先がいちばん真下に近い枝は下の辺から、それより手前(左・上)の枝は手前の角から、先の枝は先の角から出す(角から出る枝はそれぞれ1本まで)。
   * 角から出る枝は、角から行き先の真上(真横)まで進んで行き先へ下りる
   */
  const exits = new Map<number, "lo" | "hi">()
  for (const d of placed.values()) {
    if (d.n.kind !== "decision") continue
    const outs = edges.map((e, i) => ({ e, i })).filter(({ e, i }) => e.from === d.n.id && !isBack(i))
    if (outs.length < 2) continue
    const mid = outs.reduce((b, x) => (Math.abs(inU(x.e) - d.cu) < Math.abs(inU(b.e) - d.cu) ? x : b))
    const lo = outs.filter((x) => inU(x.e) < inU(mid.e)).sort((x, y) => inU(x.e) - inU(y.e))
    const hi = outs.filter((x) => inU(x.e) > inU(mid.e)).sort((x, y) => inU(y.e) - inU(x.e))
    if (lo.length) exits.set(lo[0].i, "lo")
    if (hi.length) exits.set(hi[0].i, "hi")
  }
  /** 角から行き先までの道に、ほかの箱がないか(横へ進む所は同じ段の箱、下りる所は通り道の判定) */
  const sideFree = (f: Placed, t: Placed, u0: number, eu: number, v: number) =>
    [...placed.values()].every((p) => p === f || p === t || p.v1 + CLEAR < v || p.v0 - CLEAR > v || Math.max(u0, eu) < p.u0 - CLEAR || Math.min(u0, eu) > p.u1 + CLEAR) && free(eu, v, t.v0, new Set([f.n.id, t.n.id]))

  const routed = edges.map((e, i) => {
    const f = P(e.from), t = P(e.to)
    const su = outU(e), eu = inU(e)
    const s = { u: su, v: f.v1 }, end = { u: eu, v: t.v0 }
    const y1 = gapLine(f.row, `o:${e.from}`)
    let pts: { u: number; v: number }[]
    const side = exits.get(i)
    const corner = side && { u: side === "lo" ? f.u0 : f.u1, v: (f.v0 + f.v1) / 2 }
    if (corner && sideFree(f, t, corner.u, eu, corner.v)) {
      used.push({ u: eu, a: corner.v, b: t.v0 })
      return { e, i, pts: [corner, { u: eu, v: corner.v }, end], y1, side }
    }
    if (!isBack(i) && jump(i) === 1) pts = [s, { u: su, v: y1 }, { u: eu, v: y1 }, end]
    else {
      const y2 = gapLine(t.row - 1, `i:${e.to}`)
      const skip = new Set([e.from, e.to])
      // 先へ飛ぶ線は行き先の真上か元の真下を先に試す。戻る線は図の外側(2つの箱に近い側の端)の通り道を先に試す
      // (2つの箱の間を通すと、その間で分かれる枝の横の線と交わり、枝の条件の札にも重なる)
      const outer = (f.cu + t.cu) / 2 < total / 2
      const edge = [1, 2, 3, 4].map((k) => (outer ? k * LANE_STEP : total - k * LANE_STEP))
      // 外側が空いていなければ、2つの箱の内側の脇(戻る線の縦の道は2つの箱の段をまたぐので、2つの箱も避ける)
      const beside = outer ? Math.min(f.u0, t.u0) - LANE_STEP : Math.max(f.u1, t.u1) + LANE_STEP
      const inside = outer ? Math.max(f.u1, t.u1) + LANE_STEP : Math.min(f.u0, t.u0) - LANE_STEP
      const uc = isBack(i) ? channel([beside, ...edge, inside, inside + (outer ? 1 : -1) * LANE_STEP], y1, y2, new Set(), true) : channel([eu, su], y1, y2, skip)
      pts = [s, { u: su, v: y1 }, { u: uc, v: y1 }, { u: uc, v: y2 }, { u: eu, v: y2 }, end]
    }
    // 同じ点の続き・まっすぐ続く点を除く
    const clean = pts.filter((p, k) => k === 0 || p.u !== pts[k - 1].u || p.v !== pts[k - 1].v)
    const simple = clean.filter((p, k) => k === 0 || k === clean.length - 1 || !((clean[k - 1].u === p.u && p.u === clean[k + 1].u) || (clean[k - 1].v === p.v && p.v === clean[k + 1].v)))
    return { e, i, pts: simple, y1, side: undefined }
  })
  const width = Math.ceil(down ? Math.max(total, ...used.map((x) => x.u + LANE_STEP)) : totalMain)
  const height = Math.ceil(down ? totalMain : Math.max(total, ...used.map((x) => x.u + LANE_STEP)))
  const xy = (p: { u: number; v: number }): Pt => (down ? { x: p.u, y: p.v } : { x: p.v, y: p.u })
  const rect = (u0: number, u1: number, v0: number, v1: number): Rect => (down ? { x: u0, y: v0, w: u1 - u0, h: v1 - v0 } : { x: v0, y: u0, w: v1 - v0, h: u1 - u0 })
  return {
    width,
    height,
    dir,
    lanes: a.lanes.map((l, i) => ({ id: l.id, name: laneName(i), rect: rect(laneStart[i], laneStart[i] + laneSize[i], 0, totalMain), head: rect(laneStart[i], laneStart[i] + laneSize[i], 0, headMain) })),
    nodes: [...placed.values()].map((p) => ({ ...p, rect: rect(p.u0, p.u1, p.v0, p.v1) })),
    edges: routed.map(({ e, i, pts, y1, side }) => {
      const w = edgeLabelWidth(e)
      // 条件の札。分岐の枝は出口のすぐ外: 角から出る枝は角の外の線の上(縦に流すなら線の上、横に流すなら線の右)、下の辺から出る枝は
      // 線が曲がる向きと反対の脇(曲がった先の横の線に重ねない)。ほかの線は、行き先へ向かう線の脇(縦に流すなら右、横に流すなら下)の、
      // 段の間の横の線のすぐ先
      const [s, last] = [pts[0], pts[pts.length - 1]]
      const bottom = !side && [...exits.keys()].some((k) => edges[k].from === e.from)
      const after = last.u <= s.u
      const pt = xy({ u: pts.length > 2 ? pts[2].u : s.u, v: y1 })
      const at = side
        ? down
          ? { x: side === "lo" ? s.u - rem(0.25) - w : s.u + rem(0.25), y: s.v - LABEL_H - rem(0.125) }
          : { x: s.v + rem(0.25), y: side === "lo" ? s.u - rem(0.25) - LABEL_H : s.u + rem(0.25) }
        : bottom
          ? down
            ? { x: after ? s.u + rem(0.25) : s.u - rem(0.25) - w, y: s.v + rem(0.125) }
            : { x: s.v + rem(0.25), y: after ? s.u + rem(0.25) : s.u - rem(0.25) - LABEL_H }
          : { x: pt.x + rem(0.25), y: pt.y + rem(0.125) }
      const label = e.label || e.timer ? { text: edgeText(e), clock: !!e.timer, ...at, w, h: LABEL_H } : undefined
      return { i, from: e.from, to: e.to, pts: pts.map(xy), label, change: e.change }
    }),
  }
}

const HALO = { stroke: "var(--color-panel)", strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const

function NodeView({ p }: { p: Laid["nodes"][number] }) {
  const views = useSpecData().model.spec.views
  const n = p.n
  const tone = n.change === "new" ? "text-new" : n.change === "removed" ? "text-err" : n.change === "modified" ? "text-mod" : "text-ink"
  if (n.kind === "start") return <div className={cn("size-full rounded-full bg-current", tone)} />
  if (n.kind === "end")
    return (
      <div className={cn("grid size-full place-items-center rounded-full border-2 border-current", tone)}>
        <div className="size-[60%] rounded-full bg-current" />
      </div>
    )
  if (isBar(n.kind)) return <div className={cn("size-full rounded-sm bg-current", tone)} />
  if (!p.text)
    return (
      <svg aria-hidden="true" width={p.w} height={p.h} className="block">
        <path d={`M${p.w / 2},1 L${p.w - 1},${p.h / 2} L${p.w / 2},${p.h - 1} L1,${p.h / 2} Z`} className={cn("fill-raised", n.change ? tone : "text-line-2")} stroke="currentColor" strokeWidth={1.5} />
      </svg>
    )
  const label = (
    <span className="grid justify-items-center gap-0.5">
      <span className={cn(ACT_TEXT, n.change === "removed" && STRUCK)}>{p.text}</span>
      {n.change && <Change change={n.change} />}
      {n.attach?.length ? (
        <span className="flex items-end gap-1" style={{ height: ATTACH_H }}>
          {n.attach.map((id) => (
            <AttachMark key={id} id={id} title={viewTitle(views, id)} />
          ))}
        </span>
      ) : null}
    </span>
  )
  if (n.kind === "decision" || n.kind === "merge") {
    const k = rem(1)
    return (
      <div className="relative grid size-full place-items-center" style={{ paddingInline: ACT_PX + k }}>
        <svg aria-hidden="true" width={p.w} height={p.h} className="absolute inset-0">
          <path d={`M${k},1 L${p.w - k},1 L${p.w - 1},${p.h / 2} L${p.w - k},${p.h - 1} L${k},${p.h - 1} L1,${p.h / 2} Z`} className={cn("fill-raised", n.change ? tone : "text-line-2")} stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
        </svg>
        <span className="relative">{label}</span>
      </div>
    )
  }
  return (
    <div className={cn("grid size-full place-items-center rounded-lg border bg-raised shadow-xs", BOX_TONE(n.change))} style={{ paddingInline: ACT_PX }}>
      {label}
    </div>
  )
}

/** アクティビティ図(```devview <id>)。列の幅に入る向き(レーンを列に並べて縦に流すか、行に並べて横に流すか)を選ぶ */
export function ActivityDiagram({ a }: { a: Activity }) {
  const fonts = useFontsVersion()
  const views = useSpecData().model.spec.views
  const { ref, laid, wide, hold, onSettle, onMove } = useFitLayout(`${JSON.stringify(a)}:${fonts}`, async (aim) => {
    await document.fonts?.ready
    const tries = FITS.map((f) => layout(a, aim.dir, f, (id) => viewTitle(views, id)))
    return tries.find((l) => l.width <= aim.width - 48) ?? tries.reduce((x, y) => (y.width < x.width ? y : x))
  })
  // 配置を計算している間の枠。画像にするときは、この印がなくなるまで待つ(lib/capture)
  if (!laid) return <div ref={ref} data-capture-busy className="h-60 rounded-xl border border-line bg-panel" />
  const down = laid.dir === "DOWN"
  return (
    <div ref={ref}>
      <ZoomPane width={laid.width} height={laid.height} label="アクティビティ図" wide={wide} hold={hold} onMove={onMove} onSettle={onSettle}>
        <div data-activity={down ? "down" : "right"} className="relative" style={{ width: laid.width, height: laid.height }}>
          {laid.lanes.map((l, i) => (
            <div key={l.id} data-lane={l.id} className={cn("absolute border-line", i % 2 ? "bg-soft/50" : "", i > 0 && (down ? "border-l" : "border-t"))} style={{ left: l.rect.x, top: l.rect.y, width: l.rect.w, height: l.rect.h }}>
              <div data-lane-head className={cn("absolute flex items-center justify-center border-line text-sm font-semibold whitespace-nowrap", down ? "border-b" : "border-r")} style={{ left: 0, top: 0, width: l.head.w, height: l.head.h }}>
                {l.name}
              </div>
            </div>
          ))}
          <svg key={`${laid.width}x${laid.height}`} aria-hidden="true" width={laid.width} height={laid.height} className="absolute inset-0 animate-page-in overflow-visible motion-reduce:animate-none">
            {laid.edges.map((e) => {
              const m = endMark(e.pts, "end", "arrow")
              return (
                <g key={e.i} data-edge={e.i} data-from={e.from} data-to={e.to} data-change={e.change} className={e.change ? LINE_TONE[e.change] : "text-edge"}>
                  <path data-line d={roundedPath(e.pts, rem(0.5))} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray={e.change === "removed" ? "2 3" : undefined} />
                  {m && <path data-mark d={m.d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />}
                  {e.label && (
                    <>
                      {e.label.clock && (
                        <Clock data-timer x={e.label.x + LABEL_PAD / 2} y={e.label.y + (e.label.h - CLOCK) / 2} width={CLOCK} height={CLOCK} strokeWidth={2.5} className="text-ink" aria-label="時刻・時間の条件" />
                      )}
                      <text data-label x={e.label.x + LABEL_PAD / 2 + (e.label.clock ? CLOCK + CLOCK_GAP : 0)} y={e.label.y + e.label.h / 2} dominantBaseline="central" {...HALO} className="fill-muted-foreground text-fine font-semibold">
                        {e.label.text}
                      </text>
                    </>
                  )}
                </g>
              )
            })}
          </svg>
          {laid.nodes.map((p) => (
            <div key={p.n.id} data-node={p.n.id} data-act-kind={p.n.kind} data-in-lane={/* 並列の棒はレーンをまたぐので、どのレーンにも属さない */ p.n.kind === "fork" || p.n.kind === "join" ? undefined : a.lanes[p.lane]?.id} data-change={p.n.change} className="absolute" style={{ left: p.rect.x, top: p.rect.y, width: p.rect.w, height: p.rect.h }}>
              <NodeView p={p} />
            </div>
          ))}
        </div>
      </ZoomPane>
    </div>
  )
}
