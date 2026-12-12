import { panelClass } from "./parts"
import { LoaderCircle, Maximize, Minus, Plus } from "lucide-react"
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { chooseFit, landscape, landscapeRead, wideEnough, placeAxis, seenMid, thumbScale, wideAim, type Aim } from "@/lib/fit"
import { cn } from "@/lib/utils"
import { FigureBar } from "@/components/PartTools"
import { ExpandCtx, onExpandFocus, StagedCtx, useOrient, useZoomFrameHeight, ZOOM_BAND } from "@/lib/overlay"

// 短い配置で読み込みの印が点滅しないよう、表示だけ150ms遅らせる。枠は幅を測る要素なので、描画後も同じ DOM を使う。
export function LayoutProgress() {
  return (
    <span role="status" className="grid h-full place-items-center text-faint transition-opacity delay-150 duration-0 starting:opacity-0">
      <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden="true" />
      <span className="sr-only">図を配置中</span>
    </span>
  )
}

/** 図の拡大縮小のボタン(縮小・拡大・全体を表示)。構成図・手順図と、そのほかの図で同じ見た目と並びにする */
export function ZoomButtons({ onOut, onIn, onFit }: { onOut: () => void; onIn: () => void; onFit: () => void }) {
  const items = [
    { label: "縮小", icon: Minus, run: onOut },
    { label: "拡大", icon: Plus, run: onIn },
    { label: "全体を表示", icon: Maximize, run: onFit },
  ]
  return (
    // 画像に写すときは操作のボタンを入れない(lib/capture)
    <ButtonGroup data-capture-hide className="rounded-lg bg-raised" aria-label="キャンバス操作">
      {items.map((it) => (
        <Tooltip key={it.label}>
          <TooltipTrigger render={<Button variant="outline" size="icon-sm" className="bg-raised" aria-label={it.label} onClick={it.run} />}>
            <it.icon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">{it.label}</TooltipContent>
        </Tooltip>
      ))}
    </ButtonGroup>
  )
}

/**
 * 大きく見る画面で、拡大縮小のボタンを置く枠の内側の一番上の行(高さは ZOOM_BAND: 上の余白 8px・ボタン 28px・下の余白 4px)。
 * 文書の中で図の操作のボタン(画像・大きく見る)を置いていた行と同じ所にする(大きく見る画面ではその行のボタンを外し、画像のボタンは画面の右上に出す)。
 * 拡大縮小はその枠の図だけに効くので、画面の上の行ではなく枠ごとに持つ(続きの手順図のように、1つの画面に枠が何枚も並ぶ)。
 * 図を動かす所の外に置き、図の箱や線に重ねない(右上に重ねると、等倍で入らない図では右上の箱を隠す)。left は行の左に置くもの(図の見出し)
 */
export function ZoomBand({ left, children }: { left?: ReactNode; children: ReactNode }) {
  return (
    <div data-zoom-band className="flex items-start gap-3 px-2 pt-2 pb-1">
      <div className="min-w-0 flex-1 pl-1">{left}</div>
      {children}
    </div>
  )
}

/**
 * 大きく見る画面で、キーボードで選んだ要素(コンポーネントの名前など)が枠の外にあれば、枠の中へ送る(フォーカスが見えない所へ移っても、表示が追わなかった)。
 * pan は今の見え方をずらす量(dx・dy)を受け取って動かす
 */
export function useFocusFollow(frame: RefObject<HTMLElement | null>, on: boolean, pan: (dx: number, dy: number) => void) {
  const panRef = useRef(pan)
  useEffect(() => {
    panRef.current = pan
  })
  useEffect(() => {
    const el = frame.current
    if (!el || !on) return
    const follow = (e: FocusEvent) => {
      const t = e.target as HTMLElement
      if (t === el || !t.matches(":focus-visible")) return
      // ブラウザはフォーカスした要素を見せようと、はみ出しを隠した枠の中を(図を動かさずに)スクロールしてしまう。図の位置は見え方(transform)で決めるので、
      // そのずれを戻してから測り、見え方のほうを動かす(ずれたままだと、図が枠の中で切れた位置に残る)
      for (let n = t.parentElement; n && n !== el.parentElement; n = n.parentElement) if (n.scrollTop || n.scrollLeft) n.scrollTo(0, 0)
      const f = el.getBoundingClientRect()
      const r = t.getBoundingClientRect()
      const m = 32
      const shift = (lo: number, hi: number, flo: number, fhi: number) => (lo < flo + m ? flo + m - lo : hi > fhi - m ? Math.max(flo + m - lo, fhi - m - hi) : 0)
      const dx = shift(r.left, r.right, f.left, f.right)
      const dy = shift(r.top, r.bottom, f.top, f.bottom)
      if (dx || dy) panRef.current(dx, dy)
    }
    el.addEventListener("focusin", follow)
    return () => el.removeEventListener("focusin", follow)
  }, [frame, on])
}

