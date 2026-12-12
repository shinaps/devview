import { attachIds, CHANGE_LABEL, flowScenes, stepMark, zonesOf, type Flow, type Spec } from "@shinaps/devview-schema"
import { ArrowRight, ChevronLeft, ChevronRight, CornerDownLeft, GitFork, IterationCw, Pause, Play, TriangleAlert } from "lucide-react"
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { ExpandCtx, IntentCtx, OverlayCtx, useOverlayHeight } from "@/lib/overlay"
import { useLayers } from "@/lib/layers"
import { cn, scrollBehavior, scrollBox } from "@/lib/utils"
import { backEdges, flowOrder, layerPlan, type Order } from "../lib/layering"
import { ScopedSpec, useSpecData } from "../lib/store"
import { ArchCanvas, StagesCtx, useStages, attachMark, changeMark, condMark, END_MARK, MUST_MARK, timerMark } from "../doc/ArchCanvas"
import { AttachMark, viewTitle } from "./ViewModal"
import { Markdown } from "./Markdown"
import { CompName, STRUCK, TimerTag } from "./parts"
import { Button } from "./ui/button"

/** 1つの場面を光らせておく最短の時間(等速のとき)。点が線を1回半ほど流れる長さ */
const STEP_MS = 1800
/** 説明を読み終えられるよう、長い説明の場面は文字数に合わせて長く見せる(1文字あたり。日本語を声に出さずに読む速さの目安) */
const CHAR_MS = 110
const MAX_MS = 8000

/** ラベルに書く要点の文。ラベルは文字だけなので、Markdown の印(コード・強調・リンク)は外して中の文字を残す */
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "")

/**
 * 手順図に描く構成図は、手順に出てくるコンポーネント(と、それを囲むゾーン)と、手順が通る線だけにする。
 * 構成図の全体を手順図ごとに描くと、関係のないコンポーネントが場所を取り、同じ大きな図が文書に何度も出て、たどる線が画面の外に出る。
 * 流れに出てこない接続の線も描かない(薄く残すと、どれが流れの線か目で選り分けることになり雑音になる)。
 * 手順のある線には、接続のラベルの代わりに手順の番号とラベル(「① 招待を受け入れる」)を書く。
 * 再生しなくても手順の中身が図で読めるように(接続のラベルと番号だけでは、何をするかが再生しないとわからない)。
 * 1本の線に複数の手順が載るときは、手順ごとに1行にして縦に積む(1行に並べると「② … ⑪ …」が1つの文に読める)。
 * 見落とすと困る手順(must)は、行の頭に印を付け、その下に要点の文(say)を続ける(図の下に注意の箱を出すと、吹き出しと同じ文の繰り返しになる)。
 * 本文の縮図と大きく見る画面とで同じ文にする(ラベルの大きさが変わると配置が変わり、縮図と大きく見る画面とでコンポーネントの並びが違って見えるため)。
 * ラベルは線のラベルと同じ仕組みで、コンポーネントやほかのラベルに重ならない場所に置かれる。
 * 構成図に線のない手順(API のたどるコンポーネントなど)は、その手順の線を足して描く(図の外に字幕で出すと、図と文を目で行き来することになる)
 *
 * 手順は1つにつき線1本にだけ載せる(edges: steps の手順ごとの線の番号)。同じ2つのコンポーネントの間に接続が2本あるとき(移行中の「読み書き」と、なくす「注文の読み書き」など)、
 * 両方に手順を書くと、変更のない手順が消える線の上にも取り消し線つきで出て、意味が逆に読めるため。
 * 手順は「同じ向きの組・change」でまとめ、まとまりごとに合う接続を1本選ぶ(ラベルが同じ > change が同じ > change のない接続)。
 * 合う接続が残っていなければ線を足す。手順を載せた線の見た目(消える・新規)は手順の change で決め、接続の change は受け継がない。
 * 戻りの手順(return)は、行きと別の戻る向きの線に載る(戻る向きの線は配置で呼び出し元の側から引かれ、図の外を回らない)。
 * nums は手順ごとの番号(「⑤」、分岐の枝は「⑤a」。長い流れを区切った続きの図でも、番号を通しで振る)。
 * 分岐の枝は、番号の後ろに条件の札(when)を付ける(どの場合の手順かを、再生しなくても線のそばで読めるように)。
 * 札は枝の頭にだけ付け、枝の続き(⑥a)には付けない(続きは番号の a で同じ枝と読める。続きの全部に同じ札が並ぶと、分岐でない手順まで分かれ目に見える)。
 * 渡す steps は、枝の続きの when を外したもの(drawnSteps)。並列のまとまりの手順は、番号の -1・-2 と吹き出しの見出し(「2つが同時に進む」)で示し、札は付けない
 * (札も付けると同じことを3か所で言う。枝の札が頭にしか付かないのと同じ考え)。
 * 新規・変更・削除の手順は、ラベルの後ろに区分のピルを付ける(線の色だけでは、ほかの手順と見分けられない)。枝がその手順で終わるなら「終わり」の札を付ける
 */
