import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// styles.css で独自に決めた文字サイズと影を tailwind-merge に教える(知らないと text-md と text-ink がぶつかる)。
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["2xs"], shadow: ["pop", "selected"] } },
})

/** キー操作の対象が入力欄か(入力中は画面のショートカットを奪わない) */
export const isTyping = (e: KeyboardEvent) => !!(e.target as HTMLElement).closest("input, textarea, [contenteditable]")

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
