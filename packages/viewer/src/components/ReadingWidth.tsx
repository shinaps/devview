import { useLayoutEffect, useRef, useState } from "react"
import { COLUMN_REM, REM } from "@/lib/measure"
import { storage } from "@/lib/storage"

const KEY = "devview:column"
const MIN = 26
// 最大幅で止めたい操作と区別するため、境界をさらに2rem引いたときだけナビを閉じる。
const EXPAND_DISTANCE = 2

export function useReadingWidth() {
  const [width, setWidth] = useState(() => {
    const saved = Number(storage.getItem(KEY))
    return Number.isFinite(saved) && saved >= MIN ? saved : COLUMN_REM
  })
  return { width, setWidth }
}

// 左の境界を動かすと右の余白も同じだけ変わる。本文の子は再描画せず、共通の親に幅を渡す。
export function ReadingWidth({ width, setWidth, onExpand }: { width: number; setWidth: (n: number) => void; onExpand?: () => void }) {
  const sidebar = !!onExpand
  const ref = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; width: number; original: number; last?: number } | null>(null)
  const [max, setMax] = useState(COLUMN_REM)
  useLayoutEffect(() => {
    const frame = ref.current!.parentElement!
    const measure = () => setMax(Math.max(MIN, frame.clientWidth / REM - (sidebar ? 16 : 0) - 5))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(frame)
    return () => ro.disconnect()
  }, [sidebar])
  const current = Math.min(max, width)
  const save = (value: number) => {
    setWidth(value)
    try {
      storage.setItem(KEY, String(value))
    } catch {}
  }
  const finish = () => {
    if (start.current?.last !== undefined) save(start.current.last)
    start.current = null
  }
  const label = "本文の幅を変える（左右キーで調整、Enter またはダブルクリックでリセット）" + (sidebar ? "。左に引き切るか End で全幅表示" : "")
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      aria-valuemin={MIN}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(current)}
      aria-valuetext={Math.round(current * REM) + "px"}
      data-col-handle="left"
      className="group relative z-10 -mx-2 hidden w-4 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none lg:flex print:hidden"
      onKeyDown={(e) => {
        if (e.key === "End" && onExpand) onExpand()
        else if (e.key === "Enter") save(COLUMN_REM)
        else if (e.key === "ArrowLeft") save(Math.max(width, Math.min(max, width + 2)))
        else if (e.key === "ArrowRight") save(Math.max(MIN, current - 2))
        else return
        e.preventDefault()
      }}
      onDoubleClick={() => save(COLUMN_REM)}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, width: current, original: width }
      }}
      onPointerMove={(e) => {
        const drag = start.current
        if (!drag || !e.isPrimary) return
        const requested = drag.width + (2 * (drag.x - e.clientX)) / REM
        if (onExpand && requested >= max + 2 * EXPAND_DISTANCE) {
          // 再び開いたときは、ドラッグ途中の最大幅ではなく元の読み幅に戻す。
          start.current = null
          setWidth(drag.original)
          onExpand()
          return
        }
        drag.last = Math.max(MIN, Math.min(max, requested))
        setWidth(drag.last)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <span className="absolute inset-y-0 w-px bg-line group-hover:bg-line-2 group-focus-visible:bg-primary group-active:bg-primary" />
      <span className="relative h-9 w-1 rounded-full bg-line-2 group-hover:bg-ink group-focus-visible:bg-primary group-active:bg-primary" />
    </div>
  )
}