function scopeTo(spec: Spec, steps: Flow["steps"], nums: string[]): { spec: Spec; edges: (number | undefined)[] } {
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
        const line = `${nums[i]} ${s.when ? condMark(s.when) : ""}${s.timer ? timerMark(s.timer) : ""}${s.must ? MUST_MARK : ""}${s.label}${s.change ? changeMark(s.change) : ""}${s.end ? END_MARK : ""}${attachIds(s).map((id) => attachMark(id, viewTitle(spec.views ?? [], id))).join("")}`
        return s.must && s.say ? `${line}\n${plain(s.say)}` : line
      })
      .join("\n")
    return { ...k, label, change: g.change }
  })
  const edges: (number | undefined)[] = steps.map(() => undefined)
  list.forEach((g, gi) => g.steps.forEach((i) => (edges[i] = gi)))
  return { spec: { ...spec, components, zones: spec.zones.filter((z) => zones.has(z.id)), connections: used }, edges }
}

/** 流れ全体のコンポーネントの段と並び。全手順の図を、構成図と同じ層の決め方(backEdges・layerPlan)で数える */
function orderOf(spec: Spec, steps: Flow["steps"], nums: string[]): Order {
  const full = scopeTo(spec, steps, nums)
  const zone = layerPlan(full.spec, new Set(full.edges.filter((i) => i !== undefined)))
  const back = new Set([...backEdges(full.spec.connections, steps, full.edges), ...zone.back])
  return flowOrder(full.spec, back, zone.side, steps.flatMap((s) => [s.from, s.to]))
}

/** 続きの図の上の、図の番号の行(「①〜⑥」)と間の高さ(px) */
const STAGE_CAPTION = 32
/** 区切らずに1枚で描く手順(場面)の数の上限。これより多い流れは、手順の線とラベルが1枚の図に重なって番号を追えなくなる */
const STAGE_MAX = 7
/** 区切るときの1枚の手順の数の上限 */
const STAGE_SIZE = 6

/**
 * 長い流れを、続きの手順図に区切る(場面の [始まり, 終わり) の組)。同じ組の行き来や戻りが1枚に重なると、線とラベルが図のあちこちに散って順番を追えないため。
 * 1枚ごとの場面の数はそろえる(最後の1枚だけ1〜2手順になると、その図だけ情報がなく浮く)。
 * 分岐のまとまり(tied で前の場面とつながる場面)は2枚に分けない(枝の続きが別の図に飛ぶと、どの枝の続きか追えない)
 */
function stagesOf(tied: boolean[]): [number, number][] {
  const n = tied.length
  if (n <= STAGE_MAX) return [[0, n]]
  const size = Math.ceil(n / Math.ceil(n / STAGE_SIZE))
  const out: [number, number][] = [[0, 0]]
  for (let i = 0; i < n; ) {
    let j = i + 1
    while (j < n && tied[j]) j++
    const cur = out[out.length - 1]
    if (cur[1] > cur[0] && cur[1] - cur[0] + (j - i) > size) out.push([i, j])
    else cur[1] = j
    i = j
  }
  return out
}

/**
 * 再生のときに図と一緒に吹き出しに出す説明。must の手順の説明は、図のラベル(自分自身への手順はコンポーネントの箱の行)に要点の文として出ているので、
 * 吹き出しには繰り返さない(同じ文が2か所に出ると、どちらを読めばよいか迷い、図の場所も取る)
 */
const sayOf = (s: Flow["steps"][number]) => (s.must ? "" : (s.say ?? ""))
/**
 * 吹き出しを出さない場面。説明(say)も添付もない1つだけの手順(枝・並列でない)は、吹き出しが図のラベルと同じこと(番号・誰から誰へ・手順の名前)を
 * 繰り返すだけなので出さず、ラベルを光らせるだけにする。読み上げには再生の操作の中の読み上げ専用の文で伝える
 */
const quiet = (flow: Flow, scene: number[]) => scene.length === 1 && !sayOf(flow.steps[scene[0]]) && !attachIds(flow.steps[scene[0]]).length && !flow.steps[scene[0]].when
/** 場面を見せる長さを決める文字数。吹き出しに出なくても、ラベルの要点の文を読む時間は取る */
const readOf = (s: Flow["steps"][number]) => (s.say ?? "").length
const RATES = [0.5, 1, 2]

/**
 * 手順図の外(検索など)から手順を選ぶ口。card はその手順図を含む要素、flow は手順図の ID、scene は場面の位置(0 から。分岐は1つと数える)。
 * 本文の手順図(縮図)が受け、大きく見る画面を開いてその手順を選ぶ(止めて光らせる)。
 * 同じ手順図は文書の何か所にも描かれるので(一覧の2つのストーリーが同じ手順図を持つなど)、card の中の手順図だけが受ける
 */
const STEP_EVENT = "devview:step"
export const selectStep = (card: Element, flow: string, scene: number) => dispatchEvent(new CustomEvent(STEP_EVENT, { detail: { card, flow, scene } }))

/**
 * 図に描く手順。枝の続きは条件の札を出さないので when を外し、並列のまとまりの手順にだけ parallel を残す
 * (1つだけの parallel は検証の誤りで、番号も -1 にならないので札も出さない)
 */
const drawnSteps = (steps: Flow["steps"], cont: boolean[], par: boolean[]): Flow["steps"] => steps.map((s, i) => ({ ...s, when: cont[i] ? undefined : s.when, parallel: par[i] || undefined }))

