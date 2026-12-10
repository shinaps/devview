import { Maximize, Minus, Plus } from "lucide-react"
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { chooseFit, landscape, wideEnough, placeAxis, seenMid, thumbScale, wideAim, type Aim } from "@/lib/fit"
import { cn } from "@/lib/utils"
import { FigureBar } from "@/components/PartTools"
import { ExpandCtx, useOrient, useZoomFrameHeight } from "@/lib/overlay"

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
          <TooltipTrigger render={<Button variant="outline" size="icon-sm" className="bg-raised shadow-none" aria-label={it.label} onClick={it.run} />}>
            <it.icon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">{it.label}</TooltipContent>
        </Tooltip>
      ))}
    </ButtonGroup>
  )
}

/** 大きく見る画面で、拡大縮小のボタンを置く枠の下の帯(高さは ZOOM_BAND。上の余白 12px とボタン 28px)。図に重ならないよう、枠の外に置く */
export function ZoomBand({ children }: { children: ReactNode }) {
  return (
    <div data-zoom-band className="flex justify-end pt-3">
      {children}
    </div>
  )
}

/**
 * 大きく見る画面で、図が枠からはみ出している向きの端のぼかし。等倍に近い読める大きさで開いた図は、全体が入らないことがあり、
 * 枠の縁でちょうど部品が切れると、続きがあることに気づけない(図の切れ目と枠の縁が重なって、そこで図が終わっているように見える)。
 * はみ出していない向きには出さない。画像には写さない(data-capture-hide)
 */
export function EdgeFades({ more }: { more: { left: boolean; right: boolean; top: boolean; bottom: boolean } }) {
  const base = "pointer-events-none absolute z-[3] from-panel to-transparent"
  const sides = [
    ["left", "inset-y-0 left-0 w-12 bg-linear-to-r"],
    ["right", "inset-y-0 right-0 w-12 bg-linear-to-l"],
    ["top", "inset-x-0 top-0 h-12 bg-linear-to-b"],
    ["bottom", "inset-x-0 bottom-0 h-12 bg-linear-to-t"],
  ] as const
  return (
    <>
      {sides.map(([k, c]) => more[k] && <div key={k} aria-hidden="true" data-capture-hide data-edge-more={k} className={cn(base, c)} />)}
    </>
  )
}

/** 図の範囲(倍率を掛けた後、枠の左上から)が、枠の大きさ(w・h)からどの向きにはみ出しているか。1px までは入っているとみなす */
export const overflowOf = (x0: number, y0: number, x1: number, y1: number, w: number, h: number) => ({ left: x0 < -1, right: x1 > w + 1, top: y0 < -1, bottom: y1 > h + 1 })

/**
 * 大きく見る画面で、キーボードで選んだ要素(部品の名前など)が枠の外にあれば、枠の中へ送る(フォーカスが見えない所へ移っても、表示が追わなかった)。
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
 * 部品にマウスを載せたときの強調や、チップから部品へ移って光らせる動きは、縮図の中でもそのまま動く(どこにあるかが分かるように)。
 * width・height は図の大きさ、pad は図の周りの余白(図の座標の px)。corner は枠の左上に、縮めずに置くもの(状態遷移図の列のチップ)。
 * alts は選ばなかった配置の大きさ(横長の枠に入る大きさで選んだことを smoke が確かめる)。
 * 枠の内側の一番上の行(FigureBar)に、見出し(head)と図の操作のボタン(画像・大きく見る)を置く。縮める層の外なので、ボタンは縮まず図にも重ならない。
 * 行のボタンを押しても縮図は開かない(押した所が button なら、それぞれの動きにする)。
 * 画像に写すときは、縮める層(data-thumb-scale)を等倍に戻し、縮図の枠(data-thumb-box)を中身の高さにして写す(lib/capture)
 */