/**
 * 本文の縮図の枠。図の全体を、列の幅と高さの上限(thumbCap)に入る大きさに縮めて置く(thumbScale。等倍で入る小さな図は拡大しない)。
 * 読み手は図を大きく見る画面で読むので、本文では図の形と、どこに何があるかが分かればよい。本文では拡大・縮小や移動の操作はしない。
 * どこを押しても(Enter でも)大きく見る画面で開く(部品の包みが渡す ExpandCtx)。図の中のボタン・リンクは、それぞれの動きにする。
 * コンポーネントにマウスを載せたときの強調や、チップからコンポーネントへ移って光らせる動きは、縮図の中でもそのまま動く(どこにあるかが分かるように)。
 * width・height は図の大きさ、pad は図の周りの余白(図の座標の px)。corner は枠の左上に、縮めずに置くもの(状態遷移図の列のチップ)。
 * alts は選ばなかった配置の大きさと線のたどりやすさ(cost)、cost は選んだ配置の線のたどりやすさ(選び方を smoke が確かめる)。
 * 枠の内側の一番上の行(FigureBar)に、見出し(head)と図の操作のボタン(画像・大きく見る)を置く。縮める層の外なので、ボタンは縮まず図にも重ならない。
 * 行のボタンを押しても縮図は開かない(押した所が button なら、それぞれの動きにする)。
 * 画像に写すときは、縮める層(data-thumb-scale)を等倍に戻し、縮図の枠(data-thumb-box)を中身の高さにして写す(lib/capture)。
 * foot は枠の内側の一番下の行に、縮めずに置くもの(構成図の凡例。図と一緒に縮むと文字が読めない大きさになる)。
 * fitTo があれば、倍率はこの大きさを列に入れる倍率にする(続きの手順図をどれも同じ倍率にする。lib/fit の largest)
 */
/** 選ばなかった配置の大きさと、線のたどりやすさ(線で選ぶ図だけ) */
type Alt = { width: number; height: number; cost?: number }

