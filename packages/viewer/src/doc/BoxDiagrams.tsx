import type { ChangeKind, ClassModel, ModelBox, ModelMember, ModelRelation, View } from "@shinaps/devview-schema"
import { Boxes } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Change, panelClass, STRUCK } from "../components/parts"
import { Prose } from "../components/Markdown"
import { LayoutProgress, thumbnailCache, useFitLayout, ZoomPane } from "../components/ZoomPane"
import { BOX_TONE, endMark, layoutGraph, LINE_TONE, measureText, orphanFreeWidth, type EndMark, type GEdge, type GGroup, type GLaid, type GNode } from "../lib/boxGraph"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { roundedPath } from "../lib/path"
import { crossings, readCost } from "../lib/fit"
import { diagramText } from "../lib/model"
import { useSpecData } from "../lib/store"
import { useZoomFrameHeight } from "../lib/overlay"
import { cn } from "../lib/utils"
import { AttachMark, viewTitle } from "../components/ViewModal"
import { attachWidth } from "./ArchCanvas"

/** 検索の種類のアイコン(CommandPalette) */
export const DIAGRAM_ICON = { model: Boxes }

/**
 * 箱と線の図(```devview <id>)。題を書いた図は、図の上に題を出す
 */
export function BoxDiagram({ id }: { id: string }) {
  const { model } = useSpecData()
  const title = model.refs.get(id)!.label
  return (
    <div data-ref={id} className="mb-5">
      <ClassDiagram
        m={model.spec.models.find((x) => x.id === id)!}
        head={
          // 見出しは手順図などほかの部品と同じ形(種類のアイコン・題)にし、枠の内側の一番上の行に置く(同じ行の右端に図の操作のボタン)。長い題は折り返す
          <div data-diagram-head className="flex min-h-7 items-center gap-2.5 text-sm">
            <Boxes strokeWidth={1.75} aria-hidden="true" className="size-4 flex-none text-faint" />
            <span className="min-w-0 font-medium">{title}</span>
          </div>
        }
      />
    </div>
  )
}

