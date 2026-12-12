import { useLayoutEffect, useRef } from "react"
import { flushSync } from "react-dom"

// 固定座標で描く図は枠だけ先に縮むと1フレーム横スクロールが出る。
// 同時に幅が変わった図を、ブラウザが描画する前にまとめて更新する。
const listeners = new WeakMap<Element, (width: number) => void>()
let observer: ResizeObserver | undefined
function resize(entries: ResizeObserverEntry[]) {
  flushSync(() => {
    for (const entry of entries) listeners.get(entry.target)?.(Math.round(entry.contentRect.width))
  })
}

// 図自体を監視すると、幅に応じた折り返しによる高さの変化で通知がループする。
// flex の gap に数えたくない場合は relative な親の中で absolute にする。
export function WidthProbe({ onWidth, absolute }: { onWidth: (width: number) => void; absolute?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    onWidth(el.clientWidth)
    listeners.set(el, onWidth)
    observer ??= new ResizeObserver(resize)
    observer.observe(el)
    return () => {
      observer?.unobserve(el)
      listeners.delete(el)
    }
  }, [onWidth])
  return <div aria-hidden="true" ref={ref} className={absolute ? "absolute inset-x-0 top-0 h-0" : "h-0 w-full"} />
}
