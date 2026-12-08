import type { Flow, Step } from "@specview/schema"
import { MessageSquareText } from "lucide-react"
import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useMinWidth } from "../lib/breakpoints"
import { useSpecData, useUI } from "../lib/store"
import { KindGlyph } from "./parts"

/** 参加者1人分の列幅と、見出しの箱の幅 */
const COL = 168
const BOX = 156
const PAD = 12
const TOP = 16
const ROW = 40
/** ストーリーの帯の見出しを置く左の欄の幅 */
const GUTTER = 136
/** 狭い画面では ID だけを出す */
const GUTTER_NARROW = 64
const STORY_COLORS = 4
/** 補足があるステップのラベルの後ろに置くアイコンの大きさと、ラベルとの間隔 */
const NOTE_ICON = 13
const NOTE_GAP = 4
/** 帯の上下の余白。帯は行の中で上下に2pxずつ詰めて描く */
const BAND_INSET = 2
/** ライフラインの下端から図の下端までの余白 */
const BOTTOM = 8

/** 線の上でも読めるよう、文字に背景色(帯の上では帯の色)の縁取りを付ける */
const textClass = "fill-ink font-sans text-xs [paint-order:stroke] stroke-(--halo) stroke-5 [stroke-linejoin:round]"
const noClass = "fill-muted-foreground font-mono text-2xs"
const STEP_LINE: Record<string, string> = {
  call: "stroke-ink",
  async: "stroke-primary [stroke-dasharray:4_4]",
  return: "stroke-faint [stroke-dasharray:2_3]",
}

/** 帯の面の色。不透明に混ぜるので、文字の縁取りにも同じ色を使える */
const bandFill = (strength: number) => `color-mix(in oklab, var(--b) ${strength}%, var(--color-panel))`