export function Thumb({ width, height, pad = 0, label, corner, head, alts = [], children }: { width: number; height: number; pad?: number; label: string; corner?: ReactNode; head?: ReactNode; alts?: { width: number; height: number }[]; children: ReactNode }) {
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
    return () => (ro.disconnect(), removeEventListener("resize", resize))
  }, [])
  const s = colW ? thumbScale(width + 2 * pad, height + 2 * pad, colW) : 1
  const go = () => open?.()
  return (
    <div
      data-thumb
      data-thumb-alts={alts.map((a) => `${Math.round(a.width)} ${Math.round(a.height)}`).join(";") || undefined}
      role={open ? "button" : "group"}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? `${label}を大きく見る` : label}
      title={open ? "大きく見る" : undefined}
      className={cn("overflow-hidden rounded-xl border border-line bg-panel select-none", open && "cursor-zoom-in transition-colors hover:border-line-2 focus-visible:border-primary focus-visible:outline-none")}
      onClick={(e) => {
        // 図の中のボタン・リンク(添付の図の印・置き換え先の札など)と影響の札(押すと影響のカードへ移る。札の文字ごとに押し分けるので span で作ってある)は、それぞれの動きにする
        if (!(e.target as Element).closest("a, button, [data-impacts]")) go()
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.target !== e.currentTarget) return
        e.preventDefault()
        go()
      }}
    >
      <FigureBar className="px-3 pt-2.5">{head}</FigureBar>
      <div
        ref={box}
        data-thumb-box
        className="relative overflow-hidden"
        style={{ height: colW ? Math.ceil((height + 2 * pad) * s) : 160 }}
      >
      <div className="absolute inset-0" style={{ backgroundImage: "radial-gradient(var(--color-grid) 1px, transparent 1px)", backgroundSize: "18px 18px" }} />
      <div data-thumb-scale className={cn("absolute top-0 left-0 origin-top-left", !colW && "invisible")} style={{ width, height, transform: `translate(${(colW - width * s) / 2}px, ${pad * s}px) scale(${s})` }}>
        {children}
      </div>
      {corner && <div data-zoom-corner className="absolute top-3 left-3">{corner}</div>}
      </div>
    </div>
  )
}

const PAD = 24
const MIN = 0.2
const MAX = 2.4
const STEP = 1.2
/** 配置の候補。ふつうの向き(左から右)と上から下。枠の縦横に合うほうを選ぶ */
const AIMS: Aim["dir"][] = ["RIGHT", "DOWN"]
/** 本文の縮図の配置を求める枠の幅の倍率(WIDE の幅に掛ける) */
const WIDE_STEPS = [1, 1.25, 1.5, 1.75, 2, 3]

/**
 * 図の配置を求め直す。本文(縮図)では、横に流す配置と上から下の配置を横長の枠(WIDE)の大きさで求め、その枠にいちばん大きく入るほうを選ぶ
 * (landscape。画像の書き出しと同じ配置)。
 * 大きく見る画面では、枠の幅と高さに合わせて配置し直し、候補からいちばん大きく入る配置を選ぶ(chooseFit)。幅の変化は少し待ってからまとめて配置し直す。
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
  make: (aim: Aim) => Promise<L>,
  opts: { cost?: (l: L) => number; points?: (l: L) => Map<string, { x: number; y: number }> } = {},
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
  const [state, setState] = useState<{ l: L; hold?: Hold; alts?: L[] } | null>(null)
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
    let live = true
    const aims: Aim[] =
      overlay === null
        ? AIMS.map(wideAim)
        : // 横に流すときは、離れた塊も横に並べる(縦横の比を上限まで横長にする)
          AIMS.filter((d) => (wide ? d === "RIGHT" : down ? d === "DOWN" : true)).map((dir) => ({ dir, aspect: wide ? 4 : w / overlay, width: w }))
    // 本文の縮図: 横長の枠(WIDE)の幅で組んだ配置にはっきり縦長でない(LANDSCAPE_RATIO 以上の)ものがなければ、その幅を広げた枠でも組む(縦横の比は同じ)。幅を詰めて並べる図
    // (ER 図・縦に流す配置)は、枠の幅に入るだけ並べても縦に長いことがあり、広い枠で組むと列が増えて縦長でなくなる。
    // 縦長でないものがあれば広げない(配置を求める手間を増やさない)。選ぶのは landscape(縦長でなく、横長の枠にいちばん大きく入るもの)
    const wider = (ls: L[]) =>
      overlay !== null || ls.some(wideEnough) ? ls : Promise.all(WIDE_STEPS.slice(1).flatMap((k) => AIMS.map((d) => make({ ...wideAim(d), width: wideAim(d).width * k })))).then((more) => [...ls, ...more])
    void Promise.all(aims.map(make)).then(wider).then((all) => {
      if (!live) return
      // 同じ配置(広げても変わらない図)は1つにする
      const ls = all.filter((l, i) => all.findIndex((x) => x === l || (x.width === l.width && x.height === l.height)) === i)
      const l = ls[overlay === null ? landscape(ls) : chooseFit(ls, w, { pad: PAD, overlay }).index]
      base.current = l
      setState({ l, alts: ls.filter((x) => x !== l) })
    })
    return () => {
      live = false
    }
    // make は描くたびに作り直されるので、図の中身(key)と枠で決める
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, w, overlay, wide, down])
  // frame: 枠の幅(w)と高さ(h)
  const onSettle = async (v: View, frame: { w: number; h: number }, center: { x: number; y: number }) => {
    const b = base.current
    const now = cur.current
    const { w: frameW, h: frameH } = frame
    if (!b || !now || orient !== "auto") return
    const W = frameW / v.s
    const H = frameH / v.s
    const across = await make({ dir: "RIGHT", aspect: W / H, width: Math.round(W) })
    // 図は周りの余白を含んで測ってあるので、枠の余白(PAD)は足さずに見る
    const fits = (l: L) => l.width * v.s <= frameW + 1 && l.height * v.s <= frameH + 1
    const cost = opts.cost ?? (() => 0)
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
  return { ref, laid: state?.l ?? null, hold: state?.hold, alts: state?.alts, wide, onSettle, onMove: () => (pinned.current = true) }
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
  /** 枠の内側の一番上の行(図を動かす所の上)に置く見出し(クラス図の種類のアイコン・ID・題)。同じ行の右端に図の操作のボタンが入る(FigureBar) */
  head?: ReactNode
  /** 選ばなかった配置の大きさ(縮図の data-thumb-alts) */
  alts?: { width: number; height: number }[]
  children: ReactNode
}

