import { endpointLinks, type ChangeKind, type ComponentKind, type ReviewStatusKind, type Spec } from "@shinaps/devview-schema"
import { Background, BaseEdge, EdgeLabelRenderer, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { Maximize, Minus, Plus, Zap } from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { KindIcon, Pill, ReviewMark } from "../components/parts"
import { useSpecData, useUI } from "../lib/store"
import { columnTable, type Model } from "../lib/model"

const elk = new ELK()
/** 部品の箱の大きさ。ELK・React Flow・ノードの見た目はすべてこの値を使う */
const NW = 204
const NH = 62
/** 線のラベルの箱(text-2xs の行高 16px と枠線、左右 px-1.5) */
const LABEL_H = 18
const LABEL_PAD_X = 14

type Pt = { x: number; y: number }
type CompData = { id: string; name: string; tech: string; kind: ComponentKind; change?: ChangeKind; review?: ReviewStatusKind; state: "sel" | "rel" | "dim" | "idle"; flash: boolean; impacts: string[] }
type ZoneData = { name: string }
type EdgeData = { points: Pt[]; label: string; labelBox?: Box; nums?: number[]; travel?: "forward" | "back"; async?: boolean; removed?: boolean; state: "on" | "dim" | "idle"; bubble?: { content: ReactNode; below: boolean }; onHover: (on: boolean) => void }

/* ---------- ラベルの幅 ---------- */

let measureCtx: CanvasRenderingContext2D | null = null
/** ラベルの文字幅を実際のフォントで測る */
function labelWidth(text: string) {
  measureCtx ??= document.createElement("canvas").getContext("2d")
  if (!measureCtx) return [...text].length * 11 + LABEL_PAD_X
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim() || "sans-serif"
  measureCtx.font = `500 11px ${font}`
  return Math.ceil(measureCtx.measureText(text).width) + LABEL_PAD_X
}

/* ---------- 線の整形 ---------- */

const same = (a: number, b: number) => Math.abs(a - b) < 0.5

/** 同一直線上の点と重なった点を取り除く */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const q = out[out.length - 1]
    const r = out[out.length - 2]
    if (q && same(q.x, p.x) && same(q.y, p.y)) continue
    if (q && r && ((same(r.x, q.x) && same(q.x, p.x)) || (same(r.y, q.y) && same(q.y, p.y)))) out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

/**
 * 階層の境目で ELK が作る数pxの段差を消す。
 * 短い区間の前後どちらかの区間をずらして、段差のない1本の線にする。
 * 端点は部品の辺の上を縦にだけ動かせる(横に動かすと箱から離れる)。
 */
function straighten(input: Pt[]): Pt[] {
  let pts = simplify(input.map((p) => ({ ...p })))
  for (let guard = 0; guard < 20; guard++) {
    const last = pts.length - 1
    let fixed = false
    for (let i = 0; i < last; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len === 0 || len >= 10) continue
      if (same(a.x, b.x)) {
        // 縦の段差: 後ろの横区間を a の高さへ、だめなら前の横区間を b の高さへ
        if (i + 2 <= last) {
          pts[i + 1].y = a.y
          pts[i + 2].y = a.y
        } else if (i - 1 >= 0) {
          pts[i - 1].y = b.y
          a.y = b.y
        } else continue
      } else if (same(a.y, b.y)) {
        // 横の段差: 端点でない縦区間を寄せる
        if (i + 2 < last) {
          pts[i + 1].x = a.x
          pts[i + 2].x = a.x
        } else if (i - 1 >= 1) {
          pts[i - 1].x = b.x
          a.x = b.x
        } else continue
      } else continue
      pts = simplify(pts)
      fixed = true
      break
    }
    if (!fixed) break
  }
  // 1px 未満のずれ(ELK の端点の丸め)を揃え、斜めの線を残さない。
  // 始点側は前から、終点側は後ろから合わせる(端点そのものは動かさない)
  const last = pts.length - 1
  const near = (u: number, v: number) => u !== v && Math.abs(u - v) < 1.5
  for (let i = 0; i < last - 1; i++) for (const k of ["x", "y"] as const) if (near(pts[i][k], pts[i + 1][k])) pts[i + 1][k] = pts[i][k]
  for (let i = last; i > 1; i--) for (const k of ["x", "y"] as const) if (near(pts[i][k], pts[i - 1][k])) pts[i - 1][k] = pts[i][k]
  // 前後の合わせ方が食い違うと(3点の線で中の点が前に揃い、また後ろに戻る)斜めの区間が残り、
  // 縦横どちらでもない区間にはラベルを置けなくなる。残った区間は前から揃える。
  // 横のずれは終点を部品の辺に沿って縦に動かして消せる。縦のずれは中の点だけを動かす。
  for (let i = 0; i < last; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    if (near(a.y, b.y)) b.y = a.y
    else if (near(a.x, b.x)) {
      if (i + 1 < last) b.x = a.x
      else if (i > 0) a.x = b.x
    }
  }
  return simplify(pts)
}

/* ---------- ラベルの配置 ---------- */

type Box = { x: number; y: number; w: number; h: number }
type Seg = { a: Pt; b: Pt; edge: number }

