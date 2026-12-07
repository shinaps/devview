import type { Spec } from "@specview/schema"
import { Background, BaseEdge, EdgeLabelRenderer, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { Maximize, Minus, Plus } from "lucide-react"
import { memo, useEffect, useMemo, useState } from "react"
import { useSpec } from "../lib/store"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn, KindIcon, Pill } from "../components/parts"

const elk = new ELK()
const NW = 172
const NH = 56

type Pt = { x: number; y: number }
type CompData = { id: string; name: string; tech: string; kind: Spec["components"][number]["kind"]; change?: "new" | "modified" | "removed"; state: "sel" | "rel" | "dim" | "idle"; flash: boolean }
type ZoneData = { name: string }
type EdgeData = { points: Pt[]; label: string; labelPos?: Pt; async?: boolean; state: "on" | "dim" | "idle" }

/** 文字幅のざっくりした見積もり(11px)。 */
const textWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11 : 6.4), 0) + 10

/** 同一直線上の点と、数pxの段差を取り除く */
function straighten(input: Pt[]): Pt[] {
  const pts = input.map((p) => ({ ...p }))
  for (let k = 1; k < pts.length - 2; k++) {
    const [a, b] = [pts[k], pts[k + 1]]
    if (Math.hypot(b.x - a.x, b.y - a.y) >= 10) continue
    if (a.x === b.x) {
      pts[k - 1].y = b.y
      a.y = b.y
    } else if (a.y === b.y && k > 1) {
      pts[k - 1].x = b.x
      a.x = b.x
    }
  }
  const out: Pt[] = []
  for (const p of pts) {
    const q = out[out.length - 1]
    const r = out[out.length - 2]
    if (q && q.x === p.x && q.y === p.y) continue
    if (q && r && ((r.x === q.x && q.x === p.x) || (r.y === q.y && q.y === p.y))) out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

type Box = { x: number; y: number; w: number; h: number }
const hit = (a: Box, b: Box) => a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2

/**
 * ラベルはELKに場所を取らせず(層が広がるため)後から置く。
 * 幹は複数の線で共有されるので、行き先に近い区間から順に、収まって他と重ならない位置を探す。
 */
function labelAt(points: Pt[], text: string, taken: Box[]): Pt | undefined {
  const w = textWidth(text)
  const h = 18
  const segs = points
    .slice(1)
    .map((b, i) => [points[i], b] as const)
    .reverse()
  const fits = ([a, b]: readonly [Pt, Pt]) => (a.y === b.y ? Math.abs(b.x - a.x) >= w + 16 : Math.abs(b.y - a.y) >= h + 16)
  let first: Box | undefined
  for (const [a, b] of [...segs.filter(fits), ...segs.filter((x) => !fits(x))]) {
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const box = { x: a.x + (b.x - a.x) * t - w / 2, y: a.y + (b.y - a.y) * t - h / 2, w, h }
      first ??= box
      if (!taken.some((o) => hit(o, box))) {
        taken.push(box)
        return { x: box.x, y: box.y }
      }
    }
  }
  if (first) taken.push(first)
  return first && { x: first.x, y: first.y }
}

async function layout(spec: Spec) {
  const inZone = new Set(spec.components.filter((c) => c.zone).map((c) => c.id))
  const leaf = (id: string): ElkNode => ({ id, width: NW, height: NH })
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.json.edgeCoords": "ROOT",
      "elk.json.shapeCoords": "PARENT",
      "elk.layered.spacing.nodeNodeBetweenLayers": "40",
      "elk.layered.spacing.edgeNodeBetweenLayers": "16",
      "elk.spacing.nodeNode": "20",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      // 同じ部品から出る線を1本の幹にまとめ、階層の境目でできる細かい折れを無くす
      "elk.layered.mergeEdges": "true",
      "elk.padding": "[top=24,left=24,bottom=24,right=24]",
    },
    children: [
      ...spec.zones
        .filter((z) => spec.components.some((c) => c.zone === z.id))
        .map((z) => ({
          id: `zone:${z.id}`,
          layoutOptions: { "elk.padding": "[top=36,left=12,bottom=12,right=12]" },
          children: spec.components.filter((c) => c.zone === z.id).map((c) => leaf(c.id)),
        })),
      ...spec.components.filter((c) => !inZone.has(c.id)).map((c) => leaf(c.id)),
    ],
    edges: spec.connections.map((k, i) => ({
      id: `e${i}`,
      sources: [k.from],
      targets: [k.to],
    })),
  }
  const out = await elk.layout(graph)
  const edges: ElkExtendedEdge[] = []
  const walk = (n: ElkNode) => {
    edges.push(...((n.edges ?? []) as ElkExtendedEdge[]))
    n.children?.forEach(walk)
  }
  walk(out)
  return { out, edges }
}

