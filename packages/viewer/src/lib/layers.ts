import { createContext, createElement, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react"

/**
 * 画面の上に重ねて開いているもの(添付の図のモーダル)。大きく見る画面の手順図の再生は、上にモーダルが開いている間は進めず、開いたら止める
 * (裏で手順が進むと、閉じたときに見ていない手順まで進んでいる)。開いたものは持ち主と組で数え、自分を描いているモーダルは除く
 */
const layers = new Set<{ owner: unknown }>()
const layerSubs = new Set<() => void>()
const subLayers = (fn: () => void) => (layerSubs.add(fn), () => void layerSubs.delete(fn))
/** 中に描いている、開いたもの(添付の図のモーダル)。その中の手順図にとっては、自分を描いている所なので「上に開いたもの」に数えない */
const InLayerCtx = createContext<unknown[]>([])
export function InLayer({ owner, children }: { owner: unknown; children: ReactNode }) {
  const outer = useContext(InLayerCtx)
  return createElement(InLayerCtx, { value: [owner, ...outer] }, children)
}
/** 開いているもののうち、自分を描いている所(中に描いているモーダル)でないものの数 */
export function useLayers() {
  const inside = useContext(InLayerCtx)
  return useSyncExternalStore(subLayers, () => [...layers].filter((l) => !inside.includes(l.owner)).length)
}
/** open の間、重ねて開いているものとして数える。owner は開いたものの持ち主(InLayer に渡したもの) */
export function useLayer(open: boolean, owner: unknown) {
  useEffect(() => {
    if (!open) return
    const l = { owner }
    layers.add(l)
    layerSubs.forEach((f) => f())
    return () => {
      layers.delete(l)
      layerSubs.forEach((f) => f())
    }
  }, [open, owner])
}