const overlap = (a: Box, b: Box, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m
const segBox = (s: { a: Pt; b: Pt }): Box => ({ x: Math.min(s.a.x, s.b.x), y: Math.min(s.a.y, s.b.y), w: Math.abs(s.b.x - s.a.x), h: Math.abs(s.b.y - s.a.y) })
const segs = (pts: Pt[], edge: number): Seg[] => pts.slice(1).map((b, i) => ({ a: pts[i], b, edge }))

/** 区間のうち、他の線と重なっていない部分(幹を共有する部分を除く) */
function uniqueParts(s: Seg, others: Seg[]): Seg[] {
  const horiz = same(s.a.y, s.b.y)
  const lo = horiz ? Math.min(s.a.x, s.b.x) : Math.min(s.a.y, s.b.y)
  const hi = horiz ? Math.max(s.a.x, s.b.x) : Math.max(s.a.y, s.b.y)
  const covered = others
    .filter((o) => (horiz ? same(o.a.y, o.b.y) && same(o.a.y, s.a.y) : same(o.a.x, o.b.x) && same(o.a.x, s.a.x)))
    .map((o) => (horiz ? [Math.min(o.a.x, o.b.x), Math.max(o.a.x, o.b.x)] : [Math.min(o.a.y, o.b.y), Math.max(o.a.y, o.b.y)]))
    .sort((p, q) => p[0] - q[0])
  const free: [number, number][] = []
  let cur = lo
  for (const [c0, c1] of covered) {
    if (c1 <= cur || c0 >= hi) continue
    if (c0 > cur) free.push([cur, c0])
    cur = Math.max(cur, c1)
  }
  if (cur < hi) free.push([cur, hi])
  // 行き先側から順に並べる
  const towardB = horiz ? s.b.x > s.a.x : s.b.y > s.a.y
  if (towardB) free.reverse()
  return free.map(([p, q]) => {
    const [from, to] = towardB ? [p, q] : [q, p]
    return horiz ? { a: { x: from, y: s.a.y }, b: { x: to, y: s.a.y }, edge: s.edge } : { a: { x: s.a.x, y: from }, b: { x: s.a.x, y: to }, edge: s.edge }
  })
}

/**
 * ラベルの置き場所を決める。ELK に場所を取らせると層の間が広がるので、配置後に置く。
 * 置くのはその線だけが通る区間(幹は避ける)。行き先に近い区間から、線の上 → 線の脇の順に試し、
 * 部品・他のラベル・他の線と重ならない最初の位置を使う。部品かほかのラベルに重なる位置しかない線は failed で返し、
 * layoutDir がその線だけ ELK に場所を取らせて配置し直す。
 */
function placeLabels(paths: Pt[][], labels: (string | undefined)[], obstacles: Box[]): { boxes: (Box | undefined)[]; failed: number[] } {
  const all = paths.map((p, i) => segs(p, i))
  const flat = all.flat()
  const placed: Box[] = []
  const result: (Box | undefined)[] = paths.map(() => undefined)
  const failed: number[] = []
  // 置ける場所が少ない(短い)線から先に決める
  const order = paths.map((_, i) => i).filter((i) => labels[i] && paths[i].length >= 2)
  order.sort((p, q) => labelWidth(labels[q]!) - labelWidth(labels[p]!))

  const penalty = (box: Box, edge: number) => {
    let n = 0
    for (const o of obstacles) if (overlap(o, box, 3)) n += 100
    for (const o of placed) if (overlap(o, box, 2)) n += 100
    const inner = { x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 }
    for (const s of flat) if (s.edge !== edge && overlap(segBox(s), inner)) n += 10
    return n
  }

  for (const i of order) {
    const w = labelWidth(labels[i]!)
    const h = LABEL_H
    const others = flat.filter((s) => s.edge !== i)
    const own = all[i]
    const target = own[own.length - 1].b
    const parts = [...own].reverse().flatMap((s) => uniqueParts(s, others))
    // 線の上に載せる候補を先に、線の脇に置く候補を後に試す
    const onLine: Box[] = []
    const beside: Box[] = []
    for (const p of parts) {
      const horiz = same(p.a.y, p.b.y)
      const len = horiz ? Math.abs(p.b.x - p.a.x) : Math.abs(p.b.y - p.a.y)
      // 行き先の矢印の手前は空ける
      const endGap = same(p.b.x, target.x) && same(p.b.y, target.y) ? 12 : 4
      const usable = len - endGap - 4
      const dir = horiz ? Math.sign(p.b.x - p.a.x) : Math.sign(p.b.y - p.a.y)
      const along = (t: number) => (horiz ? p.a.x + dir * (4 + usable * t) : p.a.y + dir * (4 + usable * t))
      const ts = [0.5, 0.3, 0.7, 0.15, 0.85]
      if (horiz && usable >= w + 8) {
        for (const t of ts) {
          const cx = Math.min(Math.max(along(t), Math.min(p.a.x, p.b.x) + 4 + w / 2), Math.max(p.a.x, p.b.x) - endGap - w / 2)
          onLine.push({ x: cx - w / 2, y: p.a.y - h / 2, w, h })
        }
      }
      if (!horiz && usable >= h + 8) {
        for (const t of ts) onLine.push({ x: p.a.x - w / 2, y: along(t) - h / 2, w, h })
      }
      if (horiz && usable >= 24) {
        for (const t of ts) {
          const cx = along(t)
          for (const y of [p.a.y - h - 3, p.a.y + 3]) beside.push({ x: cx - w / 2, y, w, h })
        }
      }
      if (!horiz && usable >= h) {
        for (const t of ts) {
          const cy = along(t)
          for (const x of [p.a.x + 4, p.a.x - w - 4]) beside.push({ x, y: cy - h / 2, w, h })
        }
      }
    }
    // 隣り合う部品の間の短い線は、どの区間も短すぎて候補が出ない。ラベルを落とさないよう、
    // 一番長い区間の中央の上下に置く候補を足す(部品やほかのラベルとの重なりは penalty で避ける)
    if (!onLine.length && !beside.length && own.length) {
      const s = own.reduce((m, x) => (Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) > Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) ? x : m))
      const cx = (s.a.x + s.b.x) / 2
      const cy = (s.a.y + s.b.y) / 2
      for (const y of [cy - h - 3, cy + 3]) beside.push({ x: cx - w / 2, y, w, h })
    }
    let best: Box | undefined
    let bestScore = Infinity
    for (const [k, c] of [...onLine, ...beside].entries()) {
      const score = penalty(c, i) * 1000 + k
      if (score < bestScore) {
        best = c
        bestScore = score
      }
      if (score < 1000) break
    }
    if (best) {
      placed.push(best)
      result[i] = best
    }
    // 部品かほかのラベルに重なる位置しかなかった(線をまたぐだけなら読めるので失敗にしない)
    if (!best || bestScore >= 100 * 1000) failed.push(i)
  }
  return { boxes: result, failed }
}

