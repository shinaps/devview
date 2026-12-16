import type { Guide } from "@shinaps/devview-schema"
export function partURL(part: string, example?: string) {
  const doc = typeof location === "undefined" ? null : new URL(location.href).searchParams.get("doc")
  const params = new URLSearchParams()
  if (doc) params.set("doc", doc)
  if (part || doc) params.set("part", part)
  if (example) params.set("example", example)
  return "?" + params.toString()
}

// 旧ガイドをブックマークした人と、同じ名前で検索した人を同じ見本へ案内する。

export function movedExample(aliases: Guide["aliases"], key: string, variant?: string) {
  const a = aliases?.find((a) => a.from === key && a.variant === variant) ?? aliases?.find((a) => a.from === key && !a.variant)
  return a && { part: a.part, example: a.example }
}
export function rememberExample(part: string, name: string) {
  // 見本の切り替えを履歴に積まず、検索を閉じた後も同じ見本を表示する。
  try {
    history.replaceState(history.state, "", partURL(part, name))
  } catch {
    // 履歴を変更できない埋め込み先でも切り替え自体は使える。
  }
}