export function Thumb({
  width,
  height,
  fitTo,
  pad = 0,
  label,
  corner,
  head,
  foot,
  alts = [],
  cost,
  cross,
  children,
}: {
  width: number
  height: number
  fitTo?: { width: number; height: number }
  pad?: number
  label: string
  corner?: ReactNode
  head?: ReactNode
  foot?: ReactNode
  alts?: Alt[]
  cost?: number
  cross?: [number, number]
  children: ReactNode
}) {
  const open = useContext(ExpandCtx)
  const box = useRef<HTMLDivElement>(null)
  const [colW, setColW] = useState(0)
  // 高さの上限は画面の高さにもよるので、画面の大きさが変わったら測り直す
  const [, setScreen] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // 最初の幅はすぐに測る(中身は最初の描画から置いておく。構成図は描いた後の React Flow に見え方を渡すため)
    setColW(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setColW(Math.round(e.contentRect.width)))
    ro.observe(el)
    const resize = () => setScreen(window.innerHeight)
    addEventListener("resize", resize)
    // 印刷では、beforeprint の後にブラウザが ResizeObserver を待たずに紙の幅で組んで刷る。画面の幅で縮めたままだと図の右が切れるので、
    // 紙の列の幅(PRINT_COL)で縮め直し、刷る前に描き終える(flushSync。待つと描く前に刷られる)。紙の幅は beforeprint の時点ではまだ測れない
    const print = () => flushSync(() => setColW(Math.min(el.clientWidth, PRINT_COL)))
    const back = () => setColW(el.clientWidth)
    addEventListener("beforeprint", print)
    addEventListener("afterprint", back)
    return () => (ro.disconnect(), removeEventListener("resize", resize), removeEventListener("beforeprint", print), removeEventListener("afterprint", back))
  }, [])
  const staged = useContext(StagedCtx)
  const s = colW ? thumbScale((fitTo?.width ?? width) + 2 * pad, (fitTo?.height ?? height) + 2 * pad, colW, 0, staged ?? undefined) : 1
  const go = () => open?.()
  // 検索で選んだコンポーネントがこの縮図の中にあれば、大きく見る画面をその箱に合わせて開く(expandFocus)
  useEffect(() => {
    if (!open) return
    return onExpandFocus((el, id) => box.current?.contains(el) && open({ focus: id }))
  }, [open])
  return (
    <div
      data-thumb
      data-thumb-alts={alts.map((a) => [a.width, a.height, ...(a.cost === undefined ? [] : [a.cost])].map(Math.round).join(" ")).join(";") || undefined}
      data-thumb-cost={cost === undefined ? undefined : Math.round(cost)}
      data-thumb-cross={cross?.join(" ")}
      role={open ? "button" : "group"}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? `${label}を大きく見る` : label}
      title={open ? "大きく見る" : undefined}
      className={cn(
        panelClass,
        "overflow-hidden select-none",
        open && "cursor-zoom-in transition-colors hover:border-line-2 focus-visible:border-primary focus-visible:outline-none",
      )}
      onClick={(e) => {
        // 図の中のボタン・リンク(添付の図の印・置き換え先の札など)と影響の札(押すと影響のカードへ移る。札の文字ごとに押し分けるので span で作ってある)は、それぞれの動きにする
        // 構成図のコンポーネントの箱を押したときは、大きく見る画面でもその箱が枠に入る所から見せる(背の高い図を上端から見せると、下の段の箱は枠の外になる)
        const t = e.target as Element
        if (t.closest("a, button, [data-impacts]")) return
        const comp = t.closest<HTMLElement>(".react-flow__node-comp [data-ref]")?.dataset.ref
        open?.(comp ? { focus: comp } : undefined)
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.target !== e.currentTarget) return
        e.preventDefault()
        go()
      }}
    >
      <FigureBar className="px-3 pt-2.5">{head}</FigureBar>
      <div ref={box} data-thumb-box className="relative overflow-hidden" style={{ height: colW ? Math.ceil((height + 2 * pad) * s) : 160 }}>
        <div
          data-thumb-scale
          className={cn("absolute top-0 left-0 origin-top-left", !colW && "invisible")}
          style={{ width, height, transform: `translate(${(colW - width * s) / 2}px, ${pad * s}px) scale(${s})` }}
        >
          {children}
        </div>
        {corner && (
          <div data-zoom-corner className="absolute top-3 left-3">
            {corner}
          </div>
        )}
      </div>
      {foot}
    </div>
  )
}

const PAD = 24
/**
 * 印刷のときの縮図の幅(px)。A4 縦に Chrome の既定の余白(約 1cm)で刷ったときの本文の幅(約 717px)より少し狭くする
 *(紙の幅は刷る前に測れないため。Letter はこれより広いので入り、余白なしで刷ると図が少し小さめになるだけで切れない)
 */
const PRINT_COL = 700
/** 全体を枠に入れる倍率。等倍より大きくはしない */
const wholeScale = (width: number, height: number, frameW: number, frameH: number) => Math.max(MIN, Math.min(1, (frameW - 2 * PAD) / width, (frameH - 2 * PAD) / height))
const MIN = 0.2
const MAX = 2.4
const STEP = 1.2
/** 配置の候補。ふつうの向き(左から右)と上から下。枠の縦横に合うほうを選ぶ */
const AIMS: Aim["dir"][] = ["RIGHT", "DOWN"]
/** 本文の縮図の配置を求める枠の幅の倍率(WIDE の幅に掛ける) */
type Placement<L> = { l: L; hold?: Hold; alts?: Alt[]; cost?: number; cross?: [number, number] }
// 本文の縮図は表示幅に依存しない。入力だけで配置が決まる図に限り、直近の結果を再利用する。
export function thumbnailCache<L>() {
  // 文書を切り替えたら、古い文書の見本や札への参照も一緒に解放する。
  const documents = new WeakMap<object, Map<string, Placement<L>>>()
  return (document: object) => {
    let cache = documents.get(document)
    if (!cache) documents.set(document, (cache = new Map()))
    return cache
  }
}

const WIDE_STEPS = [1, 1.25, 1.5, 1.75, 2, 3]

