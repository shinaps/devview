import { flowPlayback, stepCaption } from "../lib/flowPlayback"
import { attachIds, CHANGE_LABEL, plainMarkdown, stepNumber, zonesOf, type Flow, type Spec } from "@shinaps/devview-schema"
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { IntentCtx, OverlayCtx, useOverlayHeight } from "@/lib/overlay"
import { useLayers } from "@/lib/layers"
import { cn, scrollBehavior, scrollBox } from "@/lib/utils"
import { backEdges, flowOrder, layerPlan, type Order } from "../lib/layering"
import { ScopedModel, ScopedSpec, useSpecData } from "../lib/store"
import { ArchCanvas, StagesCtx, useStages, attachMark, changeMark, condMark, END_MARK, MUST_MARK, timerMark } from "../doc/ArchCanvas"
import { AttachMark, viewTitle } from "./ViewModal"
import { Markdown } from "./Markdown"

/**
 * 手順図に描く構成図は、手順に出てくるコンポーネント(と、それを囲むゾーン)と、手順が通る線だけにする。
 * 構成図の全体を手順図ごとに描くと、関係のないコンポーネントが場所を取り、同じ大きな図が文書に何度も出て、たどる線が画面の外に出る。
 * 流れに出てこない接続の線も描かない(薄く残すと、どれが流れの線か目で選り分けることになり雑音になる)。
 * 手順のある線には、接続のラベルの代わりに手順の番号とラベル(「1 招待を受け入れる」)を書く。
 * 再生しなくても手順の中身が図で読めるように(接続のラベルと番号だけでは、何をするかが再生しないとわからない)。
 * 1本の線に複数の手順が載るときは、手順ごとに1行にして縦に積む(1行に並べると「② … ⑪ …」が1つの文に読める)。
 * 見落とすと困る手順(must)は、その行を太字にする(MUST_MARK)。補足(say)があるときだけ、
 * 指を置いたときと再生で選んだときに吹き出しで出す(図に常に出すと、文の箱が図の上に重なる)。
 * 本文の縮図と大きく見る画面とで同じ文にする(ラベルの大きさが変わると配置が変わり、縮図と大きく見る画面とでコンポーネントの並びが違って見えるため)。
 * ラベルは線のラベルと同じ仕組みで、コンポーネントやほかのラベルに重ならない場所に置かれる。
 * 構成図に線のない手順(API のたどるコンポーネントなど)は、その手順の線を足して描く(図の外に字幕で出すと、図と文を目で行き来することになる)
 *
 * 手順は1つにつき線1本にだけ載せる(edges: steps の手順ごとの線の番号)。同じ2つのコンポーネントの間に接続が2本あるとき(移行中の「読み書き」と、なくす「注文の読み書き」など)、
 * 両方に手順を書くと、変更のない手順が消える線の上にも取り消し線つきで出て、意味が逆に読めるため。
 * 手順は「同じ向きの組・change」でまとめ、まとまりごとに合う接続を1本選ぶ(ラベルが同じ > change が同じ > change のない接続)。
 * 合う接続が残っていなければ線を足す。手順を載せた線の見た目(消える・新規)は手順の change で決め、接続の change は受け継がない。
 * 戻りの手順(return)は、行きと別の戻る向きの線に載る(戻る向きの線は配置で呼び出し元の側から引かれ、図の外を回らない)。
 * nums は手順ごとの番号(長い流れを区切った続きの図でも、番号を通しで振る)。
 * 分岐の枝は、再生しなくてもどの場合の手順か分かるように、番号の後ろに条件を添える。枝の終わりは「（終了）」で示す。
 * 新規・変更・削除の手順は、ラベルの後ろに区分のピルを付ける(線の色だけでは、ほかの手順と見分けられない)。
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
        return `${nums[i]} ${s.must ? MUST_MARK : ""}${s.parallel ? condMark("並列") : s.when ? condMark(s.when) : ""}${s.timer ? timerMark(s.timer) : ""}${s.label}${s.change ? changeMark(s.change) : ""}${s.end ? END_MARK : ""}${attachIds(
          s,
        )
          .map((id) => attachMark(id, viewTitle(spec.views ?? [], id)))
          .join("")}`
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
  return flowOrder(
    full.spec,
    back,
    zone.side,
    steps.flatMap((s) => [s.from, s.to]),
  )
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
  for (let i = 0; i < n;) {
    let j = i + 1
    while (j < n && tied[j]) j++
    const cur = out[out.length - 1]
    if (cur[1] > cur[0] && cur[1] - cur[0] + (j - i) > size) out.push([i, j])
    else cur[1] = j
    i = j
  }
  return out
}

const RATES = [0.5, 1, 2]

/**
 * 手順図。シーケンス図は参加者の縦線を目で追い、矢印の行き先の列を探さないと読めないので、
 * 構成図の上で、たどる線に ①②③ と番号を振る。手順が多い流れは、続きの手順図に区切って縦に並べ、番号は通しで振る(stagesOf)。
 * 再生すると手順を1つずつ時間で進め、線の上をやりとりの向きに点が流れ、補足(say)があればその線のそばに出る。
 * 待たない(async)手順も1手順ずつ進める(まとめて1場面にすると、バーの区切りの数と「N手順」「2 / 5」の数が合わない)。
 * 分岐は各条件の同じ深さを1つの場面にし、枝を同時に光らせて点を交互に流す。
 * バーは時間とともに伸び、手順の区切りを越えると次の手順に変わる(止まって見えて、再生中か迷わないように)。進む・戻る・速さ・バーでの移動と、キーボード(スペースで再生/停止、←→で1手順)で操作できる。
 * 本文では縮図にし、再生の操作は置かない(縮めた図では吹き出しの文字が読めない)。「再生」を押すと大きく見る画面を開いて、そこで再生を始める
 */
