import { Maximize, Minus, Plus } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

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
const MAX_FIT = 1.4
const MIN = 0.2
const MAX = 2.4
const STEP = 1.2
/** 枠の高さの上限。構成図と同じく、図の全体が1画面に収まる高さにする */
const maxFrame = () => Math.min(1100, Math.max(420, window.innerHeight - 200))

/**
 * 大きさの決まった図(ER図・状態遷移図など)を、構成図と同じ操作で拡大縮小・移動できる枠に入れる。
 * 最初は枠の幅に合わせて全体を入れる(小さい図は 1.4 倍まで大きく描く)。ドラッグで移動、Ctrl/⌘ + ホイールかピンチで拡大縮小。
 * ホイールだけではページのスクロールに使い、図に奪わせない。
 * panes を渡すと、枠を左右に分けて同じ大きさの図を並べ、拡大縮小と移動を左右で揃える(変更前後の比較。同じものが左右の同じ位置に来る)
 */
export function ZoomPane({ width, height, label, children, panes }: { width: number; height: number; label: string; children?: ReactNode; panes?: { label: string; node: ReactNode }[] }) {
  const box = useRef<HTMLDivElement>(null)
  const views = panes ?? [{ label: "", node: children }]
  const n = views.length
  const [frameW, setFrameW] = useState(0)
  const fitScale = (fw: number) => Math.max(MIN, Math.min(MAX_FIT, (fw - 2 * PAD) / width, (maxFrame() - 2 * PAD) / height))
  const frameH = Math.round(height * fitScale(frameW || 800) + 2 * PAD)
  // 動かした後の見え方。枠の幅や図の大きさが変わったら(key が変わったら)、動かす前と同じく全体を入れた見え方に戻す
  const key = `${frameW}:${width}:${height}`
  const [moved, setMoved] = useState<{ key: string; s: number; x: number; y: number } | null>(null)
  const fitted = () => {
    const s = fitScale(frameW)
    return { s, x: (frameW - width * s) / 2, y: (frameH - height * s) / 2 }
  }
  const view = moved?.key === key ? moved : fitted()
  const setView = (f: (v: { s: number; x: number; y: number }) => { s: number; x: number; y: number }) => setMoved((m) => ({ key, ...f(m?.key === key ? m : fitted()) }))
  const fit = () => setMoved(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // 拡大縮小と移動は、左右に分けたときは片側の枠を基準にする
    const ro = new ResizeObserver(([e]) => setFrameW(Math.round(e.contentRect.width / n)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [n])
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
      // 指している側の枠の中での位置を中心にする(左右で同じ所が拡大される)
      zoomAt(Math.exp(-e.deltaY * 0.01), (e.clientX - r.left) % (r.width / n), e.clientY - r.top)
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
      // 自然な幅は図を等倍で描いた幅。広い部品の枠(WIDE)はこの幅まで広がり、枠より狭いときは枠いっぱいに描く
      className="relative max-w-full min-w-full cursor-grab touch-none overflow-hidden rounded-xl border border-line bg-panel select-none active:cursor-grabbing"
      style={{ width: n * (width + 2 * PAD), height: frameH }}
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
      <div className="grid size-full divide-x divide-line" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {views.map((v, i) => (
          <div key={i} data-pane={v.label || undefined} className="relative overflow-hidden" style={{ backgroundImage: "radial-gradient(var(--color-grid) 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
            <div className="absolute top-0 left-0 origin-top-left" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
              {v.node}
            </div>
            {v.label && <span className="pointer-events-none absolute top-3 left-3 rounded-md border border-line bg-raised px-2 py-0.5 text-sm font-medium text-muted-foreground shadow-xs">{v.label}</span>}
          </div>
        ))}
      </div>
      <div className="absolute right-3 bottom-3">
        <ZoomButtons onOut={() => zoomAt(1 / STEP, frameW / 2, frameH / 2)} onIn={() => zoomAt(STEP, frameW / 2, frameH / 2)} onFit={() => fit()} />
      </div>
    </div>
  )
}
