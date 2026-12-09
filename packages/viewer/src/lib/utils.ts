import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// styles.css で独自に決めた文字サイズと影を tailwind-merge に教える(知らないと text-md と text-ink がぶつかる)。
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["fine", "stat"], shadow: ["pop"] } },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 要素まで送る。動きを減らす設定(prefers-reduced-motion)の人には、なめらかに動かさず、すぐ送る */
export function reveal(el: Element | null | undefined, block: ScrollLogicalPosition) {
  el?.scrollIntoView({ block, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
}