/* ---------- レイアウト ---------- */

/** 間隔の設定。ELK はこれを子のグラフ(ゾーンの中)に引き継がないので、ゾーンにも同じものを渡す。
 *  渡さないとゾーンの中だけ層の間が既定の 20px に縮み、隣り合う部品の間の線にラベルが入らない */
const SPACING = {
  "elk.layered.spacing.nodeNodeBetweenLayers": "48",
  // 線と部品の間を広めに取り、行き先の手前の横区間にラベルを置けるようにする
  "elk.layered.spacing.edgeNodeBetweenLayers": "64",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "14",
  "elk.spacing.edgeEdge": "14",
  "elk.spacing.portPort": "18",
  "elk.spacing.nodeNode": "24",
}

type Dir = "RIGHT" | "DOWN"
type Laid = { out: ElkNode; paths: Pt[][]; labelBoxes: (Box | undefined)[] }

/** 縦に流す配置では x と y を入れ替えて、横に流す配置と同じ処理(段差の除去)を使う */
const swap = (p: Pt): Pt => ({ x: p.y, y: p.x })

/**
 * 1つの向きで配置する。ラベルはまず配置後に空いた場所へ置き(層の間を広げないため)、
 * 部品やほかのラベルに重なる位置しかなかった線だけ、ELK にラベルの場所を取らせて配置し直す。
 * これでラベルが部品の下に隠れたり、ラベルどうしが重なったりしない。
 */
async function layoutDir(spec: Spec, dir: Dir): Promise<Laid> {
  // 参照エラーのあるスペック(serve で編集中など)でも図を描けるよう、ない zone に属する部品はトップレベルに置き、
  // ない部品につながる線は配置に渡さない(ELK は存在しない端点で失敗する)
  const zoneIds = new Set(spec.zones.map((z) => z.id))
  const compIds = new Set(spec.components.map((c) => c.id))
  const inZone = new Set(spec.components.filter((c) => c.zone && zoneIds.has(c.zone)).map((c) => c.id))
  const leaf = (id: string): ElkNode => ({ id, width: NW, height: NH })
  const labels = spec.connections.map((k) => k.label || undefined)
  const reserved = new Set<number>()
  let result: Laid | undefined
  // ELK に場所を取らせた線が増えると配置が変わり、別の線が置けなくなることがある。数回で収まる
  for (let pass = 0; pass < 4; pass++) {
    const graph: ElkNode = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": dir,
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.json.edgeCoords": "ROOT",
        "elk.json.shapeCoords": "PARENT",
        "elk.edgeLabels.placement": "CENTER",
        ...SPACING,
        "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
        // 線は1本ずつ別の経路にする。幹にまとめると、どの線がどこへ行くか追えず、ラベルも幹の脇に積み重なる。
        // まとめないときにできる細かい段差は straighten() で消す
        "elk.layered.mergeEdges": "false",
        // 交差を減らす探索を増やす。部品は多くても数十なので、計算時間は問題にならない
        "elk.layered.thoroughness": "100",
        "elk.padding": "[top=24,left=24,bottom=24,right=24]",
      },
      children: [
        ...spec.zones
          .filter((z) => spec.components.some((c) => c.zone === z.id))
          .map((z) => ({
            id: `zone:${z.id}`,
            layoutOptions: { ...SPACING, "elk.padding": "[top=40,left=14,bottom=14,right=14]" },
            children: spec.components.filter((c) => c.zone === z.id).map((c) => leaf(c.id)),
          })),
        ...spec.components.filter((c) => !inZone.has(c.id)).map((c) => leaf(c.id)),
      ],
      edges: spec.connections.flatMap((k, i) =>
        compIds.has(k.from) && compIds.has(k.to)
          ? [{ id: `e${i}`, sources: [k.from], targets: [k.to], labels: reserved.has(i) ? [{ id: `l${i}`, text: labels[i], width: labelWidth(labels[i]!), height: LABEL_H }] : [] }]
          : [],
      ),
    }
    const out = await elk.layout(graph)
    const raw: ElkExtendedEdge[] = []
    const walk = (n: ElkNode) => {
      raw.push(...((n.edges ?? []) as ElkExtendedEdge[]))
      n.children?.forEach(walk)
    }
    walk(out)

    // 部品の絶対座標(ラベルの障害物とノードの配置に使う)
    const boxes: Box[] = []
    const zoneTitles: Box[] = []
    for (const n of out.children ?? []) {
      if (n.id.startsWith("zone:")) {
        zoneTitles.push({ x: n.x! + 10, y: n.y! + 6, w: 160, h: 26 })
        for (const ch of n.children ?? []) boxes.push({ x: n.x! + ch.x!, y: n.y! + ch.y!, w: NW, h: NH })
      } else boxes.push({ x: n.x!, y: n.y!, w: NW, h: NH })
    }

    const byIndex = new Map(raw.map((e) => [Number(e.id.slice(1)), e]))
    const paths = spec.connections.map((_, i) => {
      const sec = byIndex.get(i)?.sections?.[0]
      if (!sec) return []
      const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint]
      return dir === "RIGHT" ? straighten(pts) : straighten(pts.map(swap)).map(swap)
    })
    // ELK が場所を取ったラベルはその位置に置き、残りのラベルの障害物にする
    const elkBoxes = spec.connections.map((_, i) => {
      const l = reserved.has(i) ? byIndex.get(i)?.labels?.[0] : undefined
      return l ? { x: l.x!, y: l.y!, w: l.width!, h: l.height! } : undefined
    })
    const rest = labels.map((l, i) => (reserved.has(i) ? undefined : l))
    const placed = placeLabels(paths, rest, [...boxes, ...zoneTitles, ...elkBoxes.filter((b) => !!b)])
    result = { out, paths, labelBoxes: elkBoxes.map((b, i) => b ?? placed.boxes[i]) }
    if (!placed.failed.length) break
    placed.failed.forEach((i) => reserved.add(i))
  }
  return result!
}

