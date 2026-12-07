import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { loadSpec } from "./load"
import { VIEWS, type Loaded, type View } from "./model"

interface Store extends Loaded {
  view: View
  setView: (v: View) => void
  selected: string | null
  select: (id: string | null) => void
  /** 要素のビューへ移動して選択する */
  go: (id: string) => void
  inspector: boolean
  setInspector: (open: boolean) => void
  live: boolean
  reload: () => Promise<void>
  openSpec: (id: string) => void
  /** 直前の更新で変わった要素のID(強調表示用) */
  changed: Set<string>
}

const Ctx = createContext<Store | null>(null)

const viewFromHash = (): View => {
  const h = location.hash.slice(1) as View
  return VIEWS.includes(h) ? h : "overview"
}

export function SpecProvider({ initial, children }: { initial: Loaded; children: ReactNode }) {
  const [data, setData] = useState(initial)
  const [view, setViewState] = useState<View>(viewFromHash)
  const [selected, setSelected] = useState<string | null>(null)
  const [inspector, setInspector] = useState(true)
  const [live, setLive] = useState(false)
  const [changed, setChanged] = useState<Set<string>>(new Set())

  useEffect(() => {
    const on = () => setViewState(viewFromHash())
    addEventListener("hashchange", on)
    return () => removeEventListener("hashchange", on)
  }, [])

  const setView = useCallback((v: View) => {
    if (location.hash.slice(1) !== v) location.hash = v
    setViewState(v)
  }, [])

  const reload = useCallback(
    async (id = data.currentId) => {
      const next = await loadSpec(id)
      const before = JSON.stringify
      const prev = new Map([...data.model.refs.keys()].map((k) => [k, before(findRaw(data, k))]))
      const diff = new Set([...next.model.refs.keys()].filter((k) => prev.get(k) !== before(findRaw(next, k))))
      setChanged(diff)
      setData(next)
      setTimeout(() => setChanged(new Set()), 4000)
    },
    [data],
  )

  useEffect(() => {
    if (data.source !== "api") return
    const es = new EventSource("/api/events")
    es.onopen = () => setLive(true)
    es.onerror = () => setLive(false)
    const refresh = () => void reload()
    es.addEventListener("spec-updated", refresh)
    es.addEventListener("spec-invalid", refresh)
    es.addEventListener("comment-added", refresh)
    return () => es.close()
  }, [data.source, reload])

  const go = useCallback(
    (id: string) => {
      const ref = data.model.refs.get(id)
      if (!ref) return
      setView(ref.view)
      setSelected(id)
      setInspector(true)
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-ref="${CSS.escape(id)}"]`)
        el?.scrollIntoView({ block: "center", behavior: "smooth" })
      })
    },
    [data.model.refs, setView],
  )

  const value = useMemo<Store>(
    () => ({ ...data, view, setView, selected, select: (id: string | null) => { setSelected(id); if (id) setInspector(true) }, go, inspector, setInspector, live, reload: () => reload(), openSpec: (id) => void reload(id), changed }),
    [data, view, setView, selected, go, inspector, live, reload, changed],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

function findRaw(d: Loaded, id: string): unknown {
  const s = d.model.spec
  return (
    s.components.find((x) => x.id === id) ??
    s.stories.find((x) => x.id === id) ??
    s.flows.find((x) => x.id === id) ??
    s.endpoints.find((x) => x.id === id) ??
    s.decisions.find((x) => x.id === id) ??
    s.questions.find((x) => x.id === id) ??
    [...s.data.tables, ...s.data.buckets].find((x) => x.name === id)
  )
}

export function useSpec() {
  const s = useContext(Ctx)
  if (!s) throw new Error("SpecProvider がありません")
  return s
}
