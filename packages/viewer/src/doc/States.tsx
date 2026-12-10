import type { StateEdge } from "@shinaps/devview-schema"
import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js"
import { aimOptions, wireCost, type Aim } from "../lib/fit"
import { FONT, rem, textWidth } from "../lib/measure"
import { sectionPoints } from "../lib/path"
import type { Pt } from "../lib/geom"
import { useFitLayout, ZoomPane } from "../components/ZoomPane"

const elk = new ELK()
const NODE_H = rem(2.5)
const PAD_X = rem(2)
const LABEL_H = rem(1.25)
/** 同じ2つの状態の間の線どうしの、ラベルの縁どうしの間 */
const LANE_GAP = rem(0.75)
/** 図の外周の余白(曲げた線やラベルが枠に触れないように) */
const PAD = rem(0.75)
/** ラベルと、ほかのラベル・ほかの線・状態の箱との最小の間(接して見えると、どの線のラベルか読み違える) */
const STATE_LABEL_GAP = 4
/** 線の終わりの、矢じりの長さ。ほかの線のラベルでここを隠さない */
const TIP = rem(0.75)

/** きっかけのラベル。同じ向きの同じ2つの状態の間の線は1本にまとめるので、きっかけを行に並べる */
type Label = { lines: string[]; x: number; y: number; w: number; h: number }
/** 線を描く単位。書いた行のうち、from と to が同じものを1本にまとめたもの */
type Way = { from: string; to: string; lines: string[] }
/** dx・dy は、曲げた線やラベルが ELK の枠の左・上にはみ出す分のずらし(図全体をこの分だけ動かして描く) */
type Laid = { width: number; height: number; dx: number; dy: number; nodes: { id: string; x: number; y: number; w: number }[]; edges: { from: string; to: string; d: string; label?: Label }[] }

const labelWidth = (lines: string[]) => Math.max(0, ...lines.map((t) => textWidth(t, FONT.fine, 500))) + rem(0.75)
/** ラベルの2行目からの行の送り */
const LABEL_LINE = rem(1)
const labelHeight = (lines: string[]) => LABEL_H + Math.max(0, lines.length - 1) * LABEL_LINE

/**
 * 同じ向きの同じ2つの状態の間の線を1本にまとめる(RESERVED -> CANCELLING を PaymentFailed と「予約の期限切れ」の2行で書いたときなど)。
 * 2本の線を両側へ膨らませて描くと、外側の線が隣の状態の脇を回り、ほかの線とラベルに重なるため。行き先が同じなら、どのきっかけでも同じ遷移なので1本で読める
 */
function ways(edges: StateEdge[]): Way[] {
  const out = new Map<string, Way>()
  for (const e of edges) {
    const k = `${e.from}\u0000${e.to}`
    const w = out.get(k) ?? out.set(k, { from: e.from, to: e.to, lines: [] }).get(k)!
    if (e.label && !w.lines.includes(e.label)) w.lines.push(e.label)
  }
  return [...out.values()]
}

/** 3次ベジェの組(ELK の SPLINES)か折れ線の点列を、細かい点の並びにする(長さの中ほどを求めるため) */
function samples(pts: Pt[]): Pt[] {
  const [a, ...rest] = pts
  if (!a || rest.length % 3 !== 0) return pts
  const out = [a]
  for (let i = 0, p0 = a; i < rest.length; i += 3) {
    const [p1, p2, p3] = rest.slice(i, i + 3)
    for (let k = 1; k <= 24; k++) {
      const t = k / 24
      const u = 1 - t
      out.push({ x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y })
    }
    p0 = p3
  }
  return out
}

/** 点の並びの、長さで t(0〜1)の所 */
function along(line: Pt[], t: number): Pt {
  const seg = line.slice(1).map((p, i) => Math.hypot(p.x - line[i].x, p.y - line[i].y))
  let left = seg.reduce((a, s) => a + s, 0) * t
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] && seg[i] > 0) {
      const t = left / seg[i]
      return { x: line[i].x + (line[i + 1].x - line[i].x) * t, y: line[i].y + (line[i + 1].y - line[i].y) * t }
    }
    left -= seg[i]
  }
  return line[0] ?? { x: 0, y: 0 }
}

