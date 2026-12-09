import { CHANGE_LABEL, zonesOf, type Flow, type Spec } from "@shinaps/devview-schema"
import { ArrowRight, ChevronLeft, ChevronRight, CornerDownLeft, IterationCw, Pause, Play } from "lucide-react"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/utils"
import { ScopedSpec, useSpecData } from "../lib/store"
import { ArchCanvas } from "../doc/ArchCanvas"
import { Markdown } from "./Markdown"
import { circled, CompName } from "./parts"

/** 1つの場面を光らせておく最短の時間(等速のとき)。点が線を1回半ほど流れる長さ */
const STEP_MS = 1800
/** 説明を読み終えられるよう、長い説明の場面は文字数に合わせて長く見せる(1文字あたり。日本語を声に出さずに読む速さの目安) */
const CHAR_MS = 110
const MAX_MS = 8000

/** 見落とすと困る手順(must)のラベルの頭に付ける印。再生しなくても、どの手順が要点か図で分かるように */
const MUST_MARK = "⚠︎ "

/** ラベルに書く要点の文。ラベルは文字だけなので、Markdown の印(コード・強調・リンク)は外して中の文字を残す */
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "")

/**
 * 手順図に描く構成図は、手順に出てくる部品(と、それを囲むゾーン)と、手順が通る線だけにする。
 * 構成図の全体を手順図ごとに描くと、関係のない部品が場所を取り、同じ大きな図が文書に何度も出て、たどる線が画面の外に出る。
 * 流れに出てこない接続の線も描かない(薄く残すと、どれが流れの線か目で選り分けることになり雑音になる)。
 * 手順のある線には、接続のラベルの代わりに手順の番号とラベル(「① 招待を受け入れる」)を書く。
 * 再生しなくても手順の中身が図で読めるように(接続のラベルと番号だけでは、何をするかが再生しないとわからない)。
 * 1本の線に複数の手順が載るときは、手順ごとに1行にして縦に積む(1行に並べると「② … ⑪ …」が1つの文に読める)。
 * 見落とすと困る手順(must)は、行の頭に印を付け、その下に要点の文(say)を続ける(図の下に注意の箱を出すと、吹き出しと同じ文の繰り返しになる)。
 * ラベルは線のラベルと同じ仕組みで、部品やほかのラベルに重ならない場所に置かれる。
 * 構成図に線のない手順(API のたどる部品など)は、その手順の線を足して描く(図の外に字幕で出すと、図と文を目で行き来することになる)
 *
 * 手順は1つにつき線1本にだけ載せる(edges: steps の手順ごとの線の番号)。同じ2つの部品の間に接続が2本あるとき(移行中の「読み書き」と、なくす「注文の読み書き」など)、
 * 両方に手順を書くと、変更のない手順が消える線の上にも取り消し線つきで出て、意味が逆に読めるため。
 * 手順は「同じ向きの組・change」でまとめ、まとまりごとに合う接続を1本選ぶ(ラベルが同じ > change が同じ > change のない接続)。
 * 合う接続が残っていなければ線を足す。手順を載せた線の見た目(消える・新規)は手順の change で決め、接続の change は受け継がない。
 * 戻りの手順(return)は、行きと別の戻る向きの線に載る(戻る向きの線は配置で呼び出し元の側から引かれ、図の外を回らない)。
 * first は steps の最初の手順の番号から1を引いたもの(長い流れを区切った続きの図でも、番号を通しで振る)
 */
