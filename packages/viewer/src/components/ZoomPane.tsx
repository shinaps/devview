import { Maximize, Minus, Plus } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { chooseFit, screenFrame, type Aim } from "@/lib/fit"
import { cn } from "@/lib/utils"
import { useOrient, useOverlayHeight } from "@/lib/overlay"

/** 図の拡大縮小のボタン(縮小・拡大・全体を表示)。構成図・手順図と、そのほかの図で同じ見た目と並びにする */
export function ZoomButtons({ onOut, onIn, onFit }: { onOut: () => void; onIn: () => void; onFit: () => void }) {
  const items = [
    { label: "縮小", icon: Minus, run: onOut },
    { label: "拡大", icon: Plus, run: onIn },
    { label: "全体を表示", icon: Maximize, run: onFit },
  ]
  return (
    // 画像に写すときは操作のボタンを入れない(lib/capture)
    <ButtonGroup data-capture-hide className="rounded-lg bg-raised shadow-xs" aria-label="キャンバス操作">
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

const PAD = 24
const MIN = 0.2
const MAX = 2.4
const STEP = 1.2
/** 右下の拡大縮小のボタンの置き場所(ボタンの高さ 28px と下の余白 12px)。図の箱がボタンの下に重ならないよう、その分を図の下に空ける */
const BAR = 40
/** 配置の候補。ふつうの向き(左から右)と上から下。枠の縦横に合うほうを選ぶ */
const AIMS: Omit<Aim, "aspect" | "width">[] = [{ dir: "RIGHT" }, { dir: "DOWN" }]

/**
 * 枠(本文の列やオーバーレイ)の幅と高さに合わせて図を配置し直し、候補からいちばん大きく入る配置を選ぶ(狭い列では縦寄り、広い所では横寄りになる)。
 * 幅の変化は少し待ってからまとめて配置し直す(列の境目をドラッグしている間に何度も計算しない)。
 * 読み手が図を拡大・移動したら、その後は幅が変わっても配置し直さない(見ていた所を見失わないため。onMove を ZoomPane に渡す)。
 * orient: 大きく見る画面で縦・横を切り替えられる図(流す向きのある図)。横を選んだら横に流す配置だけを作る(wide を ZoomPane に渡す)。
 *
 * 拡大縮小のあと(と、動かしたあとに枠の幅が変わったとき)は、今の倍率で枠に見える範囲(枠の幅・高さ ÷ 倍率)に合わせて配置を選び直す(onSettle を ZoomPane に渡す)。
 * 候補は最初に選んだ配置と、見える範囲の幅で横に流した配置(ER 図は見える範囲の幅に詰めた配置)。片方だけ入ればそれに、両方入れば線を短く・曲がり少なくたどれるほう
 * (cost。横が1割増しまでなら横)に、どちらも入らなければ今のまま。大きく見る画面で縦・横を手で選んでいれば選び直さない。
 * 組み替えたら倍率と枠の高さを保ち(hold)、見えていた所の真ん中にあった要素(points)が同じ所に来るよう置く
 */
export function useFitLayout<L extends { width: number; height: number }>(
  key: string,
  make: (aim: Aim) => Promise<L>,
  opts: { orient?: boolean; cost?: (l: L) => number; points?: (l: L) => Map<string, { x: number; y: number }> } = {},
) {
  const ref = useRef<HTMLDivElement>(null)
  const overlay = useOverlayHeight()
  const { orient, register } = useOrient()
  const wide = !!opts.orient && overlay !== null && orient === "right"
  useEffect(() => {
    if (opts.orient && overlay !== null) register()
  }, [opts.orient, overlay, register])
  const [w, setW] = useState(0)
  const [state, setState] = useState<{ l: L; hold?: Hold } | null>(null)
  const pinned = useRef(false)
  // 最初に選んだ配置(拡大縮小で選び直すときの縦の候補)と、いま描いている配置
  const base = useRef<L | null>(null)
  const cur = useRef<L | null>(null)
  useEffect(() => {
    cur.current = state?.l ?? null
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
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
  }, [])
  useEffect(() => {
    if (!w) return
    let live = true
    // 横に流すときは、離れた塊も横に並べる(縦横の比を上限まで横長にする)
    const aspect = wide ? 4 : w / (overlay ?? screenFrame())
    const aims = wide ? AIMS.filter((a) => a.dir === "RIGHT") : AIMS
    void Promise.all(aims.map((a) => make({ ...a, aspect, width: w }))).then((ls) => {
      if (!live) return
      const l = ls[chooseFit(ls, w, { pad: PAD, overlay }).index]
      base.current = l
      setState({ l })
    })
    return () => {
      live = false
    }
    // make は描くたびに作り直されるので、図の中身(key)と枠で決める
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, w, overlay, wide])
  const onSettle = async (v: View, frameW: number, frameH: number, center: { x: number; y: number }) => {
    const b = base.current
    const now = cur.current
    if (!b || !now || wide || (opts.orient && overlay !== null && orient !== "auto")) return
    const W = frameW / v.s
    const H = frameH / v.s
    const across = await make({ dir: "RIGHT", aspect: W / H, width: Math.round(W) })
    // 図は周りの余白を含んで測ってあるので、枠の余白(PAD)は足さずに見る(足すと、列の幅ちょうどに詰めた最初の配置も入らないことになる)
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
    const into = (p: number, size: number, frame: number) => Math.min(Math.max(0, frame - size * v.s), Math.max(0, p))
    const x = id ? v.x + (p0.get(id)!.x - p1.get(id)!.x) * v.s : (frameW - next.width * v.s) / 2
    const y = id ? v.y + (p0.get(id)!.y - p1.get(id)!.y) * v.s : (frameH - next.height * v.s) / 2
    setState({ l: next, hold: { s: v.s, x: into(x, next.width, frameW), y: into(y, next.height, frameH), frameH } })
  }
  return { ref, laid: state?.l ?? null, hold: state?.hold, wide, onSettle, onMove: () => (pinned.current = true) }
}

type View = { s: number; x: number; y: number }
/** 拡大縮小で組み替えたときの見え方(倍率・位置)と、保つ枠の高さ(枠が縮むと本文が跳び、等倍に戻したとき縦の配置が入らなくなる) */
type Hold = View & { frameH: number }
/** 拡大縮小が止まってから配置を選び直すまでの待ち(操作の途中で何度も組み替えないように) */
const SETTLE_MS = 200

/**
 * 大きさの決まった図(ER図・状態遷移図など)を、構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 最初の倍率と枠の高さは chooseFit で決める(全体が1画面に読める大きさで入るなら全体を、入らなければ等倍で中を動かして見る)。
 * 「全体を表示」で枠に全体を入れる。Ctrl/⌘ + ホイールかピンチで拡大縮小。
 * ホイールだけではページのスクロールに使い、図に奪わせない。
 * wide(大きく見る画面で横を選んだ図): 幅が枠に入らなければ左端(入口の側)から見せ、横のホイール(Shift + ホイール)で横に、枠の高さに入らなければ縦のホイールで縦に送る
 */
export function ZoomPane({
  width,
  height,
  label,
  wide = false,
  hold,
  onMove,
  onSettle,
  children,
}: {
  width: number
  height: number
  label: string
  wide?: boolean
  hold?: Hold
  onMove?: () => void
  onSettle?: (v: View, frameW: number, frameH: number, center: { x: number; y: number }) => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  // オーバーレイの中なら、枠を画面いっぱいにする
  const overlay = useOverlayHeight()
  const first = chooseFit([{ width, height }], frameW || 800, { pad: PAD, overlay })
  // 文書の中では、ボタンの置き場所の分だけ枠を高くする。オーバーレイでは枠は画面いっぱいのまま、図をその分だけ上に置く。
  // 組み替えの間(hold)は、組み替える前の枠の高さ(ボタンの分を含む)のまま
  const frameH = hold?.frameH ?? (overlay ? first.frameH : first.frameH + BAR)
  const areaH = frameH - BAR
  // 動かした後の見え方。図の大きさが変わったら(key が変わったら)、最初の見え方に戻す。
  // 枠の幅が変わっても(列の幅を変えたとき)倍率は保ち、見ていた所が同じ位置に来るよう横にずらすだけにする
  const key = `${width}:${height}:${wide}`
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
    return { s, x: wide && width * s > frameW - 2 * PAD ? PAD : (frameW - width * s) / 2, y: first.whole ? Math.max(0, (areaH - height * s) / 2) : Math.max(PAD, (areaH - height * s) / 2) }
  }
  const view = moved?.key === key ? moved : natural()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : natural()) }))
  /** 全体を枠に入れる。等倍より大きくはしない */
  const fit = () => {
    const s = Math.max(MIN, Math.min(1, (frameW - 2 * PAD) / width, (areaH - 2 * PAD) / height))
    setMoved({ key, s, x: (frameW - width * s) / 2, y: (areaH - height * s) / 2 })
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
      // 見えている所(枠と画面の重なり)の真ん中。文書の中の枠は画面より高いことがあるので、枠の真ん中では見ていた所とずれる
      const r = el.getBoundingClientRect()
      onSettle(v, fw, fh, { x: (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2 - r.left, y: (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2 - r.top })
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
  const zoomAt = (k: number, cx: number, cy: number) => (
    onMove?.(),
    kick(),
    setView((v) => {
      const s = Math.max(MIN, Math.min(MAX, v.s * k))
      return { s, x: cx - ((cx - v.x) * s) / v.s, y: cy - ((cy - v.y) * s) / v.s }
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
    if (!el || !wide) return
    const on = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      const k = e.deltaMode === 1 ? 16 : 1
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY * k, 0] : [e.deltaX * k, e.deltaY * k]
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
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      // 画像に写すときは、この範囲を等倍で全部入れる(lib/capture)
      data-capture-box={`0 0 ${width} ${height}`}
      className="relative cursor-grab touch-none overflow-hidden rounded-xl border border-line bg-panel select-none active:cursor-grabbing"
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
      <div className="absolute right-3 bottom-3">
        <ZoomButtons onOut={() => zoomAt(1 / STEP, frameW / 2, frameH / 2)} onIn={() => zoomAt(STEP, frameW / 2, frameH / 2)} onFit={() => fit()} />
      </div>
    </div>
  )
}
