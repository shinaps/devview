import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// styles.css で独自に決めた文字サイズを tailwind-merge に教える(知らないと text-md と text-ink がぶつかる)。
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["fine", "stat"] } },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 動きを減らす設定(prefers-reduced-motion)の人には、なめらかに動かさず、すぐ送る */
export const scrollBehavior = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth")

/**
 * 本文を送る距離に合わせた送り方。画面の高さの2倍を超える遠い所へは、なめらかに送らずすぐ移る。
 * 1万px ほどをなめらかに送ると2秒近くかかり、その間に目次の現在地が途中の見出しを全部通って、どこへ向かっているのか分からなくなるため
 */
const FAR_SCREENS = 2
export const scrollBehaviorFor = (distance: number, view: number): ScrollBehavior => (Math.abs(distance) > view * FAR_SCREENS ? "auto" : scrollBehavior())

/** 本文をスクロールする箱: 広い画面では <main>、狭い画面ではページ全体。描画の途中で変わることがあるので、使うたびに決め直す */
export function docScroller(): { page: boolean; box: HTMLElement } {
  const main = document.querySelector("main")
  const page = !main || !/(auto|scroll)/.test(getComputedStyle(main).overflowY)
  return { page, box: page ? (document.scrollingElement as HTMLElement) : main }
}

/** 要素を縦に送る、いちばん近いスクロールする箱(なければ null) */
export function scrollBox(el: Element): Element | null {
  let sc: Element | null = el.parentElement
  while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement
  return sc
}

/** 要素まで送る。動きを減らす設定(prefers-reduced-motion)の人には、なめらかに動かさず、すぐ送る */
export function reveal(el: Element | null | undefined, block: ScrollLogicalPosition) {
  if (!el) return
  // 図(React Flow)の中のコンポーネントは、scrollIntoView を使わず、ページの側だけを送る。scrollIntoView ははみ出しを隠した図の枠の中までずらして図を崩す
  // (図の中でコンポーネントを見せるのは、図の側が倍率と位置を変えて行う)
  if (el.closest(".react-flow")) {
    const sc = scrollBox(el)
    const host = sc ?? document.scrollingElement!
    const view = sc ? sc.getBoundingClientRect() : { top: 0, height: innerHeight }
    const r = el.getBoundingClientRect()
    const inView = r.top >= view.top && r.bottom <= view.top + view.height
    if (block === "nearest" && inView) return
    const to = block === "start" ? view.top : view.top + (view.height - r.height) / 2
    host.scrollBy({ top: r.top - to, behavior: scrollBehaviorFor(r.top - to, view.height) })
    return
  }
  const sc = scrollBox(el)
  const view = sc ? sc.getBoundingClientRect() : { top: 0, height: innerHeight }
  el.scrollIntoView({ block, behavior: scrollBehaviorFor(el.getBoundingClientRect().top - view.top, view.height) })
}

export const theme = (): "light" | "dark" => {
  const t = document.documentElement.dataset.theme
  return t === "light" || t === "dark" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}
