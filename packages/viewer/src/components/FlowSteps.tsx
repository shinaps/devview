import { CHANGE_LABEL, zonesOf, type Flow, type Spec } from "@shinaps/devview-schema"
import { ArrowRight, ChevronLeft, ChevronRight, CornerDownLeft, IterationCw, Pause, Play } from "lucide-react"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { cn, reveal } from "@/lib/utils"
import { ScopedSpec, useSpecData } from "../lib/store"
import { ArchCanvas } from "../doc/ArchCanvas"
import { Markdown } from "./Markdown"
import { circled, CompName } from "./parts"

/** 1つの場面を光らせておく最短の時間(等速のとき)。点が線を1回半ほど流れる長さ */
const STEP_MS = 1800
/** 説明を読み終えられるよう、長い説明の場面は文字数に合わせて長く見せる(1文字あたり。日本語を声に出さずに読む速さの目安) */
const CHAR_MS = 110
const MAX_MS = 8000

/**
 * 手順図に描く構成図は、手順に出てくる部品(と、それを囲むゾーン)だけにする。
 * 構成図の全体を手順図ごとに描くと、関係のない部品が場所を取り、同じ大きな図が文書に何度も出て、たどる線が画面の外に出る。
 * 手順のある線には、接続のラベルの代わりに手順の番号とラベル(「① 招待を受け入れる ⑤ 参加した」)を書く。
 * 再生しなくても手順の中身が図で読めるように(接続のラベルと番号だけでは、何をするかが再生しないとわからない)。
 * ラベルは線のラベルと同じ仕組みで、部品やほかのラベルに重ならない場所に置かれる。
 * 構成図に線のない手順(API のたどる部品など)は、その手順の線を足して描く(図の外に字幕で出すと、図と文を目で行き来することになる)
 *
 * 手順は1つにつき線1本にだけ載せる(edges: 手順ごとの線の番号)。同じ2つの部品の間に接続が2本あるとき(移行中の「読み書き」と、なくす「注文の読み書き」など)、
 * 両方に手順を書くと、変更のない手順が消える線の上にも取り消し線つきで出て、意味が逆に読めるため。
 * 手順は「同じ組・行きか戻りか・change」でまとめ、まとまりごとに合う接続を1本選ぶ(ラベルが同じ > change が同じ > 向きが同じ > change のない接続)。
 * 合う接続が残っていなければ線を足す。手順を載せた線の見た目(消える・新規)は手順の change で決め、接続の change は受け継がない。
 * 戻りの手順(return)は、同じ組に行きの手順があれば行きと別の線(戻る向き)に載せ、「(戻り)」を添える。
 * 同じ線のラベルに並べると「⑤ 問い合わせる ⑦ 行」のように1つの文に読めるため
 */
function scopeTo(spec: Spec, flow: Flow): { spec: Spec; edges: (number | undefined)[] } {
  const ids = new Set(flow.steps.flatMap((x) => [x.from, x.to]))
  const components = spec.components.filter((c) => ids.has(c.id))
  const zones = new Set(components.flatMap((c) => zonesOf(spec, c.zone)))
  const connections = spec.connections.filter((k) => ids.has(k.from) && ids.has(k.to))
  const pairKey = (x: { from: string; to: string }) => [x.from, x.to].sort().join("\n")
  type Group = { key: string; back: boolean; change?: Flow["steps"][number]["change"]; steps: number[] }
  const groups = new Map<string, Group>()
  flow.steps.forEach((x, i) => {
    if (x.from === x.to) return
    const back = x.type === "return"
    const key = `${pairKey(x)}|${back}|${x.change ?? ""}`
    const g = groups.get(key) ?? { key: pairKey(x), back, change: x.change, steps: [] }
    g.steps.push(i)
    groups.set(key, g)
  })
  const list = [...groups.values()]
  const hasForward = new Set(list.filter((g) => !g.back).map((g) => g.key))
  // まとまりと接続の組み合わせに点を付け、点の高い組から決める(先に来た手順が、ほかの手順に合う接続を取ってしまわないように)
  const cands = list.flatMap((g, gi) => {
    const first = flow.steps[g.steps[0]]
    return connections.flatMap((k, ci) => {
      if (pairKey(k) !== g.key) return []
      const sameDir = k.from === first.from
      // 行きと同じ組の戻りは、戻る向きの接続にだけ載せる(行きの線と共有しない)
      if (g.back && hasForward.has(g.key) && !sameDir) return []
      const score = (g.steps.some((i) => flow.steps[i].label === k.label) ? 8 : 0) + ((k.change ?? "") === (g.change ?? "") ? 4 : 0) + (sameDir ? 2 : 0) + (k.change ? 0 : 1)
      return [{ gi, ci, score }]
    })
  })
  cands.sort((a, b) => b.score - a.score)
  const groupOf = new Map<number, number>()
  const connOf = new Map<number, number>()
  for (const c of cands) {
    if (connOf.has(c.gi) || groupOf.has(c.ci)) continue
    connOf.set(c.gi, c.ci)
    groupOf.set(c.ci, c.gi)
  }
  list.forEach((g, gi) => {
    if (connOf.has(gi)) return
    const first = flow.steps[g.steps[0]]
    connOf.set(gi, connections.length)
    groupOf.set(connections.length, gi)
    connections.push({ from: first.from, to: first.to, label: "", async: g.steps.every((i) => flow.steps[i].type === "async") || undefined })
  })
  const labeled = connections.map((k, ci) => {
    const gi = groupOf.get(ci)
    if (gi === undefined) return k
    const g = list[gi]
    const label = g.steps.map((i) => `${circled(i + 1)} ${flow.steps[i].label}${g.back ? "(戻り)" : ""}`).join(" ")
    return { ...k, label, change: g.change }
  })
  const edges: (number | undefined)[] = flow.steps.map(() => undefined)
  list.forEach((g, gi) => g.steps.forEach((i) => (edges[i] = connOf.get(gi))))
  return { spec: { ...spec, components, zones: spec.zones.filter((z) => zones.has(z.id)), connections: labeled }, edges }
}

