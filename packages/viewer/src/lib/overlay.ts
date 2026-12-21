import { createContext, useContext } from "react"

/**
 * 部品を大きく見るオーバーレイの中かどうか。中なら、図の枠に使える高さ(px)。外なら null。
 * 図はこれを見て、文書の中では等倍、オーバーレイの中では画面いっぱいに大きく描く
 */
export const OverlayCtx = createContext<number | null>(null)
export const useOverlayHeight = () => useContext(OverlayCtx)

/**
 * 写し台(画像のための描き直し。components/CaptureStage)の中なら、画面の高さの代わりに使う高さ(px)。外なら null。
 * 本文の縮図の高さの上限は画面の高さで変わるので、写しでは決まった高さにする(どの画面で作っても同じ画像になるように。CLI の画面の高さと同じ)
 */
export const FigureOnlyCtx = createContext(false)
export const StagedCtx = createContext<number | null>(null)
export const STAGE_SCREEN_H = 1000

/** 発表と画像保存では横に送れないため、コードの長い行を折り返す。 */
export const InSlide = createContext(false)

/**
 * 前後の比較(compare)の片側の中か。片側は本文の半分の幅で、比較の枠の中にあるので、中の部品は描き方を変える
 * (コードはいつも折り返す・指標のカードは枠を付けない。枠の中に枠を重ねない)
 */
export const InCompare = createContext(false)

/**
 * 大きく見る画面で、拡大縮小できる図(構成図・手順図・ZoomPane の図)の枠の内側の一番上の行の高さ。拡大縮小のボタン(28px)と上下の余白(8px・4px)。
 * ボタンを図の上に重ねると、等倍で枠に入りきらない図では端の箱に重なって読めない。図を動かす所をこの分だけ低くし、ボタンはその上の行に置く(components/ZoomPane の ZoomBand)
 */
export const ZOOM_BAND = 40
/** 拡大縮小できる図の、図を動かす所に使える高さ。大きく見る画面では、上の行(ZOOM_BAND)の分を引く。文書の中では null */
export const useZoomFrameHeight = () => {
  const h = useContext(OverlayCtx)
  return h === null ? null : h - ZOOM_BAND
}

/**
 * 大きく見る画面での図の向き。auto は画面に合う配置から始め、拡大縮小のあとに今の倍率で入る配置を選び直す。
 * down は縦に流す配置のまま、right は横に流す配置(幅は画面をはみ出してよく、横に送って見る)。down・right は読み手が手で選んだ向きで、拡大縮小しても変えない。
 * 文書の中の図は縮図(横長の枠に大きく入る向き)で、切り替えの操作はない。register は配置を流す向き(Aim.dir)で組み替えられる図が大きく見る画面で呼び、切り替えの操作を出させる
 * (構成図・手順図と、useFitLayout で向きの候補から選ぶ図。表や差分などの向きのない部品には出さない)。
 * 枠の高さ(OverlayCtx)と別にしているのは、手順図が続きの図ごとに枠の高さを渡し直しても、向きはそのまま中の図へ届くようにするため
 */
export type Orient = "auto" | "down" | "right"
export const OrientCtx = createContext<{ orient: Orient; register: () => void }>({ orient: "auto", register: () => {} })
export const useOrient = () => useContext(OrientCtx)
/** 選んだ向きを覚える名前。文書ごとに分ける(その場で書いた構成図は ScopedSpec で別のデータになるので、文書の id は文書の根元で決めて渡す) */
export const OrientKeyCtx = createContext("devview:orient")

/**
 * 大きく見る画面を開いたときに、中の図に頼むこと。flow の手順図で、play なら再生を始め、scene ならその場面(手順)を選ぶ。
 * 本文の手順図は縮図で再生の操作を置かないので、再生や検索で選んだ手順は大きく見る画面で見せる。
 * focus は構成図のコンポーネントの ID。縮図でその箱を押したとき・検索でそのコンポーネントを選んだときに、最初の倍率はそのままで、その箱が枠に入る所に置いて光らせる
 */
export type OpenIntent = { flow?: string; scene?: number; play?: boolean; focus?: string }
/** 本文の縮図から、その部品を大きく見る画面で開く口(部品の包み Part が渡す)。包みの外・大きく見る画面の中では null */
export const ExpandCtx = createContext<((intent?: OpenIntent) => void) | null>(null)
/** 大きく見る画面を開いたときの頼み(Expand が中身に渡す) */
export const IntentCtx = createContext<OpenIntent | null>(null)

/** 本文の縮図の中の要素(el)を、大きく見る画面で開いて見せる頼み(検索で選んだコンポーネント)。el を含む縮図(Thumb)が受け、focus を頼んで開く */
const FOCUS_EVENT = "devview:expand-focus"
export const expandFocus = (el: Element, id: string) => dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: { el, id } }))
export const onExpandFocus = (f: (el: Element, id: string) => void) => {
  const on = (e: Event) => {
    const { el, id } = (e as CustomEvent<{ el: Element; id: string }>).detail
    f(el, id)
  }
  addEventListener(FOCUS_EVENT, on)
  return () => removeEventListener(FOCUS_EVENT, on)
}

/**
 * 大きく見る画面と段階の図のモーダルを閉じる頼み。中から文書のほかの所へ移るとき(構成図の箱の吹き出しの手順図・API のチップ)に、
 * 開いたままだと移った先が画面の裏に隠れるので、先に閉じる
 */
const LEAVE_EVENT = "devview:leave-overlay"
export const leaveOverlays = () => dispatchEvent(new Event(LEAVE_EVENT))
export const onLeaveOverlays = (f: () => void) => {
  addEventListener(LEAVE_EVENT, f)
  return () => removeEventListener(LEAVE_EVENT, f)
}
