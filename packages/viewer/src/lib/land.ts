import { scrollBehavior, scrollBox } from "./utils"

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
  const behavior = scrollBehavior()
  const before = host.scrollTop
  host.scrollBy({ top: d, behavior })
  // 動かなかった(もう着いている・端で止まった)ときは scrollend が来ないので、少し待って光らせる
  if (behavior === "auto" || Math.abs(d) < 1) return mark(el)
  let done = false
  const go = () => {
    if (done) return
    done = true
    ;(sc ?? document).removeEventListener("scrollend", go)
    mark(el)
  }
  ;(sc ?? document).addEventListener("scrollend", go, { once: true })
  setTimeout(() => (host.scrollTop === before ? go() : undefined), 120)
  setTimeout(go, 1500)
}

/**
 * 着いた要素を光らせる。内側の枠と地の色で示す(外側の影は、角を切るカードや一覧の枠の中では切れて見えない)。
 * 動きを減らす設定の人には、光らせず(点滅・消えていく動きなし)枠だけを同じ長さ出す。
 * 出している間は data-landed を付ける(どこに着いたかを確かめる手がかり)
 */
export function mark(el: HTMLElement) {
  const ring = "inset 0 0 0 3px var(--color-primary)"
  // 地は背景の画像で重ねる(背景の色を変えると、カードの白い地が抜けて下の面が透ける)
  const fill = "linear-gradient(color-mix(in srgb, var(--color-primary) 14%, transparent), color-mix(in srgb, var(--color-primary) 14%, transparent))"
  const none = "linear-gradient(transparent, transparent)"
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  el.dataset.landed = ""
  const frames: Keyframe[] = still
    ? [{ boxShadow: ring }, { boxShadow: ring }]
    : [
        { boxShadow: ring, backgroundImage: fill, offset: 0 },
        { boxShadow: "inset 0 0 0 3px transparent", backgroundImage: none, offset: 0.2 },
        { boxShadow: ring, backgroundImage: fill, offset: 0.4 },
        { boxShadow: ring, backgroundImage: fill, offset: 0.7 },
        { boxShadow: "inset 0 0 0 3px transparent", backgroundImage: none, offset: 1 },
      ]
  const anim = el.animate(frames, { duration: MARK_MS, easing: "ease-in-out" })
  const clear = () => {
    if (!el.getAnimations().some((x) => x !== anim && x.id === "land")) delete el.dataset.landed
  }
  anim.id = "land"
  anim.onfinish = clear
  anim.oncancel = clear
}
