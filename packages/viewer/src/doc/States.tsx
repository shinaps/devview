import { panelClass } from "../components/parts"
import { STATE_EDGE_MARK, type StateEdge } from "@shinaps/devview-schema"
import { type ElkNode } from "elkjs/lib/elk-api"
import { elkLayout } from "../lib/elk"
import { aimOptions, crossings, readCost, type Aim } from "../lib/fit"
import { useSpecData } from "../lib/store"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { roundedPath, sectionPoints } from "../lib/path"
import type { Pt } from "../lib/geom"
import { LayoutProgress, thumbnailCache, useFitLayout, ZoomPane } from "../components/ZoomPane"
import { useState, type ReactNode } from "react"
import { useZoomFrameHeight } from "@/lib/overlay"
import { cn } from "../lib/utils"

/** 状態の箱の高さと、名前の左右の余白 */
const NODE_H = rem(2.75)
const PAD_X = rem(2.5)
/** 状態の箱の角の丸み(構成図・手順図のコンポーネントの箱と同じ rounded-lg) */
const NODE_R = rem(0.5)
/** ラベルの1行の高さ(本文と同じ text-sm の行の高さ) */
const LABEL_H = rem(1.5)
/** 図の外周の余白 */
const PAD = rem(0.75)
/** 枠の左上に置く列のチップの高さの分、図の上に空ける高さ(チップは枠の上の余白に収まり、その下を空ければ図の箱にかからない) */
const CORNER_H = rem(1.5)

/**
 * 始まり([*] -> 状態)と終わり(状態 -> [*])の印の、図の中の名前。UML と同じく始まりは黒丸、終わりは二重丸で描き、状態の箱と見分ける。
 * 終わりは状態ごとに1つ置く(取り消し・返金済みなど終わりが多い図で、1つの印に線が集まって交差しないように)
 */
// 図の中の名前は data-from などの属性にも出て、画像に書き出すときは XML になるので、制御文字を使わず [*] で始める(状態の名前は [*] で始まらない)
const START = "[*]始まり:"
const END = "[*]終わり:"
const kindOf = (id: string) => (id.startsWith(START) ? "start" : id.startsWith(END) ? "end" : "state")
/** 始まりの黒丸と終わりの二重丸の直径 */
const DOT = rem(1)
const RING = rem(1.375)
const nodeW = (id: string) => ({ start: DOT, end: RING, state: textWidth(id, FONT.sm, 600) + PAD_X })[kindOf(id)]
const nodeH = (id: string) => ({ start: DOT, end: RING, state: NODE_H })[kindOf(id)]
/** 書いた行の [*] を、始まり・終わりの印の名前にする */
const pseudo = (edges: StateEdge[]): StateEdge[] =>
  edges.map((e) => ({ ...e, from: e.from === STATE_EDGE_MARK ? START + e.to : e.from, to: e.to === STATE_EDGE_MARK ? END + e.from : e.to }))
const spoken = (id: string) => ({ start: "始まり", end: "終わり", state: id })[kindOf(id)]

/** きっかけのラベル。同じ向きの同じ2つの状態の間の線は1本にまとめるので、きっかけを行に並べる */
type Label = { lines: string[]; x: number; y: number; w: number; h: number }
/** 線を描く単位。書いた行のうち、from と to が同じものを1本にまとめたもの */
type Way = { from: string; to: string; lines: string[] }
/** dx・dy は、線やラベルが ELK の枠の左・上にはみ出す分のずらし(図全体をこの分だけ動かして描く)。pts は線の始点・曲がり角・終点 */
type Laid = {
  width: number
  height: number
  dx: number
  dy: number
  nodes: { id: string; x: number; y: number; w: number; h: number }[]
  edges: { from: string; to: string; d: string; pts: Pt[]; label?: Label }[]
}