async function layout(spec: Spec) {
  // ラベルの幅を実際のフォントで測るため、フォントの読み込みを待つ
  await document.fonts?.ready
  // 横に流す配置と縦に流す配置の両方を作っておき、枠の幅に合わせて大きく見えるほうを使う
  const [RIGHT, DOWN] = await Promise.all([layoutDir(spec, "RIGHT"), layoutDir(spec, "DOWN")])
  // 配置を計算したスペックも返す。live reload で新しいスペックが来ても、配置が追いつくまでは古い配置と古いスペックの組で描く
  return { spec, RIGHT, DOWN }
}

/* ---------- ノードと線 ---------- */

const NODE_CHANGE = {
  new: "border-[color-mix(in_srgb,var(--color-new)_45%,var(--color-line-2))]",
  modified: "border-[color-mix(in_srgb,var(--color-mod)_50%,var(--color-line-2))]",
  removed: "border-dashed border-[color-mix(in_srgb,var(--color-err)_50%,var(--color-line-2))] bg-soft",
}
/** 線は React Flow のハンドルを使わず ELK の座標で引くので、ハンドルは見えない点にする */
const handleClass = "pointer-events-none size-px! min-w-0! border-0! opacity-0"

/** 線と矢印の色(選択に関わる線・削除する線・ふつうの線) */
const edgeColor = (state: EdgeData["state"], removed?: boolean) => (state === "on" ? "var(--color-primary)" : removed ? "var(--color-err)" : "var(--color-edge)")

/** React Flow の既定の線スタイルより優先させるため、インラインで渡す */
function edgeStyle(data: EdgeData) {
  return {
    stroke: edgeColor(data.state, data.removed),
    strokeWidth: data.state === "on" ? 1.75 : 1.5,
    // 削除するつながりは細かい破線で、非同期(長い破線)と見分ける
    strokeDasharray: data.removed ? "2 3" : data.async ? "5 4" : undefined,
    opacity: data.state === "dim" ? 0.35 : 1,
    transition: "stroke 120ms, opacity 160ms",
  }
}

const CompNode = memo(function CompNode({ data }: NodeProps<Node<CompData>>) {
  const sel = data.state === "sel"
  return (
    <button
      type="button"
      aria-pressed={sel}
      aria-label={`${data.name}(${data.tech})`}
      className={cn(
        "relative flex items-center gap-3 rounded-lg border border-line-2 bg-raised px-3 text-left shadow-xs transition-[border-color,box-shadow,opacity] duration-[120ms,120ms,160ms] hover:border-faint focus-visible:outline-offset-2",
        "cursor-pointer",
        data.change && NODE_CHANGE[data.change],
        sel && "border-primary shadow-selected hover:border-primary",
        data.state === "dim" && "opacity-45",
        data.flash && "animate-flash",
      )}
      style={{ width: NW, height: NH }}
      data-ref={data.id}
    >
      <Handle type="target" position={Position.Left} className={handleClass} isConnectable={false} />
      {data.change && <Pill change={data.change} className="absolute -top-2.5 right-2.5 shadow-[0_0_0_2px_var(--color-raised)]" />}
      <KindIcon kind={data.kind} className={sel ? "border-kind/40 bg-kind/16" : undefined} />
      <span className="flex min-w-0 flex-col">
        {/* 部品の箱は配置のために幅が決まっている(NW)ので、長い名前・技術だけは切って全文をホバーで出す */}
        <span data-clip className={cn("min-w-0 truncate text-sm font-semibold", data.change === "removed" && "text-muted-foreground line-through")} title={data.name}>
          {data.name}
        </span>
        <span data-clip className="min-w-0 truncate text-2xs text-muted-foreground" title={data.tech}>
          {data.tech}
        </span>
      </span>
      <span className="ml-auto flex flex-none items-center gap-1.5">
        {/* 影響がある部品は、図の上でも目に入るようにする */}
        {data.impacts.length > 0 && <Zap size={14} strokeWidth={2.25} className="text-mod" aria-label={`影響 ${data.impacts.join(", ")}`} />}
        {data.review && <ReviewMark status={data.review} />}
      </span>
      <Handle type="source" position={Position.Right} className={handleClass} isConnectable={false} />
    </button>
  )
})

const ZoneNode = memo(function ZoneNode({ data }: NodeProps<Node<ZoneData>>) {
  return (
    <div className="size-full rounded-xl border border-dashed border-line-2 bg-soft">
      <span className="absolute top-2.5 left-3.5 text-xs font-semibold text-muted-foreground">{data.name}</span>
    </div>
  )
})

