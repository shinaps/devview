import { columnKeys, columnRef, type ChangeKind, type Column, type Table } from "@shinaps/devview-schema"
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js"
import { Database } from "lucide-react"
import { useEffect, useState } from "react"
import { Change } from "../components/parts"
import { ZoomPane } from "../components/ZoomPane"
import { FONT, rem, textWidth } from "../lib/measure"
import { roundedPath } from "../lib/path"
import { cn } from "../lib/utils"

const elk = new ELK()
/** 箱の寸法(rem から取る)。見出しの行・列の行の高さと、左右の余白・列の間 */
const HEAD = rem(2.75)
const ROW = rem(2.125)
const PAD = rem(0.875)
const GAP = rem(0.75)
/** 変更のピルの幅のめやす(箱の幅を決めるときだけ使う) */
const PILL = rem(3.25)
/** 線の端の印を置く、箱からの距離。印と「1」「N」の札が線の曲がり角にかからないよう、線は箱からこれ以上まっすぐ出す */
const END = rem(1.5)

type Pt = { x: number; y: number }
type Rel = { id: string; from: string; fromCol: string; to: string; toCol?: string; one: boolean; optional: boolean; change?: ChangeKind }
/** 変更前後の左右表示で描く側。変更前は新規を除き、変更後は削除を除く。なければ全部を描き、新規・変更・削除をすべて印で出す */
type Side = "before" | "after" | undefined
const shows = (change: ChangeKind | undefined, side: Side) => !(side === "before" && change === "new") && !(side === "after" && change === "removed")
/** その側で印を付ける変更。変更前は削除と変更、変更後は新規と変更(同じ変更を左右に一度ずつ出さない) */
const marks = (change: ChangeKind | undefined, side: Side) => (change && (side === undefined || change === "modified" || (side === "before" ? change === "removed" : change === "new")) ? change : undefined)
type Box = { t: Table; x: number; y: number; w: number; h: number; keyW: number; nameW: number }
type Laid = { width: number; height: number; boxes: Map<string, Box>; lines: Map<string, Pt[]> }

/** 描く列(入れ子は ER 図では出さない)と、外部キーから読む関係。参照先が描くテーブルにない線は引かない */
function relations(tables: Table[]): Rel[] {
  const names = new Set(tables.map((t) => t.name))
  return tables.flatMap((t) =>
    t.columns.flatMap((c) => {
      const r = columnRef(c)
      if (!r) return []
      const [to, toCol] = names.has(r) ? [r, undefined] : [r.slice(0, r.lastIndexOf(".")), r.slice(r.lastIndexOf(".") + 1)]
      if (!names.has(to)) return []
      return [{ id: `${t.name}.${c.name}`, from: t.name, fromCol: c.name, to, toCol, one: columnKeys(c).some((k) => k === "UQ" || k === "PK"), optional: !!c.null, change: c.change }]
    }),
  )
}

const keysOf = (c: Column) => [...columnKeys(c), ...(columnRef(c) ? ["FK"] : [])]

/** 参照先の列。指定がなければ主キー(なければ見出し) */
const targetIndex = (t: Table, col?: string) => (col === undefined ? t.columns.findIndex((c) => columnKeys(c).includes("PK")) : t.columns.findIndex((c) => c.name === col))
const rowCenter = (i: number) => (i < 0 ? HEAD / 2 : HEAD + i * ROW + ROW / 2)

/**
 * テーブルを ELK で並べ、線も ELK に直交で引かせる(構成図・手順図と同じ規則の線)。
 * 線は列の行の左右の辺(ポート)から出入りする: 参照される列は右の辺から出て、外部キーの列の左の辺に入る。
 * 自分自身を参照する線は、どちらも右の辺から出入りして箱の右で折り返す
 */
