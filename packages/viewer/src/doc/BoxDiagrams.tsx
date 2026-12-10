import type { ChangeKind, ClassModel, ModelBox, ModelMember, ModelRelation, RequirementDiagram, UseCaseDiagram, View } from "@shinaps/devview-schema"
import { Boxes, ClipboardList, PersonStanding, Waypoints } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Change, RowId, STRUCK } from "../components/parts"
import { Prose } from "../components/Markdown"
import { useFitLayout, ZoomPane } from "../components/ZoomPane"
import { BOX_TONE, endMark, layoutGraph, layoutLayers, LINE_TONE, measureText, type EndMark, type GEdge, type GGroup, type GLaid, type GNode } from "../lib/boxGraph"
import type { Aim } from "../lib/fit"
import type { Pt } from "../lib/geom"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { roundedPath } from "../lib/path"
import { useSpecData } from "../lib/store"
import { cn } from "../lib/utils"
import { AttachMark, viewTitle } from "../components/ViewModal"
import { caseColumn } from "../lib/caseColumn"
import { ActivityDiagram } from "./Activity"
import { attachWidth, wrapLines } from "./ArchCanvas"

/** 検索の種類のアイコン(CommandPalette) */
export const DIAGRAM_ICON = { model: Boxes, usecase: PersonStanding, requirement: ClipboardList, activity: Waypoints }

type DiagramKind = keyof typeof DIAGRAM_ICON

/**
 * 箱と線の図(```devview <id>)。図の種類ごとの描き方に振り分ける。題を書いた図は、図の上に題を出す
 */
export function BoxDiagram({ id, kind }: { id: string; kind: DiagramKind }) {
  const { model } = useSpecData()
  const s = model.spec
  const body =
    kind === "model" ? <ClassDiagram m={s.models.find((x) => x.id === id)!} />
    : kind === "usecase" ? <UseCaseView u={s.usecases.find((x) => x.id === id)!} />
    : kind === "requirement" ? <RequirementView r={s.requirements.find((x) => x.id === id)!} />
    : <ActivityDiagram a={s.activities.find((x) => x.id === id)!} />
  const title = model.refs.get(id)?.title
  const Icon = DIAGRAM_ICON[kind]
  return (
    <div data-ref={id} data-diagram={kind} className="mb-5">
      {/* 見出しは手順図などほかの部品と同じ形(種類のアイコン・ID・題)にする */}
      <div data-diagram-head className="mb-2 flex items-center gap-2.5 text-sm">
        <Icon strokeWidth={1.75} aria-hidden="true" className="size-4 flex-none text-faint" />
        <RowId>{id}</RowId>
        {title && <span className="min-w-0 font-medium">{title}</span>}
      </div>
      {body}
    </div>
  )
}