function scopeTo(spec: Spec, steps: Flow["steps"], first: number): { spec: Spec; edges: (number | undefined)[] } {
  const ids = new Set(steps.flatMap((x) => [x.from, x.to]))
  const components = spec.components.filter((c) => ids.has(c.id))
  const zones = new Set(components.flatMap((c) => zonesOf(spec, c.zone)))
  const connections = spec.connections.filter((k) => ids.has(k.from) && ids.has(k.to))
  const pairKey = (x: { from: string; to: string }) => [x.from, x.to].sort().join("\n")
  type Group = { key: string; change?: Flow["steps"][number]["change"]; steps: number[] }
  const groups = new Map<string, Group>()
  steps.forEach((x, i) => {
    if (x.from === x.to) return
    const key = `${x.from}\n${x.to}|${x.change ?? ""}`
    const g = groups.get(key) ?? { key: pairKey(x), change: x.change, steps: [] }
    g.steps.push(i)
    groups.set(key, g)
  })
  const list = [...groups.values()]
  // まとまりと接続の組み合わせに点を付け、点の高い組から決める(先に来た手順が、ほかの手順に合う接続を取ってしまわないように)
  const cands = list.flatMap((g, gi) => {
    const head = steps[g.steps[0]]
    return connections.flatMap((k, ci) => {
      if (pairKey(k) !== g.key) return []
      // 手順は、その手順の向きの接続(両向きの接続も)にだけ載せる。逆向きの接続に載せると、「認可コードを返す」の矢じりが IdP を指すように、
      // 矢印と手順の向きが逆に読める。合う向きの接続がなければ線を足す
      if (k.from !== head.from && !k.both) return []
      const score = (g.steps.some((i) => steps[i].label === k.label) ? 8 : 0) + ((k.change ?? "") === (g.change ?? "") ? 4 : 0) + (k.change ? 0 : 1)
      return [{ gi, ci, score }]
    })
  })
  cands.sort((a, b) => b.score - a.score)
  const connOf = new Map<number, number>()
  const taken = new Set<number>()
  for (const c of cands) {
    if (connOf.has(c.gi) || taken.has(c.ci)) continue
    connOf.set(c.gi, c.ci)
    taken.add(c.ci)
  }
  // 手順の載る線だけを、まとまりの順に並べる(載らない接続は描かない)
  const used = list.map((g, gi) => {
    const ci = connOf.get(gi)
    const head = steps[g.steps[0]]
    const k = ci !== undefined ? connections[ci] : { from: head.from, to: head.to, label: "", async: g.steps.every((i) => steps[i].type === "async") || undefined }
    const label = g.steps
      .map((i) => {
        const s = steps[i]
        const line = `${circled(first + i + 1)} ${s.must ? MUST_MARK : ""}${s.label}`
        return s.must && s.say ? `${line}\n${plain(s.say)}` : line
      })
      .join("\n")
    return { ...k, label, change: g.change }
  })
  const edges: (number | undefined)[] = steps.map(() => undefined)
  list.forEach((g, gi) => g.steps.forEach((i) => (edges[i] = gi)))
  return { spec: { ...spec, components, zones: spec.zones.filter((z) => zones.has(z.id)), connections: used }, edges }
}

/** 区切らずに1枚で描く手順の数の上限。これより多い流れは、手順の線とラベルが1枚の図に重なって番号を追えなくなる */
const STAGE_MAX = 7
/** 区切るときの1枚の手順の数の上限 */
const STAGE_SIZE = 6

/**
 * 長い流れを、続きの手順図に区切る([始まり, 終わり) の組)。同じ組の行き来や戻りが1枚に重なると、線とラベルが図のあちこちに散って順番を追えないため。
 * 1枚ごとの手順の数はそろえる(最後の1枚だけ1〜2手順になると、その図だけ情報がなく浮く)
 */
function stagesOf(n: number): [number, number][] {
  if (n <= STAGE_MAX) return [[0, n]]
  const k = Math.ceil(n / STAGE_SIZE)
  const size = Math.ceil(n / k)
  return Array.from({ length: k }, (_, i) => [i * size, Math.min(n, (i + 1) * size)] as [number, number]).filter(([a, b]) => a < b)
}

/** 再生のときに図と一緒に出す説明 */
const sayOf = (s: Flow["steps"][number]) => s.say ?? ""
const RATES = [0.5, 1, 2]

/**
 * フローの手順図。シーケンス図は参加者の縦線を目で追い、矢印の行き先の列を探さないと読めないので、
 * 構成図の上で、たどる線に ①②③ と番号を振る。手順が多い流れは、続きの手順図に区切って縦に並べ、番号は通しで振る(stagesOf)。
 * 再生すると手順を1つずつ時間で進め、線の上をやりとりの向きに点が流れ、その線のそばに手順の説明(say)が吹き出しで出る(動画のように置いておけば流れが追える)。
 * 待たない(async)手順も1手順ずつ進める(まとめて1場面にすると、バーの区切りの数と「N手順」「2 / 5」の数が合わない)。
 * バーは時間とともに伸び、手順の区切りを越えると次の手順に変わる(止まって見えて、再生中か迷わないように)。進む・戻る・速さ・バーでの移動と、キーボード(スペースで再生/停止、←→で1手順)で操作できる
 */