/**
 * 並びの候補の作り方。order は段の中の並べ方: 書いた順を守る(NODES_AND_EDGES。今までの並び)か、線の交わりの少なさだけで並べる(NONE)。
 * 書いた順を守ると、後に書いた遷移が前の状態の線をまたいで交わることがあるので、守らない並びも作って線のたどりやすさで比べる。
 * free は縦に流すときの段の割り当て: 1段に並べる数を枠の幅で絞る(aimOptions の Coffman-Graham。今までの並び)か、線の長さの少ない段にする(NETWORK_SIMPLEX)。
 * 段の数を絞ると、分かれ道が下の段へ折り返され、線が段をまたいで長く回り込むことがあるため。どの候補も、始まりと最初の状態は先頭の段に置き、戻る線の決め方(書いた順)は同じ
 */
type Variant = { order: "NODES_AND_EDGES" | "NONE"; free: boolean }
const variants = (aim: Aim): Variant[] => [
  { order: "NODES_AND_EDGES", free: false },
  { order: "NONE", free: false },
  ...(aim.dir === "DOWN" ? [{ order: "NODES_AND_EDGES", free: true } as const, { order: "NONE", free: true } as const] : []),
]

/** ラベルの幅(文字の後ろに敷く地の左右の余白を含む)と高さ。図の中の文字は状態の名前と同じ大きさにし、太さだけで分ける */
const labelWidth = (lines: string[]) => Math.max(0, ...lines.map((t) => textWidth(t, FONT.sm, 500))) + rem(0.75)
const labelHeight = (lines: string[]) => Math.max(1, lines.length) * LABEL_H

/**
 * 同じ向きの同じ2つの状態の間の線を1本にまとめる(RESERVED -> CANCELLING を PaymentFailed と「予約の期限切れ」の2行で書いたときなど)。
 * 行き先が同じなら、どのきっかけでも同じ遷移なので1本で読める(線を並べると、同じ2つの状態の間に平行な線が何本も走り、どれがどのきっかけか追いにくい)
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

const thumbnails = thumbnailCache<Laid>()

/** aim の向きで作れる並びの候補を全部作る。先頭は今までの並び(書いた順を守り、縦は1段の数を絞る) */
const layouts = (written: StateEdge[], aim: Aim, top: number) => Promise.all(variants(aim).map((v) => layout(written, aim, top, v)))