async function layout(tables: Table[], rels: Rel[]): Promise<Laid> {
  const sizes = new Map(
    tables.map((t) => {
      const keyW = Math.max(0, ...t.columns.map((c) => (keysOf(c).length ? textWidth(keysOf(c).join(" "), FONT.fine, 600, true) : 0)))
      const nameW = Math.max(0, ...t.columns.map((c) => textWidth(c.name, FONT.sm, 500, true) + (c.change ? PILL + GAP / 2 : 0)))
      const typeW = Math.max(0, ...t.columns.map((c) => textWidth(c.type + (c.null ? " NULL" : ""), FONT.sm, 400, true)))
      const body = PAD * 2 + (keyW ? keyW + GAP : 0) + nameW + GAP + typeW
      const head = PAD * 2 + rem(1.5) + textWidth(t.name, FONT.base, 600) + (t.change ? PILL + GAP : 0)
      return [t.name, { keyW, nameW, w: Math.ceil(Math.max(rem(13), body, head)), h: HEAD + Math.max(1, t.columns.length) * ROW }]
    }),
  )
  // 列ごとのポート。使う辺だけ作る(右: 参照される列、左: 外部キーの列。自己参照の外部キーは右)
  const ports = new Map<string, { id: string; side: "WEST" | "EAST"; y: number }[]>()
  const port = (table: string, i: number, side: "WEST" | "EAST", tag: string) => {
    const id = `${table}::${tag}::${side}`
    const list = ports.get(table) ?? []
    if (!list.some((p) => p.id === id)) list.push({ id, side, y: rowCenter(i) })
    ports.set(table, list)
    return id
  }
  const byName = new Map(tables.map((t) => [t.name, t]))
  const edges: ElkExtendedEdge[] = rels.map((r) => {
    const self = r.from === r.to
    const src = port(r.to, targetIndex(byName.get(r.to)!, r.toCol), "EAST", `t${targetIndex(byName.get(r.to)!, r.toCol)}`)
    const dst = port(r.from, byName.get(r.from)!.columns.findIndex((c) => c.name === r.fromCol), self ? "EAST" : "WEST", `f${r.fromCol}`)
    return { id: r.id, sources: [src], targets: [dst] }
  })
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      // 参照される側(親)を左に、参照する側(子)を右に並べる
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(rem(7)),
      "elk.layered.spacing.edgeNodeBetweenLayers": String(rem(1.5)),
      "elk.layered.spacing.edgeEdgeBetweenLayers": String(rem(0.875)),
      "elk.spacing.edgeEdge": String(rem(0.875)),
      "elk.spacing.edgeNode": String(rem(1.25)),
      "elk.spacing.nodeNode": String(rem(2.5)),
      "elk.spacing.componentComponent": String(rem(3.5)),
      "elk.padding": `[top=${rem(1.5)},left=${rem(1.5)},bottom=${rem(1.5)},right=${rem(1.5)}]`,
    },
    children: tables.map((t) => {
      const s = sizes.get(t.name)!
      return {
        id: t.name,
        width: s.w,
        height: s.h,
        layoutOptions: { "elk.portConstraints": "FIXED_POS" },
        ports: (ports.get(t.name) ?? []).map((p) => ({ id: p.id, width: 1, height: 1, x: p.side === "EAST" ? s.w : -1, y: p.y, layoutOptions: { "elk.port.side": p.side } })),
      }
    }),
    edges,
  }
  const out = await elk.layout(graph)
  const boxes = new Map(
    (out.children ?? []).map((n) => {
      const s = sizes.get(n.id)!
      return [n.id, { t: byName.get(n.id)!, x: n.x ?? 0, y: n.y ?? 0, w: s.w, h: s.h, keyW: s.keyW, nameW: s.nameW }]
    }),
  )
  const lines = new Map(
    (out.edges ?? []).flatMap((e) => {
      const sec = e.sections?.[0]
      if (!sec) return []
      return [[e.id, [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p) => ({ x: p.x, y: p.y }))] as const]
    }),
  )
  return { width: out.width ?? 0, height: out.height ?? 0, boxes, lines }
}

/** 線の端から線に沿って d だけ進んだ点と、その向き(端の印を線の向きに合わせて描く) */
function along(pts: Pt[], end: "start" | "end") {
  const [p, q] = end === "start" ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]]
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }
  return { p, u, at: (d: number, n = 0) => ({ x: p.x + u.x * d - u.y * n, y: p.y + u.y * d + u.x * n }) }
}

/**
 * 1本の関係の線と、両端の印。親(参照される側)の端は、必ずいるなら2本線、いなくてもよいなら1本線と丸。
 * 子(外部キーの側)の端は、多なら三叉、1対1なら1本線。記号を知らなくても読めるよう「1」「N」「0..1」も添える
 */
