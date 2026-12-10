import { createContext, useContext } from "react"

/**
 * 部品を大きく見るオーバーレイの中かどうか。中なら、図の枠に使える高さ(px)。外なら null。
 * 図はこれを見て、文書の中では等倍、オーバーレイの中では画面いっぱいに大きく描く
 */
export const OverlayCtx = createContext<number | null>(null)
export const useOverlayHeight = () => useContext(OverlayCtx)

/**
 * 大きく見る画面での図の向き。auto は文書の中と同じ縦に流す配置から始め、拡大縮小のあとに今の倍率で入る配置を選び直す(文書の中の図もこの動き)。
 * down は縦に流す配置のまま、right は横に流す配置(幅は画面をはみ出してよく、横に送って見る)。down・right は読み手が手で選んだ向きで、拡大縮小しても変えない。
 * 文書の中の図は auto(最初は縦)で、切り替えの操作はない。register は向きを変えられる図(構成図・手順図・状態遷移図)が大きく見る画面で呼び、切り替えの操作を出させる
 * (表や差分など向きのない部品の画面には操作を出さない)。
 * 枠の高さ(OverlayCtx)と別にしているのは、手順図が続きの図ごとに枠の高さを渡し直しても、向きはそのまま中の図へ届くようにするため
 */
export type Orient = "auto" | "down" | "right"
export const OrientCtx = createContext<{ orient: Orient; register: () => void }>({ orient: "auto", register: () => {} })
export const useOrient = () => useContext(OrientCtx)
/** 選んだ向きを覚える名前。文書ごとに分ける(その場で書いた構成図は ScopedSpec で別のスペックになるので、文書の id は文書の根元で決めて渡す) */
export const OrientKeyCtx = createContext("devview:orient")