async function layout(written: StateEdge[], aim: Aim, top: number, v: Variant): Promise<Laid> {
  const edges = ways(pseudo(written))
  const names = stateOrder(edges)
  const sideGap = rem(1.75)
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      ...aimOptions(aim, Math.max(...names.map(nodeW)), sideGap),
      ...(v.free ? { "elk.layered.layering.strategy": "NETWORK_SIMPLEX" } : {}),
      // 線は構成図・手順図と同じく、縦横の直線と一定の半径の角の丸めだけで引く(roundedPath)。行きと帰りの線も ELK が別の道に分けて通す
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.json.edgeCoords": "ROOT",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(3)),
      "elk.spacing.nodeNode": String(sideGap),
      "elk.spacing.edgeNode": String(rem(1)),
      // 並んで走る線の間は、角の丸め(半径 14px)が隣の線の角に重ならない幅にする
      "elk.spacing.edgeEdge": String(rem(1)),
      "elk.spacing.edgeLabel": String(rem(0.25)),
      // 自分自身への輪が箱の縁から出る長さ。角の丸め(半径 14px)の2つ分にし、輪の角もほかの線と同じ丸みで描けるようにする(既定の 10px では角が潰れる)
      "elk.spacing.nodeSelfLoop": String(rem(1.75)),
      "elk.spacing.labelLabel": String(rem(0.5)),
      // 箱から最初の曲がり角までを角の丸め2つ分空ける(短いと roundedPath が丸みを縮め、そこだけ急に折れて見える)
      "elk.layered.spacing.edgeNodeBetweenLayers": String(2 * CORNER),
      "elk.layered.spacing.edgeEdgeBetweenLayers": String(rem(1)),
      // 線は1本ずつ別の経路にする(幹にまとめると、どのラベルがどの線のものか読めない)
      "elk.layered.mergeEdges": "false",
      // 書いた順を流れの向きとして読む: 先に書いた状態から後の状態へが順向き、逆は戻る線。
      // 最初に書いた状態(始まり)を先頭の段に置く(既定の判断だと、戻る線の多い状態が先頭に来て、始まりが中段に埋もれる)
      "elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
      "elk.layered.considerModelOrder.strategy": v.order,
      "elk.padding": `[top=${PAD},left=${PAD},bottom=${PAD},right=${PAD}]`,
    },
    // 始まりの印があればそれを、なければ最初に書いた状態を先頭の段に置く
    children: names.map((n, i) => ({
      id: n,
      width: nodeW(n),
      height: nodeH(n),
      layoutOptions: (names.some((x) => kindOf(x) === "start") ? kindOf(n) === "start" : i === 0) ? { "elk.layered.layering.layerConstraint": "FIRST" } : undefined,
    })),
    // ラベルも ELK に場所を取らせて線の上に重ねて置く(線の途中に、ラベルの幅の場所を空けて通す)。ほかの線・箱・ラベルと重ならず、どの線のきっかけかを位置で読める。
    // 自分自身への遷移も ELK が箱の辺から出て戻る縦横の輪にし、ラベルを輪の外に置く
    edges: edges.map((e, i) => ({
      id: `e${i}`,
      sources: [e.from],
      targets: [e.to],
      labels: e.lines.length
        ? [
            {
              id: `e${i}#label`,
              text: e.lines.join("\n"),
              width: labelWidth(e.lines),
              height: labelHeight(e.lines),
              layoutOptions: { "elk.edgeLabels.placement": "CENTER", ...(e.from === e.to ? {} : { "elk.edgeLabels.inline": "true" }) },
            },
          ]
        : [],
    })),
  }
  const out = await elkLayout(graph)
  const routed = new Map((out.edges ?? []).map((e) => [e.id, e]))
  const nodes = (out.children ?? []).map((n) => ({ id: n.id, x: n.x ?? 0, y: n.y ?? 0, w: n.width ?? 0, h: n.height ?? 0 }))
  const laid = edges.map((e, i) => {
    const r = routed.get(`e${i}`)
    const pts = (r?.sections ?? []).flatMap((s, k) => (k ? sectionPoints(s).slice(1) : sectionPoints(s)))
    if (e.from === e.to && pts.length === 4)
      widenLoop(
        pts,
        nodes.find((n) => n.id === e.from)!,
      )
    const l = r?.labels?.[0]
    const label = l && e.lines.length ? { lines: e.lines, x: l.x ?? 0, y: l.y ?? 0, w: l.width ?? 0, h: l.height ?? 0 } : undefined
    return { from: e.from, to: e.to, d: roundedPath(pts, CORNER), pts, label }
  })
  // 線とラベルが ELK の枠からはみ出す分だけ、図を広げてずらす
  const xs = [0, out.width ?? 0, ...laid.flatMap((e) => [...e.pts.map((p) => p.x), ...(e.label ? [e.label.x - PAD, e.label.x + e.label.w + PAD] : [])])]
  const ys = [0, out.height ?? 0, ...laid.flatMap((e) => [...e.pts.map((p) => p.y), ...(e.label ? [e.label.y - PAD, e.label.y + e.label.h + PAD] : [])])]
  const dx = -Math.min(...xs)
  // top: 枠の左上に置く列のチップの分を、図の上に空ける
  const dy = -Math.min(...ys) + top
  return { width: Math.max(...xs) + dx, height: Math.max(...ys) + dy, dx, dy, nodes, edges: laid }
}

/** 角の丸めの半径(roundedPath の既定。構成図・手順図の線と同じ) */
const CORNER = 14
/**
 * 自分自身への輪の、箱の辺に沿った幅を、角の丸め2つ分まで広げる(箱の辺に収まる範囲で)。ELK は輪の両端を箱の辺の3等分の所に置くので、
 * 背の低い状態の箱の横の辺に輪が来ると幅が 15px ほどになり、roundedPath が角の丸みを区間の半分に縮めて、輪だけ角が急に見える
 */
