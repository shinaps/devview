import type { Flow } from "@shinaps/devview-schema"
import { ArrowRight, ChevronLeft, ChevronRight, CornerDownLeft, Pause, Play } from "lucide-react"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/utils"
import { useSpecData } from "../lib/store"
import { ArchCanvas } from "../doc/ArchCanvas"
import { Markdown } from "./Markdown"
import { CompName, Pill } from "./parts"

/** 1つの場面を光らせておく最短の時間(等速のとき)。点が線を1回半ほど流れる長さ */
const STEP_MS = 1800
/** 説明を読み終えられるよう、長い説明の場面は文字数に合わせて長く見せる(1文字あたり。日本語を声に出さずに読む速さの目安) */
const CHAR_MS = 110
const MAX_MS = 8000

/** 再生のときに図と一緒に出す説明。say がなければ note */
const sayOf = (s: Flow["steps"][number]) => s.say || s.note || ""
const RATES = [0.5, 1, 2]

/**
 * 再生の場面。待たない(async)手順の次の手順は、返事を待たずに同時に進むので、同じ場面にまとめて並行に流す
 */
function momentsOf(flow: Flow): number[][] {
  const out: number[][] = []
  for (let i = 0; i < flow.steps.length; i++) {
    const m = [i]
    while (flow.steps[i].type === "async" && i + 1 < flow.steps.length) m.push(++i)
    out.push(m)
  }
  return out
}

/**
 * フローの手順図。シーケンス図は参加者の縦線を目で追い、矢印の行き先の列を探さないと読めないので、
 * 手順を上から「誰が → 誰に: 何をする」の1行ずつで読ませ、上の大きな構成図で、たどる線に ①②③ と番号を振って光らせる。
 * 手順にマウスを乗せるとその手順のやりとりだけを、押すとその場面を固定して光らせる。
 * 再生すると場面を時間で進め、線の上をやりとりの向きに点が流れ、その線のそばに場面の説明(say)が吹き出しで出る(動画のように置いておけば流れが追える)。
 * バーは時間とともに伸び、場面の区切りを越えると次の場面に変わる(止まって見えて、再生中か迷わないように)。進む・戻る・速さ・バーでの移動と、キーボード(スペースで再生/停止、←→で1場面)で操作できる。
 * story を渡すと、ほかのストーリーの手順を薄くする(同じフローを複数のストーリーで共有するとき)
 */