/** 札の文字の縁取り。札が別の線の上に来ても読めるよう、地の色で縁を付ける */
const HALO = { stroke: "var(--color-panel)", strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const
/** 線の札の文字の大きさと、札の左右の余白 */
const LABEL_PAD = rem(0.5)
const LABEL_H = rem(1.25)
const label = (text: string, at: "center" | "head" | "tail") => ({ text, at, w: textWidth(text, FONT.fine, 600) + LABEL_PAD, h: LABEL_H })
/** 変更した属性の、変わった語の強調(ER図の変更の行と同じ橙) */
const WORD_NEW = "rounded-sm bg-mod/25 px-0.5"

/** 描く側が組み立てる図: 箱(中身の要素つき)・囲み・線(端の印・破線・色) */
type Graph = {
  nodes: (GNode & { el: ReactNode; change?: ChangeKind; attach?: string[]; name?: string })[]
  groups: (GGroup & { el: ReactNode; className: string })[]
  edges: (GEdge & { kind: string; start: EndMark; end: EndMark; dashed?: boolean; change?: ChangeKind; title?: string })[]
}

const thumbnails = thumbnailCache<GLaid & { g: Graph }>()

/**
 * 箱と線の図の共通の描き方。箱は HTML(文字を折り返せる)、線と札は SVG。箱に指を置くと、その箱の線とつながる箱だけを強調する。
 * 図は本文では横長の枠にいちばん大きく入る配置の縮図にし、大きく見る画面では枠に合わせて並べ直す(useFitLayout・ZoomPane)
 */
function GraphView({ label: name, keyText, build, head }: { label: string; keyText: string; build: () => Graph; head?: ReactNode }) {
  const fonts = useFontsVersion()
  const { spec } = useSpecData().model
  const { views } = spec
  // 縦・横の配置は、ER図と同じく線のたどりやすさ(交わり・曲がり・長さ。readCost)で選ぶ(read)。向きごとの並びは layoutGraph が交わりも数えて選ぶ
  // (交わりを数えずに選んでいた並びは plain。縮図で交わりの数を比べる)
  const lines = (l: GLaid) => [...l.edges.values()].map((e) => e.pts)
  const { ref, laid, alts, cost, cross, wide, hold, onSettle, onMove } = useFitLayout(
    `${keyText}:${fonts}`,
    async (aim, signal) => {
      // 箱の大きさは文字の形で測るので、読み終えてから組み立てる
      await document.fonts?.ready
      signal?.throwIfAborted()
      const g = withAttach(build(), views)
      return { ...(await layoutGraph(g.nodes, g.groups, g.edges, { ...aim, signal })), g }
    },
    { thumbnails: thumbnails(spec), read: true, cost: (l) => readCost(lines(l)), crossings: (l) => crossings(lines(l)), plainOf: (l) => (l.plain ? { ...l.plain, g: l.g } : l) },
  )
  const [hover, setHover] = useState<string | null>(null)
  // 配置を計算している間の枠。画像にするときは、この印がなくなるまで待つ(lib/capture)
  if (!laid)
    return (
      <div ref={ref} data-capture-busy className={cn(panelClass, "h-60")}>
        <LayoutProgress />
      </div>
    )
  return (
    <div ref={ref}>
      <ZoomPane width={laid.width} height={laid.height} label={name} alts={alts} cost={cost} cross={cross} wide={wide} hold={hold} onMove={onMove} onSettle={onSettle} head={head}>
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
      const w = Math.ceil(
        Math.max(
          n.w,
          marks.reduce((s, m) => s + attachWidth(m.title) + rem(0.25), 0),
        ),
      )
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
  const thumb = useZoomFrameHeight() === null
  const { g } = laid
  const touches = (e: Graph["edges"][number]) => hover !== null && (e.from === hover || e.to === hover)
  const near = new Set(
    hover
      ? g.edges
          .filter(touches)
          .flatMap((e) => [e.from, e.to])
          .concat(hover)
      : [],
  )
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
      <svg key={`${laid.width}x${laid.height}`} aria-hidden="true" width={laid.width} height={laid.height} className="absolute inset-0 overflow-visible">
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
                // 強調は線の太さで示し、新規・変更・削除の線は強調しても意味の色のままにする(墨に変えると変わり方が読めなくなる)
                className={cn("transition-opacity", e.change ? LINE_TONE[e.change] : on ? "text-primary" : "text-edge", hover !== null && !on && "opacity-25")}
              >
                {e.title && <title>{e.title}</title>}
                {/* なくなる関係は細かい点線(依存・実装の破線と見分ける) */}
                <path
                  data-line
                  d={roundedPath(l.pts)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={on ? 2.5 : 1.5}
                  strokeDasharray={e.change === "removed" ? "2 3" : e.dashed ? "6 4" : undefined}
                />
                {marks.map((m, i) => (
                  <path
                    key={i}
                    data-mark
                    d={m.d}
                    fill={m.fill === "line" ? "currentColor" : m.fill === "panel" ? "var(--color-panel)" : "none"}
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                ))}
                {/* 線に重ねた札(関係の名前)は、下を通る線を地の色で切る(札がその線の途中にあると読める) */}
                {l.labels
                  .filter((t) => t.at === "center")
                  .map((t, i) => (
                    <rect key={`bg${i}`} x={t.x} y={t.y} width={t.w} height={t.h} rx={rem(0.25)} fill="var(--color-panel)" />
                  ))}
                {l.labels.map((t, i) => (
                  <text
                    key={i}
                    data-label={t.at}
                    x={t.x + t.w / 2}
                    y={t.y + t.h / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    {...HALO}
                    className={cn("text-fine font-semibold", on ? "fill-primary" : "fill-muted-foreground")}
                  >
                    {/* 変えた多重度は「* → 0..1」と矢印で並べず、前の値を取り消し線で添える(矢印だと、両端の多重度が1か所に並んだように読める) */}
                    {t.at !== "center" && e.change === "modified" && t.text.includes(" → ") ? (
                      <>
                        {/* 1字の前の値(「*」)は取り消し線と重なって「≐」に見えるので、前後に空きを入れて線を字より長くする */}
                        <tspan data-old-mult className="fill-muted-foreground" textDecoration="line-through">
                          {t.text.split(" → ")[0].length === 1 ? `\u00a0${t.text.split(" → ")[0]}\u00a0` : t.text.split(" → ")[0]}
                        </tspan>{" "}
                        {t.text.split(" → ")[1]}
                      </>
                    ) : (
                      t.text
                    )}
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
            // 大きく見る画面では、箱をキーボードで選んで、指を置いたときと同じくその箱の線を強調できる(本文の縮図は、押すと大きく見る画面を開く1つのボタン)
            tabIndex={thumb ? undefined : 0}
            role={thumb ? undefined : "group"}
            aria-label={thumb ? undefined : (n.name ?? n.id)}
            onFocus={() => setHover(n.id)}
            onBlur={() => setHover(null)}
            className={cn(
              "absolute rounded-xl transition-[left,top,opacity] duration-300 outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
              hover !== null && !near.has(n.id) && "opacity-45",
            )}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
          >
            {n.el}
          </div>
        ) : null
      })}
    </div>
  )
}

/* ---------------- クラス図・ドメインモデル ---------------- */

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

/**
 * 箱の種類の印(色付きの地に1〜2文字)と、その名前(指を置いたときと読み上げ)・ステレオタイプ。色は地にだけ使い、字は墨にする
 * (系列の色の字は黄・緑・橙で白地に 1.6〜3.1:1 しかなく読めない。種類は地の色と字の両方で見分ける)。
 * ステレオタイプの行は、種類を変えた箱(前の種類を取り消し線で添える)にだけ出す。ふだんは種類の印と同じことを言い、全部の箱の見出しを1行高くしていた
 */
const BOX_KIND: Record<ModelBox["kind"], { letter: string; tone: string; label: string; stereo: string }> = {
  class: { letter: "C", tone: "bg-series-1/30 text-ink", label: "クラス", stereo: "«class»" },
  interface: { letter: "I", tone: "bg-series-3/30 text-ink", label: "インターフェース", stereo: "«interface»" },
  abstract: { letter: "A", tone: "bg-series-5/30 text-ink", label: "抽象クラス", stereo: "«abstract»" },
  enum: { letter: "E", tone: "bg-series-4/35 text-ink", label: "列挙型", stereo: "«enumeration»" },
  aggregate: { letter: "R", tone: "bg-series-2/30 text-ink", label: "集約ルート", stereo: "«aggregate root»" },
  entity: { letter: "En", tone: "bg-series-1/30 text-ink", label: "エンティティ", stereo: "«entity»" },
  value: { letter: "V", tone: "bg-series-6/30 text-ink", label: "値オブジェクト", stereo: "«value object»" },
}
/** 種類を変えた箱の前の種類 */
const kindBefore = (b: ModelBox) => (b.change === "modified" && b.before?.kind && b.before.kind !== b.kind ? b.before.kind : undefined)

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
function memberSegs(m: ModelMember, method: boolean): Seg[] {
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
  if (m.type || m.before?.type) {
    out.push({ text: method ? " : " : ": ", tone: "sep" })
    part(m.type, m.before?.type, "type")
  }
  return out
}
const segText = (s: Seg[]) => s.map((x) => x.text).join("")

/**
 * 変わった行の印は、地の色だけにする(地は 15% にし、地の色だけで変わった行と分かる濃さにする。左に色の縦帯を引くと、生成 AI の UI に典型的な片側の縁取りになる。箱ごとの変わり方はピルで出す)。行の頭の +・-・~ は可視性の記号(+ - # ~)と並んで「+ +」「~ -」と読めてしまうので、
 * 頭の記号は可視性に譲る
 */
const ROW_TONE: Record<ChangeKind, string> = {
  new: "bg-new/15",
  removed: "bg-err/15",
  modified: "bg-mod/15",
}

function MemberRow({ m, method }: { m: ModelMember; method: boolean }) {
  return (
    <div
      data-member={m.name}
      data-change={m.change}
      className={cn("flex items-center font-mono text-sm whitespace-pre", m.change && ROW_TONE[m.change])}
      style={{ height: ROW_H, paddingInline: PX }}
    >
      <span className={cn(m.static && "underline", m.change === "removed" && STRUCK)}>
        {memberSegs(m, method).map((s, i) => (
          <span
            key={i}
            data-old={s.tone === "old" ? "" : undefined}
            className={cn(
              s.tone === "vis" && "text-faint",
              s.tone === "name" && "font-medium text-ink",
              s.tone === "type" && "text-muted-foreground",
              s.tone === "old" && cn("text-muted-foreground", STRUCK),
              s.tone === "new" && WORD_NEW,
            )}
          >
            {s.text}
          </span>
        ))}
      </span>
    </div>
  )
}

const boxName = (b: ModelBox) => b.name ?? b.id

/** 箱の見出しの高さ。種類を変えた箱は、名前の上にステレオタイプの1行(前 → 今)を足す */
const STEREO_H = rem(1)
const headH = (b: ModelBox) => HEAD_H + (kindBefore(b) ? STEREO_H : 0)

function ClassBox({ b, w, descH, marks }: { b: ModelBox; w: number; descH: number; marks: { id: string; title: string }[] }) {
  const k = BOX_KIND[b.kind]
  const renamed = b.change === "modified" && b.before?.name && b.before.name !== (b.name ?? b.id)
  const was = kindBefore(b)
  return (
    <div data-box-kind={b.kind} className={cn("h-full overflow-hidden rounded-xl border bg-raised", BOX_TONE(b.change))} style={{ width: w }}>
      {/* 種類を変えた箱のステレオタイプは、UML と同じく名前の上の行に置く(名前と同じ行に並べると、箱が横に広がって列に2つ並ばない) */}
      <div className="grid content-center border-b border-line bg-soft whitespace-nowrap" style={{ height: headH(b), paddingInline: PX }}>
        {was && (
          <span data-stereo className="text-fine leading-4 text-muted-foreground" style={{ paddingLeft: BADGE + GAP }}>
            <span className={cn("mr-1 text-muted-foreground", STRUCK)}>{BOX_KIND[was].stereo}</span>
            {k.stereo}
          </span>
        )}
        <span className="flex items-center" style={{ gap: GAP }}>
          {/* 種類の印は ER図の PK / FK と同じ、箱を読むための目印なので text-fine(本文より目立たせない) */}
          <span
            data-kind-mark
            role="img"
            aria-label={k.label}
            title={k.label}
            className={cn("grid flex-none place-items-center rounded-md font-mono text-fine font-bold", k.tone)}
            style={{ width: BADGE, height: BADGE }}
          >
            {k.letter}
          </span>
          {renamed && <span className={cn("text-sm text-muted-foreground", STRUCK)}>{b.before!.name}</span>}
          <span className={cn("text-base font-semibold", b.kind === "abstract" && "italic", b.change === "removed" && STRUCK)}>{boxName(b)}</span>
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
            <MemberRow key={i} m={m} method={false} />
          ))}
        </div>
      )}
      {b.methods.length > 0 && (
        <div className="border-t border-line" style={{ paddingBlock: COMP_PY }}>
          {b.methods.map((m, i) => (
            <MemberRow key={i} m={m} method />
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
 * クラス図・ドメインモデル。箱は区画(見出し・説明・属性・メソッド)に分け、関係は UML の矢じり・菱形と多重度で描く。
 * 集約ルートと、in でそれを指す箱は、集約の境界の囲みに入れる。継承と実装は親を上(縦に流すとき)・左(横に流すとき)に置く
 */
function ClassDiagram({ m, head }: { m: ClassModel; head?: ReactNode }) {
  const { model } = useSpecData()
  const views = model.spec.views
  const descriptions = m.boxes.map((b) => b.desc && diagramText(model, b.desc))
  const build = (): Graph => {
    const roots = new Set(m.boxes.filter((b) => b.kind === "aggregate").map((b) => b.id))
    const nodes = m.boxes.map((b, i) => {
      const desc = descriptions[i] ?? ""
      const k = BOX_KIND[b.kind]
      const renamed = b.change === "modified" && b.before?.name && b.before.name !== (b.name ?? b.id) ? textWidth(b.before.name, FONT.sm, 400) + GAP : 0
      const was = kindBefore(b)
      const stereo = was ? textWidth(k.stereo, FONT.fine, 400) + GAP + textWidth(BOX_KIND[was].stereo, FONT.fine, 400) + rem(0.25) : 0
      const head = PX * 2 + BADGE + GAP + Math.max(renamed + textWidth(boxName(b), FONT.base, 600) + (b.change ? GAP + PILL : 0), stereo)
      const rows = [...b.attrs.map((x) => memberSegs(x, false)), ...b.methods.map((x) => memberSegs(x, true))].map(
        (s) => textWidth(segText(s), FONT.sm, 500, true) + PX * 2 + rem(0.5),
      )
      // 測った幅と描いた幅のわずかな差で最後の1字だけ次の行に落ちないよう、少し余らせる
      const descW = b.desc ? Math.min(DESC_MAX, textWidth(desc, FONT.fine, 400) + 4) + PX * 2 + 2 : 0
      // 添付した図の印は箱の中の最後の区画に置く(箱の外の下に置くと、下へ出る線が印の行の下端から始まり、箱から離れて見える)
      const marks = (b.attach ?? []).map((id) => ({ id, title: viewTitle(views, id) }))
      const marksW = marks.length ? marks.reduce((s, x) => s + attachWidth(x.title) + rem(0.25), 0) + PX * 2 : 0
      const w0 = Math.ceil(Math.max(rem(9), head, descW, marksW, ...rows))
      const w = b.desc ? orphanFreeWidth(desc, w0 - 2 - PX * 2, DESC, DESC_MAX * 1.5) + 2 + PX * 2 : w0
      const descH = b.desc ? measureText(desc, w - 2 - PX * 2, DESC) + DESC_PB * 2 : 0
      const comps = (b.attrs.length ? b.attrs.length * ROW_H + COMP_PY * 2 + 1 : 0) + (b.methods.length ? b.methods.length * ROW_H + COMP_PY * 2 + 1 : 0)
      const h = Math.ceil(headH(b) + 1 + descH + comps + (marks.length ? ATTACH_ROW + 1 : 0) + 2)
      const group = roots.has(b.id) ? b.id : b.in && roots.has(b.in) ? b.in : undefined
      return { id: b.id, w, h, group, change: b.change, name: `${boxName(b)} ${k.label}`, el: <ClassBox b={b} w={w} descH={descH} marks={marks} /> }
    })
    const groups = [...roots].map((r) => {
      const b = m.boxes.find((x) => x.id === r)!
      return {
        id: r,
        root: r,
        top: ZONE_TOP,
        label: rem(0.875) + textWidth(`集約 ${b.name ?? b.id}`, FONT.fine, 600),
        // 集約の境界は中立の破線と地にする(橙は構成図・ER図で「変更」の色で、別の意味に読める)
        className: "border-dashed border-line-2 bg-soft/60",
        el: (
          <span data-group-label className="absolute font-sans text-fine font-semibold whitespace-nowrap text-muted-foreground" style={{ left: rem(0.875), top: rem(0.625) }}>
            集約 {b.name ?? b.id}
          </span>
        ),
      }
    })
    const edges = m.relations.map((r, i) => {
      const look = REL_LOOK[r.kind]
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
  return <GraphView label="クラス図" keyText={JSON.stringify([m, descriptions])} build={build} head={head} />
}