/** 再生のときに図と一緒に出す説明 */
const sayOf = (s: Flow["steps"][number]) => s.say ?? ""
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
 * 大きな構成図の上で、たどる線に ①②③ と番号を振る。
 * 再生すると場面を時間で進め、線の上をやりとりの向きに点が流れ、その線のそばに場面の説明(say)が吹き出しで出る(動画のように置いておけば流れが追える)。
 * バーは時間とともに伸び、場面の区切りを越えると次の場面に変わる(止まって見えて、再生中か迷わないように)。進む・戻る・速さ・バーでの移動と、キーボード(スペースで再生/停止、←→で1場面)で操作できる。
 * children は再生の操作の下に出す(must の注意など、図の番号を見たあとに読むもの)
 */
export function FlowSteps({ flow, children }: { flow: Flow; children?: ReactNode }) {
  const { model } = useSpecData()
  const moments = useMemo(() => momentsOf(flow), [flow])
  const scoped = useMemo(() => scopeTo(model.spec, flow), [model.spec, flow])
  const last = moments.length - 1
  const [pos, setPos] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const active = pos !== null ? moments[pos] : undefined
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
  // 場面が変わったら、今の場面の吹き出しが画面の外にあるとき、見える所まで本文を送る。
  // 背の高い図では、吹き出しが再生の操作から数百 px 上に出て画面の外になり、「次へ」を押しても何も変わらないように見えるため。
  // 吹き出しは React Flow の描き直しのあとに置かれ、前の場面の場所から新しい場所へなめらかに動くので、
  // 置き場所が決まって(data-side)動きが止まるまでフレームごとに見てから送る(動いている途中の場所で測ると、行き先とずれる)。
  // 見えていれば動かさない(reveal の nearest)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activeKey === undefined) return
    let frame = 0
    let left = 60
    let prev = ""
    const look = () => {
      // 前の場面の吹き出しを測らないよう、中身がいまの場面のものかで見分ける
      const el = box.current?.querySelector(`[data-bubble][data-side] > div:has([data-scene="${activeKey}"])`)
      const r = el?.getBoundingClientRect()
      const at = r ? `${Math.round(r.left)},${Math.round(r.top)}` : ""
      if (el && at === prev) return reveal(el, "nearest")
      prev = at
      if (left-- > 0) frame = requestAnimationFrame(look)
      else if (el) reveal(el, "nearest")
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [activeKey])
  const route = useMemo(
    () => ({
      steps: flow.steps,
      edges: scoped.edges,
      active,
      // 説明の吹き出しは、場面の最初の手順の線(自分自身への手順ならその部品)に付ける
      bubble:
        active
          ? {
              step: active[0],
              content: <SceneBody key={activeKey} flow={flow} steps={active} />,
            }
          : undefined,
    }),
    // active は描くたびに新しい配列になるので、中身(activeKey)で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, scoped, activeKey],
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
  return (
    // スペースはボタンの上でも再生/停止にする。ボタンが押されるのは離したとき(keyup)なので、そこで止めて二重に切り替えない
    <div ref={box} className="px-4.5 pt-1 pb-4" onKeyDown={onKey} onKeyUp={(e) => e.key === " " && e.preventDefault()}>
      {/* 図を主役にする: 図を幅いっぱいに大きく描き、その下に操作を置く。場面の説明は図の線(自分自身への手順はその部品)のそばに出す */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm leading-normal">
        <ScopedSpec spec={scoped.spec}>
          <ArchCanvas route={route} />
        </ScopedSpec>
        <div data-player className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs">
          <PlayerButton label="前へ" onClick={() => move(-1)}>
            <ChevronLeft aria-hidden="true" />
          </PlayerButton>
          <PlayerButton label={playing ? "止める" : "再生"} onClick={toggle} pressed={playing}>
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </PlayerButton>
          <PlayerButton label="次へ" onClick={() => move(1)}>
            <ChevronRight aria-hidden="true" />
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
          {/*
            場面の数ではなく手順の番号で出す(待たない手順はまとめて1場面になるので、場面の番号だと本文の「手順 N」と合わない)。
            再生する前は「– / 5」だと何の数かわからないので、手順の数を「5手順」と書く
          */}
          <span data-pos className="min-w-14 text-center whitespace-nowrap text-muted-foreground tabular-nums">
            {pos === null ? `${flow.steps.length}手順` : `${moments[pos].length > 1 ? `${moments[pos][0] + 1}–${moments[pos].at(-1)! + 1}` : moments[pos][0] + 1} / ${flow.steps.length}`}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded-md px-1.5 py-1 text-muted-foreground tabular-nums hover:bg-hover hover:text-ink"
            title="速さ"
            onClick={() => setRate((r) => RATES[(RATES.indexOf(r) + 1) % RATES.length])}
          >
            {rate}×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** 場面の説明。いま光っている手順を、構成図のその手順の線(自分自身への手順はその部品)のそばに吹き出しで出す(図と文を目で行き来しなくてよいように) */
function SceneBody({ flow, steps }: { flow: Flow; steps: number[] }) {
  return (
    <div data-scene={steps.join(",")} className="grid gap-2">
      {steps.map((i) => (
        <StepRow key={i} flow={flow} i={i} />
      ))}
    </div>
  )
}

/** 手順1つ: 番号・「誰が → 誰に: 何をする」・説明(say) */
function StepRow({ flow, i }: { flow: Flow; i: number }) {
  const { model } = useSpecData()
  // 複数のストーリーにまたがるフローは、その手順がどのストーリーのものかを添える
  const multi = new Set(flow.steps.map((s) => s.story).filter(Boolean)).size > 1
  const s = flow.steps[i]
  const back = s.type === "return"
  const self = s.from === s.to
  return (
    <div className="grid grid-cols-[1.375rem_minmax(0,1fr)] items-start gap-x-2">
      {/* 返す手順は番号を白抜きにし、頼む手順と見分ける */}
      <span
        className={cn(
          "mt-px grid size-5.5 place-items-center rounded-full text-xs font-semibold tabular-nums",
          back ? "border border-line bg-panel text-muted-foreground" : "bg-primary text-white",
        )}
      >
        {i + 1}
      </span>
      <span className="grid min-w-0 gap-0.5">
        {multi && s.story && (
          <span className="text-sm text-muted-foreground">
            {s.story} {model.stories.get(s.story)?.want}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <CompName model={model} id={s.from} />
          {/* 自分自身への手順は、相手の名前を繰り返さずループの矢印だけにする(図の箱のループと同じ印) */}
          {self ? (
            <IterationCw aria-label="自分自身で" />
          ) : (
            <>
              {back ? <CornerDownLeft aria-label="に返す" /> : <ArrowRight aria-label="へ" />}
              <CompName model={model} id={s.to} />
            </>
          )}
          <span>:</span>
          <span className={cn("font-medium text-ink", s.change === "removed" && "text-err line-through")}>{s.label}</span>
          {s.type === "async" && <span className="rounded border border-line px-1 text-fine">待たない</span>}
          {/*
            手順の変更の区分は、節点のピル(新規・変更・削除)と別の言葉・見た目の地の文で出す。
            同じピルだと、吹き出しの中で部品の区分なのか手順の状態なのかが紛れるため
          */}
          {s.change && <span>この手順は{CHANGE_LABEL[s.change]}</span>}
        </span>
        {sayOf(s) && <Markdown text={sayOf(s)} inline />}
      </span>
    </div>
  )
}

function PlayerButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