/**
 * 図の配置を求め直す。本文(縮図)では、横に流す配置と上から下の配置を横長の枠(WIDE)の大きさで求め、その枠にいちばん大きく入るほうを選ぶ
 * (landscape。画像の書き出しと同じ配置。read の図は、ほぼ同じ大きさで入る中で線のたどりやすいもの。landscapeRead)。
 * 大きく見る画面では、枠の幅と高さに合わせて配置し直し、候補からいちばん大きく入る配置(read の図は、読める大きさに入る中で線のたどりやすいもの)を選ぶ(chooseFit)。幅の変化は少し待ってからまとめて配置し直す。
 * 読み手が図を拡大・移動したら、その後は幅が変わっても配置し直さない(見ていた所を見失わないため。onMove を ZoomPane に渡す)。
 * 縦・横を切り替えられる(make が流す向き aim.dir で配置を変える図はどれも)。縦を選んだら縦に流す配置だけ、横を選んだら横に流す配置だけを作る(wide を ZoomPane に渡す)。
 *
 * 大きく見る画面で拡大縮小したあと(と、動かしたあとに枠の幅が変わったとき)は、今の倍率で枠に見える範囲(枠の幅・高さ ÷ 倍率)に合わせて配置を選び直す(onSettle を ZoomPane に渡す)。
 * 候補は最初に選んだ配置と、見える範囲の幅で横に流した配置。片方だけ入ればそれに、両方入れば線を短く・曲がり少なくたどれるほう
 * (cost。横が1割増しまでなら横)に、どちらも入らなければ今のまま。縦・横を手で選んでいれば選び直さない。
 * 組み替えたら倍率と枠の高さを保ち(hold)、見えていた所の真ん中にあった要素(points)が同じ所に来るよう置く
 */