export function FlowSteps({ flow, story }: { flow: Flow; story?: string }) {
  const { model } = useSpecData()
  const moments = useMemo(() => momentsOf(flow), [flow])
  const last = moments.length - 1
  const [hover, setHover] = useState<number | null>(null)
  const [pos, setPos] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  // 再生中はマウスの位置より再生している場面を優先する(図を見ようと動かしたマウスで切り替わらないように)
  const active = hover !== null && !playing ? [hover] : pos !== null ? moments[pos] : undefined
  const activeKey = active?.join(",")
  // 場面ごとの長さ(等速)と、その始まりの時刻。バーの区切りはこの比で並べる
  const durs = useMemo(() => moments.map((m) => Math.min(MAX_MS, Math.max(STEP_MS, m.reduce((n, i) => n + sayOf(flow.steps[i]).length, 0) * CHAR_MS))), [moments, flow.steps])
  const total = durs.reduce((a, b) => a + b, 0)
  const starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0))
  // いまの場面の中で進んだ時間。毎フレーム変わるので state にせず、バーの幅を直接書き換える(図や手順を毎フレーム描き直さない)
  const elapsed = useRef(0)
  const fill = useRef<HTMLDivElement>(null)
  const paint = useEffectEvent(() => {
    if (fill.current) fill.current.style.width = `${pos === null ? 0 : ((starts[pos] + Math.min(elapsed.current, durs[pos])) / total) * 100}%`
  })
  useLayoutEffect(() => paint())
  useEffect(() => {
    if (!playing || pos === null) return
    let frame = 0
    let prev = performance.now()
    const tick = (now: number) => {
      elapsed.current += (now - prev) * rate
      prev = now
      if (elapsed.current >= durs[pos]) {
        // 区切りに着いたら次の場面へ。最後の場面も同じだけ見せてから止め、止めたあとも光らせたままにする
        if (pos < last) {
          elapsed.current = 0
          setPos(pos + 1)
        } else {
          elapsed.current = durs[pos]
          setPlaying(false)
        }
        paint()
        return
      }
      paint()
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, pos, last, rate, durs])
  /** 場面を選ぶ(止めて、その場面の終わりまでバーを満たす) */
  const goTo = (p: number | null) => {
    setPlaying(false)
    elapsed.current = p === null ? 0 : durs[p]
    setPos(p)
  }
  // 説明の吹き出しは、場面の最初の手順の線に付ける。その手順にあたる線が構成図になければ、図の下に出す
  const onEdge = !!active && (() => {
    const x = flow.steps[active[0]]
    return model.spec.connections.some((k) => (k.from === x.from && k.to === x.to) || (k.from === x.to && k.to === x.from))
  })()
  const route = useMemo(
    () => ({ steps: flow.steps, active, bubble: active && onEdge ? { step: active[0], content: <CaptionBody key={activeKey} flow={flow} steps={active} /> } : undefined }),
    // active は描くたびに新しい配列になるので、中身(activeKey)で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, activeKey, onEdge],
  )
  const toggle = () => {
    if (playing) setPlaying(false)
    else {
      // どこも選んでいないか最後まで見たあとは最初から。途中で止めていたらそこから続け、場面を選んで止めていたらその場面から見せる
      if (pos === null || (pos === last && elapsed.current >= durs[last])) {
        elapsed.current = 0
        setPos(0)
      } else if (elapsed.current >= durs[pos]) elapsed.current = 0
      setPlaying(true)
    }
  }
  const move = (d: number) => goTo(Math.min(last, Math.max(0, (pos ?? (d > 0 ? -1 : last + 1)) + d)))
  const onKey = (e: KeyboardEvent) => {
    if (e.key === " ") {
      e.preventDefault()
      toggle()
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault()
      move(e.key === "ArrowRight" ? 1 : -1)
    }
  }
  // 複数のストーリーにまたがるフローは、ストーリーが変わる所に小さな見出しを入れる
  const multi = new Set(flow.steps.map((s) => s.story).filter(Boolean)).size > 1
  return (
    // スペースはボタンの上でも再生/停止にする。ボタンが押されるのは離したとき(keyup)なので、そこで止めて二重に切り替えない
    <div className="@container px-4.5 pt-1 pb-4" onKeyDown={onKey} onKeyUp={(e) => e.key === " " && e.preventDefault()}>
      {/* 図を主役にする: 図を幅いっぱいに大きく描き、その下に説明と操作、手順の一覧を置く(横に並べると図が半分の幅になり、文字が読めないほど小さくなる) */}
      <div className="grid gap-4">
        <ol className="grid content-start gap-px" onMouseLeave={() => setHover(null)}>
          {flow.steps.map((s, i) => {
            const back = s.type === "return"
            const dim = story && s.story && s.story !== story
            const head = multi && s.story && s.story !== flow.steps[i - 1]?.story
            const on = !!active?.includes(i)
            return (
              <li key={i} className="grid">
                {head && (
                  <span className={cn("mt-2 mb-0.5 pl-9 text-xs text-muted-foreground", dim && "opacity-55")}>
                    {s.story} {model.spec.stories.find((x) => x.id === s.story)?.want}
                  </span>
                )}
                <button
                  type="button"
                  aria-current={on ? "step" : undefined}
                  className={cn(
                    "grid cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-hover",
                    on && "bg-[color-mix(in_srgb,var(--color-primary)_8%,transparent)]",
                    dim && "opacity-55",
                  )}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => {
                    const m = moments.findIndex((x) => x.includes(i))
                    goTo(pos === m ? null : m)
                  }}
                >
                  {/* 返す手順は番号を白抜きにし、頼む手順と見分ける */}
                  <span className={cn("grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums", back ? "border border-line text-muted-foreground" : "bg-primary text-white")}>{i + 1}</span>
                  <span className="grid min-w-0 gap-0.5 pt-0.5">
                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <CompName model={model} id={s.from} />
                      {back ? <CornerDownLeft size={13} className="text-faint" aria-label="に返す" /> : <ArrowRight size={13} className="text-faint" aria-label="へ" />}
                      <CompName model={model} id={s.to} />
                      <span className="text-faint">:</span>
                      <span className={cn(back ? "text-muted-foreground" : "font-semibold", s.change === "removed" && "text-err line-through")}>{s.label}</span>
                      {s.type === "async" && <span className="rounded border border-line px-1 text-2xs text-muted-foreground">待たない</span>}
                      {s.change && <Pill change={s.change} />}
                    </span>
                    {s.note && <span className="text-xs text-muted-foreground">{s.note}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="-order-1 text-sm leading-normal">
          <div className="grid gap-2">
            <ArchCanvas route={route} />
            {active && !onEdge && (
              <div data-caption aria-live="polite" className="rounded-lg bg-soft px-3.5 py-2.5 text-[15px] leading-relaxed">
                <CaptionBody flow={flow} steps={active} />
              </div>
            )}
            <div data-player className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs">
              <PlayerButton label="前へ" onClick={() => move(-1)}>
                <ChevronLeft size={14} aria-hidden="true" />
              </PlayerButton>
              <PlayerButton label={playing ? "止める" : "再生"} onClick={toggle} pressed={playing}>
                {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              </PlayerButton>
              <PlayerButton label="次へ" onClick={() => move(1)}>
                <ChevronRight size={14} aria-hidden="true" />
              </PlayerButton>
              {/* 時間で伸びるバー。場面の区切りに切れ目を入れ、伸びたバーが区切りを越えると次の場面に変わる。区切りの間を押すとその場面へ */}
              <div className="relative mx-1 flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line">
                <div ref={fill} className="pointer-events-none absolute inset-y-0 left-0 bg-primary" />
                {durs.map((d, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`場面 ${i + 1}`}
                    aria-current={pos === i ? "step" : undefined}
                    className="relative h-full cursor-pointer border-panel hover:bg-ink/10 not-first:border-l-2"
                    style={{ flexGrow: d }}
                    onClick={() => goTo(i)}
                  />
                ))}
              </div>
              <span data-pos className="w-10 text-center text-muted-foreground tabular-nums">{pos === null ? "–" : pos + 1} / {moments.length}</span>
              <button type="button" className="cursor-pointer rounded-md px-1.5 py-1 text-muted-foreground tabular-nums hover:bg-hover hover:text-ink" title="速さ" onClick={() => setRate((r) => RATES[(RATES.indexOf(r) + 1) % RATES.length])}>
                {rate}×
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * 場面の説明。いま光っている手順(「誰が → 誰に: 何をする」)と、その説明(say、なければ note)。
 * ふだんは構成図の、その手順の線のそばに吹き出しで出す(図と文を目で行き来しなくてよいように)。線のない手順だけ図の下に出す
 */
function CaptionBody({ flow, steps }: { flow: Flow; steps: number[] }) {
  const { model } = useSpecData()
  return (
    <div className="grid gap-2">
      {steps.map((i) => {
        const s = flow.steps[i]
        return (
          <div key={i} className="grid grid-cols-[1.375rem_minmax(0,1fr)] items-start gap-x-2">
            <span className={cn("mt-px grid size-5.5 place-items-center rounded-full text-xs font-semibold tabular-nums", s.type === "return" ? "border border-line bg-panel text-muted-foreground" : "bg-primary text-white")}>{i + 1}</span>
            <span className="grid min-w-0 gap-0.5">
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                <CompName model={model} id={s.from} />
                {s.type === "return" ? <CornerDownLeft size={12} aria-label="に返す" /> : <ArrowRight size={12} aria-label="へ" />}
                <CompName model={model} id={s.to} />
                <span>:</span>
                <span className="font-medium text-ink">{s.label}</span>
              </span>
              {sayOf(s) && <Markdown text={sayOf(s)} inline />}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function PlayerButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink" onClick={onClick}>
      {children}
    </button>
  )
}