/** 箱の中心から向き d へ伸ばした線が、箱の縁と交わる所(線を箱の縁から出すため) */
function rim(c: Pt, hw: number, hh: number, d: Pt): Pt {
  const len = Math.hypot(d.x, d.y) || 1
  const [dx, dy] = [d.x / len, d.y / len]
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity)
  return { x: c.x + dx * t, y: c.y + dy * t }
}

/**
 * 状態の並び。最初の状態からの深さ優先で、戻る線(たどっている途中の状態へ戻る線)だけを逆向きと見なし、残りの線の向きに沿って並べる
 * (同じ順になれる所は書いた順)。ELK には書いた順を流れの向きとして渡すので、初めて出た順のままだと、先に終わりの状態
 * (PENDING -> CANCELLED)を書いただけで、後の CANCELLING -> CANCELLED が戻る線として上へ逆流し、無関係な状態の脇を回る
 */
function stateOrder(edges: Way[]): string[] {
  const names = [...new Set(edges.flatMap((e) => [e.from, e.to]))]
  const out = new Map(names.map((n) => [n, edges.filter((e) => e.from === n && e.to !== n).map((e) => e.to)]))
  const back = new Set<string>()
  const state = new Map<string, "open" | "done">()
  const visit = (n: string) => {
    state.set(n, "open")
    for (const m of out.get(n)!) {
      if (state.get(m) === "open") back.add(`${n}\u0000${m}`)
      else if (!state.has(m)) visit(m)
    }
    state.set(n, "done")
  }
  for (const n of names) if (!state.has(n)) visit(n)
  const fwd = edges.filter((e) => e.from !== e.to && !back.has(`${e.from}\u0000${e.to}`))
  const indeg = new Map(names.map((n) => [n, fwd.filter((e) => e.to === n).length]))
  const order: string[] = []
  while (order.length < names.length) {
    const next = names.find((n) => !order.includes(n) && indeg.get(n) === 0) ?? names.find((n) => !order.includes(n))!
    order.push(next)
    for (const e of fwd) if (e.from === next) indeg.set(e.to, indeg.get(e.to)! - 1)
  }
  return order
}