export function useFitLayout<L extends { width: number; height: number }>(
  key: string,
  make: (aim: Aim, signal?: AbortSignal) => Promise<L | L[]>,
  opts: {
    thumbnails?: Map<string, Placement<L>>
    cost?: (l: L) => number
    read?: boolean
    points?: (l: L) => Map<string, { x: number; y: number }>
    crossings?: (l: L) => number
    plainOf?: (l: L) => L
  } = {},
) {
  const ref = useRef<HTMLDivElement>(null)
  const overlay = useZoomFrameHeight()
  const { orient, register } = useOrient()
  const orientable = overlay !== null
  const wide = orientable && orient === "right"
  const down = orientable && orient === "down"
  useEffect(() => {
    if (orientable) register()
  }, [orientable, register])
  const [w, setW] = useState(0)
  // make は1つの向きに何通りかの並び(候補)を返してよい。全部を並べて選ぶ。先頭はその図のふつうの並び(並びの候補を足す前の並び)で、plain に集める。
  // 1つだけ返す図で、中で選び直した配置は、plainOf が選び直す前の配置を返す
  const makeAll = (aims: Aim[], plain?: L[], signal?: AbortSignal) =>
    Promise.all(aims.map((aim) => make(aim, signal))).then((ls) => ls.flatMap((x) => (Array.isArray(x) ? (plain?.push(x[0]), x) : (plain?.push(opts.plainOf?.(x) ?? x), [x]))))
  const cache = overlay === null ? opts.thumbnails : undefined
  const cached = useMemo(() => cache?.get(key), [cache, key])
  const [computed, setState] = useState<Placement<L> | null>(null)
  const state = cached ?? computed
  const pinned = useRef(false)
  // 最初に選んだ配置(拡大縮小で選び直すときの縦の候補)と、いま描いている配置
  const base = useRef<L | null>(null)
  const cur = useRef<L | null>(null)
  useEffect(() => {
    cur.current = state?.l ?? null
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || overlay === null) return
    let timer = 0
    let seen = false
    const ro = new ResizeObserver(([e]) => {
      const nw = Math.round(e.contentRect.width)
      if (pinned.current || !nw) return
      clearTimeout(timer)
      // 最初の幅はすぐに、その後の変化は落ち着いてから配置する
      timer = window.setTimeout(() => setW(nw), seen ? 150 : 0)
      seen = true
    })
    ro.observe(el)
    return () => (ro.disconnect(), clearTimeout(timer))
  }, [overlay])
  useEffect(() => {
    if (overlay !== null && !w) return
    if (cached) return
    const task = new AbortController()
    const aims: Aim[] =
      overlay === null
        ? AIMS.map(wideAim)
        : // 横に流すときは、離れた塊も横に並べる(縦横の比を上限まで横長にする)
          AIMS.filter((d) => (wide ? d === "RIGHT" : down ? d === "DOWN" : true)).map((dir) => ({ dir, aspect: wide ? 4 : w / overlay, width: w }))
    // 本文の縮図: 横長の枠(WIDE)の幅で組んだ配置にはっきり縦長でない(LANDSCAPE_RATIO 以上の)ものがなければ、その幅を広げた枠でも組む(縦横の比は同じ)。幅を詰めて並べる図
    // (ER図・縦に流す配置)は、枠の幅に入るだけ並べても縦に長いことがあり、広い枠で組むと列が増えて縦長でなくなる。
    // 縦長でないものがあれば広げない(配置を求める手間を増やさない)。選ぶのは landscape(縦長でなく、横長の枠にいちばん大きく入るもの)
    const plain: L[] = []
    const wider = (ls: L[]) =>
      task.signal.aborted || overlay !== null || ls.some(wideEnough)
        ? ls
        : makeAll(
            WIDE_STEPS.slice(1).flatMap((k) => AIMS.map((d) => ({ ...wideAim(d), width: wideAim(d).width * k }))),
            plain,
            task.signal,
          ).then((more) => [...ls, ...more])
    void makeAll(aims, plain, task.signal)
      .then(wider)
      .then((all) => {
        if (task.signal.aborted) return
        // 同じ大きさの配置(広げても変わらない図)は1つにする。read の図は、並びだけが違う候補(同じ大きさで線の交わり方が違う)の中から、線のいちばんたどりやすいものを残す
        const price = all.map((l) => (opts.read && opts.cost ? opts.cost(l) : 0))
        const keep = all.flatMap((l, i) =>
          all.some((x, j) => j !== i && x.width === l.width && x.height === l.height && (price[j] < price[i] || (price[j] === price[i] && j < i))) ? [] : [i],
        )
        const ls = keep.map((i) => all[i])
        // read の図(ER図・状態遷移図・クラス図)は、読める大きさに入る候補のうち線をいちばん追いやすい(cost の小さい)ものを選ぶ(縦か横かは問わない)
        const cost = opts.read && opts.cost ? keep.map((i) => price[i]) : undefined
        const l = ls[overlay === null ? (cost ? landscapeRead(ls, cost) : landscape(ls)) : chooseFit(ls, w, { pad: PAD, overlay, cost }).index]
        base.current = l
        // 縮図の線の交わり(選んだ配置と、ふつうの並びだけから大きさで選んだときの配置)。並びの候補を足して線で選ぶと交わりが減る(増えない)かを smoke が見る
        const cross: [number, number] | undefined = overlay === null && opts.crossings && plain.length ? [opts.crossings(l), opts.crossings(plain[landscape(plain)])] : undefined
        const result = { l, alts: ls.flatMap((x, i) => (x === l ? [] : [{ width: x.width, height: x.height, cost: cost?.[i] }])), cost: cost?.[ls.indexOf(l)], cross }
        if (cache) {
          cache.set(key, result)
          if (cache.size > 12) cache.delete(cache.keys().next().value!)
        }
        setState(result)
      })
      .catch((error) => {
        if (!task.signal.aborted || error !== task.signal.reason) throw error
      })
    return () => task.abort()
    // make は描くたびに作り直されるので、図の中身(key)と枠で決める
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, w, overlay, wide, down, cache, cached])
  // frame: 枠の幅(w)と高さ(h)
  const onSettle = async (v: View, frame: { w: number; h: number }, center: { x: number; y: number }) => {
    const b = base.current
    const now = cur.current
    const { w: frameW, h: frameH } = frame
    if (!b || !now || orient !== "auto") return
    const W = frameW / v.s
    const H = frameH / v.s
    const cost = opts.cost ?? (() => 0)
    // 横に流す候補が何通りかあれば、線のいちばんたどりやすいもの
    const across = (await makeAll([{ dir: "RIGHT", aspect: W / H, width: Math.round(W) }])).reduce((b, l) => (cost(l) < cost(b) ? l : b))
    // 図は周りの余白を含んで測ってあるので、枠の余白(PAD)は足さずに見る
    const fits = (l: L) => l.width * v.s <= frameW + 1 && l.height * v.s <= frameH + 1
    const next = fits(b) && fits(across) ? (cost(across) <= cost(b) * 1.1 ? across : b) : fits(across) ? across : fits(b) ? b : undefined
    if (!next || next === now || (next.width === now.width && next.height === now.height) || cur.current !== now) return
    // 見えていた所の真ん中にいちばん近い要素を、組み替えた後も同じ所に置く。全体が枠に入る配置なので、はみ出さないよう枠の中へ寄せる
    const at = { x: (center.x - v.x) / v.s, y: (center.y - v.y) / v.s }
    const p0 = opts.points?.(now) ?? new Map()
    const p1 = opts.points?.(next) ?? new Map()
    let id: string | undefined
    let best = Infinity
    for (const [k, p] of p0) {
      const d = Math.hypot(p.x - at.x, p.y - at.y)
      if (d < best && p1.has(k)) [best, id] = [d, k]
    }
    const x = id ? v.x + (p0.get(id)!.x - p1.get(id)!.x) * v.s : 0
    const y = id ? v.y + (p0.get(id)!.y - p1.get(id)!.y) * v.s : 0
    setState({ l: next, hold: { s: v.s, x: placeAxis(x, 0, next.width, v.s, frameW, center.x), y: placeAxis(y, 0, next.height, v.s, frameH, center.y) } })
  }
  return { ref, laid: state?.l ?? null, hold: state?.hold, alts: state?.alts, cost: state?.cost, cross: state?.cross, wide, onSettle, onMove: () => (pinned.current = true) }
}

