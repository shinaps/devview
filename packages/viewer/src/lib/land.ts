import { scrollBehaviorFor, scrollBox } from "./utils"

/** 着いた所の上端と、本文の箱(狭い画面ではヘッダーの下)の上端との間 */
const GAP = 16
/** 光らせる長さ。送り終えてから数える(送っている途中に光らせると、着いたときにはもう消えかけている) */
const MARK_MS = 2000

/**
 * 移った先(チップ・影響の札・照合の件数・検索の Enter)を、画面の上端の近くに置いて、2秒ほど光らせる。
 * 真ん中に送ると、背の高いカードや前のカードが画面を占めて、どれに着いたのか分からない。
 * 図(React Flow)の中の要素は、図の頭(部品の見出しや手順図の題)が見える所へ送り、光らせるのは要素そのもの。
 * ただし図が画面より高く、頭を上端に置くと要素が画面の下にはみ出すときは、要素が画面の下端に収まる所まで送る(着いた要素が見えることを優先する)
 */
export function land(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return
  arrive(el, () => mark(el))
}

/**
 * land の送る所だけ。送り終えたら(動かなかったときはすぐ)done を呼ぶ。
 * 遠い所へはなめらかに送らずすぐ移る(scrollBehaviorFor)。送り終わりは scrollend で知り、来ないときは位置がフレームをまたいで止まったかで決める
 * (時間で決めると、長い距離を送っている途中で光らせてしまい、着いたときには消えかけている)
 */
export function arrive(el: HTMLElement, done?: () => void) {
  const anchor = (el.closest(".react-flow") && el.parentElement?.closest<HTMLElement>("section[data-ref], [data-block]")) || el
  const sc = scrollBox(anchor)
  const host = sc ?? document.scrollingElement!
  // 狭い画面ではページ全体が動き、ヘッダーが上に留まる(sticky)ので、その下に置く
  const header = sc ? 0 : Math.max(0, document.querySelector("header:not(main header)")?.getBoundingClientRect().bottom ?? 0)
  const top = (sc ? sc.getBoundingClientRect().top : 0) + header + GAP
  const bottom = sc ? sc.getBoundingClientRect().bottom : innerHeight
  const a = anchor.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  let d = a.top - top
  if (anchor !== el && r.bottom - d > bottom - GAP) d = Math.min(r.top - top, r.bottom - (bottom - GAP))
  const behavior = scrollBehaviorFor(d, bottom - top)
  host.scrollBy({ top: d, behavior })
  if (!done) return
  if (behavior === "auto" || Math.abs(d) < 1) return done()
  let finished = false
  const end = () => {
    if (finished) return
    finished = true
    ;(sc ?? document).removeEventListener("scrollend", end)
    done()
  }
  ;(sc ?? document).addEventListener("scrollend", end, { once: true })
  // scrollend の来ないとき(端で止まった・動き出さなかった)の予備: 位置が数フレーム続けて変わらなければ着いたとみなす。どんなに長くても 3 秒で打ち切る
  let last = NaN
  let still = 0
  let frames = 180
  const watch = () => {
    if (finished) return
    still = host.scrollTop === last ? still + 1 : 0
    last = host.scrollTop
    if (still >= STILL_FRAMES || frames-- <= 0) end()
    else requestAnimationFrame(watch)
  }
  requestAnimationFrame(watch)
}
/** 位置がこのフレーム数続けて変わらなければ、送り終えたとみなす(なめらかな送りは始まるまでに1〜2フレームかかる) */
const STILL_FRAMES = 6

/**
 * 着いた要素を光らせる。枠の内側の輪(内側へずらした outline)と地の色で示す(外側に出す輪は、角を切るカードや一覧の枠の中では切れて見えない)。
 * 輪は要素の枠線の内側から始める(枠線に重ねると、カードの枠線が輪に呑まれて太さが変わって見える)。
 * 地は要素の地の色に主色を 14% 重ねた色にする(地の色を主色の薄い色に置き換えると、カードの白い地が抜けて下の面が透ける。
 * 混ぜる割合の計算は、要素の地の上に 14% の主色を重ねたときと同じ)。
 * 動きを減らす設定の人には、光らせず(点滅・消えていく動きなし)輪だけを同じ長さ出す。
 * 出している間は data-landed を付ける(どこに着いたかを確かめる手がかり)
 */
export function mark(el: HTMLElement) {
  // 光っている途中にもう一度着いたら、前の光りを止めてから地の色を読む(光っている途中の色を地として読むと、重ねるたびに濃くなる)
  for (const x of el.getAnimations()) if (x.id === "land") x.cancel()
  const s = getComputedStyle(el)
  const ring = { outlineStyle: "solid", outlineWidth: "3px", outlineOffset: `${-(3 + parseFloat(s.borderTopWidth || "0"))}px`, outlineColor: "var(--color-primary)" }
  const off = { ...ring, outlineColor: "transparent" }
  const lit = `color-mix(in srgb, var(--color-primary) 14%, ${s.backgroundColor})`
  const bg = s.backgroundColor
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  el.dataset.landed = ""
  const frames: Keyframe[] = still
    ? [ring, ring]
    : [
        { ...ring, backgroundColor: lit, offset: 0 },
        { ...off, backgroundColor: bg, offset: 0.2 },
        { ...ring, backgroundColor: lit, offset: 0.4 },
        { ...ring, backgroundColor: lit, offset: 0.7 },
        { ...off, backgroundColor: bg, offset: 1 },
      ]
  const anim = el.animate(frames, { duration: MARK_MS, easing: "ease-in-out" })
  const clear = () => {
    if (!el.getAnimations().some((x) => x !== anim && x.id === "land")) delete el.dataset.landed
  }
  anim.id = "land"
  anim.onfinish = clear
  anim.oncancel = clear
}