function RelLine({ r, pts, state, parent, tone }: { r: Rel; pts: Pt[]; state: "on" | "dim" | "idle"; parent?: { optional: boolean; label: string }; tone?: ChangeKind }) {
  const s = along(pts, "start")
  const e = along(pts, "end")
  const t = rem(0.4375)
  const seg = (a: Pt, b: Pt) => `M${a.x},${a.y} L${b.x},${b.y}`
  const bar = (m: typeof s, d: number) => seg(m.at(d, -t), m.at(d, t))
  // 親の端は同じ列から出る線で重なるので、まとめて1本だけが描く(parent を渡された線)
  const parentMark = !parent ? "" : parent.optional ? bar(s, rem(0.5)) : bar(s, rem(0.5)) + bar(s, rem(0.8125))
  const childMark = r.one ? bar(e, rem(0.625)) : seg(e.at(rem(0.875)), e.at(0, -t)) + seg(e.at(rem(0.875)), e.at(0, t)) + seg(e.at(rem(0.875)), e.at(0))
  // 札は線の上側(左右に出る線なら上、上下に出る線なら右)に置き、線と重ねない
  const labelAt = (m: typeof s, d: number) => {
    const p = m.at(d)
    return Math.abs(m.u.x) > 0.5 ? { x: p.x, y: p.y - rem(0.5) } : { x: p.x + rem(0.5), y: p.y }
  }
  const pl = labelAt(s, parent?.optional ? END + rem(0.5) : END)
  const cl = labelAt(e, END)
  return (
    <g data-rel={r.id} data-change={tone} className={cn("transition-opacity", state === "on" ? "text-primary" : tone ? LINE_TONE[tone] : "text-faint", state === "dim" && "opacity-25")}>
      <path d={roundedPath(pts, rem(0.75))} fill="none" stroke="currentColor" strokeWidth={state === "on" ? 2 : 1.5} />
      <path d={parentMark + childMark} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {parent?.optional && <circle cx={s.at(rem(1.125)).x} cy={s.at(rem(1.125)).y} r={rem(0.25)} className="fill-panel" stroke="currentColor" strokeWidth={1.5} />}
      {parent && (
        <text x={pl.x} y={pl.y} textAnchor="middle" {...HALO} className={cn("text-fine font-semibold", state === "on" ? "fill-primary" : "fill-muted-foreground")}>
          {parent.label}
        </text>
      )}
      <text x={cl.x} y={cl.y} textAnchor="middle" {...HALO} className={cn("text-fine font-semibold", state === "on" ? "fill-primary" : "fill-muted-foreground")}>
        {r.one ? "1" : "N"}
      </text>
    </g>
  )
}

/** 新規・変更・削除の線の色(外部キーの列の印に合わせる) */
const LINE_TONE = { new: "text-new", modified: "text-mod", removed: "text-err" } as const