function widenLoop(pts: Pt[], n: { x: number; y: number; w: number; h: number }) {
  const along = pts[0].x === pts[3].x ? "y" : "x"
  const [lo, hi] = along === "y" ? [n.y + NODE_R, n.y + n.h - NODE_R] : [n.x + NODE_R, n.x + n.w - NODE_R]
  const span = Math.max(Math.abs(pts[3][along] - pts[0][along]), Math.min(2 * CORNER, hi - lo))
  const mid = Math.min(hi - span / 2, Math.max(lo + span / 2, (pts[0][along] + pts[3][along]) / 2))
  const sign = Math.sign(pts[3][along] - pts[0][along]) || 1
  pts[0][along] = pts[1][along] = mid - (sign * span) / 2
  pts[2][along] = pts[3][along] = mid + (sign * span) / 2
}

/** 並びの線のたどりやすさ(構成図・ER図と同じ readCost)。候補を選ぶときと拡大縮小のあとに何度も見るので、並びごとに1度だけ測る */
const costs = new WeakMap<Laid, number>()
const stateCost = (l: Laid) => costs.get(l) ?? costs.set(l, readCost(l.edges.map((e) => e.pts))).get(l)!

/**
 * 状態遷移図(```states)。状態を箱、きっかけを矢印のラベルにして左から右へ並べる。
 * 画面の状態・ジョブの状態・データの状態のように、「どの状態から何をするとどこへ行くか」を一目で見せる
 */