async function layout(written: StateEdge[], aim: Aim): Promise<Laid> {
  const edges = ways(written)
  const names = stateOrder(edges)
  const widest = Math.max(0, ...edges.map((e) => (e.lines.length ? labelWidth(e.lines) : 0)))
  const tallest = Math.max(0, ...edges.map((e) => (e.lines.length ? labelHeight(e.lines) : 0)))
  // 縦に流すとき、同じ段に並ぶ状態の間はラベルの半分の幅だけ空ける(1つの状態から分かれる線は、下の状態どうしが離れるほど早く分かれ、
  // 線の中ほどのラベルが横に並べる。詰めると、隣どうしのラベルが重なるか、矢じりの上に押し出される)
  const sideGap = aim.dir === "DOWN" ? Math.max(rem(1.75), widest / 2) : rem(1.75)
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      ...aimOptions(aim, Math.max(...names.map((n) => textWidth(n, FONT.sm, 600) + PAD_X)), sideGap),
      "elk.edgeRouting": "SPLINES",
      // ラベルは ELK に置かせず、線の中ほどに自分で置く(ELK の inline のラベルは段の間の1列に並び、どの線のものか読めない)。
      // その分、横に流すときは段の間をいちばん長いラベルが線の上に乗る幅だけ空ける
      // 縦に流すときは、同じ状態から分かれる線のラベルが横に並びきらなくても上下にずらして置けるよう、いちばん高いラベルの上下に1行のラベルが入る高さを空ける
      "elk.layered.spacing.nodeNodeBetweenLayers": String(Math.max(rem(4.5), aim.dir === "DOWN" ? tallest + 2 * (LABEL_H + 2 * STATE_LABEL_GAP) : widest + rem(2))),
      "elk.spacing.nodeNode": String(sideGap),
      // 段をまたぐ線は、状態の箱からラベルの半分の幅より離して通す(縦に流すとラベルは線をまたいで横に広がるので、近いと
      // その線のラベルが隣の箱に、隣の線のラベルがその線にかかる)
      ...(aim.dir === "DOWN" ? { "elk.spacing.edgeNode": String(widest / 2 + STATE_LABEL_GAP * 2) } : {}),
      // 書いた順を流れの向きとして読む: 先に書いた状態から後の状態へが順向き、逆は戻る線。
      // 最初に書いた状態(始まり)を先頭の段に置く(既定の判断だと、戻る線の多い状態が先頭に来て、始まりが中段に埋もれる)
      "elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.padding": `[top=${PAD},left=${PAD},bottom=${PAD},right=${PAD}]`,
    },
    children: names.map((n, i) => ({ id: n, width: textWidth(n, FONT.sm, 600) + PAD_X, height: NODE_H, layoutOptions: i === 0 ? { "elk.layered.layering.layerConstraint": "FIRST" } : undefined })),
    edges: edges.map((e, i) => ({ id: `e${i}`, sources: [e.from], targets: [e.to] })),
  }
  const out = await elk.layout(graph)
  const nodes = (out.children ?? []).map((n) => ({ id: n.id, x: n.x ?? 0, y: n.y ?? 0, w: n.width ?? 0 }))
  const at = new Map(nodes.map((n) => [n.id, n]))
  const center = (id: string) => {
    const n = at.get(id)!
    return { x: n.x + n.w / 2, y: n.y + NODE_H / 2 }
  }
  // 同じ2つの状態の間の線(向きは問わない)を組にする。2本以上の組は重ならないよう、両側へ曲げて離す
  const pair = (e: Way) => [e.from, e.to].sort().join("\u0000")
  const groups = new Map<string, number[]>()
  edges.forEach((e, i) => e.from !== e.to && groups.set(pair(e), [...(groups.get(pair(e)) ?? []), i]))
  const offset = new Map<number, number>()
  for (const g of groups.values()) {
    if (g.length < 2) continue
    const [a, b] = pair(edges[g[0]]).split("\u0000").map(center)
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len }
    // 線と直角の向きに測ったラベルの半分の幅。隣の線のラベルどうしが重ならない間隔で並べ、組の真ん中を2つの状態を結ぶ直線に合わせる
    const half = g.map((i) => (edges[i].lines.length ? (Math.abs(n.x) * labelWidth(edges[i].lines)) / 2 + (Math.abs(n.y) * labelHeight(edges[i].lines)) / 2 : rem(0.25)))
    const pos = [0]
    for (let k = 1; k < g.length; k++) pos.push(pos[k - 1] + half[k - 1] + half[k] + LANE_GAP)
    const mid = (pos[0] + pos.at(-1)!) / 2
    g.forEach((i, k) => offset.set(i, pos[k] - mid))
  }
  const laidEdges = edges.map((e, i) => {
    const o = offset.get(i)
    let line: Pt[]
    let d: string
    if (o === undefined) {
      const s = out.edges?.[i]?.sections?.[0]
      line = s ? sectionPoints(s) : []
      d = pathOf(line)
      line = samples(line)
    } else {
      // 2つの状態の中心を結ぶ直線の中点から、直角の向きへ o だけずらした所を通る2次ベジェにする(o が 0 なら直線)
      const [a, b] = [center(e.from), center(e.to)]
      const [p, q] = pair(e).split("\u0000").map(center)
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
      const m = { x: (a.x + b.x) / 2 + (-(q.y - p.y) / len) * o, y: (a.y + b.y) / 2 + ((q.x - p.x) / len) * o }
      const hw = (id: string) => at.get(id)!.w / 2
      const s = rim(a, hw(e.from), NODE_H / 2, { x: m.x - a.x, y: m.y - a.y })
      const t = rim(b, hw(e.to), NODE_H / 2, { x: m.x - b.x, y: m.y - b.y })
      // 曲線の t=0.5 の点が m を通る制御点(2次ベジェの中点は (始点 + 2×制御点 + 終点) / 4)
      const c = { x: (4 * m.x - s.x - t.x) / 2, y: (4 * m.y - s.y - t.y) / 2 }
      d = `M${s.x},${s.y} Q${c.x},${c.y} ${t.x},${t.y}`
      line = Array.from({ length: 25 }, (_, k) => {
        const u = k / 24
        return { x: (1 - u) * (1 - u) * s.x + 2 * (1 - u) * u * c.x + u * u * t.x, y: (1 - u) * (1 - u) * s.y + 2 * (1 - u) * u * c.y + u * u * t.y }
      })
    }
    return { d, line }
  })
  // ラベルは、その線の長さの中ほどに置く(どの線のきっかけかを、線に乗っている位置で読めるように)。
  // 中ほどがほかのラベル・ほかの線・状態の箱・矢じりに STATE_LABEL_GAP より近ければ、自分の線に乗せたまま前後へずらす。
  // どこも空かなければ、ぶつかる点の一番少ない所にする
  type Box = { x: number; y: number; w: number; h: number }
  const boxes: Box[] = nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: NODE_H }))
  const near = (b: Box, p: Pt) => p.x > b.x - STATE_LABEL_GAP && p.x < b.x + b.w + STATE_LABEL_GAP && p.y > b.y - STATE_LABEL_GAP && p.y < b.y + b.h + STATE_LABEL_GAP
  const touch = (a: Box, b: Box) => a.x < b.x + b.w + STATE_LABEL_GAP && b.x < a.x + a.w + STATE_LABEL_GAP && a.y < b.y + b.h + STATE_LABEL_GAP && b.y < a.y + a.h + STATE_LABEL_GAP
  // 矢じりは線の終わりの TIP の長さ。自分の線のラベルでも隠さない
  const tips = laidEdges.map((e) => {
    const end = e.line.at(-1)
    return end ? e.line.filter((p) => Math.hypot(p.x - end.x, p.y - end.y) <= TIP) : []
  })
  // 線の長さの 50% から、前後へ 4% ずつ 14%〜86% まで
  const ts = [0.5, ...Array.from({ length: 9 }, (_, k) => [0.5 - (k + 1) * 0.04, 0.5 + (k + 1) * 0.04]).flat()]
  const placeAll = (order: number[]) => {
    const placed: Box[] = []
    const labels: (Label | undefined)[] = edges.map(() => undefined)
    let cost = 0
    for (const i of order) {
      const e = edges[i]
      if (!e.lines.length) continue
      const w = labelWidth(e.lines)
      const lh = labelHeight(e.lines)
      const others = laidEdges.flatMap((o, j) => (j === i ? tips[j] : o.line))
      let best: { b: Box; n: number } | undefined
      for (const t of ts) {
        const c = along(laidEdges[i].line, t)
        const b = { x: c.x - w / 2, y: c.y - lh / 2, w, h: lh }
        const n = placed.filter((o) => touch(b, o)).length * 1000 + boxes.filter((o) => touch(b, o)).length * 1000 + others.filter((p) => near(b, p)).length
        if (!best || n < best.n) best = { b, n }
        if (n === 0) break
      }
      placed.push(best!.b)
      cost += best!.n
      labels[i] = { lines: e.lines, x: best!.b.x, y: best!.b.y, w, h: lh }
    }
    return { labels, cost }
  }
  // 先に置いたラベルが後のラベルの置き場所をふさぐことがあるので、置く順を何通りか試し、ぶつかりの一番少ないものにする
  //(大きい順・小さい順・書いた順・その逆。ラベルは多くても十数個なので、全部試しても軽い)
  const size = (i: number) => labelWidth(edges[i].lines) * labelHeight(edges[i].lines)
  const idx = edges.map((_, i) => i)
  const orders = [[...idx].sort((p, q) => size(q) - size(p)), [...idx].sort((p, q) => size(p) - size(q)), idx, [...idx].reverse()]
  let labels: (Label | undefined)[] = []
  let least = Infinity
  for (const o of orders) {
    const r = placeAll(o)
    if (r.cost < least) [labels, least] = [r.labels, r.cost]
    if (least === 0) break
  }
  const laid = laidEdges.map((e, i) => ({ ...e, label: labels[i] }))
  // 曲げた線とラベルが ELK の枠からはみ出す分だけ、図を広げてずらす
  const xs = [0, out.width ?? 0, ...laid.flatMap((e) => [...e.line.map((p) => p.x), ...(e.label ? [e.label.x - PAD, e.label.x + e.label.w + PAD] : [])])]
  const ys = [0, out.height ?? 0, ...laid.flatMap((e) => [...e.line.map((p) => p.y), ...(e.label ? [e.label.y - PAD, e.label.y + e.label.h + PAD] : [])])]
  const dx = -Math.min(...xs)
  const dy = -Math.min(...ys)
  return { width: Math.max(...xs) + dx, height: Math.max(...ys) + dy, dx, dy, nodes, edges: laid.map(({ d, label }, i) => ({ from: edges[i].from, to: edges[i].to, d, label })) }
}