export function FlowSteps({ flow, highlight }: { flow: Flow; highlight?: number[] }) {
  const { model } = useSpecData()
  const { scenes, notes, nums, tied, par, durs, starts, total } = useMemo(() => flowPlayback(flow.steps), [flow.steps])
  // 番号だけではどの条件の続きか分からないため、図では各経路にも条件を添える。
  const drawn = useMemo(() => flow.steps.map((s, i) => ({ ...s, parallel: par[i] })), [flow.steps, par])
  const position = (pos: number | null) => {
    const grouped = scenes.length !== nums.length
    if (pos === null) return grouped ? `${scenes.length}場面` : `${nums.length}手順`
    return `${pos + 1} / ${scenes.length}${grouped ? "場面" : ""}`
  }
  // 続きの図は場面の区切りで分ける(分岐の枝を別々の図に分けない)。a・b は手順の位置、sa・sb は場面の位置。
  // 枝の続きの場面は手順の並びと順が入れ替わることがあるので、手順の位置は場面の中の最小と最大で取る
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
    const annotated = notes[pos]?.length > 0
    let left = 90
    let prev = ""
    const look = () => {
      // 前の手順の吹き出しを測らないよう、中身がいまの手順のものかで見分ける。
      // 探すのはいまの手順のある図(data-current)の中だけにする。ほかの続きの図は手順をすべて光らせて描くので(再生していない図と同じ)、
      // 図の全体から探すと1枚目の図のラベルが先に見つかり、⑥以降の手順を選んでも1枚目の図へ送っていた
      const stage = box.current?.querySelector("[data-stage][data-current]")
      const els = stage
        ? [
            ...stage.querySelectorAll(".react-flow__edgelabel-renderer > [data-on], .react-flow [data-loop][data-on]"),
            ...stage.querySelectorAll(`[data-bubble][data-side] > div:has([data-scene="${pos}"])`),
          ]
        : []
      const at = els
        .map((e) => {
          const r = e.getBoundingClientRect()
          return `${Math.round(r.left)},${Math.round(r.top)}`
        })
        .join(" ")
      // 補足がある場面だけ吹き出しが出るまで待つ(ラベルは先に止まるので、ラベルだけで送ると、あとから上に出た吹き出しが画面の外に残る)
      if (els.length && at === prev && (!annotated || els.some((e) => e.closest("[data-bubble]")))) return show(els, player.current)
      prev = at
      if (left-- > 0) frame = requestAnimationFrame(look)
      else show(els, player.current)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [pos, covered, notes])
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
  /**
   * 進みバーの区切りに付ける印。見落とすと困る手順(must)のある場面の区切りの上に、印を付ける。
   * 区切りがどれも同じ見た目だと、要点の手順を見るのに「次へ」を何度も押すことになるため(印の所を押せばその場面へ飛ぶ)。
   * 図の目印に合わせてアイコンは使わない。分岐の枝の場面には目に見える印を付けない(色の地だけでは要点の印と見分けにくく、枝はラベルの条件の太字で読める)。
   * 読み上げには分岐・要点を言葉で残す
   */
  const marks = useMemo(() => scenes.map((sc) => ({ branch: sc.some((i) => flow.steps[i].when), must: sc.some((i) => flow.steps[i].must) })), [flow.steps, scenes])
  const marked = marks.some((m) => m.must)
  // 分岐・並列の一部だけに注釈があっても、再生バーからは全経路の条件と処理を読み上げられるようにする。
  const sceneName = (i: number) =>
    scenes[i]
      .map((j) => {
        const step = drawn[j]
        return [stepNumber(nums[j]), stepCaption(step), step.change && CHANGE_LABEL[step.change]].filter(Boolean).join(" ")
      })
      .join("、")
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
    const el =
      stageAt === 0 ? (root.parentElement?.matches("section[data-ref]") ? root.parentElement : root) : stagesBox.current?.querySelectorAll<HTMLElement>("[data-stage]")[stageAt]
    if (!el) return
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top - parseFloat(getComputedStyle(sc).paddingTop) + sc.scrollTop
    if (Math.abs(sc.scrollTop - top) > 1) sc.scrollTo({ top, behavior: scrollBehavior() })
  }, [overlay, stageAt, room])
  return (
    // スペースはボタンの上でも再生/停止にする。ボタンが押されるのは離したとき(keyup)なので、そこで止めて二重に切り替えない
    <div ref={box} data-flow-steps className={thumb ? undefined : "px-4.5 pt-1 pb-4"} onKeyDown={onKey} onKeyUp={(e) => e.key === " " && e.preventDefault()}>
      {/* 図を主役にする: 図を幅いっぱいに大きく描き、その下に操作を置く。手順の説明は図の線(自分自身への手順はそのコンポーネント)のそばに出す */}
      {/* 縦に並べるのは flex にする(grid の行に置いた sticky は、その行の高さの中でしか動かず、画面の下に留まらない) */}
      <div className="flex flex-col gap-2 text-sm leading-normal">
        <div ref={stagesBox} data-stages className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {/* 続きの図の1枚には、図の場所から図の番号の行(STAGE_CAPTION)を除いた高さを渡す */}
          <OverlayCtx value={overlay === null ? null : stages.length > 1 ? (room ?? overlay) - STAGE_CAPTION : (room ?? overlay)}>
            {/* 本文の縮図では、続きの図どうしで向きを揃える */}
            <StagesCtx value={thumb && stages.length > 1 ? stageDirs : null}>
              {stages.map((st) => {
                // 続きの図に移るまでは、その図の配置と強調を組み立て直さない。
                const active = pos !== null && pos >= st.sa && pos < st.sb ? pos : null
                return (
                  <Stage
                    key={st.a}
                    drawn={drawn}
                    notes={active === null ? undefined : notes[active]}
                    stage={st}
                    highlight={thumb ? highlight : undefined}
                    scene={active === null ? undefined : scenes[active]}
                    pos={active}
                    many={stages.length > 1}
                  />
                )
              })}
            </StagesCtx>
          </OverlayCtx>
        </div>
        {/*
          再生の操作は、流れが画面にある間は画面の下端に留める(sticky)。操作は最後の図の下にあるので、いまの手順の図へ本文を送るたびに
          画面の外へ出て、「次へ」を押し続けられなかったため。図のラベル(z-index を持つ層)より前に出す
        */}
        {!thumb && (
          <div
            ref={player}
            data-player
            className={cn("sticky bottom-2 z-20 flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs", marked && "pt-3")}
          >
            <PlayerButton label="前へ" onClick={() => move(-1)}>
              <ChevronLeft aria-hidden="true" />
            </PlayerButton>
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
              aria-valuetext={pos === null ? position(pos) : `${position(pos)}: ${sceneName(pos)}`}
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
                    {marks[i].must && <span data-mark="must" aria-hidden="true" className="absolute inset-x-0.5 bottom-full mb-[5px] h-1.5 rounded-full bg-mod/20" />}
                  </button>
                ))}
              </div>
            </div>
            <span data-pos className="min-w-14 text-center whitespace-nowrap text-muted-foreground tabular-nums">
              {position(pos)}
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
  const sc = scrollBox(els[0])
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