/**
 * 手順図。シーケンス図は参加者の縦線を目で追い、矢印の行き先の列を探さないと読めないので、
 * 構成図の上で、たどる線に ①②③ と番号を振る。手順が多い流れは、続きの手順図に区切って縦に並べ、番号は通しで振る(stagesOf)。
 * 再生すると手順を1つずつ時間で進め、線の上をやりとりの向きに点が流れ、その線のそばに手順の説明(say)が吹き出しで出る(動画のように置いておけば流れが追える)。
 * 待たない(async)手順も1手順ずつ進める(まとめて1場面にすると、バーの区切りの数と「N手順」「2 / 5」の数が合わない)。
 * 分岐(when を付けて続けた手順)は、どれか1つだけが起きるので1つの場面にし、枝を同時に光らせる(枝ごとに点を交互に流し、吹き出しに「どれか1つ」として並べる)。
 * 場面の数え方(「N手順」・バーの区切り・続きの図の区切り)は、分岐を1つと数える(番号の ⑤a・⑤b と合う)。
 * バーは時間とともに伸び、手順の区切りを越えると次の手順に変わる(止まって見えて、再生中か迷わないように)。進む・戻る・速さ・バーでの移動と、キーボード(スペースで再生/停止、←→で1手順)で操作できる。
 * 本文では縮図にし、再生の操作は置かない(縮めた図では吹き出しの文字が読めない)。「再生」を押すと大きく見る画面を開いて、そこで再生を始める
 */
