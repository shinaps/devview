import { useCallback, useSyncExternalStore } from "react"
import { storage } from "./storage"

/**
 * 手元のエディタでコードを開くための URL。エディタが登録している URL スキームを使う。
 * 使うエディタは人ごとに違い、スペックごとに聞くほどのことでもないので、ビューアで一度選んだものを保存しておく。
 */
// パスの各区間をエンコードする。# や ? を含むフォルダ名(C# など)でも、URL の区切りとして読まれないように
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/")

export const EDITORS = [
  { id: "vscode", label: "VS Code", url: (p: string, l: number) => `vscode://file${enc(p)}:${l}` },
  { id: "cursor", label: "Cursor", url: (p: string, l: number) => `cursor://file${enc(p)}:${l}` },
  { id: "windsurf", label: "Windsurf", url: (p: string, l: number) => `windsurf://file${enc(p)}:${l}` },
  { id: "zed", label: "Zed", url: (p: string, l: number) => `zed://file${enc(p)}:${l}` },
  { id: "webstorm", label: "WebStorm", url: (p: string, l: number) => `webstorm://open?file=${encodeURIComponent(p)}&line=${l}` },
  { id: "idea", label: "IntelliJ IDEA", url: (p: string, l: number) => `idea://open?file=${encodeURIComponent(p)}&line=${l}` },
] as const

export type EditorId = (typeof EDITORS)[number]["id"]

const KEY = "specview:editor"
const listeners = new Set<() => void>()
const read = (): EditorId | null => {
  const v = storage.getItem(KEY)
  return EDITORS.some((e) => e.id === v) ? (v as EditorId) : null
}

export function useEditor() {
  const editor = useSyncExternalStore(
    (on) => {
      listeners.add(on)
      return () => listeners.delete(on)
    },
    read,
  )
  const setEditor = useCallback((id: EditorId) => {
    storage.setItem(KEY, id)
    listeners.forEach((l) => l())
  }, [])
  return [EDITORS.find((e) => e.id === editor) ?? null, setEditor] as const
}

/** パスの区切りを / にそろえて、エディタに渡す絶対パスにする(Windows の C:\ も file URL の形に合わせる) */
export function absPath(root: string, path: string) {
  const r = root.replace(/\\/g, "/").replace(/\/$/, "")
  return `${r.startsWith("/") ? "" : "/"}${r}/${path}`
}
