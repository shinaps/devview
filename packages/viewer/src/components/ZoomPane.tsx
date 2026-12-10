import { Maximize, Minus, Plus } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { chooseFit, screenFrame, type Aim } from "@/lib/fit"
import { useOverlayHeight } from "@/lib/overlay"

/** 図の拡大縮小のボタン(縮小・拡大・全体を表示)。構成図・手順図と、そのほかの図で同じ見た目と並びにする */
export function ZoomButtons({ onOut, onIn, onFit }: { onOut: () => void; onIn: () => void; onFit: () => void }) {
  const items = [
    { label: "縮小", icon: Minus, run: onOut },
    { label: "拡大", icon: Plus, run: onIn },
    { label: "全体を表示", icon: Maximize, run: onFit },
  ]
  return (
    <ButtonGroup className="rounded-lg bg-raised shadow-xs" aria-label="キャンバス操作">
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
 * 読み手が図を拡大・移動したら、その後は幅が変わっても配置し直さない(見ていた所を見失わないため。onMove を ZoomPane に渡す)
 */
export function useFitLayout<L extends { width: number; height: number }>(key: string, make: (aim: Aim) => Promise<L>) {
  const ref = useRef<HTMLDivElement>(null)
  const overlay = useOverlayHeight()
  const [w, setW] = useState(0)
  const [laid, setLaid] = useState<L | null>(null)
  const pinned = useRef(false)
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
    const aspect = w / (overlay ?? screenFrame())
    void Promise.all(AIMS.map((a) => make({ ...a, aspect, width: w }))).then((ls) => live && setLaid(ls[chooseFit(ls, w, { pad: PAD, overlay }).index]))
    return () => {
      live = false
    }
    // make は描くたびに作り直されるので、図の中身(key)と枠で決める
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, w, overlay])
  return { ref, laid, onMove: () => (pinned.current = true) }
}

/**
 * 大きさの決まった図(ER図・状態遷移図など)を、構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 最初の倍率と枠の高さは chooseFit で決める(全体が1画面に読める大きさで入るなら全体を、入らなければ等倍で中を動かして見る)。
 * 「全体を表示」で枠に全体を入れる。Ctrl/⌘ + ホイールかピンチで拡大縮小。
 * ホイールだけではページのスクロールに使い、図に奪わせない
 */
export function ZoomPane({ width, height, label, onMove, children }: { width: number; height: number; label: string; onMove?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  // オーバーレイの中なら、枠を画面いっぱいにする
  const overlay = useOverlayHeight()
  const first = chooseFit([{ width, height }], frameW || 800, { pad: PAD, overlay })
  // 文書の中では、ボタンの置き場所の分だけ枠を高くする。オーバーレイでは枠は画面いっぱいのまま、図をその分だけ上に置く
  const frameH = overlay ? first.frameH : first.frameH + BAR
  const areaH = frameH - BAR
  // 動かした後の見え方。図の大きさが変わったら(key が変わったら)、最初の見え方に戻す。
  // 枠の幅が変わっても(列の幅を変えたとき)倍率は保ち、見ていた所が同じ位置に来るよう横にずらすだけにする
  const key = `${width}:${height}`
  const [moved, setMoved] = useState<{ key: string; s: number; x: number; y: number } | null>(null)
  const lastW = useRef(0)
  // 入りきる向きは中央に、入りきらない向きは左上(図の始まり)から見せる
  const natural = () => {
    const s = first.scale
    // 全体が入るなら、枠の真ん中に置いて上下左右の余白を揃える。入らないなら、横は中央のまま、図の上端から見せる
    // (縦も中央に合わせると、図の途中を切り取った所から始まり、どこを見ているのか分からない)
    return { s, x: (frameW - width * s) / 2, y: first.whole ? Math.max(0, (areaH - height * s) / 2) : Math.max(PAD, (areaH - height * s) / 2) }
  }
  const view = moved?.key === key ? moved : natural()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : natural()) }))
  /** 全体を枠に入れる。等倍より大きくはしない */
  const fit = () => {
    const s = Math.max(MIN, Math.min(1, (frameW - 2 * PAD) / width, (areaH - 2 * PAD) / height))
    setMoved({ key, s, x: (frameW - width * s) / 2, y: (areaH - height * s) / 2 })
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width)
      const d = lastW.current ? w - lastW.current : 0
      lastW.current = w
      if (d) setMoved((m) => m && { ...m, x: m.x + d / 2 })
      setFrameW(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const zoomAt = (k: number, cx: number, cy: number) => (
    onMove?.(),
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
  const drag = useRef<{ x: number; y: number } | null>(null)
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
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
        <div data-zoom-view className="absolute top-0 left-0 origin-top-left" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
          {children}
        </div>
      </div>
      <div className="absolute right-3 bottom-3">
        <ZoomButtons onOut={() => zoomAt(1 / STEP, frameW / 2, frameH / 2)} onIn={() => zoomAt(STEP, frameW / 2, frameH / 2)} onFit={() => fit()} />
      </div>
    </div>
  )
}