type View = { s: number; x: number; y: number }
/** 拡大縮小で組み替えたときの見え方(倍率・位置) */
type Hold = View
/** 拡大縮小が止まってから配置を選び直すまでの待ち(操作の途中で何度も組み替えないように) */
const SETTLE_MS = 200

type PaneProps = {
  width: number
  height: number
  label: string
  wide?: boolean
  hold?: Hold
  onMove?: () => void
  onSettle?: (v: View, frame: { w: number; h: number }, center: { x: number; y: number }) => void
  /** 枠の左上に、図と一緒に動かさずに置くもの(列に結んだ状態遷移図の列のチップ)。図の側で、その高さの分を上に空けておく */
  corner?: ReactNode
  /** 枠の内側の一番上の行(図を動かす所の上)に置く見出し(クラス図の種類のアイコン・ID・題)。同じ行の右端に、文書では図の操作のボタン(FigureBar)、大きく見る画面では拡大縮小のボタン(ZoomBand)が入る */
  head?: ReactNode
  /** 選ばなかった配置の大きさ(縮図の data-thumb-alts) */
  alts?: Alt[]
  /** 選んだ配置の線のたどりやすさ(縮図の data-thumb-cost) */
  cost?: number
  /** 選んだ配置と、ふつうの並びだけから選んだときの配置の、線の交わりの数(縮図の data-thumb-cross) */
  cross?: [number, number]
  /**
   * 大きく見る画面を開いたとき、全体を枠に入れる(画像)。等倍より大きくはしない(画像を引き伸ばすとぼやけ、実物の見え方と違う)。
   * 図は小さな文字を読ませるので読める大きさより縮めないが、画像は全体の形を先に見せ、細部は拡大して見る
   */
  whole?: boolean
  children: ReactNode
}

/**
 * 大きさの決まった図(ER図・状態遷移図・クラス図)の枠。本文では縮図(Thumb)にし、大きく見る画面では構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 画像に写すときは、この範囲(data-capture-box)を等倍で全部入れる(lib/capture)
 */
export function ZoomPane(props: PaneProps) {
  const overlay = useZoomFrameHeight()
  if (overlay !== null) return <OverlayPane {...props} overlay={overlay} />
  const { width, height, label, corner, head, alts, cost, cross, children } = props
  return (
    <Thumb width={width} height={height} pad={PAD} label={label} corner={corner} head={head} alts={alts} cost={cost} cross={cross}>
      <div data-capture-box={`0 0 ${width} ${height}`} className="relative" style={{ width, height }}>
        <div data-capture-view className="absolute top-0 left-0" style={{ width, height }}>
          {children}
        </div>
      </div>
    </Thumb>
  )
}

/** 大きく見る画面の枠の一番上の行の高さ。行のない図は 0 */
function useBarHeight() {
  const ref = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setH(el.offsetHeight)
    const ro = new ResizeObserver(() => setH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, h }
}

