import { createContext, useContext } from "react"

/**
 * 部品を大きく見るオーバーレイの中かどうか。中なら、図の枠に使える高さ(px)。外なら null。
 * 図はこれを見て、文書の中では等倍、オーバーレイの中では画面いっぱいに大きく描く
 */
export const OverlayCtx = createContext<number | null>(null)
export const useOverlayHeight = () => useContext(OverlayCtx)
