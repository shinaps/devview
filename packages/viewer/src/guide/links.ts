export function partURL(part: string, example?: string) {
  const doc = typeof location === "undefined" ? null : new URL(location.href).searchParams.get("doc")
  const params = new URLSearchParams()
  if (doc) params.set("doc", doc)
  if (part || doc) params.set("part", part)
  if (example) params.set("example", example)
  return "?" + params.toString()
}

export function rememberExample(part: string, name: string) {
  // 見本の切り替えを履歴に積まず、検索を閉じた後も同じ見本を表示する。
  try {
    history.replaceState(history.state, "", partURL(part, name))
  } catch {
    // 履歴を変更できない埋め込み先でも切り替え自体は使える。
  }
}