/**
 * 大きく見る画面の枠。最初の倍率は chooseFit で決める(読める大きさで全体が入るなら全体を、入らなければ読める大きさの下限で中を動かして見る)。
 * 「全体を表示」で枠に全体を入れる。Ctrl/⌘ + ホイールかピンチで拡大縮小。ホイールだけではダイアログのスクロールに使い、図に奪わせない。
 * wide(横を選んだ図)や枠の幅に入らない図: 左端(入口の側)から見せ、横のホイール(Shift + ホイール)で横に、横を選んだ図は枠の高さに入らなければ縦のホイールで縦に送る。
 * 枠からはみ出している向きの端はぼかさない(グラデーションで端の箱を隠さない)。続きは枠の縁で切れた箱で分かり、ホイールとドラッグで送る
 */
function OverlayPane({ width, height, label, wide = false, hold, onMove, onSettle, corner, head, whole, overlay, children }: PaneProps & { overlay: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  const barH = useBarHeight()
  // 枠の一番上の行(見出しと拡大縮小のボタン)は図を動かす所の外。使える高さ(overlay)はその行の分(ZOOM_BAND)をもう引いてあるので、
  // 長い見出しが折り返して行が高くなった分だけを引く(引かないと図の枠の下の縁が画面の下で切れる)
  const frameH = overlay - Math.max(0, barH.h - ZOOM_BAND)
  const first = whole ? { scale: wholeScale(width, height, frameW || 800, frameH), whole: true } : chooseFit([{ width, height }], frameW || 800, { pad: PAD, overlay: frameH })
  // 動かした後の見え方。図の大きさが変わったら(key が変わったら)、最初の見え方に戻す。
  // 枠の幅が変わっても倍率は保ち、見ていた所が同じ位置に来るよう横にずらすだけにする
  // 横に送って見る図: 横を選んだ図と、読める大きさで枠の幅に入らない図
  const across = wide || (frameW > 0 && width * first.scale > frameW + 1)
  const key = `${width}:${height}:${across}`
  const [moved, setMoved] = useState<{ key: string; s: number; x: number; y: number } | null>(null)
  const lastW = useRef(0)
  // 枠の幅が変わったとき(ResizeObserver の中)に読む、動かしたか・選び直しの呼び出し
  const movedRef = useRef(false)
  const kickRef = useRef<() => void>(() => {})
  // 入りきる向きは中央に、入りきらない向きは左上(図の始まり)から見せる
  const natural = () => {
    if (hold) return { s: hold.s, x: hold.x, y: hold.y }
    const s = first.scale
    // 全体が入るなら、枠の真ん中に置いて上下左右の余白を揃える。入らないなら、横は中央のまま、図の上端から見せる
    // (縦も中央に合わせると、図の途中を切り取った所から始まり、どこを見ているのか分からない)
    return {
      s,
      x: across && width * s > frameW - 2 * PAD ? PAD : (frameW - width * s) / 2,
      y: first.whole ? Math.max(0, (frameH - height * s) / 2) : Math.max(PAD, (frameH - height * s) / 2),
    }
  }
  const view = moved?.key === key ? moved : natural()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : natural()) }))
  /** 全体を枠に入れる。等倍より大きくはしない */
  const fit = () => {
    const s = wholeScale(width, height, frameW, frameH)
    setMoved({ key, s, x: (frameW - width * s) / 2, y: (frameH - height * s) / 2 })
    kick()
  }
  // 拡大縮小が止まったら、今の倍率で見える範囲に入る配置を選び直す。待ちの中では最新の見え方を読む
  const latest = useRef({ view, frameW, frameH })
  useEffect(() => {
    latest.current = { view, frameW, frameH }
  })
  const settle = useRef(0)
  useEffect(() => () => clearTimeout(settle.current), [])
  const kick = () => {
    if (!onSettle) return
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const el = box.current
      if (!el) return
      const { view: v, frameW: fw, frameH: fh } = latest.current
      onSettle(v, { w: fw, h: fh }, seenMid(el, fh))
    }, SETTLE_MS)
  }
  useEffect(() => {
    movedRef.current = moved !== null
    kickRef.current = kick
  })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width)
      const d = lastW.current ? w - lastW.current : 0
      lastW.current = w
      if (d) setMoved((m) => m && { ...m, x: m.x + d / 2 })
      setFrameW(w)
      if (d && movedRef.current) kickRef.current()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // 指の所(cx, cy)を中心に拡大縮小し、図が枠に入る向きは枠の真ん中に置く(placeAxis)。ホイールの登録は図ごとに1度なので、枠の大きさは最新の値を読む
  const zoomAt = (k: number, cx: number, cy: number) => (
    onMove?.(),
    kick(),
    setView((v) => {
      const s = Math.max(MIN, Math.min(MAX, v.s * k))
      const { frameW: fw, frameH: fh } = latest.current
      const mid = box.current ? seenMid(box.current, fh) : { x: fw / 2, y: fh / 2 }
      return { s, x: placeAxis(cx - ((cx - v.x) * s) / v.s, 0, width, s, fw, mid.x), y: placeAxis(cy - ((cy - v.y) * s) / v.s, 0, height, s, fh, mid.y) }
    })
  )
  // Ctrl/⌘ + ホイール(トラックパッドのピンチも Ctrl 付きのホイールで届く)だけを拡大縮小にする。止めるには passive でない登録が要る。
  // 登録は図ごとに1度で、受けたときは最新の zoomAt(今の図の大きさ・onMove)を使う(登録したときの zoomAt を握ったままにしない)
  const onZoomWheel = useEffectEvent((e: WheelEvent, el: HTMLElement) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const on = (e: WheelEvent) => onZoomWheel(e, el)
    el.addEventListener("wheel", on, { passive: false })
    return () => el.removeEventListener("wheel", on)
  }, [key])
  // 横に流す図をホイールで送る。端まで送ったら外へ渡す(ダイアログを縦に送れるように)。今の見え方で決めるので、見え方が変わるたびに付け直す
  useEffect(() => {
    const el = box.current
    if (!el || !across) return
    const on = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      const k = e.deltaMode === 1 ? 16 : 1
      const [dx, dy0] = e.shiftKey && !e.deltaX ? [e.deltaY * k, 0] : [e.deltaX * k, e.deltaY * k]
      // 横を選んでいない図では、縦のホイールはダイアログのスクロールに使う
      const dy = wide ? dy0 : 0
      const clamp = (p: number, d: number, size: number, frame: number) => (size * view.s + 2 * PAD <= frame ? p : Math.max(frame - size * view.s - PAD, Math.min(PAD, p - d)))
      const x = clamp(view.x, dx, width, frameW)
      const y = clamp(view.y, dy, height, frameH)
      if (Math.abs(x - view.x) < 0.5 && Math.abs(y - view.y) < 0.5) return
      e.preventDefault()
      onMove?.()
      setMoved({ key, s: view.s, x, y })
    }
    el.addEventListener("wheel", on, { passive: false })
    return () => el.removeEventListener("wheel", on)
  })
  const drag = useRef<{ x: number; y: number } | null>(null)
  useFocusFollow(box, true, (dx, dy) => (onMove?.(), setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))))
  return (
    <>
      {/* 枠。一番上の行(見出しと拡大縮小のボタン)は図を動かす所の外に置き、図の箱や線に重ねない */}
      <div className={cn(panelClass, "overflow-hidden")}>
        <div ref={barH.ref}>
          <ZoomBand left={head}>
            <ZoomButtons onOut={() => zoomAt(1 / STEP, frameW / 2, frameH / 2)} onIn={() => zoomAt(STEP, frameW / 2, frameH / 2)} onFit={() => fit()} />
          </ZoomBand>
        </div>
        <div
          ref={box}
          role="group"
          aria-label={label}
          // 画像に写すときは、この範囲を等倍で全部入れる(lib/capture)
          data-capture-box={`0 0 ${width} ${height}`}
          className="relative cursor-grab touch-none overflow-hidden bg-panel select-none active:cursor-grabbing"
          style={{ height: frameH }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return
            drag.current = { x: e.clientX, y: e.clientY }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            drag.current = { x: e.clientX, y: e.clientY }
            onMove?.()
            setView((v) => ({ ...v, x: v.x + e.clientX - d.x, y: v.y + e.clientY - d.y }))
          }}
          onPointerUp={() => (drag.current = null)}
        >
          <div className="absolute inset-0">
            {/* 拡大縮小で組み替えた図は、跳んで見えないよう浮かび上がらせる(動きを減らす設定ではすぐ出す) */}
            <div
              key={hold ? `${width}x${height}` : undefined}
              data-zoom-view
              data-capture-view
              className={cn("absolute top-0 left-0 origin-top-left", hold && "animate-page-in motion-reduce:animate-none")}
              style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
            >
              {children}
            </div>
          </div>
          {corner && (
            <div data-zoom-corner className="absolute top-3 left-3">
              {corner}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