/**
 * 大きさの決まった図(ER図・状態遷移図・クラス図)の枠。本文では縮図(Thumb)にし、大きく見る画面では構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 画像に写すときは、この範囲(data-capture-box)を等倍で全部入れる(lib/capture)
 */
export function ZoomPane(props: PaneProps) {
  const overlay = useZoomFrameHeight()
  if (overlay !== null) return <OverlayPane {...props} overlay={overlay} />
  const { width, height, label, corner, head, alts, children } = props
  return (
    <Thumb width={width} height={height} pad={PAD} label={label} corner={corner} head={head} alts={alts}>
      <div data-capture-box={`0 0 ${width} ${height}`} className="relative" style={{ width, height }}>
        <div data-capture-view className="absolute top-0 left-0" style={{ width, height }}>
          {children}
        </div>
      </div>
    </Thumb>
  )
}

/**
 * 大きく見る画面の枠。最初の倍率は chooseFit で決める(読める大きさで全体が入るなら全体を、入らなければ読める大きさの下限で中を動かして見る)。
 * 「全体を表示」で枠に全体を入れる。Ctrl/⌘ + ホイールかピンチで拡大縮小。ホイールだけではダイアログのスクロールに使い、図に奪わせない。
 * wide(横を選んだ図)や枠の幅に入らない図: 左端(入口の側)から見せ、横のホイール(Shift + ホイール)で横に、横を選んだ図は枠の高さに入らなければ縦のホイールで縦に送る。
 * 枠からはみ出している向きには、端をぼかして続きがあることを示す(EdgeFades)
 */
function OverlayPane({ width, height, label, wide = false, hold, onMove, onSettle, corner, head, overlay, children }: PaneProps & { overlay: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  const first = chooseFit([{ width, height }], frameW || 800, { pad: PAD, overlay })
  const frameH = overlay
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
    return { s, x: across && width * s > frameW - 2 * PAD ? PAD : (frameW - width * s) / 2, y: first.whole ? Math.max(0, (frameH - height * s) / 2) : Math.max(PAD, (frameH - height * s) / 2) }
  }
  const view = moved?.key === key ? moved : natural()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : natural()) }))
  /** 全体を枠に入れる。等倍より大きくはしない */
  const fit = () => {
    const s = Math.max(MIN, Math.min(1, (frameW - 2 * PAD) / width, (frameH - 2 * PAD) / height))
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
  // Ctrl/⌘ + ホイール(トラックパッドのピンチも Ctrl 付きのホイールで届く)だけを拡大縮小にする。止めるには passive でない登録が要る
  useEffect(() => {
    const el = box.current
    if (!el) return
    const on = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener("wheel", on, { passive: false })
    return () => el.removeEventListener("wheel", on)
    // zoomAt は描くたびに作り直されるが、最新の見え方は setMoved の中で読むので登録し直さなくてよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      {/* 枠。一番上の行(見出し)は図を動かす所の外に置き、図の箱や線に重ねない。行がなければ枠は図を動かす所だけ */}
      <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <FigureBar className="px-3 pt-2.5">{head}</FigureBar>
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
        <div className="absolute inset-0" style={{ backgroundImage: "radial-gradient(var(--color-grid) 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
          {/* 拡大縮小で組み替えた図は、跳んで見えないよう浮かび上がらせる(動きを減らす設定ではすぐ出す) */}
          <div key={hold ? `${width}x${height}` : undefined} data-zoom-view data-capture-view className={cn("absolute top-0 left-0 origin-top-left", hold && "animate-page-in motion-reduce:animate-none")} style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
            {children}
          </div>
        </div>
        {corner && <div data-zoom-corner className="absolute top-3 left-3">{corner}</div>}
        {frameW > 0 && <EdgeFades more={overflowOf(view.x, view.y, view.x + width * view.s, view.y + height * view.s, frameW, frameH)} />}
      </div>
      </div>
      <ZoomBand>
        <ZoomButtons onOut={() => zoomAt(1 / STEP, frameW / 2, frameH / 2)} onIn={() => zoomAt(STEP, frameW / 2, frameH / 2)} onFit={() => fit()} />
      </ZoomBand>
    </>
  )
}
