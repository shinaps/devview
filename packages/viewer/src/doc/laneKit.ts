import { useLayoutEffect, useState, type RefObject } from "react"

/**
 * 時間とレーンの図(ガント・ジャーニー・ブランチ図)で共通の道具。
 * 系列の色はグラフと同じ変数を使う(名前は組み立てずに書く。Tailwind はソースに出てくる変数だけを残す)
 */
export const LANE_COLORS = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)", "var(--color-series-5)", "var(--color-series-6)"]

/**
 * 行の縦の中心(px、base の上端から)。行の高さは文字の折り返しで変わるので、描いたあとに測る
 * (図の線を行に合わせるため。決め打ちの高さにすると、折り返した行で線がずれる)
 */
export function useRowCenters(base: RefObject<HTMLElement | null>, selector: string, deps: unknown[]) {
  const [ys, setYs] = useState<number[]>([])
  useLayoutEffect(() => {
    const el = base.current
    if (!el) return
    const measure = () => {
      // スライドの縮尺がかかった画面座標を、線を描く SVG の座標に戻す。
      const { top, height } = el.getBoundingClientRect()
      if (!height) return
      const ratio = el.offsetHeight / height
      const next = [...el.querySelectorAll<HTMLElement>(selector)].map((r) => {
        const b = r.getBoundingClientRect()
        return Math.round(((b.top + b.bottom) / 2 - top) * ratio)
      })
      setYs((p) => (p.length === next.length && p.every((v, i) => v === next[i]) ? p : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return ys
}
