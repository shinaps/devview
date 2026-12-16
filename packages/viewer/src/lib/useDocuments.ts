import { useCallback, useEffect, useRef, useState } from "react"
import { pageUrl, pushUrl, urlPage } from "./nav"
import { loadSpec } from "./load"
import { documentKey, selectedFile, type Loaded } from "./model"

function changes(prev: Loaded, next: Loaded) {
  const diff = new Set<string>()
  if (prev.model !== next.model) {
    for (const id of next.model.refs.keys()) {
      if (JSON.stringify(prev.model.raw.get(id)) !== JSON.stringify(next.model.raw.get(id))) diff.add(id)
    }
  }
  return diff
}

/** 文書の選択と再読込の寿命は同じ。保存通知と手動切替が重なっても、最後に選んだファイルを追う。 */
export function useDocuments(initial: Loaded, setPage: (page: string) => void) {
  const [data, setData] = useState(initial)
  const [failed, setFailed] = useState(initial.source === "api" && !initial.revision)
  const [changed, setChanged] = useState(() => new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const current = useRef(initial)
  const want = useRef({ id: initial.currentId, fromHistory: false })
  const pending = useRef<AbortController | null>(null)

  const reload = useCallback(
    async (id?: string, fromHistory = false) => {
      if (id !== undefined) want.current = { id, fromHistory }
      pending.current?.abort()
      const request = new AbortController()
      pending.current = request
      const prev = current.current
      const file = selectedFile(prev, want.current.id)
      let loaded: Loaded
      try {
        loaded = await loadSpec(want.current.id, file, request.signal)
      } catch {
        if (!request.signal.aborted) setFailed(true)
        return
      }
      if (request.signal.aborted) return
      // 編集中に読めないとき、同じ文書の直前の描画だけを残し、検証結果は入れ替える。
      const same = documentKey(prev) === documentKey(loaded)
      const next = same && !loaded.validation.spec ? { ...loaded, model: prev.model } : loaded
      if (!same && prev.specs.length) {
        // 読み込みに成功してから履歴を積む。保存通知や再試行が先の要求を引き継ぐ場合も、選択時の意図を保つ。
        if (!want.current.fromHistory && want.current.id !== prev.currentId) pushUrl(pageUrl("", undefined, next))
        setPage(want.current.fromHistory ? urlPage() : "")
      }
      want.current = { id: next.currentId, fromHistory: false }
      current.current = next
      setFailed(false)
      setData(next)
      const diff = same ? changes(prev, next) : new Set<string>()
      setChanged(diff)
      clearTimeout(timer.current)
      if (diff.size) timer.current = setTimeout(() => setChanged(new Set()), 4000)
    },
    [setPage],
  )
  useEffect(
    () => () => {
      pending.current?.abort()
      clearTimeout(timer.current)
    },
    [],
  )
  useEffect(() => {
    if (data.source !== "api") return
    const es = new EventSource("/api/events")
    // 初回読込から接続まで、または再接続までに見逃した保存だけを補う。
    es.addEventListener("ready", (ev) => {
      if ((ev as MessageEvent).data !== current.current.revision) void reload()
    })
    const refresh = () => void reload()
    es.addEventListener("spec-updated", refresh)
    es.addEventListener("spec-invalid", refresh)
    return () => es.close()
  }, [data.source, reload])
  const retry = useCallback(() => void reload(), [reload])
  const restoreDocument = useCallback(
    (page: string) => {
      const id = new URL(location.href).searchParams.get("doc") ?? (current.current.source === "embedded" ? current.current.specs[0]?.id : undefined)
      if (!id) return false
      const visible = current.current
      if (!visible.specs.some((s) => s.id === id)) {
        // serve で削除・改名された文書の位置を、現在の本文に適用しない。
        if (want.current.id !== visible.currentId) void reload(visible.currentId, true)
        try {
          history.replaceState({ devview: {} }, "", pageUrl(page, undefined, visible))
        } catch {
          // 履歴を書き換えられない枠でも本文はそのままにする。
        }
        return true
      }
      // 連続して戻る・進む操作では、まだ描いていない文書への要求も取り消す。
      if (id !== want.current.id || (id !== visible.currentId && !want.current.fromHistory)) void reload(id, true)
      return id !== current.current.currentId
    },
    [reload],
  )
  return { data, changed, failed, retry, openSpec: reload, restoreDocument }
}