const NODE_CHANGE = {
  new: "border-[color-mix(in_srgb,var(--color-new)_45%,var(--color-line-2))]",
  modified: "border-[color-mix(in_srgb,var(--color-mod)_50%,var(--color-line-2))]",
  removed: undefined,
}
/** 線は React Flow のハンドルを使わず ELK の座標で引くので、ハンドルは見えない点にする */
const handleClass = "pointer-events-none size-px! min-w-0! border-0! opacity-0"

/** React Flow の既定の線スタイルより優先させるため、インラインで渡す */
function edgeStyle(data: EdgeData) {
  return {
    stroke: data.state === "on" ? "var(--color-primary)" : "var(--color-edge)",
    strokeWidth: data.state === "on" ? 1.6 : 1.4,
    strokeDasharray: data.async ? "4 4" : undefined,
    opacity: data.state === "dim" ? 0.35 : 1,
    transition: "stroke 120ms, opacity 160ms",
  }
}

const CompNode = memo(({ data }: NodeProps<Node<CompData>>) => {
  const sel = data.state === "sel"
  return (
    <div
      className={cn(
        "relative flex h-14 w-43 cursor-pointer items-center gap-2.5 rounded-2xl border border-line-2 bg-raised px-3 shadow-xs transition-[border-color,box-shadow,opacity] duration-[120ms,120ms,160ms] hover:border-faint",
        data.change && NODE_CHANGE[data.change],
        sel && "border-primary shadow-[0_0_0_3px_var(--color-primary-ring)] hover:border-primary",
        data.state === "dim" && "opacity-45",
        data.flash && "animate-flash",
      )}
      data-ref={data.id}
    >
      <Handle type="target" position={Position.Left} className={handleClass} isConnectable={false} />
      {data.change && <Pill change={data.change} className="absolute -top-2.25 right-2.5 h-4.25 shadow-[0_0_0_2px_var(--color-panel)]" />}
      <KindIcon kind={data.kind} className={sel ? "border-kind/40 bg-kind/16" : undefined} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-md leading-[1.3] font-medium">{data.name}</span>
        <span className="truncate font-mono text-2xs leading-[1.4] text-muted-foreground">{data.tech}</span>
      </span>
      <Handle type="source" position={Position.Right} className={handleClass} isConnectable={false} />
    </div>
  )
})