/** 札の文字の縁取り。札が別の線の上に来ても読めるよう、背景の色で縁を付ける */
const HALO = { stroke: "var(--color-panel)", strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const

const ROW_TINT = { new: "bg-new/8 shadow-[inset_3px_0_var(--color-new)]", modified: "bg-mod/8 shadow-[inset_3px_0_var(--color-mod)]", removed: "bg-err/8 shadow-[inset_3px_0_var(--color-err)]" } as const

function TableBox({ b, dim, onHover, side }: { b: Box; dim: boolean; onHover: (on: boolean) => void; side: Side }) {
  const { t } = b
  const tc = marks(t.change, side)
  return (
    <div
      data-copy={t.name}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={cn(
        "absolute overflow-hidden rounded-xl border bg-raised shadow-xs transition-opacity",
        tc === "new" ? "border-new/60" : tc === "removed" ? "border-dashed border-err/50" : tc === "modified" ? "border-mod/60" : "border-line-2",
        dim && "opacity-45",
      )}
      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
    >
      <div className="flex items-center gap-2 border-b border-line bg-soft" style={{ height: HEAD, paddingInline: PAD }}>
        <Database strokeWidth={1.75} aria-hidden="true" className="size-4 flex-none text-faint" />
        <span className={cn("min-w-0 text-base font-semibold", tc === "removed" && "line-through decoration-err/70")}>{t.name}</span>
        {tc && <Change change={tc} className="ml-auto" />}
      </div>
      {t.columns.map((c) => {
        // その側にない列(変更前の新規・変更後の削除)は、差分の空き行と同じく行の場所だけ空けて、左右で同じ列が同じ高さに並ぶようにする
        if (!shows(c.change, side)) return <div key={c.name} data-col-gap={c.name} aria-hidden="true" className="bg-soft" style={{ height: ROW }} />
        const cc = marks(c.change, side)
        return (
          <div key={c.name} data-col={c.name} title={c.desc || undefined} className={cn("flex items-center font-mono", cc && ROW_TINT[cc])} style={{ height: ROW, gap: GAP, paddingInline: PAD }}>
            {b.keyW > 0 && (
              <span className="flex-none text-fine font-semibold text-primary" style={{ width: b.keyW }}>
                {keysOf(c).join(" ")}
              </span>
            )}
            <span className="flex flex-none items-center gap-1.5" style={{ width: b.nameW }}>
              <span className={cn("text-sm font-medium text-ink", cc === "removed" && "line-through decoration-err/70")}>{c.name}</span>
              {cc && <Change change={cc} />}
            </span>
            <span className="flex-none text-sm text-muted-foreground">
              {c.type}
              {c.null && <span className="text-faint"> NULL</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** 片側の図。テーブルの箱と線を、全体で決めた位置に描く(変更前後で同じテーブル・列が同じ位置に来る) */
function ErCanvas({ laid, rels: all, side, hover, setHover }: { laid: Laid; rels: Rel[]; side: Side; hover: string | null; setHover: (h: string | null) => void }) {
  const tables = new Map([...laid.boxes.values()].map((b) => [b.t.name, b.t]))
  const rels = all.filter((r) => shows(tables.get(r.from)?.change, side) && shows(tables.get(r.to)?.change, side) && shows(r.change, side))
  const touches = (r: Rel) => hover !== null && (r.from === hover || r.to === hover)
  // 同じ列(同じ点)から出る線の束ごとに、親の端の印と札を1つにまとめる。いなくてもよい線と必ずいる線が混ざるときは札に両方を書く
  const parents = new Map<Rel, { optional: boolean; label: string }>()
  const bundles = new Map<string, Rel[]>()
  for (const r of rels) {
    const p = laid.lines.get(r.id)?.[0]
    if (!p) continue
    const k = `${Math.round(p.x)},${Math.round(p.y)}`
    bundles.set(k, [...(bundles.get(k) ?? []), r])
  }
  for (const group of bundles.values()) {
    // 強調している線があれば、その線が束の印を描く(上に重なって色が付く)
    const lead = group.find(touches) ?? group[0]
    const kinds = [...new Set(group.map((r) => (r.optional ? "0..1" : "1")))]
    parents.set(lead, { optional: kinds.length === 1 && kinds[0] === "0..1", label: kinds.join("・") })
  }
  const near = new Set(hover ? rels.filter(touches).flatMap((r) => [r.from, r.to]).concat(hover) : [])
  return (
    <div className="relative" style={{ width: laid.width, height: laid.height }}>
      <svg aria-hidden="true" width={laid.width} height={laid.height} className="absolute inset-0 overflow-visible">
        {[...rels]
          .sort((a, b) => Number(touches(a)) - Number(touches(b)))
          .map((r) => {
            const pts = laid.lines.get(r.id)
            return pts && pts.length > 1 ? <RelLine key={r.id} r={r} pts={pts} parent={parents.get(r)} tone={marks(r.change, side)} state={hover === null ? "idle" : touches(r) ? "on" : "dim"} /> : null
          })}
      </svg>
      {[...laid.boxes.values()]
        .filter((b) => shows(b.t.change, side))
        .map((b) => (
          <TableBox key={b.t.name} b={b} side={side} dim={hover !== null && !near.has(b.t.name)} onHover={(on) => setHover(on ? b.t.name : null)} />
        ))}
    </div>
  )
}

/**
 * ER図(```devview er)。テーブルを箱、外部キー(列の ref)を線にして、参照される側を左に並べる。
 * 線は参照される列の右の辺から、外部キーの列の左の辺へ、構成図と同じ直交の線で結ぶ。
 * テーブルに指を置くと、そのテーブルの線とつながる相手だけを強調する(テーブルが多いと線をたどりにくいため)。
 * 新規・変更・削除の列は色の帯とピルで出すので、マイグレーションのレビューでもそのまま使える。
 * diff なら、変更前(新規を除く)と変更後(削除を除く)を左右に並べる。配置は両方を合わせた全体で一度だけ決め、同じテーブル・列を同じ位置に描く
 */
export function ErDiagram({ tables, diff }: { tables: Table[]; diff?: boolean }) {
  const [laid, setLaid] = useState<Laid | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const rels = relations(tables)
  const key = JSON.stringify(tables)
  useEffect(() => {
    let live = true
    void layout(tables, relations(tables)).then((l) => live && setLaid(l))
    return () => {
      live = false
    }
    // tables は描くたびに新しい配列になるので、中身(key)で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!laid) return <div className="h-60 rounded-xl border border-line bg-panel" />
  const canvas = (side: Side) => <ErCanvas laid={laid} rels={rels} side={side} hover={hover} setHover={setHover} />
  return diff ? (
    <ZoomPane width={laid.width} height={laid.height} label="ER図の変更前と変更後" panes={[{ label: "変更前", node: canvas("before") }, { label: "変更後", node: canvas("after") }]} />
  ) : (
    <ZoomPane width={laid.width} height={laid.height} label="ER図">
      {canvas(undefined)}
    </ZoomPane>
  )
}
