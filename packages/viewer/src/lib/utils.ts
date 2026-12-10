import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// styles.css で独自に決めた文字サイズと影を tailwind-merge に教える(知らないと text-md と text-ink がぶつかる)。
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["fine", "stat"], shadow: ["pop"] } },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 動きを減らす設定(prefers-reduced-motion)の人には、なめらかに動かさず、すぐ送る */
export const scrollBehavior = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth")

/** 要素を縦に送る、いちばん近いスクロールする箱(なければ null) */
export function scrollBox(el: Element): Element | null {
  let sc: Element | null = el.parentElement
  while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement
  return sc
}

/** 要素まで送る。動きを減らす設定(prefers-reduced-motion)の人には、なめらかに動かさず、すぐ送る */
export function reveal(el: Element | null | undefined, block: ScrollLogicalPosition) {
  if (!el) return
  const behavior = scrollBehavior()
  // 図(React Flow)の中の部品は、scrollIntoView を使わず、ページの側だけを送る。scrollIntoView ははみ出しを隠した図の枠の中までずらして図を崩す
  // (図の中で部品を見せるのは、図の側が倍率と位置を変えて行う)
  if (el.closest(".react-flow")) {
    const sc = scrollBox(el)
    const host = sc ?? document.scrollingElement!
    const view = sc ? sc.getBoundingClientRect() : { top: 0, height: innerHeight }
    const r = el.getBoundingClientRect()
    const inView = r.top >= view.top && r.bottom <= view.top + view.height
    if (block === "nearest" && inView) return
    const to = block === "start" ? view.top : view.top + (view.height - r.height) / 2
    host.scrollBy({ top: r.top - to, behavior })
    return
  }
  el.scrollIntoView({ block, behavior })
}