export function FlowSteps({ flow }: { flow: Flow }) {
  const { model } = useSpecData()
  const stages = useMemo(() => stagesOf(flow.steps.length).map(([a, b]) => ({ a, b, ...scopeTo(model.spec, flow.steps.slice(a, b), a) })), [model.spec, flow])
  const last = flow.steps.length - 1
  const [pos, setPos] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  // 手順ごとの長さ(等速)と、その始まりの時刻。バーの区切りはこの比で並べる
  const durs = useMemo(() => flow.steps.map((s) => Math.min(MAX_MS, Math.max(STEP_MS, sayOf(s).length * CHAR_MS))), [flow.steps])
  const total = durs.reduce((a, b) => a + b, 0)
  const starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0))
  // いまの手順の中で進んだ時間。毎フレーム変わるので state にせず、バーの幅を直接書き換える(図や手順を毎フレーム描き直さない)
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
        // 区切りに着いたら次の手順へ。最後の手順も同じだけ見せてから止め、止めたあとも光らせたままにする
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
  /** 手順を選ぶ(止めて、その手順の終わりまでバーを満たす) */
  const goTo = (p: number | null) => {
    setPlaying(false)
    elapsed.current = p === null ? 0 : durs[p]
    setPos(p)
  }
  // 手順が変わったら、いまの手順のラベルと吹き出しが画面の外にあるとき、見える所まで本文を送る。
  // 背の高い図や区切った続きの図では、いまの手順が再生の操作から数百 px 上に出て画面の外になり、「次へ」を押しても何も変わらないように見えるため。
  // 吹き出しは React Flow の描き直しのあとに置かれ、前の手順の場所から新しい場所へなめらかに動き、図の側も枠の外の手順を枠の中へ送るので、
  // 置き場所が決まって動きが止まるまでフレームごとに見てから送る(動いている途中の場所で測ると、行き先とずれる)。見えていれば動かさない
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pos === null) return
    let frame = 0
    let left = 90
    let prev = ""
    const look = () => {
      // 前の手順の吹き出しを測らないよう、中身がいまの手順のものかで見分ける
      const root = box.current
      const els = root ? [...root.querySelectorAll(".react-flow__edgelabel-renderer > [data-on], .react-flow [data-loop][data-on]"), ...root.querySelectorAll(`[data-bubble][data-side] > div:has([data-scene="${pos}"])`)] : []
      const at = els
        .map((e) => {
          const r = e.getBoundingClientRect()
          return `${Math.round(r.left)},${Math.round(r.top)}`
        })
        .join(" ")
      if (els.length && at === prev) return show(els)
      prev = at
      if (left-- > 0) frame = requestAnimationFrame(look)
      else show(els)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [pos])
  const toggle = () => {
    if (playing) setPlaying(false)
    else {
      // どこも選んでいないか最後まで見たあとは最初から。途中で止めていたらそこから続け、手順を選んで止めていたらその手順から見せる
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
    <div ref={box} data-flow-steps className="px-4.5 pt-1 pb-4" onKeyDown={onKey} onKeyUp={(e) => e.key === " " && e.preventDefault()}>
      {/* 図を主役にする: 図を幅いっぱいに大きく描き、その下に操作を置く。手順の説明は図の線(自分自身への手順はその部品)のそばに出す */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm leading-normal">
        {stages.map((st) => (
          <Stage key={st.a} flow={flow} stage={st} pos={pos} many={stages.length > 1} />
        ))}
        {/* 区切った続きの図が縦に並ぶと操作が図の下の遠くになるので、本文の下端に留めておく(どの図を見ていても次へ進める) */}
        <div data-player className={cn("flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs", stages.length > 1 && "sticky bottom-2 z-10 shadow-sm")}>
          <PlayerButton label="前へ" onClick={() => move(-1)}>
            <ChevronLeft aria-hidden="true" />
          </PlayerButton>
          <PlayerButton label={playing ? "止める" : "再生"} onClick={toggle} pressed={playing}>
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </PlayerButton>
          <PlayerButton label="次へ" onClick={() => move(1)}>
            <ChevronRight aria-hidden="true" />
          </PlayerButton>
          {/* 時間で伸びるバー。手順ごとに区切り、伸びたバーが区切りを越えると次の手順に変わる。区切りの間を押すとその手順へ */}
          <div className="relative mx-1 flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line">
            <div ref={fill} className="pointer-events-none absolute inset-y-0 left-0 bg-primary" />
            {durs.map((d, i) => (
              <button
                key={i}
                type="button"
                aria-label={`手順 ${i + 1}`}
                aria-current={pos === i ? "step" : undefined}
                className="relative h-full cursor-pointer border-panel hover:bg-ink/10 not-first:border-l-2"
                style={{ flexGrow: d }}
                onClick={() => goTo(i)}
              />
            ))}
          </div>
          {/* 再生する前は「– / 5」だと何の数かわからないので、手順の数を「5手順」と書く */}
          <span data-pos className="min-w-14 text-center whitespace-nowrap text-muted-foreground tabular-nums">
            {pos === null ? `${flow.steps.length}手順` : `${pos + 1} / ${flow.steps.length}`}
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
      </div>
    </div>
  )
}

/**
 * 要素(いまの手順のラベルと吹き出し)が本文の見えている所に入るよう、本文を送る。全部が入らないときはラベル(先頭)を優先する。
 * reveal と同じく、図の中の要素には scrollIntoView を使わない(はみ出しを隠した図の枠の中までずらして図を崩す)
 */
function show(els: Element[]) {
  if (!els.length) return
  let sc: Element | null = els[0].parentElement
  while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement
  const host = sc ?? document.scrollingElement!
  const view = sc ? sc.getBoundingClientRect() : { top: 0, height: innerHeight }
  // 下端に留めた再生の操作に隠れない所まで
  const player = els[0].closest("[data-flow-steps]")?.querySelector("[data-player]")?.getBoundingClientRect()
  const bottom = Math.min(view.top + view.height, player && player.top > view.top + view.height / 2 ? player.top - 8 : Infinity)
  const rs = els.map((e) => e.getBoundingClientRect())
  const top = Math.min(...rs.map((r) => r.top))
  const end = Math.max(...rs.map((r) => r.bottom))
  if (top >= view.top && end <= bottom) return
  const room = bottom - view.top
  const d = end - top <= room ? top - (view.top + (room - (end - top)) / 2) : rs[0].top - view.top - 16
  host.scrollBy({ top: d, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
}

/** 区切った手順図の1枚。いまの手順がこの図にあれば、その手順を光らせて吹き出しを出す */
function Stage({ flow, stage, pos, many }: { flow: Flow; stage: { a: number; b: number; spec: Spec; edges: (number | undefined)[] }; pos: number | null; many: boolean }) {
  const at = pos !== null && pos >= stage.a && pos < stage.b ? pos - stage.a : undefined
  const route = useMemo(
    () => ({
      // 自分自身への手順は部品の箱の中の行に出るので、must の印はその行のラベルに付ける
      steps: flow.steps.slice(stage.a, stage.b).map((s) => (s.must && s.from === s.to ? { ...s, label: MUST_MARK + s.label } : s)),
      first: stage.a,
      edges: stage.edges,
      active: at !== undefined ? [at] : undefined,
      // 説明の吹き出しは、その手順の線(自分自身への手順ならその部品)に付ける
      bubble: at !== undefined ? { step: at, content: <SceneBody key={stage.a + at} flow={flow} i={stage.a + at} /> } : undefined,
    }),
    [flow, stage, at],
  )
  return (
    <div data-stage={`${stage.a + 1}-${stage.b}`} className="grid gap-1.5">
      {/* 続きの図のどこからどこまでの手順かを、図の番号と同じ丸数字で添える */}
      {many && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {circled(stage.a + 1)}〜{circled(stage.b)}
        </span>
      )}
      <ScopedSpec spec={stage.spec}>
        <ArchCanvas route={route} />
      </ScopedSpec>
    </div>
  )
}

/** 手順の説明。いま光っている手順を、構成図のその手順の線(自分自身への手順はその部品)のそばに吹き出しで出す(図と文を目で行き来しなくてよいように) */
function SceneBody({ flow, i }: { flow: Flow; i: number }) {
  return (
    <div data-scene={i} className="grid gap-2">
      <StepRow flow={flow} i={i} />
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