/** ELK が引いた直交ルートを、角を丸めたパスにする */
function roundedPath(pts: Pt[], r = 14) {
  if (pts.length < 2) return ""
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]
    const d1 = Math.hypot(b.x - a.x, b.y - a.y)
    const d2 = Math.hypot(c.x - b.x, c.y - b.y)
    const k = Math.min(r, d1 / 2, d2 / 2)
    const p1 = { x: b.x + ((a.x - b.x) / d1) * k, y: b.y + ((a.y - b.y) / d1) * k }
    const p2 = { x: b.x + ((c.x - b.x) / d2) * k, y: b.y + ((c.y - b.y) / d2) * k }
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`
  }
  const last = pts[pts.length - 1]
  return d + ` L${last.x},${last.y}`
}

function ElkEdge({ data, markerEnd, markerStart }: EdgeProps<Edge<EdgeData>>) {
  if (!data) return null
  const box = data.labelBox
  return (
    <>
      <BaseEdge path={roundedPath(data.points)} markerEnd={markerEnd} markerStart={markerStart} style={edgeStyle(data)} />
      {data.travel && (
        // 手順を1つ光らせているときは、やりとりの向きに点を流す(返す手順は線の向きと逆に流れる)。動きを減らす設定では出さない
        <circle r={4} className="fill-primary motion-reduce:hidden">
          <animateMotion dur="1.2s" repeatCount="indefinite" path={roundedPath(data.points)} {...(data.travel === "back" ? { keyPoints: "1;0", keyTimes: "0;1", calcMode: "linear" } : {})} />
        </circle>
      )}
      {data.label && box && (
        <EdgeLabelRenderer>
          <div
            // ラベルにホバーしても線にホバーしたのと同じに扱う(細い線より狙いやすい)
            onPointerEnter={() => data.onHover(true)}
            onPointerLeave={() => data.onHover(false)}
            className={cn(
              "nodrag nopan pointer-events-auto absolute rounded-sm border border-line-2 bg-panel text-center text-2xs font-medium whitespace-nowrap text-muted-foreground",
              data.removed && "text-err line-through",
              data.state === "on" && "border-primary-ring bg-primary-soft text-primary",
              data.state === "dim" && "opacity-45",
            )}
            style={{ width: box.w, height: box.h, lineHeight: `${box.h - 2}px`, transform: `translate(${box.x}px, ${box.y}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
      {data.bubble && (
        <EdgeLabelRenderer>
          <Bubble at={box ? { x: box.x + box.w / 2, y: data.bubble.below ? box.y + box.h : box.y } : mid(data.points)} below={data.bubble.below}>
            {data.bubble.content}
          </Bubble>
        </EdgeLabelRenderer>
      )}
      {data.nums?.length && (
        <EdgeLabelRenderer>
          {/* フローの手順の番号。ラベルの上(ラベルがなければ線の中ほど)に置く。左右に置くと部品に隠れることがある */}
          <div
            className="nodrag nopan pointer-events-none absolute rounded-full bg-primary px-1.5 text-2xs leading-4 font-semibold whitespace-nowrap text-white tabular-nums"
            style={{ transform: box ? `translate(${box.x + box.w / 2}px, ${box.y}px) translate(-50%, calc(-100% - 2px))` : `translate(${mid(data.points).x}px, ${mid(data.points).y}px) translate(-50%, -50%)` }}
          >
            {data.nums.map(circled).join("")}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

/**
 * 線のそばに出す吹き出し(再生中の場面の説明)。線のラベルの上に置き、図の上の方の線では下に置く(枠の上で切れないように)。
 * 図をどれだけ縮めても読めるよう、倍率を打ち消して画面上の大きさを一定にする
 */
function Bubble({ at, below, children }: { at: Pt; below: boolean; children: ReactNode }) {
  const { zoom } = useViewport()
  return (
    <div
      data-bubble
      aria-live="polite"
      className="nodrag nopan pointer-events-none absolute z-10 origin-top-left"
      style={{ transform: `translate(${at.x}px, ${at.y}px) scale(${1 / zoom})` }}
    >
      <div
        className={cn(
          "relative w-max max-w-80 animate-page-in rounded-lg border border-primary-ring bg-panel px-3 py-2 text-left text-sm leading-relaxed text-ink shadow-md motion-reduce:animate-none",
          below ? "translate-x-[-50%] translate-y-7" : "translate-x-[-50%] translate-y-[calc(-100%-1.75rem)]",
          // 吹き出しの尾。線の側に向ける
          "before:absolute before:left-1/2 before:size-2.5 before:-translate-x-1/2 before:rotate-45 before:border-primary-ring before:bg-panel",
          below ? "before:-top-[5.5px] before:border-t before:border-l" : "before:-bottom-[5.5px] before:border-r before:border-b",
        )}
      >
        {children}
      </div>
    </div>
  )
}

const mid = (pts: Pt[]) => pts[Math.floor(pts.length / 2)] ?? { x: 0, y: 0 }
const circled = (n: number) => (n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`)

/** フローの手順を構成図の上にたどるときの指定。active は光らせる手順(0 から、並行に進む手順は複数)。なければ手順すべて */
type Route = { steps: { from: string; to: string }[]; active?: number[]; bubble?: { step: number; content: ReactNode } }

const nodeTypes = { comp: CompNode, zone: ZoneNode }
const edgeTypes = { elk: ElkEdge }

/** 全体表示のときの図の周りの余白(px)。React Flow の padding は数値だと px として扱われる */
const FIT_PAD = 32
/** これより狭い枠(スマートフォンや細い埋め込み)では、余白を詰め、読める大きさより全体が入ることを優先する */
const NARROW = 640
const narrow = (width: number) => width < NARROW
const padFor = (width: number) => (narrow(width) ? 16 : FIT_PAD)
/** 全体を入れるときの最大の倍率。小さな図も枠いっぱいに大きく描く(図は文書の主役なので、余白を残して小さく置かない) */
const MAX_ZOOM = 1.4
/** 画面の幅に合わせた全体表示の設定(狭い画面では小さくしてでも全体を入れる) */
const fitOptions = (width: number) => ({ padding: `${padFor(width)}px` as const, minZoom: narrow(width) ? 0.25 : 0.45, maxZoom: MAX_ZOOM })

/**
 * 枠の高さの上限。図の全体が1画面に収まる高さ(画面の高さから上の見出しなどの分を引く)。
 * これより高くすると大きく描けても全体を見渡せなくなる
 */
const maxFrame = () => Math.min(1100, Math.max(480, window.innerHeight - 200))

/** 枠の幅で図の全体を入れたときの倍率(高さは上限まで伸ばせるとする) */
function fitZoom(graph: { width?: number; height?: number }, width: number) {
  const pad = padFor(width)
  return Math.min(fitOptions(width).maxZoom, (width - 2 * pad) / (graph.width ?? 1), (maxFrame() - 2 * pad - 24) / (graph.height ?? 1))
}

/**
 * 横に流すか縦に流すか。ふだんは横(左から右へ読む)にし、横では読めないほど小さくなるが
 * 縦なら全体を読める大きさで入るときだけ縦にする。どちらでも入りきらないなら横のまま、横へ見て回る
 * (縦にすると縦横の両方にはみ出しやすく、かえって追いにくい)
 */
function pickDir(l: Record<Dir, Laid>, width: number): Dir {
  return !narrow(width) && fitZoom(l.RIGHT.out, width) < READABLE && fitZoom(l.DOWN.out, width) >= READABLE ? "DOWN" : "RIGHT"
}

/**
 * 部品の文字が読める最小の倍率。全体を入れるとこれより小さくなる図は、全体を入れずにこの倍率で描き、
 * ドラッグとミニマップで見て回れるようにする(小さすぎて読めない全体図より、読める一部のほうが役に立つ)。
 * 狭い画面では全体を入れるほうを優先する
 */
const READABLE = 0.8
const viewZoom = (graph: { width?: number; height?: number }, width: number) =>
  narrow(width) ? Math.max(fitOptions(width).minZoom, fitZoom(graph, width)) : Math.max(READABLE, fitZoom(graph, width))
/** 全体を入れると読めないほど小さくなるか */
const overflows = (graph: { width?: number; height?: number }, width: number) => !narrow(width) && fitZoom(graph, width) < READABLE

/** 図の縦横比に合わせた枠の高さ(全体を入れたときに上下が大きく空かないように) */
function frameHeight(graph: { width?: number; height?: number }, width: number) {
  const pad = padFor(width)
  const zoom = viewZoom(graph, width)
  // 右下の操作ボタンと図が重ならないよう、下に少し足す
  return Math.round(Math.min(maxFrame(), Math.max(160, (graph.height ?? 1) * zoom + 2 * pad + 24)))
}

const ARIA_LABELS = {
  "node.a11yDescription.default": "Enter で選択します。",
  "node.a11yDescription.keyboardDisabled": "Enter で選択します。",
  "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }: { direction: string; x: number; y: number }) => `${direction}へ移動しました(${x}, ${y})`,
  "edge.a11yDescription.default": "接続線",
  "minimap.ariaLabel": "ミニマップ",
  "handle.ariaLabel": "接続点",
}

function Controls({ onFit }: { onFit: () => void }) {
  const rf = useReactFlow()
  const items = [
    { label: "縮小", icon: Minus, run: () => rf.zoomOut({ duration: 150 }) },
    { label: "拡大", icon: Plus, run: () => rf.zoomIn({ duration: 150 }) },
    { label: "全体を表示", icon: Maximize, run: onFit },
  ]
  return (
    <ButtonGroup className="rounded-lg bg-raised shadow-xs" aria-label="キャンバス操作">
      {items.map((it) => (
        <Tooltip key={it.label}>
          <TooltipTrigger render={<Button variant="outline" size="icon-sm" className="bg-raised shadow-none" aria-label={it.label} onClick={it.run} />}>
            <it.icon size={14} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">{it.label}</TooltipContent>
        </Tooltip>
      ))}
    </ButtonGroup>
  )
}

/** 影響の対象(部品・API・テーブル・列・バケット)から、図の上で波及が及ぶ部品を集める */
function impactComponents(model: Model, targets: string[]): Set<string> {
  const out = new Set<string>()
  for (const t of targets) {
    const id = columnTable(model, t) ?? t
    if (model.components.has(id)) out.add(id)
    const e = model.endpoints.get(id)
    if (e) endpointLinks(e).components.forEach((c) => out.add(c))
    const d = model.tables.get(id)
    if (d) [d.store, ..."accessedBy" in d ? d.accessedBy : []].forEach((c) => out.add(c))
  }
  return out
}

function Canvas({ highlight: given_hl, route }: { highlight?: string[]; route?: Route }) {
  const { model, changed } = useSpecData()
  const { selected, select, focus } = useUI()
  const spec = model.spec
  // 手順をたどるときは、光らせる手順の部品(なければ手順に出てくる部品すべて)を強調する
  const routeSteps = route ? (route.active ? route.active.map((i) => route.steps[i]) : route.steps) : undefined
  const highlight = routeSteps ? routeSteps.flatMap((x) => [x.from, x.to]) : given_hl
  const hlGiven = given_hl?.join(" ") ?? ""
  const routeKey = route ? `${route.steps.map((x) => `${x.from}>${x.to}`).join(" ")}|${route.active?.join(",") ?? ""}` : ""
  const [all, setAll] = useState<Awaited<ReturnType<typeof layout>> | null>(null)
  const [dir, setDir] = useState<Dir>("RIGHT")
  const laid = all?.[dir]
  const [overflow, setOverflow] = useState(false)
  const [fitted, setFitted] = useState(false)
  const [height, setHeight] = useState(480)
  // ホバー中の部品か線。選択と同じ強調を、インスペクタを開かずに見せる
  const [hover, setHover] = useState<{ node: string } | { edge: number } | null>(null)
  const rf = useReactFlow()
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    layout(spec).then(
      (l) => alive && setAll(l),
      (e) => console.warn("構成図の配置に失敗しました", e),
    )
    return () => {
      alive = false
    }
  }, [spec])

  // 図を寄せる先。手順をたどるときは手順すべての部品にする(手順にマウスを乗せるたびに図が動かないように)
  const hlKey = (route ? route.steps.flatMap((x) => [x.from, x.to]) : highlight)?.join(" ") ?? ""
  /** 図を枠に入れる。読めないほど小さくなるなら、読める倍率で流れの始まり(左か上)から見せる。whole なら必ず全体を入れる */
  const fit = useCallback(
    (duration = 0, whole = false) => {
      const w = wrap.current?.clientWidth ?? 1000
      const g = laid?.out
      // 強調する部品があり全体が読めない大きさなら、強調した部品が読める大きさで入るように寄せる(文書の構成図はそこを話している)
      const hl = hlKey ? hlKey.split(" ") : []
      const focusIds = spec.components.filter((c) => hl.includes(c.id) || (c.zone && hl.includes(c.zone))).map((c) => ({ id: c.id }))
      if (!whole && g && overflows(g, w) && focusIds.length) {
        void rf.fitView({ nodes: focusIds, padding: `${padFor(w)}px`, minZoom: READABLE, maxZoom: MAX_ZOOM, duration }).then(() => setFitted(true))
        return
      }
      if (!whole && g && overflows(g, w)) {
        const z = READABLE
        const h = frameHeight(g, w)
        const gw = (g.width ?? 0) * z
        const gh = (g.height ?? 0) * z
        // はみ出さない向きは中央に、はみ出す向きは始まりの端に寄せる
        const x = gw + 2 * FIT_PAD <= w ? (w - gw) / 2 : FIT_PAD
        const y = gh + 2 * FIT_PAD + 24 <= h ? (h - 24 - gh) / 2 : FIT_PAD
        void rf.setViewport({ x, y, zoom: z }, { duration }).then(() => setFitted(true))
        return
      }
      void rf.fitView({ ...fitOptions(w), duration }).then(() => setFitted(true))
    },
    // 強調は配列の中身で比べる(呼び出し側が毎回新しい配列を渡しても、図を入れ直さない)
    [rf, laid, hlKey, spec],
  )

  // 配置が決まったとき、と枠の幅が変わったとき(インスペクタの開閉など)に全体を入れ直す
  useEffect(() => {
    if (!all || !wrap.current) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      const w = wrap.current?.clientWidth ?? 1000
      const d = pickDir(all, w)
      setDir(d)
      setOverflow(overflows(all[d].out, w))
      // 高さを変えてから(次のフレームで)全体を入れる
      setHeight(frameHeight(all[d].out, w))
      frame = requestAnimationFrame(() => requestAnimationFrame(() => fit()))
    }
    let lastW = wrap.current.clientWidth
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      if (Math.abs(w - lastW) < 1) return
      lastW = w
      schedule()
    })
    ro.observe(wrap.current)
    schedule()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [all, fit])

  // 検索やリンクから部品へ移動してきたら、その部品と接続先が見えるように寄せる
  useEffect(() => {
    if (!laid || !focus || !model.components.has(focus.id)) return
    const ids = new Set([focus.id])
    spec.connections.forEach((k) => (k.from === focus.id || k.to === focus.id) && (ids.add(k.from), ids.add(k.to)))
    const frame = requestAnimationFrame(() => void rf.fitView({ nodes: [...ids].map((id) => ({ id })), padding: "15%", maxZoom: MAX_ZOOM, duration: 300 }))
    return () => cancelAnimationFrame(frame)
  }, [laid, focus, model.components, spec.connections, rf])

  const { nodes, edges } = useMemo(() => {
    if (!all || !laid) return { nodes: [], edges: [] }
    const spec = all.spec
    const comps = new Map(spec.components.map((c) => [c.id, c]))
    const zones = new Map(spec.zones.map((z) => [z.id, z]))
    const selComp = selected && model.components.has(selected) ? selected : null
    // 影響を選んでいるときは、波及する部品とそのあいだの線を浮かせる(どこまで及ぶかを図で見せる)
    const impact = !hover && selected ? model.impacts.get(selected) : undefined
    // 文書の構成図は、書き手が指した部品(ゾーンなら中の部品)を、何も選んでいない間ずっと浮かせる
    const marked = highlight?.length ? new Set(spec.components.filter((c) => highlight.includes(c.id) || (c.zone && highlight.includes(c.zone))).map((c) => c.id)) : undefined
    const reach = impact ? impactComponents(model, impact.targets) : !hover && !selComp ? marked : undefined
    // 手順をたどるときは、手順のやりとりにあたる線(向きは問わない)と、その手順の番号
    const nums = new Map<Spec["connections"][number], number[]>()
    const stepEdge = (x: { from: string; to: string }) => spec.connections.find((k) => (k.from === x.from && k.to === x.to) || (k.from === x.to && k.to === x.from))
    const bubbleEdge = route?.bubble && reach === marked ? stepEdge(route.steps[route.bubble.step]) : undefined
    const travel = new Map<Spec["connections"][number], "forward" | "back">()
    if (route && reach === marked)
      route.steps.forEach((x, j) => {
        if (route.active && !route.active.includes(j)) return
        const k = stepEdge(x)
        if (!k) return
        nums.set(k, [...(nums.get(k) ?? []), j + 1])
        if (route.active) travel.set(k, k.from === x.from ? "forward" : "back")
      })
    // 強調の起点: ホバー中の線 > ホバー中の部品 > 選択中の部品
    const hoverEdge = hover && "edge" in hover ? spec.connections[hover.edge] : undefined
    const focusComp = hover && "node" in hover ? hover.node : hoverEdge ? null : selComp
    const isOn = (k: Spec["connections"][number]) =>
      route && reach === marked ? nums.has(k) : reach ? reach.has(k.from) && reach.has(k.to) : hoverEdge ? k === hoverEdge : !!focusComp && (k.from === focusComp || k.to === focusComp)
    const active = !!(hoverEdge || focusComp || reach?.size)
    const related = new Set<string>(reach)
    spec.connections.forEach((k) => isOn(k) && (related.add(k.from), related.add(k.to)))
    if (focusComp) related.add(focusComp)
    const nodes: Node[] = []
    const compNode = (n: ElkNode, parentId?: string): Node<CompData> => {
      const c = comps.get(n.id)!
      const state = c.id === selComp ? "sel" : !active ? "idle" : related.has(c.id) ? "rel" : "dim"
      return {
        id: c.id,
        type: "comp",
        parentId,
        position: { x: n.x!, y: n.y! },
        data: { id: c.id, name: c.name, tech: c.tech, kind: c.kind, change: c.change, review: model.review.get(c.id)?.status, state, flash: changed.has(c.id), impacts: model.impactsFor(c.id).map((x) => x.id) },
        draggable: false,
        width: NW,
        height: NH,
      }
    }
    for (const n of laid.out.children ?? []) {
      if (n.id.startsWith("zone:")) {
        const z = zones.get(n.id.slice(5))!
        nodes.push({ id: n.id, type: "zone", position: { x: n.x!, y: n.y! }, data: { name: z.name }, style: { width: n.width, height: n.height }, selectable: false, draggable: false, focusable: false, zIndex: -1 })
        for (const ch of n.children ?? []) nodes.push(compNode(ch, n.id))
      } else nodes.push(compNode(n))
    }
    const edges: Edge<EdgeData>[] = spec.connections.flatMap((k, i) => {
      if (!comps.has(k.from) || !comps.has(k.to)) return []
      const state = !active ? "idle" : isOn(k) ? "on" : "dim"
      const color = edgeColor(state, k.change === "removed")
      const marker = { type: MarkerType.ArrowClosed, color, width: 14, height: 14 }
      return {
        id: `e${i}`,
        source: k.from,
        target: k.to,
        type: "elk",
        markerEnd: marker,
        markerStart: k.both ? marker : undefined,
        data: { points: laid.paths[i], label: k.label, labelBox: laid.labelBoxes[i], nums: state === "on" ? nums.get(k) : undefined, travel: state === "on" ? travel.get(k) : undefined, bubble: k === bubbleEdge && route?.bubble ? { content: route.bubble.content, below: (laid.labelBoxes[i]?.y ?? mid(laid.paths[i]).y) < (laid.out.height ?? 0) * 0.35 } : undefined, async: k.async, removed: k.change === "removed", state, onHover: (on) => setHover(on ? { edge: i } : null) },
      }
    })
    // 選択に関わる線を最後に描いて上に出す(zIndex を使うとラベルより上に来てしまう)
    edges.sort((a, b) => Number(a.data?.state === "on") - Number(b.data?.state === "on"))
    return { nodes, edges }
    // highlight は呼び出しごとに新しい配列になりうるので、中身(hlGiven・routeKey)で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, laid, model, selected, changed, hover, hlGiven, routeKey])

  return (
    <div ref={wrap} className="relative overflow-hidden rounded-xl border border-line bg-panel shadow-xs" style={{ height }}>
      {!laid && <div className="absolute inset-0 grid place-items-center text-sm text-faint">配置を計算中…</div>}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        onNodeClick={(_, n) => n.type === "comp" && select(n.id)}
        onNodeMouseEnter={(_, n) => n.type === "comp" && setHover({ node: n.id })}
        onNodeMouseLeave={() => setHover(null)}
        onEdgeMouseEnter={(_, e) => setHover({ edge: Number(e.id.slice(1)) })}
        onEdgeMouseLeave={() => setHover(null)}
        onPaneClick={() => select(null)}
        // ホイールはページのスクロールに使う。拡大縮小は Ctrl/⌘ + ホイール、ピンチ、ボタンで
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        zoomActivationKeyCode={["Meta", "Control"]}
        minZoom={0.2}
        maxZoom={1.8}
        ariaLabelConfig={ARIA_LABELS}
        proOptions={{ hideAttribution: true }}
        className={cn("[--xy-background-color:transparent]", !fitted && "invisible")}
      >
        <Background gap={18} size={1} color="var(--color-grid)" />
        {/* 全体が入りきらないときだけ、どこを見ているかと残りの部分を示す */}
        {overflow && (
          <MiniMap
            pannable
            zoomable
            position="bottom-left"
            ariaLabel="ミニマップ"
            bgColor="var(--color-raised)"
            nodeColor={(n) => (n.type === "zone" ? "var(--color-soft)" : "var(--color-line-2)")}
            maskColor="color-mix(in srgb, var(--color-ink) 5%, transparent)"
            maskStrokeColor="var(--color-primary)"
            maskStrokeWidth={2}
            className="m-3! overflow-hidden rounded-lg border border-line shadow-xs"
            style={{ width: 168, height: 100 }}
          />
        )}
      </ReactFlow>
      <div className="absolute right-0 bottom-0 p-3">
        <Controls onFit={() => fit(200, true)} />
      </div>
    </div>
  )
}

/**
 * 構成図。highlight の部品(ゾーンも可)を強調し、route を渡すと手順をたどる線に番号を振って光らせる
 */
export function ArchCanvas({ highlight, route }: { highlight?: string[]; route?: Route }) {
  return (
    <ReactFlowProvider>
      <Canvas highlight={highlight} route={route} />
    </ReactFlowProvider>
  )
}
