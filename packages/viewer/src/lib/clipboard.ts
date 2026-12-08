/**
 * 文字列をクリップボードに入れる。アーティファクトのような埋め込みの枠や http の serve では Clipboard API がない・拒否されることがあるので、
 * そのときは選択してコピーする方法に切り替える。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyBySelection(text)
  }
}

function copyBySelection(text: string): boolean {
  const el = document.createElement("textarea")
  el.value = text
  el.style.position = "fixed"
  el.style.opacity = "0"
  document.body.append(el)
  el.select()
  try {
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    el.remove()
  }
}