export function FlowSteps({ flow }: { flow: Flow }) {
  const { model } = useSpecData()
  const { scenes, nums, tied, cont, par } = useMemo(() => flowScenes(flow.steps), [flow.steps])
  const drawn = useMemo(() => drawnSteps(flow.steps, cont, par), [flow.steps, cont, par])
  // 続きの図は場面の区切りで分ける(分岐の枝を別々の図に分けない)。a・b は手順の位置、sa・sb は場面の位置。
  // 枝の続きの場面は手順の並びと順が入れ替わることがあるので(③a・④a・③b)、手順の位置は場面の中の最小と最大で取る
  const stages = useMemo(() => {
    const cuts = stagesOf(tied)
    // 続きの図に分けるときは、全手順の図でコンポーネントの段と並びを決め、どの図もそれに従って描く(同じコンポーネントが図ごとに違う所に出ないように)
    const order = cuts.length > 1 ? orderOf(model.spec, drawn, nums) : undefined
    return cuts.map(([sa, sb]) => {
      const at = scenes.slice(sa, sb).flat()
      const a = Math.min(...at)
      const b = Math.max(...at) + 1
      return { a, b, sa, sb, nums: nums.slice(a, b), order, ...scopeTo(model.spec, drawn.slice(a, b), nums.slice(a, b)) }
    })
  }, [model.spec, drawn, scenes, nums, tied])
  const last = scenes.length - 1
  // 大きく見る画面の中なら、図の枠に使える高さ。本文(null)では縮図にし、再生しない
  const overlay = useOverlayHeight()
  const thumb = overlay === null
  const open = useContext(ExpandCtx)
  // 大きく見る画面を開いたときの頼み(本文の「再生」か、検索で選んだ手順)。開いたときの手順と再生中かの始まりにする
  const intent = useContext(IntentCtx)
  const asked = !thumb && intent?.flow === flow.id ? intent : null
  const askedAt = asked?.scene === undefined ? null : Math.min(last, Math.max(0, asked.scene))
  const [pos, setPos] = useState<number | null>(askedAt ?? (asked?.play ? 0 : null))
  const [playing, setPlaying] = useState(askedAt === null && !!asked?.play)
  const [rate, setRate] = useState(1)
  // 上に開いているもの(添付の図のモーダル)。開いている間は時間を進めず、開いたら再生を止める。閉じても勝手に続けない
  const covered = useLayers() > 0
  const [wasCovered, setWasCovered] = useState(covered)
  if (covered !== wasCovered) {
    setWasCovered(covered)
    if (covered) setPlaying(false)
  }
  // 手順ごとの長さ(等速)と、その始まりの時刻。バーの区切りはこの比で並べる
  const durs = useMemo(() => scenes.map((sc) => Math.min(MAX_MS, Math.max(STEP_MS, sc.reduce((n, i) => n + readOf(flow.steps[i]), 0) * CHAR_MS))), [flow.steps, scenes])
  const total = durs.reduce((a, b) => a + b, 0)
  const starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0))
  // いまの手順の中で進んだ時間。毎フレーム変わるので state にせず、バーの幅を直接書き換える(図や手順を毎フレーム描き直さない)
  // 手順を選んで開いたときは、その手順を見せ終えた所で止める(goTo と同じ)
  const elapsedRef = useRef(askedAt === null ? 0 : durs[askedAt])
  const fill = useRef<HTMLDivElement>(null)
  const paint = useEffectEvent(() => {
    if (fill.current) fill.current.style.width = `${pos === null ? 0 : ((starts[pos] + Math.min(elapsedRef.current, durs[pos])) / total) * 100}%`
  })
  useLayoutEffect(() => paint())
  useEffect(() => {
    if (!playing || pos === null || covered) return
    let frame = 0
    let prev = performance.now()
    const tick = (now: number) => {
      elapsedRef.current += (now - prev) * rate
      prev = now
      if (elapsedRef.current >= durs[pos]) {
        // 区切りに着いたら次の手順へ。最後の手順も同じだけ見せてから止め、止めたあとも光らせたままにする
        if (pos < last) {
          elapsedRef.current = 0
          setPos(pos + 1)
        } else {
          elapsedRef.current = durs[pos]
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, pos, last, rate, durs, covered])
  /** 手順を選ぶ(止めて、その手順の終わりまでバーを満たす) */
  const goTo = (p: number | null) => {
    setPlaying(false)
    elapsedRef.current = p === null ? 0 : durs[p]
    setPos(p)
  }
  // 手順が変わったら、いまの手順のラベルと吹き出しが画面の外にあるとき、見える所まで本文を送る。
  // 背の高い図や区切った続きの図では、いまの手順が再生の操作から数百 px 上に出て画面の外になり、「次へ」を押しても何も変わらないように見えるため。
  // 吹き出しは React Flow の描き直しのあとに置かれ、前の手順の場所から新しい場所へなめらかに動き、図の側も枠の外の手順を枠の中へ送るので、
  // 置き場所が決まって動きが止まるまでフレームごとに見てから送る(動いている途中の場所で測ると、行き先とずれる)。見えていれば動かさない
  const box = useRef<HTMLDivElement>(null)
  const player = useRef<HTMLDivElement>(null)
  // 再生・手順の選択で開いたときは、進みバーにフォーカスを置く(大きく見る画面は、この頼みのときは自分では動かさない: Expand の initialFocus)。
  // 開いた直後からスペースで止め、←→ で手順を動かせるように
  const openedAsked = useRef(!!asked)
  useEffect(() => {
    if (openedAsked.current) player.current?.querySelector<HTMLElement>("[data-progress]")?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (pos === null || covered) return
    let frame = 0
    let left = 90
    let prev = ""
    const look = () => {
      // 前の手順の吹き出しを測らないよう、中身がいまの手順のものかで見分ける。
      // 探すのはいまの手順のある図(data-current)の中だけにする。ほかの続きの図は手順をすべて光らせて描くので(再生していない図と同じ)、
      // 図の全体から探すと1枚目の図のラベルが先に見つかり、⑥以降の手順を選んでも1枚目の図へ送っていた
      const stage = box.current?.querySelector("[data-stage][data-current]")
      const els = stage ? [...stage.querySelectorAll(".react-flow__edgelabel-renderer > [data-on], .react-flow [data-loop][data-on]"), ...stage.querySelectorAll(`[data-bubble][data-side] > div:has([data-scene="${pos}"])`)] : []
      const at = els
        .map((e) => {
          const r = e.getBoundingClientRect()
          return `${Math.round(r.left)},${Math.round(r.top)}`
        })
        .join(" ")
      // 吹き出しが出るまで待つ(ラベルは先に止まるので、ラベルだけで送ると、あとから上に出た吹き出しが画面の外に残る)
      if (els.some((e) => e.closest("[data-bubble]")) && at === prev) return show(els, player.current)
      prev = at
      if (left-- > 0) frame = requestAnimationFrame(look)
      else show(els, player.current)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [pos, covered])
  const toggle = () => {
    if (playing) setPlaying(false)
    else {
      // どこも選んでいないか最後まで見たあとは最初から。途中で止めていたらそこから続け、手順を選んで止めていたらその手順から見せる
      if (pos === null || (pos === last && elapsedRef.current >= durs[last])) {
        elapsedRef.current = 0
        setPos(0)
      } else if (elapsedRef.current >= durs[pos]) elapsedRef.current = 0
      setPlaying(true)
    }
  }
  // 外から手順を選ぶ口(selectStep)。本文の手順図が受け、大きく見る画面を開いてその手順を選ぶ
  useEffect(() => {
    if (!thumb || !open) return
    const on = (e: Event) => {
      const { card, flow: id, scene } = (e as CustomEvent<{ card: Element; flow: string; scene: number }>).detail
      if (id === flow.id && box.current && card.contains(box.current)) open({ flow: flow.id, scene })
    }
    addEventListener(STEP_EVENT, on)
    return () => removeEventListener(STEP_EVENT, on)
  }, [thumb, open, flow.id])
  /**
   * 進みバーの区切りに付ける印。分岐の枝(when)のある場面には枝の印、見落とすと困る手順(must)のある場面には図のラベルと同じ ⚠ の印。
   * 区切りがどれも同じ見た目だと、失敗の枝や要点の手順を見るのに「次へ」を何度も押すことになるため(印の所を押せばその場面へ飛ぶ)。
   * 枝の印は枝の頭だけでなく続きの場面にも付ける(枝の終わり(end)は続きの場面にあり、そこへも飛べるように)
   */
  const marks = useMemo(() => scenes.map((sc) => ({ branch: sc.some((i) => flow.steps[i].when), must: sc.some((i) => flow.steps[i].must) })), [flow.steps, scenes])
  const marked = marks.some((m) => m.branch || m.must)
  /** 場面の名前(先頭の手順の番号とラベル)。進みバーの読み上げに使う */
  const sceneName = (i: number) => `${nums[scenes[i][0]]} ${flow.steps[scenes[i][0]].label}`
  const move = (d: number) => goTo(Math.min(last, Math.max(0, (pos ?? (d > 0 ? -1 : last + 1)) + d)))
  const onKey = (e: KeyboardEvent) => {
    if (thumb) return
    if (e.key === " ") {
      e.preventDefault()
      toggle()
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault()
      move(e.key === "ArrowRight" ? 1 : -1)
    }
  }
  // 大きく見る画面では、図に画面の高さを使う。続きの図の1枚ずつ(stagesBox の中の図)の高さを、画面の高さから、この流れの見出し(手順図の題の行)と
  // 再生の操作・余白の分を引いた高さにする(図の場所の中に別のスクロールを作らない。ストーリーのカードごと開いても、カードの見出しの分で図を縮めず、
  // 画面ごと送って見る)。画面の高さのまま渡すと、再生の操作が画面の下の外に押し出される
  const stagesBox = useRef<HTMLDivElement>(null)
  const stageDirs = useStages(stages.length)
  const [room, setRoom] = useState<number | null>(null)
  useLayoutEffect(() => {
    const root = box.current
    const host = stagesBox.current
    if (overlay === null || !root || !host) return
    // 流れの見出しは、手順図の題の行(FlowBlock の section の頭)。API のたどるコンポーネントのように題の行のない手順図は、自分の頭から
    const own = root.parentElement?.matches("section[data-ref]") ? root.parentElement : root
    const measure = () => {
      const head = host.getBoundingClientRect().top - own.getBoundingClientRect().top
      const tail = root.getBoundingClientRect().bottom - host.getBoundingClientRect().bottom
      const next = Math.max(240, Math.floor(overlay - head - tail))
      setRoom((r) => (r !== null && Math.abs(r - next) < 2 ? r : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    return () => ro.disconnect()
  }, [overlay, stages.length])
  // 大きく見る画面では、いまの手順の図を画面の上端に合わせる(1枚目は流れの見出しから。どの図も画面に入る高さにしてあるので、頭を合わせれば
  // 光っている線の行き先のコンポーネントまで見える)。吹き出しとラベルだけを見える所へ送ると(show)、図が途中で切れたまま止まり、行き先が画面の下に隠れていた
  const stageAt = pos === null ? -1 : stages.findIndex((st) => pos >= st.sa && pos < st.sb)
  useEffect(() => {
    const root = box.current
    const sc = root?.closest<HTMLElement>("[data-overlay-scroll]")
    if (overlay === null || stageAt < 0 || !root || !sc || room === null) return
    const el = stageAt === 0 ? (root.parentElement?.matches("section[data-ref]") ? root.parentElement : root) : stagesBox.current?.querySelectorAll<HTMLElement>("[data-stage]")[stageAt]
    if (!el) return
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top - parseFloat(getComputedStyle(sc).paddingTop) + sc.scrollTop
    if (Math.abs(sc.scrollTop - top) > 1) sc.scrollTo({ top, behavior: scrollBehavior() })
  }, [overlay, stageAt, room])
  return (
    // スペースはボタンの上でも再生/停止にする。ボタンが押されるのは離したとき(keyup)なので、そこで止めて二重に切り替えない
    <div ref={box} data-flow-steps className="px-4.5 pt-1 pb-4" onKeyDown={onKey} onKeyUp={(e) => e.key === " " && e.preventDefault()}>
      {/* 図を主役にする: 図を幅いっぱいに大きく描き、その下に操作を置く。手順の説明は図の線(自分自身への手順はそのコンポーネント)のそばに出す */}
      {/* 縦に並べるのは flex にする(grid の行に置いた sticky は、その行の高さの中でしか動かず、画面の下に留まらない) */}
      <div className="flex flex-col gap-2 text-sm leading-normal">
        {/* 本文の縮図では再生の操作を置かず、「再生」で大きく見る画面を開いてそこで再生する。手順の数も添える(分岐は枝をまとめて1つと数える) */}
        {thumb && (
          <div className="flex items-center gap-2 text-xs">
            {open && (
              <Button variant="outline" size="sm" data-play-open className="print:hidden" onClick={() => open({ flow: flow.id, play: true })}>
                <Play aria-hidden="true" />
                再生
              </Button>
            )}
            <span data-pos className="text-muted-foreground tabular-nums">
              {scenes.length}手順
            </span>
          </div>
        )}
        <div
          ref={stagesBox}
          data-stages
          className="grid grid-cols-[minmax(0,1fr)] gap-2"
        >
          {/* 続きの図の1枚には、図の場所から図の番号の行(STAGE_CAPTION)を除いた高さを渡す */}
          <OverlayCtx value={overlay === null ? null : stages.length > 1 ? (room ?? overlay) - STAGE_CAPTION : (room ?? overlay)}>
            {/* 本文の縮図では、続きの図どうしで向きを揃える */}
            <StagesCtx value={thumb && stages.length > 1 ? stageDirs : null}>
              {stages.map((st) => (
                <Stage key={st.a} flow={flow} drawn={drawn} par={par} stage={st} scene={pos === null ? undefined : scenes[pos]} pos={pos} many={stages.length > 1} current={pos !== null && pos >= st.sa && pos < st.sb} />
              ))}
            </StagesCtx>
          </OverlayCtx>
        </div>
        {/*
          再生の操作は、流れが画面にある間は画面の下端に留める(sticky)。操作は最後の図の下にあるので、いまの手順の図へ本文を送るたびに
          画面の外へ出て、「次へ」を押し続けられなかったため。図のラベル(z-index を持つ層)より前に出す
        */}
        {!thumb && (
        <div ref={player} data-player className={cn("sticky bottom-2 z-20 flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs", marked && "pt-3")}>
          <PlayerButton label="前へ" onClick={() => move(-1)}>
            <ChevronLeft aria-hidden="true" />
          </PlayerButton>
          {/* 吹き出しを出さない場面(quiet)は、吹き出しの読み上げ(aria-live)の代わりに、いまの手順をここで読み上げる */}
          <span data-step-live className="sr-only" aria-live="polite">
            {pos !== null && quiet(flow, scenes[pos]) ? `${nums[scenes[pos][0]]} ${flow.steps[scenes[pos][0]].label}` : ""}
          </span>
          <PlayerButton label={playing ? "止める" : "再生"} onClick={toggle}>
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </PlayerButton>
          <PlayerButton label="次へ" onClick={() => move(1)}>
            <ChevronRight aria-hidden="true" />
          </PlayerButton>
          {/*
            時間で伸びるバー。場面ごとに区切り、伸びたバーが区切りを越えると次の場面に変わる。区切りの間を押すとその場面へ。
            キーボードではバー全体を1つのスライダーとして選び、←→ で場面を動かす(区切りごとに Tab で止めると、12手順の流れでは
            速さのボタンまで 12 回押すことになる)。フォーカスの輪郭線は、はみ出しを切るバーの外側の包みに出す(内側だと切れて見えない)
          */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="手順"
            aria-valuemin={1}
            aria-valuemax={scenes.length}
            aria-valuenow={pos === null ? undefined : pos + 1}
            aria-valuetext={pos === null ? `${scenes.length}手順` : `${pos + 1} / ${scenes.length}: ${sceneName(pos)}`}
            data-progress
            className="mx-1 min-w-0 flex-1 rounded-full outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onKeyDown={(e) => {
              if (e.key !== "Home" && e.key !== "End") return
              e.preventDefault()
              goTo(e.key === "Home" ? 0 : last)
            }}
          >
          {/*
            丸めた端で伸びるバーを切る層は、区切りのボタンの外側に置く(印をボタンの中に置き、バーの上へはみ出させるため)。
            印はバーの上の、操作の帯の余白に置く(バーをボタンの列の真ん中に保つ。印のある流れは帯の上の余白を pt-3 に広げる)。
            印とバーの間(mb-[5px])は、バーのフォーカスの輪郭線(外へ 2px 離して 2px)に印が重ならない分
          */}
          <div className="relative flex h-2 rounded-full">
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full bg-line">
              <div ref={fill} data-progress-fill className="absolute inset-y-0 left-0 bg-primary" />
            </div>
            {durs.map((d, i) => (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                aria-label={`${sceneName(i)}${marks[i].branch ? " 分岐" : ""}${marks[i].must ? " 要点" : ""}`}
                aria-current={pos === i ? "step" : undefined}
                className="relative h-full cursor-pointer border-panel first:rounded-l-full last:rounded-r-full hover:bg-ink/10 not-first:border-l-2"
                style={{ flexGrow: d }}
                onClick={() => goTo(i)}
              >
                {(marks[i].branch || marks[i].must) && (
                  <span className="absolute bottom-full left-1/2 mb-[5px] flex -translate-x-1/2 gap-px [&_svg]:size-3">
                    {marks[i].branch && <GitFork data-mark="branch" aria-hidden="true" className="text-ink" />}
                    {marks[i].must && <TriangleAlert data-mark="must" aria-hidden="true" className="text-mod" />}
                  </span>
                )}
              </button>
            ))}
          </div>
          </div>
          {/* 再生する前は「– / 5」だと何の数かわからないので、手順の数を「5手順」と書く(分岐は枝をまとめて1つと数える。番号の ⑤a・⑤b と合わせる) */}
          <span data-pos className="min-w-14 text-center whitespace-nowrap text-muted-foreground tabular-nums">
            {pos === null ? `${scenes.length}手順` : `${pos + 1} / ${scenes.length}`}
          </span>
          {/* 押せることが分かるよう、隣の「7手順」(押せない文字)と違って縁を付ける */}
          <button
            type="button"
            className="cursor-pointer rounded-md border border-line px-1.5 py-0.5 text-muted-foreground tabular-nums hover:bg-hover hover:text-ink"
            aria-label={`再生の速さ ${rate}×`}
            onClick={() => setRate((r) => RATES[(RATES.indexOf(r) + 1) % RATES.length])}
          >
            {rate}×
          </button>
        </div>
        )}
      </div>
    </div>
  )
}

/**
 * 要素(いまの手順のラベルと吹き出し)が本文の見えている所に入るよう、本文を送る。
 * 見えている所は、スクロールする箱から、上に重なる sticky のヘッダ(狭い画面ではページの上端に留まる)と、下端に留めた再生の操作を除いた帯。
 * 全部が入らないときは吹き出し(なければ先頭のラベル)の上端を帯の上端に合わせる(ラベルを上端に合わせると、ラベルの上に出た吹き出しがヘッダの下に隠れる)。
 * reveal と同じく、図の中の要素には scrollIntoView を使わない(はみ出しを隠した図の枠の中までずらして図を崩す)
 */
function show(els: Element[], player: HTMLElement | null) {
  if (!els.length) return
  let sc = scrollBox(els[0])
  // body の overflow は(html が visible のとき)画面に移るので、body が見つかったら画面を送る(狭い画面ではページ全体が送られる。body を送っても動かない)
  if (sc === document.body || sc === document.documentElement) sc = null
  const host = sc ?? document.scrollingElement!
  const view = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight }
  const covers = [...document.querySelectorAll("header")].filter((h) => /sticky|fixed/.test(getComputedStyle(h).position)).map((h) => h.getBoundingClientRect().bottom)
  const top = Math.max(view.top, ...covers.filter((b) => b > view.top && b < view.bottom)) + 8
  // 操作が帯の下端に留まっていれば(sticky)、その上までを見えている所とする。操作が帯の外(流れの下の端より下)なら引かない
  const pr = player?.getBoundingClientRect()
  const bottom = (pr && pr.top < view.bottom && pr.bottom > view.top ? Math.min(view.bottom, pr.top) : view.bottom) - 8
  const rs = els.map((e) => e.getBoundingClientRect())
  const start = Math.min(...rs.map((r) => r.top))
  const end = Math.max(...rs.map((r) => r.bottom))
  if (start >= top && end <= bottom) return
  const room = bottom - top
  const bubble = els.findIndex((e) => e.closest("[data-bubble]"))
  const anchor = rs[bubble >= 0 ? bubble : 0]
  const d = end - start <= room ? start - (top + (room - (end - start)) / 2) : anchor.top - top
  host.scrollBy({ top: d, behavior: scrollBehavior() })
}

type StageData = { a: number; b: number; sa: number; sb: number; nums: string[]; spec: Spec; edges: (number | undefined)[]; order?: Order }

/** 区切った手順図の1枚。いまの場面がこの図にあれば、その手順(分岐なら枝のすべて)を光らせて吹き出しを出す */
function Stage({ flow, drawn, par, stage, scene, pos, many, current }: { flow: Flow; drawn: Flow["steps"]; par: boolean[]; stage: StageData; scene?: number[]; pos: number | null; many: boolean; current: boolean }) {
  const here = current ? scene : undefined
  const route = useMemo(
    () => ({
      // 自分自身への手順はコンポーネントの箱の中の行に出るので、must の要点の文はその行の下に続けて書く(箱の大きさは文を含めて測られる)
      // must でない手順の説明は、ラベルに指を置いたときに吹き出しで出す(tip)。再生しないと読めないままにしない
      steps: drawn.slice(stage.a, stage.b).map((s) => ({ ...s, note: s.from === s.to && s.must && s.say ? plain(s.say) : undefined, tip: !s.must && s.say ? plain(s.say) : undefined })),
      nums: stage.nums,
      edges: stage.edges,
      order: stage.order,
      active: here?.map((i) => i - stage.a),
      // 説明の吹き出しは、場面の最初の手順の線(自分自身への手順ならそのコンポーネント)に付ける
      bubble: here && !quiet(flow, here) ? { step: here[0] - stage.a, content: <SceneBody key={here[0]} flow={flow} scene={here} nums={stage.nums} first={stage.a} sceneNo={pos!} parallel={par[here[0]]} /> } : undefined,
    }),
    [flow, drawn, par, stage, here, pos],
  )
  return (
    <div data-stage={`${stage.sa + 1}-${stage.sb}`} data-current={current || undefined} className="grid gap-1.5">
      {/*
        続きの図のどこからどこまでの手順かを、図の番号と同じ丸数字で添える。場面の番号で数える(手順の並びの最初と最後で取ると、
        枝の続き(④a…⑧a)の後ろに書いた枝(③c)が最後になり「③〜③」と出る)。1つの場面だけの図は「③」とだけ書く
      */}
      {many && (
        <span data-stage-caption className="text-xs text-muted-foreground tabular-nums">
          {stage.sb - stage.sa > 1 ? `${stepMark(stage.sa + 1)}〜${stepMark(stage.sb)}` : stepMark(stage.sb)}
        </span>
      )}
      <div data-canvas>
        <ScopedSpec spec={stage.spec}>
          <ArchCanvas route={route} />
        </ScopedSpec>
      </div>
    </div>
  )
}

/**
 * 場面の説明。いま光っている手順を、構成図のその手順の線(自分自身への手順はそのコンポーネント)のそばに吹き出しで出す(図と文を目で行き来しなくてよいように)。
 * 分岐の場面は、枝を条件の札つきで並べ、どれか1つだけが起きることを見出しで示す。並列の場面は、全部が同時に進むことを見出しで示す。
 * 枝の続きの場面(⑥a の後の ⑦a)は、枝の続きであることを見出しで示す(条件の札は枝の頭にだけ出すので、番号の a と見出しで同じ枝と読む)
 */
function SceneBody({ flow, scene, nums, first, sceneNo, parallel }: { flow: Flow; scene: number[]; nums: string[]; first: number; sceneNo: number; parallel?: boolean }) {
  // 枝の続きは、場面の手順がどれも枝の頭でない(その手順より前に同じ when の手順がある)とき
  const cont = scene.every((i) => flow.steps[i].when && flow.steps.slice(0, i).some((x) => x.when === flow.steps[i].when))
  // 枝・並列を並べる場面では、手順ごとにストーリーを繰り返さず、全部が同じストーリーなら見出しの下に1度だけ出す
  const { model } = useSpecData()
  const multi = new Set(flow.steps.map((s) => s.story).filter(Boolean)).size > 1
  // 吹き出しの文は行末まで流し込む(文節で折らない。図のラベルではなく文なので)
  const story = scene.length > 1 && multi && new Set(scene.map((i) => flow.steps[i].story)).size === 1 ? flow.steps[scene[0]].story : undefined
  return (
    <div data-scene={sceneNo} className="grid gap-2">
      {parallel ? (
        <span data-par-head className="text-xs font-semibold text-muted-foreground">{scene.length}つが同時に進む</span>
      ) : cont ? (
        <span data-branch-cont className="text-xs font-semibold text-muted-foreground">枝の続き</span>
      ) : (
        scene.length > 1 && <span className="text-xs font-semibold text-muted-foreground">どれか1つだけが起きる</span>
      )}
      {story && (
        <span className="text-sm text-muted-foreground">
          {story} {model.stories.get(story)?.want}
        </span>
      )}
      {scene.map((i) => (
        <StepRow key={i} flow={flow} i={i} num={nums[i - first]} brief={scene.length > 1} cond={!cont} hideStory={!!story} />
      ))}
    </div>
  )
}

/** 手順1つ: 番号・(分岐の条件)・「誰が → 誰に: 何をする」・説明(say)。cond は条件の札を出すか(枝の続きでは出さない)、hideStory はストーリーを場面の見出しに出したか */
function StepRow({ flow, i, num, brief, cond, hideStory }: { flow: Flow; i: number; num: string; brief?: boolean; cond?: boolean; hideStory?: boolean }) {
  const { model } = useSpecData()
  // 複数のストーリーにまたがる手順図は、その手順がどのストーリーのものかを添える
  const multi = new Set(flow.steps.map((s) => s.story).filter(Boolean)).size > 1
  const s = flow.steps[i]
  const back = s.type === "return"
  const self = s.from === s.to
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2">
      {/* 番号は図の線のラベルと同じ書き方(「①」「⑤a」)の太字にする(塗りの丸の「1」にすると、同じ手順が図と吹き出しで別の見た目になる)。
          返す手順であることは、名前の行の戻りの矢印(↵)で示す */}
      <span data-step-badge className="text-sm leading-5 font-semibold whitespace-nowrap text-ink tabular-nums">
        {num}
      </span>
      <span className="grid min-w-0 gap-0.5">
        {multi && s.story && !hideStory && (
          <span className="text-sm text-muted-foreground">
            {s.story} {model.stories.get(s.story)?.want}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          {cond && s.when && (
            <span data-cond-tag className="font-semibold whitespace-nowrap text-ink">
              {s.when}
            </span>
          )}
          {/*
            「:」は前のコンポーネントの名前と1つにして折り返す(「:」だけが次の行の頭に来ると、文の途中から始まったように読める)。
            分岐の枝を並べるときは、誰から誰へを省いて条件と何をするかだけにする(枝はどれも同じコンポーネントから出て、行き先は光っている線で分かる。
            枝ごとにコンポーネントの名前を並べると吹き出しが大きくなり、図を覆う)
          */}
          {brief ? back && <CornerDownLeft aria-label="返す" /> : self ? (
            <span className="whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                <CompName model={model} id={s.from} />
                {/* 自分自身への手順は、相手の名前を繰り返さずループの矢印だけにする(図の箱のループと同じ印) */}
                <IterationCw aria-label="自分自身で" />
              </span>
              :
            </span>
          ) : (
            <>
              <CompName model={model} id={s.from} />
              <span className="whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  {back ? <CornerDownLeft aria-label="に返す" /> : <ArrowRight aria-label="へ" />}
                  <CompName model={model} id={s.to} />
                </span>
                :
              </span>
            </>
          )}
          {s.timer && <TimerTag text={s.timer} className="text-fine" />}
          <span className={cn("font-medium text-ink", s.change === "removed" && `text-muted-foreground ${STRUCK}`)}>{s.label}</span>
          {s.type === "async" && <span className="rounded-sm border border-line px-1 text-fine">待たない</span>}
          {/*
            手順の変更の区分は、節点のピル(新規・変更・削除)と別の言葉・見た目の地の文で出す。
            同じピルだと、吹き出しの中でコンポーネントの区分なのか手順の状態なのかが紛れるため
          */}
          {s.change && <span>この手順は{CHANGE_LABEL[s.change]}</span>}
          {s.end && <span data-end className="font-semibold text-ink">この枝はここで終わり</span>}
        </span>
        {sayOf(s) && <Markdown text={sayOf(s)} inline />}
        {/* 添付した図は再生中も印だけを出す(自動で開くと再生が止まり、流れを追えなくなる) */}
        {attachIds(s).length > 0 && (
          <span data-bubble-attach className="flex flex-wrap gap-1">
            {attachIds(s).map((id) => (
              <AttachMark key={id} id={id} title={viewTitle(model.spec.views ?? [], id)} />
            ))}
          </span>
        )}
      </span>
    </div>
  )
}

function PlayerButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  // 押した状態は名前の切り替え(再生・止める)だけで伝える(aria-pressed も付けると、読み上げで状態が二重になる)
  return (
    <button type="button" aria-label={label} title={label} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink" onClick={onClick}>
      {children}
    </button>
  )
}
