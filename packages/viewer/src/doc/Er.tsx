import { columnKeys, columnRef, type Column, type Table } from "@shinaps/devview-schema"
import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js"
import { Database } from "lucide-react"
import { useEffect, useState } from "react"
import { Change } from "../components/parts"
import { ZoomPane } from "../components/ZoomPane"
import { cn } from "../lib/utils"
import { textWidth } from "../lib/measure"

const elk = new ELK()
const HEAD = 42
const ROW = 30
const PAD = 14
const GAP = 12
/** 変更のピルの幅のめやす(箱の幅を決めるときだけ使う) */
const PILL = 46
/** 線の端の印(1・N)を置く、箱からの距離 */
const END = 22

type Rel = { from: string; fromCol: string; to: string; toCol?: string; one: boolean; optional: boolean }
type Box = { t: Table; x: number; y: number; w: number; h: number; keyW: number; nameW: number; typeW: number }
type Laid = { width: number; height: number; boxes: Map<string, Box> }

/** 描く列(入れ子は ER 図では出さない)と、外部キーから読む関係。参照先が描くテーブルにない線は引かない */
function relations(tables: Table[]): Rel[] {
  const names = new Set(tables.map((t) => t.name))
  return tables.flatMap((t) =>
    t.columns.flatMap((c) => {
      const r = columnRef(c)
      if (!r) return []
      const [to, toCol] = names.has(r) ? [r, undefined] : [r.slice(0, r.lastIndexOf(".")), r.slice(r.lastIndexOf(".") + 1)]
      if (!names.has(to)) return []
      return [{ from: t.name, fromCol: c.name, to, toCol, one: columnKeys(c).some((k) => k === "UQ" || k === "PK"), optional: !!c.null }]
    }),
  )
}

const keysOf = (c: Column) => [...columnKeys(c), ...(columnRef(c) ? ["FK"] : [])]

async function layout(tables: Table[], rels: Rel[]): Promise<Laid> {
  const sizes = new Map(
    tables.map((t) => {
      const keyW = Math.max(0, ...t.columns.map((c) => (keysOf(c).length ? textWidth(keysOf(c).join(" "), 10, 600, true) : 0)))
      const nameW = Math.max(0, ...t.columns.map((c) => textWidth(c.name, 12.5, 500, true) + (c.change ? PILL + 6 : 0)))
      const typeW = Math.max(0, ...t.columns.map((c) => textWidth(c.type + (c.null ? " NULL" : ""), 11.5, 400, true)))
      const body = PAD * 2 + (keyW ? keyW + GAP : 0) + nameW + GAP + typeW
      const head = PAD * 2 + 22 + textWidth(t.name, 14, 600) + (t.change ? PILL + 8 : 0)
      return [t.name, { keyW, nameW, typeW, w: Math.max(200, body, head), h: HEAD + Math.max(1, t.columns.length) * ROW }]
    }),
  )
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      // 参照される側(親)を左に、参照する側(子)を右に並べる
      "elk.direction": "RIGHT",
      "elk.layered.spacing.nodeNodeBetweenLayers": "120",
      "elk.spacing.nodeNode": "40",
      "elk.spacing.componentComponent": "56",
      "elk.padding": "[top=24,left=24,bottom=24,right=24]",
    },
    children: tables.map((t) => ({ id: t.name, width: sizes.get(t.name)!.w, height: sizes.get(t.name)!.h })),
    edges: rels.filter((r) => r.from !== r.to).map((r, i) => ({ id: `r${i}`, sources: [r.to], targets: [r.from] })),
  }
  const out = await elk.layout(graph)
  const boxes = new Map(
    (out.children ?? []).map((n) => {
      const s = sizes.get(n.id)!
      return [n.id, { t: tables.find((t) => t.name === n.id)!, x: n.x ?? 0, y: n.y ?? 0, w: s.w, h: s.h, keyW: s.keyW, nameW: s.nameW, typeW: s.typeW }]
    }),
  )
  return { width: out.width ?? 0, height: out.height ?? 0, boxes }
}

/** 列の行の中心の高さ。列が見つからなければ見出しの高さ */
function rowY(b: Box, col?: string) {
  const i = col === undefined ? b.t.columns.findIndex((c) => columnKeys(c).includes("PK")) : b.t.columns.findIndex((c) => c.name === col)
  return i < 0 ? b.y + HEAD / 2 : b.y + HEAD + i * ROW + ROW / 2
}