export function StateDiagram({ edges, corner, selected }: { edges: StateEdge[]; corner?: ReactNode; selected?: StateEdge }) {
  const fonts = useFontsVersion()
  const { model } = useSpecData()
  const top = corner ? CORNER_H : 0
  // edges は描くたびに新しい配列になるので、中身で比べる
  // 並びは、向きごとの候補(layouts)から線のたどりやすさ(線の長さと交わり)で選ぶ(ER図と同じ選び方。read)。
  // 拡大縮小のあとに選び直すときも同じ目安で比べ、状態の箱の真ん中を目印にする
  const { ref, laid, alts, cost, cross, wide, hold, onSettle, onMove } = useFitLayout(
    `${JSON.stringify(edges)}:${top}:${fonts}`,
    async (aim, signal) => {
      await document.fonts?.ready
      signal?.throwIfAborted()
      return layouts(edges, aim, top)
    },
    {
      read: true,
      thumbnails: thumbnails(model.spec),
      cost: stateCost,
      crossings: (l) => crossings(l.edges.map((e) => e.pts)),
      points: (l) => new Map(l.nodes.map((n) => [n.id, { x: n.x + l.dx + n.w / 2, y: n.y + l.dy + n.h / 2 }])),
    },
  )
  // 指を置いた・選んだ状態。その状態に入る線と出る線を濃く太くし、ほかを薄くする(線の多い図で、どこから来てどこへ行けるかを追えるように。構成図・ER図と同じ動き)
  const [hover, setOn] = useState<string | null>(null)
  const focus = hover === null && selected ? pseudo([selected])[0] : undefined
  const on = hover ?? focus?.to ?? null
  // キーボードで状態を選べるのは大きく見る画面だけ(本文の縮図は、押すと大きく見る画面を開く1つのボタンとして選ぶ)
  const thumb = useZoomFrameHeight() === null
  const lit = (e: { from: string; to: string }) => (focus ? e.from === focus.from && e.to === focus.to : on === null || e.from === on || e.to === on)
  if (!laid)
    return (
      <div ref={ref} data-capture-busy className={cn(panelClass, "h-40")}>
        <LayoutProgress />
      </div>
    )
  return (
    <div ref={ref}>
      <ZoomPane
        width={laid.width}
        height={laid.height}
        label="状態遷移図"
        alts={alts}
        cost={cost}
        cross={cross}
        wide={wide}
        hold={hold}
        onMove={onMove}
        onSettle={onSettle}
        corner={corner}
      >
        <svg
          role="group"
          aria-label={pseudo(edges)
            .map((e) => `${spoken(e.from)} から ${spoken(e.to)}${e.label ? `(${e.label})` : ""}`)
            .join("、")}
          width={laid.width}
          height={laid.height}
          className="block max-w-none"
        >
          <defs>
            {/* 矢じりは構成図・手順図の線(React Flow の ArrowClosed、14×14、線の太さに比例)と同じ形。強調した線の墨の色と、ふだんの色の2つ */}
            {(["state-arrow", "state-arrow-on"] as const).map((id) => (
              <marker key={id} id={id} viewBox="-10 -10 20 20" refX="0" refY="0" markerWidth="14" markerHeight="14" markerUnits="strokeWidth" orient="auto-start-reverse">
                <polyline
                  points="-5,-4 0,0 -5,4 -5,-4"
                  strokeWidth={1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={id === "state-arrow-on" ? "fill-ink stroke-ink" : "fill-muted-foreground stroke-muted-foreground"}
                />
              </marker>
            ))}
          </defs>
          <g transform={`translate(${laid.dx},${laid.dy})`}>
            {laid.edges.map((e, i) => (
              <path
                key={`${i}:${laid.width}x${laid.height}`}
                data-state-edge={i}
                data-from={e.from}
                data-to={e.to}
                data-on={on !== null && lit(e) ? "" : undefined}
                d={e.d}
                fill="none"
                className={cn("transition-opacity", on !== null && lit(e) ? "stroke-ink" : "stroke-muted-foreground", !lit(e) && "opacity-25")}
                strokeWidth={on !== null && lit(e) ? 2.5 : 1.5}
                markerEnd={on !== null && lit(e) ? "url(#state-arrow-on)" : "url(#state-arrow)"}
              />
            ))}
            {laid.edges.map(
              (e, i) =>
                e.label && (
                  <g key={`${i}:${laid.width}x${laid.height}`} data-state-label={i} className={cn("transition-opacity", !lit(e) && "opacity-25")}>
                    {/* ラベルは枠のない素の文字にし、後ろを図の地の色で塗って下を通る線を消す(手順図のラベルと同じ) */}
                    <rect x={e.label.x} y={e.label.y} width={e.label.w} height={e.label.h} className="fill-panel" />
                    {e.label.lines.map((t, k) => (
                      <text
                        key={k}
                        x={e.label!.x + e.label!.w / 2}
                        y={e.label!.y + LABEL_H / 2 + k * LABEL_H}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="fill-muted-foreground text-sm font-medium"
                      >
                        {t}
                      </text>
                    ))}
                  </g>
                ),
            )}
            {laid.nodes.map((n) => (
              <g
                key={n.id}
                data-state={n.id}
                tabIndex={thumb ? undefined : 0}
                aria-label={`${spoken(n.id)}: ${laid.edges.filter((e) => e.to === n.id).length} 本の線が入り、${laid.edges.filter((e) => e.from === n.id).length} 本が出る`}
                onPointerEnter={() => setOn(n.id)}
                onPointerLeave={() => setOn(null)}
                onFocus={() => setOn(n.id)}
                onBlur={() => setOn(null)}
                style={{ transform: `translate(${n.x}px, ${n.y}px)` }}
                className="outline-none transition-transform duration-300 motion-reduce:transition-none"
              >
                {kindOf(n.id) === "start" ? (
                  <circle data-state-start cx={n.w / 2} cy={n.h / 2} r={n.w / 2} className="fill-ink" />
                ) : kindOf(n.id) === "end" ? (
                  <g data-state-end>
                    <circle cx={n.w / 2} cy={n.h / 2} r={n.w / 2 - 0.75} className="fill-panel stroke-ink" strokeWidth={1.5} />
                    <circle cx={n.w / 2} cy={n.h / 2} r={n.w / 2 - rem(0.3125)} className="fill-ink" />
                  </g>
                ) : (
                  <>
                    <rect
                      width={n.w}
                      height={NODE_H}
                      rx={NODE_R}
                      className={cn("fill-raised", on === n.id ? "stroke-ink" : "stroke-line-2", focus?.to === n.id && "fill-code-fn/15 stroke-code-fn")}
                      strokeWidth={on === n.id ? 2 : 1.25}
                    />
                    <text x={n.w / 2} y={NODE_H / 2} textAnchor="middle" dominantBaseline="central" className="fill-ink text-sm font-semibold">
                      {n.id}
                    </text>
                  </>
                )}
              </g>
            ))}
          </g>
        </svg>
      </ZoomPane>
    </div>
  )
}