type SceneNotes = ReturnType<typeof flowPlayback>["notes"][number]

/** 区切った手順図の1枚。いまの場面がこの図にあれば、その手順(分岐なら枝のすべて)を光らせる */
function Stage({
  drawn,
  notes,
  stage,
  highlight,
  scene,
  pos,
  many,
}: {
  drawn: Flow["steps"]
  notes?: SceneNotes
  stage: StageData
  highlight?: number[]
  scene?: number[]
  pos: number | null
  many: boolean
}) {
  const { model } = useSpecData()
  const route = useMemo(
    () => ({
      steps: drawn.slice(stage.a, stage.b).map((s) => ({ ...s, tip: s.say && plainMarkdown(s.say, (id) => model.refs.get(id.trim())?.label ?? id) })),
      nums: stage.nums,
      edges: stage.edges,
      order: stage.order,
      active: (scene ?? highlight?.filter((i) => i >= stage.a && i < stage.b))?.map((i) => i - stage.a),
      // 分岐の先頭に注釈があるとは限らない。注釈を書いた最初の手順のそばに置く。
      bubble:
        scene && notes?.length && pos !== null
          ? {
              step: notes[0].i - stage.a,
              // 図の箱はこの段階に絞るが、注釈は文書内のどの部品も参照できる。
              content: (
                <ScopedModel model={model}>
                  <SceneBody key={pos} steps={drawn} notes={notes} stage={stage} sceneNo={pos} />
                </ScopedModel>
              ),
            }
          : undefined,
    }),
    [drawn, notes, stage, scene, pos, highlight, model],
  )
  return (
    <div data-stage={`${stage.sa + 1}-${stage.sb}`} data-current={pos !== null || undefined} className="grid gap-1.5">
      {many && (
        <span data-stage-caption className="text-xs text-muted-foreground tabular-nums">
          {stage.b - stage.a > 1 ? `手順 ${stage.a + 1}〜${stage.b}` : `手順 ${stage.b}`}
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

/** 送り先・条件・処理は図に残し、再生中の補足には対応する手順番号だけを添える。 */
function SceneBody({ steps, notes, stage, sceneNo }: { steps: Flow["steps"]; notes: SceneNotes; stage: StageData; sceneNo: number }) {
  const { model } = useSpecData()
  return (
    // Portal の中の添付に触れたとき、親の線や箱のホバーが注釈を消すとクリックできない。
    <div data-scene={sceneNo} className="pointer-events-auto grid gap-2" onMouseMove={(e) => e.stopPropagation()} onFocus={(e) => e.stopPropagation()}>
      {notes.map(({ i, text }) => {
        const attachments = attachIds(steps[i])
        return (
          <div key={i} data-note={stage.nums[i - stage.a]} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2">
            <span data-step-badge className="font-semibold text-ink tabular-nums">
              {stepNumber(stage.nums[i - stage.a])}
            </span>
            <div className="grid min-w-0 gap-1">
              <Markdown text={text} inline />
              {attachments.length > 0 && (
                <span data-bubble-attach className="flex flex-wrap gap-1">
                  {attachments.map((id) => (
                    <AttachMark key={id} id={id} title={viewTitle(model.spec.views ?? [], id)} />
                  ))}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function PlayerButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  // 押した状態は名前の切り替え(再生・止める)だけで伝える(aria-pressed も付けると、読み上げで状態が二重になる)
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