/** 1本の関係の線と、両端の印(親の側は1本線、子の側は「多」の三叉。相手がいなくてもよい側は丸) */
function RelLine({ r, a, b }: { r: Rel; a: Box; b: Box }) {
  const y1 = rowY(a, r.fromCol)
  const y2 = rowY(b, r.toCol)
  // 子(a)と親(b)の向き合う辺から出す。重なって並ぶ(同じ列)ときは、どちらも右の辺から回す
  const ac = a.x + a.w / 2
  const bc = b.x + b.w / 2
  const overlap = a.x < b.x + b.w && b.x < a.x + a.w
  const aRight = overlap ? true : ac < bc
  const bRight = overlap ? true : !aRight
  const x1 = aRight ? a.x + a.w : a.x
  const x2 = bRight ? b.x + b.w : b.x
  const s1 = aRight ? 1 : -1
  const s2 = bRight ? 1 : -1
  const k = overlap ? 60 : Math.max(48, Math.abs(x2 - x1) / 2)
  const d = `M${x1},${y1} C${x1 + s1 * k},${y1} ${x2 + s2 * k},${y2} ${x2},${y2}`
  // 子の側: 多なら三叉、1対1なら1本線
  const many = !r.one
  const childMark = many ? `M${x1 + s1 * 14},${y1} L${x1},${y1 - 7} M${x1 + s1 * 14},${y1} L${x1},${y1 + 7} M${x1 + s1 * 14},${y1} L${x1},${y1}` : `M${x1 + s1 * 10},${y1 - 7} L${x1 + s1 * 10},${y1 + 7}`
  // 親の側: 必ずいるなら2本線、いなくてもよいなら1本線と丸
  const parentMark = r.optional ? `M${x2 + s2 * 8},${y2 - 7} L${x2 + s2 * 8},${y2 + 7}` : `M${x2 + s2 * 8},${y2 - 7} L${x2 + s2 * 8},${y2 + 7} M${x2 + s2 * 13},${y2 - 7} L${x2 + s2 * 13},${y2 + 7}`
  return (
    <g data-rel={`${r.from}.${r.fromCol}`} className="text-faint">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} />
      <path d={childMark} fill="none" stroke="currentColor" strokeWidth={1.5} />
      <path d={parentMark} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {r.optional && <circle cx={x2 + s2 * 18} cy={y2} r={4} className="fill-panel" stroke="currentColor" strokeWidth={1.5} />}
      <text x={x1 + s1 * END} y={y1 - 9} textAnchor="middle" className="fill-muted-foreground text-2xs font-semibold">
        {many ? "N" : "1"}
      </text>
      <text x={x2 + s2 * (r.optional ? END + 8 : END)} y={y2 - 9} textAnchor="middle" className="fill-muted-foreground text-2xs font-semibold">
        {r.optional ? "0..1" : "1"}
      </text>
    </g>
  )
}

const ROW_TINT = { new: "bg-new/8 shadow-[inset_3px_0_var(--color-new)]", modified: "bg-mod/8 shadow-[inset_3px_0_var(--color-mod)]", removed: "bg-err/8 shadow-[inset_3px_0_var(--color-err)]" } as const

function TableBox({ b }: { b: Box }) {
  const { t } = b
  return (
    <div
      data-copy={t.name}
      className={cn("absolute overflow-hidden rounded-xl border bg-raised shadow-xs", t.change === "new" ? "border-new/60" : t.change === "removed" ? "border-err/50 border-dashed" : t.change === "modified" ? "border-mod/60" : "border-line-2")}
      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
    >
      <div className="flex items-center gap-2 border-b border-line bg-soft px-3.5" style={{ height: HEAD }}>
        <Database size={14} strokeWidth={1.75} aria-hidden="true" className="flex-none text-faint" />
        <span className={cn("min-w-0 text-sm font-semibold", t.change === "removed" && "line-through decoration-err/70")}>{t.name}</span>
        {t.change && <Change change={t.change} className="ml-auto" />}
      </div>
      {t.columns.map((c) => (
        <div key={c.name} data-col={c.name} title={c.desc || undefined} className={cn("flex items-center px-3.5 font-mono", c.change && ROW_TINT[c.change])} style={{ height: ROW, gap: GAP }}>
          {b.keyW > 0 && (
            <span className="flex-none text-[10px] font-semibold text-primary" style={{ width: b.keyW }}>
              {keysOf(c).join(" ")}
            </span>
          )}
          <span className="flex flex-none items-center gap-1.5" style={{ width: b.nameW }}>
            <span className={cn("text-[12.5px] font-medium text-ink", c.change === "removed" && "line-through decoration-err/70")}>{c.name}</span>
            {c.change && <Change change={c.change} />}
          </span>
          <span className="flex-none text-[11.5px] text-muted-foreground">
            {c.type}
            {c.null && <span className="text-faint"> NULL</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * ER図(```devview er)。テーブルを箱、外部キー(列の ref)を線にして、参照される側を左に並べる。
 * 線は外部キーの列と参照先の列を結び、端の印と「1」「N」「0..1」で何対何かを読ませる(記号を知らなくても読めるように数字も添える)。
 * 新規・変更・削除の列は色の帯とピルで出すので、マイグレーションのレビューでもそのまま使える
 */
export function ErDiagram({ tables }: { tables: Table[] }) {
  const [laid, setLaid] = useState<Laid | null>(null)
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
  return (
    <ZoomPane width={laid.width} height={laid.height} label="ER図">
      <div className="relative" style={{ width: laid.width, height: laid.height }}>
        <svg aria-hidden="true" width={laid.width} height={laid.height} className="absolute inset-0 overflow-visible">
          {rels.map((r, i) => {
            const a = laid.boxes.get(r.from)
            const b = laid.boxes.get(r.to)
            return a && b ? <RelLine key={i} r={r} a={a} b={b} /> : null
          })}
        </svg>
        {[...laid.boxes.values()].map((b) => (
          <TableBox key={b.t.name} b={b} />
        ))}
      </div>
    </ZoomPane>
  )
}
