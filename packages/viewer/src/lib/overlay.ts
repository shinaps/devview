import { createContext, useContext } from "react"

/**
 * 部品を大きく見るオーバーレイの中かどうか。中なら、図の枠に使える高さ(px)。外なら null。
 * 図はこれを見て、文書の中では等倍、オーバーレイの中では画面いっぱいに大きく描く
 */
export const OverlayCtx = createContext<number | null>(null)
export const useOverlayHeight = () => useContext(OverlayCtx)

/**
 * 大きく見る画面での図の向き。down は文書の中と同じ縦に流す配置、right は横に流す配置(幅は画面をはみ出してよく、横に送って見る)。
 * 文書の中の図はいつも down。register は向きを変えられる図(構成図・手順図・状態遷移図)が大きく見る画面で呼び、切り替えの操作を出させる
 * (表や差分など向きのない部品の画面には操作を出さない)。
 * 枠の高さ(OverlayCtx)と別にしているのは、手順図が続きの図ごとに枠の高さを渡し直しても、向きはそのまま中の図へ届くようにするため
 */
export type Orient = "down" | "right"
export const OrientCtx = createContext<{ orient: Orient; register: () => void }>({ orient: "down", register: () => {} })
export const useOrient = () => useContext(OrientCtx)
/** 選んだ向きを覚える名前。文書ごとに分ける(その場で書いた構成図は ScopedSpec で別のスペックになるので、文書の id は文書の根元で決めて渡す) */
export const OrientKeyCtx = createContext("devview:orient")