/** ELK の SPLINES の点列(始点・制御点の組・終点)を、3次ベジェの path にする。組にならない点列は折れ線で結ぶ */
function pathOf(pts: Pt[]) {
  if (pts.length < 2) return ""
  const [a, ...rest] = pts
  if (rest.length % 3 === 0) {
    let d = `M${a.x},${a.y}`
    for (let i = 0; i < rest.length; i += 3) d += ` C${rest[i].x},${rest[i].y} ${rest[i + 1].x},${rest[i + 1].y} ${rest[i + 2].x},${rest[i + 2].y}`
    return d
  }
  return `M${pts.map((p) => `${p.x},${p.y}`).join(" L")}`
}

/** SVG の道(d)の点の並び。曲線の制御点も点として拾う(読みやすさの目安には足りる) */
const pathPoints = (d: string): Pt[] => {
  const n = (d.match(/-?[\d.]+/g) ?? []).map(Number)
  return Array.from({ length: Math.floor(n.length / 2) }, (_, i) => ({ x: n[2 * i], y: n[2 * i + 1] }))
}

/**
 * 状態遷移図(```states)。状態を箱、きっかけを矢印のラベルにして左から右へ並べる。
 * 画面の状態・ジョブの状態・データの状態のように、「どの状態から何をするとどこへ行くか」を一目で見せる
 */