const ZoneNode = memo(({ data }: NodeProps<Node<ZoneData>>) => (
  <div className="size-full rounded-4xl border border-dashed border-line-2 bg-soft">
    <span className="absolute top-2.5 left-3.5 text-xs font-semibold text-muted-foreground">{data.name}</span>
  </div>
))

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
  return (
    <>
      <BaseEdge path={roundedPath(data.points)} markerEnd={markerEnd} markerStart={markerStart} style={edgeStyle(data)} />
      {data.label && data.labelPos && (
        <EdgeLabelRenderer>
          <div
            className={cn(
              "nodrag nopan pointer-events-none absolute rounded-sm border border-line bg-panel px-1.5 py-px text-2xs leading-4 font-medium whitespace-nowrap text-muted-foreground",
              data.state === "on" && "bg-primary-soft text-primary",
              data.state === "dim" && "opacity-45",
            )}
            style={{ transform: `translate(${data.labelPos.x}px, ${data.labelPos.y}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

const nodeTypes = { comp: CompNode, zone: ZoneNode }
const edgeTypes = { elk: ElkEdge }

function Controls() {
  const rf = useReactFlow()
  const items = [
    { label: "縮小", icon: Minus, run: () => rf.zoomOut({ duration: 150 }) },
    { label: "拡大", icon: Plus, run: () => rf.zoomIn({ duration: 150 }) },
    { label: "全体を表示", icon: Maximize, run: () => rf.fitView({ duration: 200, padding: 0.06 }) },
  ]
  return (
    <ButtonGroup className="rounded-lg bg-raised shadow-xs" aria-label="キャンバス操作">
      {items.map((it) => (
        <Tooltip key={it.label}>
          <TooltipTrigger render={<Button variant="outline" size="icon-sm" className="bg-raised shadow-none" aria-label={it.label} onClick={it.run} />}>
            <it.icon size={14} />
          </TooltipTrigger>
          <TooltipContent side="top">{it.label}</TooltipContent>
        </Tooltip>
      ))}
    </ButtonGroup>
  )
}

function Canvas() {
  const { model, selected, select, changed } = useSpec()
  const spec = model.spec
  const [laid, setLaid] = useState<Awaited<ReturnType<typeof layout>> | null>(null)
  const rf = useReactFlow()

  useEffect(() => {
    let alive = true
    layout(spec).then((l) => alive && setLaid(l))
    return () => {
      alive = false
    }
  }, [spec])

  useEffect(() => {
    if (laid) requestAnimationFrame(() => rf.fitView({ padding: 0.08, minZoom: 0.45, maxZoom: 1.05 }))
  }, [laid, rf])

  const { nodes, edges } = useMemo(() => {
    if (!laid) return { nodes: [], edges: [] }
    const selComp = selected && spec.components.some((c) => c.id === selected) ? selected : null
    const related = new Set<string>(selComp ? [selComp] : [])
    if (selComp) spec.connections.forEach((k) => (k.from === selComp || k.to === selComp) && (related.add(k.from), related.add(k.to)))
    const nodes: Node[] = []
    for (const n of laid.out.children ?? []) {
      if (n.id.startsWith("zone:")) {
        const z = spec.zones.find((x) => `zone:${x.id}` === n.id)!
        nodes.push({ id: n.id, type: "zone", position: { x: n.x!, y: n.y! }, data: { name: z.name }, style: { width: n.width, height: n.height }, selectable: false, draggable: false, zIndex: -1 })
        for (const ch of n.children ?? []) nodes.push(compNode(ch, n.id))
      } else nodes.push(compNode(n))
    }
    function compNode(n: ElkNode, parentId?: string): Node<CompData> {
      const c = spec.components.find((x) => x.id === n.id)!
      const state = !selComp ? "idle" : c.id === selComp ? "sel" : related.has(c.id) ? "rel" : "dim"
      return {
        id: c.id,
        type: "comp",
        parentId,
        position: { x: n.x!, y: n.y! },
        data: { id: c.id, name: c.name, tech: c.tech, kind: c.kind, change: c.change, state, flash: changed.has(c.id) },
        draggable: false,
        width: NW,
        height: NH,
      }
    }
    const taken: Box[] = []
    for (const n of laid.out.children ?? []) {
      if (!n.id.startsWith("zone:")) taken.push({ x: n.x!, y: n.y!, w: NW, h: NH })
      for (const ch of n.children ?? []) taken.push({ x: n.x! + ch.x!, y: n.y! + ch.y!, w: NW, h: NH })
    }
    const edges: Edge<EdgeData>[] = laid.edges.map((e) => {
      const k = spec.connections[Number(e.id.slice(1))]
      const sec = e.sections?.[0]
      const points = sec ? straighten([sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint]) : []
      const state = !selComp ? "idle" : k.from === selComp || k.to === selComp ? "on" : "dim"
      const color = state === "on" ? "var(--color-primary)" : "var(--color-edge)"
      const marker = { type: MarkerType.ArrowClosed, color, width: 14, height: 14 }
      return {
        id: e.id,
        source: k.from,
        target: k.to,
        type: "elk",
        markerEnd: marker,
        markerStart: k.both ? marker : undefined,
        zIndex: state === "on" ? 2 : 0,
        data: { points, label: k.label, labelPos: k.label ? labelAt(points, k.label, taken) : undefined, async: k.async, state },
      }
    })
    return { nodes, edges }
  }, [laid, spec, selected, changed])

  return (
    <div className="relative h-[clamp(420px,58vh,640px)] overflow-hidden rounded-3xl border border-line bg-panel shadow-xs max-md:h-95">
      {!laid && <div className="absolute inset-0 grid place-items-center text-md text-faint">配置を計算中…</div>}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(_, n) => n.type === "comp" && select(n.id)}
        onPaneClick={() => select(null)}
        minZoom={0.3}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
        fitView
        fitViewOptions={{ padding: 0.08, minZoom: 0.45, maxZoom: 1.05 }}
        className="[--xy-background-color:transparent]"
      >
        <Background gap={18} size={1} color="var(--color-grid)" />
      </ReactFlow>
      <div className="absolute top-0 right-0 p-2.5">
        <Controls />
      </div>
    </div>
  )
}

export function ArchCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  )
}
