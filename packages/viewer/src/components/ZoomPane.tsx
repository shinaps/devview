import { Maximize, Minus, Plus } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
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
/** 枠の高さの上限。構成図と同じく、図の全体が1画面に収まる高さにする */
const maxFrame = () => Math.min(1100, Math.max(420, window.innerHeight - 200))
/** オーバーレイで全体を入れるときの最大の倍率。大きく見るために開くので等倍より大きくするが、小さな図が巨大にならないよう止める */
const OVERLAY_SCALE = 2

/**
 * 大きさの決まった図(ER図・状態遷移図など)を、構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 最初は等倍で描く(図の文字をほかの部品の文字と同じ大きさにする)。枠の高さは図に合わせ、入りきらない分はドラッグで見る。
 * 「全体を表示」で枠に全体を入れる。Ctrl/⌘ + ホイールかピンチで拡大縮小。
 * ホイールだけではページのスクロールに使い、図に奪わせない
 */
export function ZoomPane({ width, height, label, children }: { width: number; height: number; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  // オーバーレイの中なら、枠を画面いっぱいにする
  const overlay = useOverlayHeight()
  const frameH = overlay ?? Math.round(Math.min(maxFrame(), height + 2 * PAD))
  // 動かした後の見え方。図の大きさが変わったら(key が変わったら)、最初の見え方に戻す。
  // 枠の幅が変わっても(列の幅を変えたとき)倍率は保ち、見ていた所が同じ位置に来るよう横にずらすだけにする
  const key = `${width}:${height}`
  const [moved, setMoved] = useState<{ key: string; s: number; x: number; y: number } | null>(null)
  const lastW = useRef(0)
  // 文書の中では等倍。入りきる向きは中央に、入りきらない向きは左上(図の始まり)から見せる。オーバーレイでは全体を画面いっぱいに入れる
  const natural = () => {
    if (overlay) {
      const s = Math.max(MIN, Math.min(OVERLAY_SCALE, (frameW - 2 * PAD) / width, (frameH - 2 * PAD) / height))
      return { s, x: (frameW - width * s) / 2, y: (frameH - height * s) / 2 }
    }
    return { s: 1, x: width + 2 * PAD <= frameW ? (frameW - width) / 2 : PAD, y: height + 2 * PAD <= frameH ? (frameH - height) / 2 : PAD }
  }
  const view = moved?.key === key ? moved : natural()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : natural()) }))
  /** 全体を枠に入れる。等倍より大きくはしない */
  const fit = () => {
    const s = Math.max(MIN, Math.min(1, (frameW - 2 * PAD) / width, (frameH - 2 * PAD) / height))
    setMoved({ key, s, x: (frameW - width * s) / 2, y: (frameH - height * s) / 2 })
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
  const zoomAt = (k: number, cx: number, cy: number) =>
    setView((v) => {
      const s = Math.max(MIN, Math.min(MAX, v.s * k))
      return { s, x: cx - ((cx - v.x) * s) / v.s, y: cy - ((cy - v.y) * s) / v.s }
    })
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