/** 札の文字の縁取り。札が別の線の上に来ても読めるよう、地の色で縁を付ける */
const HALO = { stroke: "var(--color-panel)", strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const
/** 線の札の文字の大きさと、札の左右の余白 */
const LABEL_PAD = rem(0.5)
const LABEL_H = rem(1.25)
const label = (text: string, at: "center" | "head" | "tail") => ({ text, at, w: textWidth(text, FONT.fine, 600) + LABEL_PAD, h: LABEL_H })
/** 変更した属性の、変わった語の強調(ER 図の変更の行と同じ橙) */
const WORD_NEW = "rounded-sm bg-mod/25 px-0.5"

/** 描く側が組み立てる図: 箱(中身の要素つき)・囲み・線(端の印・破線・色) */
type Graph = {
  nodes: (GNode & { el: ReactNode; change?: ChangeKind; attach?: string[] })[]
  groups: (GGroup & { el: ReactNode; className: string })[]
  edges: (GEdge & { kind: string; start: EndMark; end: EndMark; dashed?: boolean; change?: ChangeKind; title?: string })[]
}

/**
 * 箱と線の図の共通の描き方。箱は HTML(文字を折り返せる)、線と札は SVG。箱に指を置くと、その箱の線とつながる箱だけを強調する。
 * 図は列の幅に合わせて並べ直し(useFitLayout)、最初の表示は縮めない(ZoomPane)
 */
function GraphView({
  label: name,
  keyText,
  build,
  prefer,
}: {
  label: string
  keyText: string
  build: () => Graph
  /** 図の種類ごとの並べ方。返さなければ(列の幅に入らないなど)ふつうの並べ方にする。attach は添付の印の行を足す */
  prefer?: (aim: Aim, attach: (g: Graph) => Graph) => Promise<(GLaid & { g: Graph }) | undefined>
}) {
  const fonts = useFontsVersion()
  const views = useSpecData().model.spec.views
  const { ref, laid, wide, hold, onSettle, onMove } = useFitLayout(`${keyText}:${fonts}`, async (aim) => {
    // 箱の大きさは文字の形で測るので、読み終えてから組み立てる
    await document.fonts?.ready
    const own = await prefer?.(aim, (g) => withAttach(g, views))
    if (own) return own
    const g = withAttach(build(), views)
    return { ...(await layoutGraph(g.nodes, g.groups, g.edges, aim)), g }
  })
  const [hover, setHover] = useState<string | null>(null)
  // 配置を計算している間の枠。画像にするときは、この印がなくなるまで待つ(lib/capture)
  if (!laid) return <div ref={ref} data-capture-busy className="h-60 rounded-xl border border-line bg-panel" />
  return (
    <div ref={ref}>
      <ZoomPane width={laid.width} height={laid.height} label={name} wide={wide} hold={hold} onMove={onMove} onSettle={onSettle}>
        <GraphCanvas laid={laid} hover={hover} setHover={setHover} />
      </ZoomPane>
    </div>
  )
}

/** 添付した図の印の行の高さ(印の行の高さと、箱との間) */
const ATTACH_ROW = rem(1.75)
/**
 * 図(view)を添付した箱の下に、印(AttachMark)の行を足す。箱の中に入れると、箱ごとに違う中身の測り方をそれぞれ直すことになるので、
 * 箱の外の下に置き、その分を箱の大きさに足して並べる(印が隣の箱や線に重ならないように)
 */
function withAttach(g: Graph, views: View[]): Graph {
  return {
    ...g,
    nodes: g.nodes.map((n) => {
      if (!n.attach?.length) return n
      const marks = n.attach.map((id) => ({ id, title: viewTitle(views, id) }))
      const w = Math.ceil(Math.max(n.w, marks.reduce((s, m) => s + attachWidth(m.title) + rem(0.25), 0)))
      return {
        ...n,
        w,
        h: n.h + ATTACH_ROW,
        el: (
          <div className="grid h-full justify-items-center" style={{ gridTemplateRows: `${n.h}px ${ATTACH_ROW}px` }}>
            <div style={{ width: n.w, height: n.h }}>{n.el}</div>
            <div className="flex items-end gap-1">
              {marks.map((m) => (
                <AttachMark key={m.id} id={m.id} title={m.title} />
              ))}
            </div>
          </div>
        ),
      }
    }),
  }
}

function GraphCanvas({ laid, hover, setHover }: { laid: GLaid & { g: Graph }; hover: string | null; setHover: (h: string | null) => void }) {
  const { g } = laid
  const touches = (e: Graph["edges"][number]) => hover !== null && (e.from === hover || e.to === hover)
  const near = new Set(hover ? g.edges.filter(touches).flatMap((e) => [e.from, e.to]).concat(hover) : [])
  return (
    <div data-graph className="relative" style={{ width: laid.width, height: laid.height }}>
      {g.groups.map((gr) => {
        const r = laid.groups.get(gr.id)
        return r ? (
          <div key={gr.id} data-group={gr.id} className={cn("absolute rounded-2xl border-[1.5px]", gr.className)} style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
            {gr.el}
          </div>
        ) : null
      })}
      <svg key={`${laid.width}x${laid.height}`} aria-hidden="true" width={laid.width} height={laid.height} className="absolute inset-0 animate-page-in overflow-visible motion-reduce:animate-none">
        {[...g.edges]
          .sort((a, b) => Number(touches(a)) - Number(touches(b)))
          .map((e) => {
            const l = laid.edges.get(e.id)
            if (!l || l.pts.length < 2) return null
            const on = touches(e)
            const marks = [endMark(l.pts, "start", e.start), endMark(l.pts, "end", e.end)].filter((m) => !!m)
            return (
              <g
                key={e.id}
                data-edge={e.id}
                data-kind={e.kind}
                data-start={e.start}
                data-end={e.end}
                data-from={e.from}
                data-to={e.to}
                data-change={e.change}
                className={cn("transition-opacity", on ? "text-primary" : e.change ? LINE_TONE[e.change] : "text-edge", hover !== null && !on && "opacity-25")}
              >
                {e.title && <title>{e.title}</title>}
                {/* なくなる関係は細かい点線(依存・実装の破線と見分ける) */}
                <path data-line d={roundedPath(l.pts, rem(0.5))} fill="none" stroke="currentColor" strokeWidth={on ? 2 : 1.5} strokeDasharray={e.change === "removed" ? "2 3" : e.dashed ? "6 4" : undefined} />
                {marks.map((m, i) => (
                  <path key={i} data-mark d={m.d} fill={m.fill === "line" ? "currentColor" : m.fill === "panel" ? "var(--color-panel)" : "none"} stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
                ))}
                {/* 線に重ねた札(関係の名前)は、下を通る線を地の色で切る(札がその線の途中にあると読める) */}
                {l.labels.filter((t) => t.at === "center").map((t, i) => (
                  <rect key={`bg${i}`} x={t.x} y={t.y} width={t.w} height={t.h} rx={rem(0.25)} fill="var(--color-panel)" />
                ))}
                {l.labels.map((t, i) => (
                  <text key={i} data-label={t.at} x={t.x + t.w / 2} y={t.y + t.h / 2} textAnchor="middle" dominantBaseline="central" {...HALO} className={cn("text-fine font-semibold", on ? "fill-primary" : "fill-muted-foreground")}>
                    {t.text}
                  </text>
                ))}
              </g>
            )
          })}
      </svg>
      {g.nodes.map((n) => {
        const r = laid.nodes.get(n.id)
        return r ? (
          <div
            key={n.id}
            data-node={n.id}
            data-in-group={n.group}
            data-change={n.change}
            onPointerEnter={() => setHover(n.id)}
            onPointerLeave={() => setHover(null)}
            className={cn("absolute transition-[left,top,opacity] duration-300 motion-reduce:transition-none", hover !== null && !near.has(n.id) && "opacity-45")}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
          >
            {n.el}
          </div>
        ) : null
      })}
    </div>
  )
}

/* ---------------- クラス図・ドメインモデル・オブジェクト図 ---------------- */

const PX = rem(0.75)
const HEAD_H = rem(2.5)
const ROW_H = rem(1.5)
const COMP_PY = rem(0.375)
const BADGE = rem(1.5)
const GAP = rem(0.5)
const PILL = rem(3.25)
const DESC_MAX = rem(16)
const DESC = "font-sans text-fine font-normal text-muted-foreground wrap-anywhere whitespace-normal"
const DESC_PB = rem(0.5)
/** 集約の境界の見出しの高さ */
const ZONE_TOP = rem(2.5)

/** 箱の種類の印(色付きの1文字)と、名前の横に出すステレオタイプ */
const BOX_KIND: Record<ModelBox["kind"], { letter: string; tone: string; stereo?: string }> = {
  class: { letter: "C", tone: "bg-series-1/15 text-series-1" },
  interface: { letter: "I", tone: "bg-series-3/15 text-series-3", stereo: "«interface»" },
  abstract: { letter: "A", tone: "bg-series-5/15 text-series-5", stereo: "«abstract»" },
  enum: { letter: "E", tone: "bg-series-4/20 text-series-4", stereo: "«enumeration»" },
  aggregate: { letter: "R", tone: "bg-series-2/15 text-series-2", stereo: "«aggregate root»" },
  entity: { letter: "En", tone: "bg-series-1/15 text-series-1", stereo: "«entity»" },
  value: { letter: "V", tone: "bg-series-6/15 text-series-6", stereo: "«value object»" },
  object: { letter: "O", tone: "bg-soft text-faint" },
}

const REL_LABEL: Record<ModelRelation["kind"], string> = { inherits: "継承", implements: "実装", composition: "合成", aggregation: "集約", association: "関連", dependency: "依存" }

/** 関係の種類ごとの線の端の印と破線(UML の描き方) */
const REL_LOOK: Record<ModelRelation["kind"], { start: EndMark; end: EndMark; dashed?: boolean; flip?: boolean }> = {
  // 親を上(先の層)に置くため、層の向きは子→親を逆にする
  inherits: { start: "none", end: "triangle", flip: true },
  implements: { start: "none", end: "triangle", dashed: true, flip: true },
  composition: { start: "diamond-filled", end: "none" },
  aggregation: { start: "diamond", end: "none" },
  association: { start: "none", end: "arrow" },
  dependency: { start: "none", end: "arrow", dashed: true },
}

/** 属性・メソッドの1行を、語の並びにする。変更の行は、変わった語の前に変更前の語を取り消し線で添える */
type Seg = { text: string; tone: "vis" | "name" | "type" | "sep" | "old" | "new" }
function memberSegs(m: ModelMember, object: boolean, method: boolean): Seg[] {
  const out: Seg[] = []
  const part = (cur: string | undefined, old: string | undefined, tone: Seg["tone"]) => {
    if (old !== undefined && old !== (cur ?? "") && m.change === "modified") {
      if (old) out.push({ text: old, tone: "old" }, { text: " ", tone: "sep" })
      if (cur) out.push({ text: cur, tone: "new" })
    } else if (cur) out.push({ text: cur, tone })
  }
  if (m.vis || m.before?.vis) {
    part(m.vis, m.before?.vis, "vis")
    out.push({ text: " ", tone: "sep" })
  }
  part(m.name, m.before?.name, "name")
  if (object) {
    if (m.value !== undefined || m.before?.value !== undefined) {
      out.push({ text: " = ", tone: "sep" })
      part(m.value, m.before?.value, "type")
    }
  } else if (m.type || m.before?.type) {
    out.push({ text: method ? " : " : ": ", tone: "sep" })
    part(m.type, m.before?.type, "type")
  }
  return out
}
const segText = (s: Seg[]) => s.map((x) => x.text).join("")

/**
 * 変わった行の印は、地の色と左の縦帯だけにする。行の頭の +・-・~ は可視性の記号(+ - # ~)と並んで「+ +」「~ -」と読めてしまうので、
 * 頭の記号は可視性に譲る
 */
const ROW_TONE: Record<ChangeKind, string> = {
  new: "bg-new/10 shadow-[inset_3px_0_0_var(--color-new)]",
  removed: "bg-err/10 shadow-[inset_3px_0_0_var(--color-err)]",
  modified: "bg-mod/10 shadow-[inset_3px_0_0_var(--color-mod)]",
}

function MemberRow({ m, object, method }: { m: ModelMember; object: boolean; method: boolean }) {
  return (
    <div data-member={m.name} data-change={m.change} className={cn("flex items-center font-mono text-sm whitespace-pre", m.change && ROW_TONE[m.change])} style={{ height: ROW_H, paddingInline: PX }}>
      <span className={cn(m.static && "underline", m.change === "removed" && STRUCK)}>
        {memberSegs(m, object, method).map((s, i) => (
          <span key={i} data-old={s.tone === "old" ? "" : undefined} className={cn(s.tone === "vis" && "text-faint", s.tone === "name" && "font-medium text-ink", s.tone === "type" && "text-muted-foreground", s.tone === "old" && cn("text-faint", STRUCK), s.tone === "new" && WORD_NEW)}>
            {s.text}
          </span>
        ))}
      </span>
    </div>
  )
}

function boxName(b: ModelBox) {
  const name = b.name ?? b.id
  return b.kind === "object" && b.of ? `${name}: ${b.of}` : name
}

/** 箱の見出しの高さ。ステレオタイプがあれば、名前の上にその1行を足す */
const STEREO_H = rem(1)
const headH = (b: ModelBox) => HEAD_H + (BOX_KIND[b.kind].stereo || (b.change === "modified" && b.before?.kind && b.before.kind !== b.kind) ? STEREO_H : 0)

function ClassBox({ b, w, descH, marks }: { b: ModelBox; w: number; descH: number; marks: { id: string; title: string }[] }) {
  const k = BOX_KIND[b.kind]
  const object = b.kind === "object"
  const renamed = b.change === "modified" && b.before?.name && b.before.name !== (b.name ?? b.id)
  const stereo = b.change === "modified" && b.before?.kind && b.before.kind !== b.kind ? BOX_KIND[b.before.kind].stereo ?? b.before.kind : undefined
  return (
    <div data-box-kind={b.kind} className={cn("h-full overflow-hidden rounded-xl border bg-raised shadow-xs", BOX_TONE(b.change))} style={{ width: w }}>
      {/* ステレオタイプは UML と同じく名前の上の行に置く(名前と同じ行に並べると、箱が横に広がって列に2つ並ばない) */}
      <div className="grid content-center border-b border-line bg-soft whitespace-nowrap" style={{ height: headH(b), paddingInline: PX }}>
        {(k.stereo || stereo) && (
          <span data-stereo className="text-fine leading-4 text-muted-foreground" style={{ paddingLeft: BADGE + GAP }}>
            {stereo && <span className={cn("mr-1 text-faint", STRUCK)}>{stereo}</span>}
            {k.stereo}
          </span>
        )}
        <span className="flex items-center" style={{ gap: GAP }}>
          {/* 種類の印は ER 図の PK / FK と同じ、箱を読むための目印なので text-fine(本文より目立たせない) */}
          <span aria-hidden="true" className={cn("grid flex-none place-items-center rounded-md font-mono text-fine font-bold", k.tone)} style={{ width: BADGE, height: BADGE }}>
            {k.letter}
          </span>
          {renamed && <span className={cn("text-sm text-faint", STRUCK)}>{b.before!.name}</span>}
          <span className={cn("text-base font-semibold", b.kind === "abstract" && "italic", object && "underline underline-offset-4", b.change === "removed" && STRUCK)}>{boxName(b)}</span>
          {b.change && <Change change={b.change} className="ml-auto" />}
        </span>
      </div>
      {b.desc && (
        <div data-box-desc className={DESC} style={{ paddingInline: PX, paddingTop: DESC_PB, height: descH }}>
          <Prose text={b.desc} />
        </div>
      )}
      {b.attrs.length > 0 && (
        <div className={cn(b.desc && "border-t border-line")} style={{ paddingBlock: COMP_PY }}>
          {b.attrs.map((m, i) => (
            <MemberRow key={i} m={m} object={object} method={false} />
          ))}
        </div>
      )}
      {b.methods.length > 0 && (
        <div className="border-t border-line" style={{ paddingBlock: COMP_PY }}>
          {b.methods.map((m, i) => (
            <MemberRow key={i} m={m} object={object} method />
          ))}
        </div>
      )}
      {marks.length > 0 && (
        <div data-box-attach className="flex items-center justify-center gap-1 border-t border-line" style={{ height: ATTACH_ROW }}>
          {marks.map((m) => (
            <AttachMark key={m.id} id={m.id} title={m.title} />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * クラス図・ドメインモデル・オブジェクト図。箱は区画(見出し・説明・属性・メソッド)に分け、関係は UML の矢じり・菱形と多重度で描く。
 * 集約ルートと、in でそれを指す箱は、集約の境界の囲みに入れる。継承と実装は親を上(縦に流すとき)・左(横に流すとき)に置く
 */
function ClassDiagram({ m }: { m: ClassModel }) {
  const views = useSpecData().model.spec.views
  const build = (): Graph => {
    const plain = (t: string) => t.replace(/\[\[([^\]]+)\]\]/g, "$1 ")
    const roots = new Set(m.boxes.filter((b) => b.kind === "aggregate").map((b) => b.id))
    const nodes = m.boxes.map((b) => {
      const k = BOX_KIND[b.kind]
      const renamed = b.change === "modified" && b.before?.name && b.before.name !== (b.name ?? b.id) ? textWidth(b.before.name, FONT.sm, 400) + GAP : 0
      const stereo = (k.stereo ? textWidth(k.stereo, FONT.fine, 400) + GAP : 0) + (b.change === "modified" && b.before?.kind && b.before.kind !== b.kind ? textWidth(BOX_KIND[b.before.kind].stereo ?? b.before.kind, FONT.fine, 400) + rem(0.25) : 0)
      const head = PX * 2 + BADGE + GAP + Math.max(renamed + textWidth(boxName(b), FONT.base, 600) + (b.change ? GAP + PILL : 0), stereo)
      const rows = [...b.attrs.map((x) => memberSegs(x, b.kind === "object", false)), ...b.methods.map((x) => memberSegs(x, false, true))].map((s) => textWidth(segText(s), FONT.sm, 500, true) + PX * 2 + rem(0.5))
      // 測った幅と描いた幅のわずかな差で最後の1字だけ次の行に落ちないよう、少し余らせる
      const descW = b.desc ? Math.min(DESC_MAX, textWidth(plain(b.desc), FONT.fine, 400) + 4) + PX * 2 + 2 : 0
      // 添付した図の印は箱の中の最後の区画に置く(箱の外の下に置くと、下へ出る線が印の行の下端から始まり、箱から離れて見える)
      const marks = (b.attach ?? []).map((id) => ({ id, title: viewTitle(views, id) }))
      const marksW = marks.length ? marks.reduce((s, x) => s + attachWidth(x.title) + rem(0.25), 0) + PX * 2 : 0
      const w = Math.ceil(Math.max(rem(9), head, descW, marksW, ...rows))
      const descH = b.desc ? measureText(plain(b.desc), w - 2 - PX * 2, DESC) + DESC_PB * 2 : 0
      const comps = (b.attrs.length ? b.attrs.length * ROW_H + COMP_PY * 2 + 1 : 0) + (b.methods.length ? b.methods.length * ROW_H + COMP_PY * 2 + 1 : 0)
      const h = Math.ceil(headH(b) + 1 + descH + comps + (marks.length ? ATTACH_ROW + 1 : 0) + 2)
      const group = roots.has(b.id) ? b.id : b.in && roots.has(b.in) ? b.in : undefined
      return { id: b.id, w, h, group, change: b.change, el: <ClassBox b={b} w={w} descH={descH} marks={marks} /> }
    })
    const groups = [...roots].map((r) => {
      const b = m.boxes.find((x) => x.id === r)!
      return {
        id: r,
        root: r,
        top: ZONE_TOP,
        label: rem(0.875) + textWidth(`集約 ${b.name ?? b.id}`, FONT.fine, 600),
        className: "border-dashed border-series-2/60 bg-series-2/[0.04]",
        el: (
          <span data-group-label className="absolute font-sans text-fine font-semibold whitespace-nowrap text-series-2" style={{ left: rem(0.875), top: rem(0.625) }}>
            集約 {b.name ?? b.id}
          </span>
        ),
      }
    })
    const objects = new Set(m.boxes.filter((b) => b.kind === "object").map((b) => b.id))
    const edges = m.relations.map((r, i) => {
      // インスタンスどうしのつながり(リンク)は、UML のオブジェクト図と同じく印のない線にする(層の向きだけ関係の種類に従う)
      const look = objects.has(r.from) && objects.has(r.to) ? { ...REL_LOOK[r.kind], start: "none" as const, end: "none" as const, dashed: false } : REL_LOOK[r.kind]
      const was = r.change === "modified" ? r.before : undefined
      const pair = (cur?: string, old?: string) => (old !== undefined && old !== (cur ?? "") ? `${old || "—"} → ${cur || "—"}` : cur)
      const kindNote = was?.kind && was.kind !== r.kind ? `${REL_LABEL[was.kind]}→${REL_LABEL[r.kind]}` : ""
      const mid = [kindNote, pair(r.label, was?.label)].filter(Boolean).join(" ")
      const tail = pair(r.fromMult, was?.fromMult)
      const head = pair(r.toMult, was?.toMult)
      return {
        id: `r${i}`,
        from: r.from,
        to: r.to,
        flip: look.flip,
        kind: r.kind,
        start: look.start,
        end: look.end,
        dashed: look.dashed,
        change: r.change,
        title: `${r.from} → ${r.to}: ${REL_LABEL[r.kind]}${r.label ? ` ${r.label}` : ""}`,
        labels: [...(mid ? [label(mid, "center")] : []), ...(tail ? [label(tail, "tail")] : []), ...(head ? [label(head, "head")] : [])],
      }
    })
    return { nodes, groups, edges }
  }
  return <GraphView label="クラス図" keyText={JSON.stringify(m)} build={build} />
}

/* ---------------- ユースケース図 ---------------- */

const ACTOR_FIG = rem(2.75)
const CASE_MAX = rem(12)
// 名前は配置のときに文節の切れ目で行に分ける(wrapLines。ブラウザに折らせると「キャンセル待 / ちに登録する」のように語の途中で折れる)
const CASE_TEXT = "text-sm font-medium text-ink text-center whitespace-pre"

function Actor({ name, change }: { name: string; change?: ChangeKind }) {
  const tone = change === "new" ? "text-new" : change === "removed" ? "text-err" : change === "modified" ? "text-mod" : "text-ink"
  return (
    <div className="flex h-full flex-col items-center">
      <svg aria-hidden="true" width={ACTOR_FIG * 0.7} height={ACTOR_FIG} viewBox="0 0 28 40" className={tone} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        <circle cx="14" cy="7" r="5" className="fill-raised" />
        <path d="M14 12 V26 M4 17 H24 M14 26 L6 38 M14 26 L22 38" />
      </svg>
      <span className={cn("text-sm font-medium whitespace-nowrap", change === "removed" && STRUCK)}>{name}</span>
      {change && <Change change={change} className="mt-0.5" />}
    </div>
  )
}

/** ユースケース図。アクターは人の形で境界の外に、ユースケースは楕円で境界の中に置く。include・extend は破線の矢印と «include»・«extend» */
function UseCaseView({ u }: { u: UseCaseDiagram }) {
  const build = (caseMax = CASE_MAX): Graph => {
    const actors = new Set(u.actors.map((a) => a.id))
    // 線を「ユースケース → アクター」とだけ書いたアクターは、外から呼ばれる側(支払いサービスなど)なので反対側(右・下)の端の層に置く。
    // ほかのアクターは、アクター → ユースケースの線の向きで自然に先の層に来る(先の層に固定すると、汎化の線が入るアクターで ELK が止まる)
    const served = (id: string) => u.links.some((l) => l.to === id && !actors.has(l.from)) && !u.links.some((l) => l.from === id && !actors.has(l.to))
    const nodes: Graph["nodes"] = [
      ...u.actors.map((a) => {
        const name = a.name ?? a.id
        const w = Math.ceil(Math.max(ACTOR_FIG, textWidth(name, FONT.sm, 500) + rem(0.5), a.change ? PILL : 0))
        return { id: a.id, w, h: Math.ceil(ACTOR_FIG + rem(1.5) + (a.change ? rem(1.5) : 0)), layer: served(a.id) ? ("last" as const) : undefined, change: a.change, attach: a.attach, el: <Actor name={name} change={a.change} /> }
      }),
      ...u.cases.map((c) => {
        const name = c.name ?? c.id
        const lines = wrapLines(name, FONT.sm, 500, caseMax).map((l) => l.trim())
        const inner = Math.max(...lines.map((l) => textWidth(l, FONT.sm, 500))) + 2
        const th = measureText(lines.join("\n"), inner, CASE_TEXT) + (c.change ? rem(1.5) : 0)
        // 楕円の中に文字の矩形が入る大きさ(内接する矩形は、楕円の幅・高さの約 0.7 倍)
        const w = Math.ceil(Math.max(inner / 0.72, rem(8)))
        const h = Math.ceil(Math.max(th / 0.62, rem(3.25)))
        return {
          id: c.id,
          w,
          h,
          group: u.system ? "system" : undefined,
          change: c.change,
          attach: c.attach,
          el: (
            <div data-case className={cn("grid h-full place-items-center rounded-[50%] border-[1.5px] bg-raised shadow-xs", BOX_TONE(c.change))}>
              <span className="grid justify-items-center gap-0.5" style={{ width: inner }}>
                <span className={cn(CASE_TEXT, c.change === "removed" && STRUCK)}>{lines.join("\n")}</span>
                {c.change && <Change change={c.change} />}
              </span>
            </div>
          ),
        }
      }),
    ]
    const groups = u.system
      ? [
          {
            id: "system",
            top: rem(2.5),
            className: "border-line-2 bg-soft/40",
            el: (
              <span data-group-label className="absolute text-sm font-semibold whitespace-nowrap" style={{ left: rem(1), top: rem(0.625) }}>
                {u.system}
              </span>
            ),
          },
        ]
      : []
    const edges: Graph["edges"] = u.links.map((l, i) => {
      const dashed = l.kind === "include" || l.kind === "extend"
      return {
        id: `l${i}`,
        from: l.from,
        to: l.to,
        kind: l.kind,
        start: "none",
        end: l.kind === "association" ? "none" : l.kind === "generalization" ? "triangle" : "arrow",
        dashed,
        change: l.change,
        // 汎化は親を先(左・上)に、extend は広げられる側を先に置く(矢印は書いた向きのまま)
        flip: l.kind === "generalization" || l.kind === "extend",
        labels: dashed ? [label(`«${l.kind}»`, "center")] : [],
      }
    })
    return { nodes, groups, edges }
  }
  const actors = new Set(u.actors.map((a) => a.id))
  /**
   * 本文の列(縦に流す幅)でも、アクターを左右の列に、ユースケースを境界の中の2列に並べる。ふつうの縦の並べ方では、アクターが上に並び、
   * ユースケースが include の深さごとに1段1つの階段になって縦に長く、遠いアクターへの線が図の縁を走って境界をまたぐ。
   * 列は、使う人のアクター・ほかのユースケースから線を受けないユースケース・受けるユースケース・外から呼ばれる側のアクター(served)の順。
   * 列の幅に入らなければ、ユースケースの名前を狭く折り返して試す。それでも入らなければ、ユースケースを境界の中に1列に積む(caseColumn)
   */
  const columns = async (aim: Aim, attach: (g: Graph) => Graph) => {
    if (aim.dir !== "DOWN") return undefined
    for (const max of [CASE_MAX, rem(8), rem(7)]) {
      const g = attach(build(max))
      // アクターどうしの汎化は同じ列の中の線なので、層の配置に入れず、あとで縦に結ぶ(入れると親と子が別の列に分かれ、図が1列ぶん広がる)
      const inner = g.edges.filter((e) => actors.has(e.from) && actors.has(e.to))
      const rest = g.edges.filter((e) => !inner.includes(e))
      const fed = new Set(rest.filter((e) => !actors.has(e.from) && !actors.has(e.to)).map((e) => (e.flip ? e.from : e.to)))
      const layers = new Map(g.nodes.map((n) => [n.id, actors.has(n.id) ? (n.layer === "last" ? 3 : 0) : fed.has(n.id) ? 2 : 1]))
      const L = await layoutLayers(g.nodes, g.groups, rest, { ...aim, dir: "RIGHT" }, layers, rem(2))
      if (L.width > aim.width - 48) continue
      const edges = new Map(L.edges)
      for (const e of inner) {
        const a = L.nodes.get(e.from)!, b = L.nodes.get(e.to)!
        const up = b.y < a.y
        const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w)
        const ya = up ? a.y : a.y + a.h, yb = up ? b.y + b.h : b.y
        // 2人が横に重なればまっすぐ、重ならなければ間の高さで折る
        const pts: Pt[] =
          lo + 4 < hi
            ? [{ x: (lo + hi) / 2, y: ya }, { x: (lo + hi) / 2, y: yb }]
            : [{ x: a.x + a.w / 2, y: ya }, { x: a.x + a.w / 2, y: (ya + yb) / 2 }, { x: b.x + b.w / 2, y: (ya + yb) / 2 }, { x: b.x + b.w / 2, y: yb }]
        edges.set(e.id, { pts, labels: [] })
      }
      return { ...L, edges, g }
    }
    // 2列が入らない狭い列では、ユースケースを境界の中に1列に積む(ELK を使わずに置く)
    for (const max of [CASE_MAX, rem(8), rem(7), rem(6)]) {
      const g = attach(build(max))
      const L = caseColumn(g.nodes, g.groups, g.edges, actors)
      if (L.width <= aim.width - 48) return { ...L, g }
    }
    return undefined
  }
  return <GraphView label="ユースケース図" keyText={JSON.stringify(u)} build={build} prefer={columns} />
}

/* ---------------- 要件図 ---------------- */

const REQ_STEREO: Record<RequirementDiagram["items"][number]["kind"], string> = {
  requirement: "«requirement»",
  functional: "«functionalRequirement»",
  interface: "«interfaceRequirement»",
  performance: "«performanceRequirement»",
  physical: "«physicalRequirement»",
  design: "«designConstraint»",
}
const RISK = { low: "低", medium: "中", high: "高" } as const
const VERIFY = { analysis: "分析", inspection: "検査", test: "試験", demonstration: "実演" } as const
const LINK_LABEL: Record<RequirementDiagram["links"][number]["kind"], string> = {
  satisfies: "«satisfy»",
  derives: "«deriveReqt»",
  verifies: "«verify»",
  refines: "«refine»",
  traces: "«trace»",
  contains: "",
  copies: "«copy»",
}
const REQ_W = rem(17)
const REQ_TEXT = "text-sm leading-normal whitespace-normal wrap-anywhere"
const META_H = rem(1.5)

function ReqBox({ head, stereo, change, children }: { head: ReactNode; stereo: string; change?: ChangeKind; children: ReactNode }) {
  return (
    <div className={cn("h-full overflow-hidden rounded-xl border bg-raised shadow-xs", BOX_TONE(change))}>
      <div className="border-b border-line bg-soft" style={{ paddingInline: PX, paddingBlock: rem(0.375) }}>
        <div className="text-fine text-muted-foreground" style={{ height: rem(1.125) }}>
          {stereo}
        </div>
        <div className="flex items-center whitespace-nowrap" style={{ height: rem(1.5), gap: GAP }}>
          {head}
          {change && <Change change={change} className="ml-auto" />}
        </div>
      </div>
      <div style={{ paddingInline: PX, paddingBlock: rem(0.5) }}>{children}</div>
    </div>
  )
}
const REQ_HEAD = rem(1.125) + rem(1.5) + rem(0.75) + 1

/** 要件図。要件は番号・名前・文・リスク・検証方法の箱、満たす・検証する要素は別の箱。関係は破線の矢印と «satisfy» などの札 */
function RequirementView({ r }: { r: RequirementDiagram }) {
  const build = (): Graph => {
    const nodes: Graph["nodes"] = [
      ...r.items.map((x) => {
        const head = PX * 2 + textWidth(x.id, FONT.sm, 600, true) + GAP + (x.name ? textWidth(x.name, FONT.base, 600) : 0) + (x.change ? GAP + PILL : 0)
        const w = Math.ceil(Math.max(REQ_W, head, textWidth(REQ_STEREO[x.kind], FONT.fine, 400) + PX * 2))
        const meta = x.risk || x.verify ? META_H : 0
        const h = Math.ceil(REQ_HEAD + rem(1) + measureText(x.text, w - 2 - PX * 2, REQ_TEXT) + meta + 2)
        return {
          id: x.id,
          w,
          h,
          change: x.change,
          attach: x.attach,
          el: (
            <ReqBox
              stereo={REQ_STEREO[x.kind]}
              change={x.change}
              head={
                <>
                  <span className="font-mono text-sm font-semibold text-primary">{x.id}</span>
                  {x.name && <span className={cn("text-base font-semibold", x.change === "removed" && STRUCK)}>{x.name}</span>}
                </>
              }
            >
              <p data-req-text className={REQ_TEXT}>
                {x.text}
              </p>
              {meta > 0 && (
                <p className="flex items-center gap-4 text-fine whitespace-nowrap text-muted-foreground" style={{ height: META_H }}>
                  {x.risk && (
                    <span data-risk={x.risk}>
                      リスク <span className={cn("font-semibold", x.risk === "high" ? "text-err" : x.risk === "medium" ? "text-mod" : "text-ink")}>{RISK[x.risk]}</span>
                    </span>
                  )}
                  {x.verify && (
                    <span>
                      検証 <span className="font-semibold text-ink">{VERIFY[x.verify]}</span>
                    </span>
                  )}
                </p>
              )}
            </ReqBox>
          ),
        }
      }),
      ...r.elements.map((x) => {
        const name = x.name ?? x.id
        const head = PX * 2 + textWidth(name, FONT.base, 600) + (x.change ? GAP + PILL : 0)
        const w = Math.ceil(Math.max(rem(11), head, x.type ? textWidth(x.type, FONT.sm, 400) + PX * 2 : 0))
        const refH = x.ref ? measureText(x.ref, w - 2 - PX * 2, "font-mono text-fine wrap-anywhere") : 0
        const h = Math.ceil(REQ_HEAD + rem(1) + (x.type ? rem(1.375) : 0) + refH + (x.type || x.ref ? 0 : rem(0.25)) + 2)
        return {
          id: x.id,
          w,
          h,
          change: x.change,
          attach: x.attach,
          el: (
            <ReqBox stereo="«element»" change={x.change} head={<span className={cn("text-base font-semibold", x.change === "removed" && STRUCK)}>{name}</span>}>
              {x.type && <p className="text-sm text-muted-foreground" style={{ height: rem(1.375) }}>{x.type}</p>}
              {x.ref && <p className="font-mono text-fine wrap-anywhere text-muted-foreground">{x.ref}</p>}
            </ReqBox>
          ),
        }
      }),
    ]
    const edges: Graph["edges"] = r.links.map((l, i) => ({
      id: `l${i}`,
      from: l.from,
      to: l.to,
      kind: l.kind,
      start: l.kind === "contains" ? "circle-plus" : "none",
      end: l.kind === "contains" ? "none" : "arrow",
      dashed: l.kind !== "contains",
      change: l.change,
      // 満たされる・導く元の要件を上(先の層)に置く。含む(contains)だけは、含む側が先
      flip: l.kind !== "contains",
      labels: LINK_LABEL[l.kind] ? [label(LINK_LABEL[l.kind], "center")] : [],
    }))
    return { nodes, groups: [], edges }
  }
  return <GraphView label="要件図" keyText={JSON.stringify(r)} build={build} />
}