export function StateDiagram({ edges }: { edges: StateEdge[] }) {
  // edges は描くたびに新しい配列になるので、中身で比べる
  // 拡大縮小のあとに選び直すときは、線(SVG の道の点)の長さと曲がりで読みやすさを比べ、状態の箱の真ん中を目印にする
  const { ref, laid, wide, hold, onSettle, onMove } = useFitLayout(JSON.stringify(edges), (aim) => layout(edges, aim), {
    orient: true,
    cost: (l) => wireCost(l.edges.map((e) => pathPoints(e.d))),
    points: (l) => new Map(l.nodes.map((n) => [n.id, { x: n.x + l.dx + n.w / 2, y: n.y + l.dy + NODE_H / 2 }])),
  })
  if (!laid) return <div ref={ref} data-capture-busy className="h-40 rounded-xl border border-line bg-panel" />
  return (
    <div ref={ref}>
      <ZoomPane width={laid.width} height={laid.height} label="状態遷移図" wide={wide} hold={hold} onMove={onMove} onSettle={onSettle}>
      <svg role="img" aria-label={edges.map((e) => `${e.from} から ${e.to}${e.label ? `(${e.label})` : ""}`).join("、")} width={laid.width} height={laid.height} className="block max-w-none">
        <defs>
          <marker id="state-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground" />
          </marker>
        </defs>
        <g transform={`translate(${laid.dx},${laid.dy})`}>
        {/* 並べ直したときは、線と札を新しい配置で描き直して浮かび上がらせ、状態の箱は新しい位置へ動かす */}
        {laid.edges.map((e, i) => (
          <path key={`${i}:${laid.width}x${laid.height}`} data-state-edge={i} data-from={e.from} data-to={e.to} d={e.d} fill="none" className="animate-page-in stroke-muted-foreground motion-reduce:animate-none" strokeWidth={1.5} markerEnd="url(#state-arrow)" />
        ))}
        {laid.edges.map(
          (e, i) =>
            e.label && (
              <g key={`${i}:${laid.width}x${laid.height}`} data-state-label={i} className="animate-page-in motion-reduce:animate-none">
                <rect x={e.label.x} y={e.label.y} width={e.label.w} height={e.label.h} rx={4} className="fill-panel stroke-line" />
                {e.label.lines.map((t, k) => (
                  <text key={k} x={e.label!.x + e.label!.w / 2} y={e.label!.y + LABEL_H / 2 + k * LABEL_LINE} textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground text-fine font-medium">
                    {t}
                  </text>
                ))}
              </g>
            ),
        )}
        {laid.nodes.map((n) => (
          <g key={n.id} style={{ transform: `translate(${n.x}px, ${n.y}px)` }} className="transition-transform duration-300 motion-reduce:transition-none">
            <rect width={n.w} height={NODE_H} rx={NODE_H / 2} className="fill-raised stroke-line-2" strokeWidth={1.25} />
            <text x={n.w / 2} y={NODE_H / 2} textAnchor="middle" dominantBaseline="central" className="fill-ink text-sm font-semibold">
              {n.id}
            </text>
          </g>
        ))}
        </g>
      </svg>
    </ZoomPane>
    </div>
  )
}