/** 参加者の見出し。HTML のボタンにして、名前の切り詰めとキーボード操作をブラウザに任せる */
function Participants({ ids, offset }: { ids: string[]; offset: number }) {
  const { model } = useSpecData()
  const { select } = useUI()
  return (
    <div className="flex" style={{ paddingLeft: PAD + offset, paddingRight: PAD }}>
      {ids.map((p) => {
        const c = model.components.get(p)
        const name = c?.name ?? p
        return (
          <div key={p} className="flex flex-none justify-center" style={{ width: COL }}>
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-lg border border-line-2 bg-soft px-2.5 text-left text-sm font-medium hover:border-faint"
              style={{ width: BOX }}
              title={name}
              onClick={() => select(p)}
            >
              {c && <KindGlyph kind={c.kind} size={15} />}
              <span className="min-w-0 truncate">{name}</span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

type Band = { story: string; start: number; end: number }

/** 同じストーリーが続くステップを1つの帯にまとめる */
function bandsOf(steps: Step[]): Band[] {
  const out: Band[] = []
  steps.forEach((st, i) => {
    const last = out.at(-1)
    if (!st.story) return
    if (last && last.story === st.story && last.end === i - 1) last.end = i
    else out.push({ story: st.story, start: i, end: i })
  })
  return out
}

type Box = { x: number; y: number; width: number; height: number }

/** ラベルの実際の大きさを測る。補足の印の位置と、ホバーの当たり判定に使う */
function useLabelBoxes(flow: Flow) {
  const refs = useRef<(SVGTextElement | null)[]>([])
  const [boxes, setBoxes] = useState<(Box | undefined)[]>([])
  useLayoutEffect(() => {
    let alive = true
    const measure = () => {
      if (!alive) return
      setBoxes(refs.current.map((el) => (el ? (({ x, y, width, height }) => ({ x, y, width, height }))(el.getBBox()) : undefined)))
    }
    measure()
    document.fonts?.ready.then(measure)
    return () => {
      alive = false
    }
  }, [flow])
  return { refs, boxes }
}

/** 補足のあるステップ。矢印とラベルにホバー・フォーカス・タップするとツールチップで補足を出す */
function NoteTip({ n, step, children }: { n: number; step: Step; children: React.ReactElement }) {
  const [open, setOpen] = useState(false)
  // タップで開いたときは、直後に来るホバー離脱の閉じる通知を無視する(外側のタップや Esc では閉じる)
  const touch = useRef(false)
  const pinned = useRef(false)
  return (
    <Tooltip
      open={open}
      onOpenChange={(o, d) => {
        if (!o && pinned.current && d.reason === "trigger-hover") return
        if (!o) pinned.current = false
        setOpen(o)
      }}
    >
      <TooltipTrigger
        delay={150}
        closeOnClick={false}
        onPointerDown={(e: React.PointerEvent) => {
          touch.current = e.pointerType !== "mouse"
        }}
        onClick={() => {
          pinned.current = touch.current
          setOpen(true)
        }}
        render={children as React.ReactElement<Record<string, unknown>>}
        aria-label={`${n} ${step.label}: ${step.note}`}
      />
      <TooltipContent side="top" className="items-baseline">
        <span className="font-mono text-2xs opacity-60">{n}</span>
        <span>{step.note}</span>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * フローのシーケンス図。横に長いので、置く側で overflow-x-auto の箱に入れる。
 * emphasis にストーリーの ID を渡すと、そのストーリーの帯とステップを強調し、ほかを薄くする。
 */
export function Sequence({ flow, emphasis }: { flow: Flow; emphasis?: string }) {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const [hover, setHover] = useState<string | null>(null)
  const ps = flow.participants
  const bands = bandsOf(flow.steps)
  const wide = useMinWidth("md")
  const G = bands.length ? (wide ? GUTTER : GUTTER_NARROW) : 0
  const W = ps.length * COL + PAD * 2
  // ライフラインは最後の行の帯の下端で止め、図はその少し下で終える
  const END = TOP + flow.steps.length * ROW - BAND_INSET
  const H = END + BOTTOM
  const X = (id: string) => PAD + ps.indexOf(id) * COL + COL / 2
  // 同じフローを1ページに何度も描くので、矢印の marker の id は描くたびに変える
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "")
  const mk = (t: string) => `sq-${uid}-${t}`
  const { refs, boxes } = useLabelBoxes(flow)

  const storyIndex = new Map(model.spec.stories.map((s, i) => [s.id, i]))
  const color = (story: string): CSSProperties => ({ "--b": `var(--color-story-${((storyIndex.get(story) ?? 0) % STORY_COLORS) + 1})` }) as CSSProperties
  // 強調するストーリー: ホバー中のもの、なければ置く側が指定したもの(このフローに出てくるときだけ)
  const active = [hover, emphasis].find((s) => s && bands.some((b) => b.story === s)) ?? null
  // 帯の濃さ: ホバー・選択中 > 置く側の指定 > ふだん > 強調中のほか
  const strength = (story: string) => (story === hover || story === selected ? 12 : story === active ? 9 : active ? 3 : 6)

  return (
    <div className="w-max pt-3">
      <Participants ids={ps} offset={G} />
      <div className="relative flex" style={{ width: G + W, height: H }}>
        {bands.map((b) => (
          <div
            key={`bg-${b.start}`}
            aria-hidden="true"
            className="absolute right-1 left-0 rounded-lg transition-[background-color] duration-150 motion-reduce:transition-none"
            style={{ ...color(b.story), top: TOP + b.start * ROW + BAND_INSET, height: (b.end - b.start + 1) * ROW - BAND_INSET * 2, background: bandFill(strength(b.story)) }}
          />
        ))}
        {/* 横にスクロールしても帯の見出しが見えるよう、左の欄は左端に貼り付ける。
            置く側の ScrollX は px-1 なので、その分だけ外へ出して貼り付け、左の隙間から矢印が覗かないようにする */}
        {G > 0 && (
          <div className="sticky -left-1 z-1 h-full flex-none" style={{ width: G }}>
            {bands.map((b) => {
              const st = model.stories.get(b.story)
              const h = (b.end - b.start + 1) * ROW - BAND_INSET * 2
              // ID の1行と上下の余白を除いた高さに入る行数。入らない帯は ID だけにする(全文は title で読める)
              const lines = Math.min(3, Math.floor((h - 32) / 18))
              // ストーリーの下に描くときは、カードの見出しに同じ文があるので強調する帯は ID だけにする
              const want = st && wide && b.story !== emphasis && lines > 0
              const fill = bandFill(strength(b.story))
              return (
                <button
                  key={`g-${b.start}`}
                  type="button"
                  className={cn(
                    // 面は帯と同じ色で不透明のまま(下の矢印が透けないように)、中身だけを薄くする
                    "absolute left-0 flex cursor-pointer flex-col rounded-l-lg px-3 py-2 text-left transition-[background-color] duration-150 motion-reduce:transition-none *:transition-opacity *:duration-150",
                    active && b.story !== active && "*:opacity-45",
                  )}
                  style={{ ...color(b.story), top: TOP + b.start * ROW + BAND_INSET, height: h, width: G - 8, background: fill }}
                  title={st ? `${st.id} ${st.want}` : b.story}
                  aria-current={selected === b.story || undefined}
                  onClick={() => select(b.story)}
                  onPointerEnter={() => setHover(b.story)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(b.story)}
                  onBlur={() => setHover(null)}
                >
                  <span className="font-mono text-2xs font-medium text-band">{b.story}</span>
                  {want && (
                    <span className="mt-0.5 overflow-hidden text-xs text-ink [display:-webkit-box] [-webkit-box-orient:vertical]" style={{ WebkitLineClamp: lines }}>
                      {st.want}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
        <svg className="relative block flex-none" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${flow.title}のシーケンス図`}>
          <defs>
            {[
              ["call", "var(--color-ink)"],
              ["return", "var(--color-faint)"],
              ["async", "var(--color-primary)"],
            ].map(([t, c]) => (
              <marker key={t} id={mk(t)} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10z" fill={c} />
              </marker>
            ))}
          </defs>
          {ps.map((p) => (
            <line key={p} className="stroke-line-2 [stroke-dasharray:2_4]" x1={X(p)} y1={0} x2={X(p)} y2={END} />
          ))}
          {flow.steps.map((st, i) => {
            const y = TOP + i * ROW + 22
            const x1 = X(st.from)
            const x2 = X(st.to)
            const t = st.type ?? "call"
            const self = x1 === x2
            const d = x2 > x1 ? 1 : -1
            const box = boxes[i]
            const style = { ...(st.story ? color(st.story) : {}), "--halo": st.story ? bandFill(strength(st.story)) : "var(--color-panel)" } as CSSProperties
            const lineClass = cn("fill-none stroke-[1.2] transition-[stroke-width] duration-100", STEP_LINE[t], st.note && "group-hover/step:stroke-2 group-focus-visible/step:stroke-2")
            const label = (
              <text
                ref={(el) => {
                  refs.current[i] = el
                }}
                x={self ? x1 + 38 : (x1 + x2) / 2}
                y={self ? y + 4 : y - 8}
                textAnchor={self ? undefined : "middle"}
                className={cn(textClass, t === "return" && "fill-muted-foreground")}
              >
                <tspan className={noClass}>{i + 1}</tspan>
                {self ? " " : "  "}
                {st.label}
              </text>
            )
            const body = (
              <>
                {self ? (
                  <path d={`M${x1},${y - 8} h30 v16 h-28`} markerEnd={`url(#${mk(t)})`} className={lineClass} />
                ) : (
                  <line x1={x1 + d * 3} y1={y} x2={x2 - d * 4} y2={y} markerEnd={`url(#${mk(t)})`} className={lineClass} />
                )}
                {label}
                {st.note && box && (
                  <MessageSquareText
                    x={box.x + box.width + NOTE_GAP}
                    y={box.y + (box.height - NOTE_ICON) / 2}
                    size={NOTE_ICON}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="text-faint transition-colors duration-100 group-hover/step:text-primary group-focus-visible/step:text-primary"
                  />
                )}
              </>
            )
            const dim = active && st.story !== active
            const gClass = cn("transition-opacity duration-150 motion-reduce:transition-none", dim && "opacity-30")
            if (!st.note)
              return (
                <g key={i} className={gClass} style={style}>
                  {body}
                </g>
              )
            // 当たり判定: 矢印に沿った太い透明の線と、ラベル(と印)を覆う透明の四角
            const hit = box && { x: box.x - 6, y: box.y - 4, width: box.width + NOTE_GAP + NOTE_ICON + 10, height: box.height + 8 }
            return (
              <NoteTip key={i} n={i + 1} step={st}>
                <g tabIndex={0} className={cn(gClass, "group/step cursor-help outline-none")} style={style}>
                  {self ? (
                    <path d={`M${x1},${y - 8} h30 v16 h-28`} className="fill-none stroke-transparent stroke-[18]" />
                  ) : (
                    <line x1={x1} y1={y} x2={x2} y2={y} className="stroke-transparent stroke-[18]" />
                  )}
                  {hit && <rect {...hit} rx={4} className="fill-transparent stroke-none group-focus-visible/step:stroke-primary group-focus-visible/step:stroke-2" />}
                  {body}
                </g>
              </NoteTip>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
