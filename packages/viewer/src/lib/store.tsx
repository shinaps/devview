import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react"
import { loadSpec } from "./load"
import { findRaw, pathToId, VIEWS, type Loaded, type View } from "./model"

/** スペックの中身と読み込み。更新されたときだけ変わる。 */
interface DataStore extends Loaded {
  live: boolean
  reload: () => Promise<void>
  openSpec: (id: string) => void
  /** 直前の更新で変わった要素のID(強調表示用) */
  changed: Set<string>
}

export interface SelectOptions {
  /** false ならインスペクタを開かない(詳細がその場に出ているビュー用) */
  inspector?: boolean
}

/** 画面の状態。選択やビューの切り替えで変わる。 */
interface UIStore {
  view: View
  setView: (v: View) => void
  selected: string | null
  select: (id: string | null, opts?: SelectOptions) => void
  /** 要素のビューへ移動して選択する */
  go: (id: string) => void
  /** go で移動した要素(構成図がそこへ寄せる)。n は同じ要素への再移動を区別する */
  focus: { id: string; n: number } | null
  inspector: boolean
}

const DataCtx = createContext<DataStore | null>(null)
const UICtx = createContext<UIStore | null>(null)

const viewFromHash = (): View => {
  const h = location.hash.slice(1)
  // フローのビューはストーリーにまとめた。前に共有された #flows のリンクはストーリーで開く
  if (h === "flows") return "stories"
  return VIEWS.includes(h as View) ? (h as View) : "overview"
}

export function SpecProvider({ initial, children }: { initial: Loaded; children: ReactNode }) {
  const [data, setData] = useState(initial)
  const [live, setLive] = useState(false)
  const [changed, setChanged] = useState<Set<string>>(() => new Set())
  const dataRef = useRef(data)
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    dataRef.current = data
  }, [data])

  // 最後に選ばれたスペック。保存の通知で読み直すときも、切り替えの途中なら切り替え先を読む
  const want = useRef(initial.currentId)
  // 読み込みが重なったら、最後に始めたものの結果だけを使う(遅れて返った古い結果で戻さない)
  const seq = useRef(0)
  const reload = useCallback(async (id?: string) => {
    if (id) want.current = id
    const n = ++seq.current
    const next = await loadSpec(want.current)
    if (n !== seq.current) return
    const prev = dataRef.current
    // 変わった要素の強調は、同じスペックを読み直したときだけ(別のスペックとの差は意味がない)
    const before = new Map([...prev.model.refs.keys()].map((k) => [k, JSON.stringify(findRaw(prev.model, k))]))
    const diff =
      prev.currentId === next.currentId ? new Set([...next.model.refs.keys()].filter((k) => before.get(k) !== JSON.stringify(findRaw(next.model, k)))) : new Set<string>()
    want.current = next.currentId
    dataRef.current = next
    setData(next)
    setChanged(diff)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setChanged(new Set()), 4000)
  }, [])

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  // 開いているスペックのファイルで feature.id が変わったら、新しい id で読み直す(古い id のままだと別のスペックに切り替わる)
  const onServerEvent = useEffectEvent((ev: MessageEvent<string>) => {
    try {
      const { id, file } = JSON.parse(ev.data) as { id?: string; file?: string }
      const cur = dataRef.current.specs.find((x) => x.id === want.current)
      if (id && file && cur?.file === file) want.current = id
    } catch {
      /* 中身が読めなくても、今のスペックを読み直す */
    }
    void reload()
  })

  useEffect(() => {
    if (data.source !== "api") return
    const es = new EventSource("/api/events")
    es.onopen = () => setLive(true)
    es.onerror = () => setLive(false)
    const refresh = (ev: MessageEvent<string>) => onServerEvent(ev)
    es.addEventListener("spec-updated", refresh as EventListener)
    es.addEventListener("spec-invalid", refresh as EventListener)
    return () => es.close()
  }, [data.source])

  const reloadCurrent = useCallback(() => reload(), [reload])
  const openSpec = useCallback((id: string) => void reload(id), [reload])

  const value = useMemo<DataStore>(() => ({ ...data, live, reload: reloadCurrent, openSpec, changed }), [data, live, reloadCurrent, openSpec, changed])
  return (
    <DataCtx.Provider value={value}>
      {/* 選択・履歴・構成図の寄せ先はスペックごとのもの。スペックを切り替えたら作り直し、前のスペックの要素IDを引きずらない */}
      <UIProvider key={data.currentId}>{children}</UIProvider>
    </DataCtx.Provider>
  )
}

function UIProvider({ children }: { children: ReactNode }) {
  const { model } = useSpecData()
  const [view, setViewState] = useState<View>(viewFromHash)
  const [selected, setSelected] = useState<string | null>(null)
  const [inspector, setInspector] = useState(true)
  const [focus, setFocus] = useState<UIStore["focus"]>(null)


  const setView = useCallback((v: View) => {
    if (location.hash.slice(1) !== v) location.hash = v
    setViewState(v)
  }, [])

  const select = useCallback((id: string | null, opts?: SelectOptions) => {
    setSelected(id)
    if (id) setInspector(opts?.inspector !== false)
  }, [])

  const go = useCallback(
    (id: string) => {
      const ref = model.refs.get(id)
      if (!ref) return
      setView(ref.view)
      setSelected(id)
      setInspector(ref.view !== "api")
      setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }))
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-ref="${CSS.escape(id)}"]`)
        el?.scrollIntoView({ block: "center", behavior: "smooth" })
      })
    },
    [model.refs, setView],
  )

  // #stories のようなビュー名に加えて、#E-2 のような要素のIDでも開ける(レビューの指摘で場所を指すリンク用)
  const onHash = useEffectEvent(() => {
    // ビュー名を先に見る。部品の id がビュー名と同じ(api など)でも、ビューの切り替えで書いた #api を要素と取り違えない
    let h = location.hash.slice(1)
    try {
      h = decodeURIComponent(h)
    } catch {
      /* 手で書いた不正なエンコードはそのまま使う */
    }
    if (h !== "flows" && !VIEWS.includes(h as View) && model.refs.has(h)) go(h)
    else setViewState(viewFromHash())
  })
  useEffect(() => {
    const on = () => onHash()
    on()
    addEventListener("hashchange", on)
    return () => removeEventListener("hashchange", on)
  }, [])

  const value = useMemo<UIStore>(() => ({ view, setView, selected, select, go, focus, inspector }), [view, setView, selected, select, go, focus, inspector])
  return <UICtx.Provider value={value}>{children}</UICtx.Provider>
}

/** スペックの中身だけを使うときはこちら(選択が変わっても描き直さない) */
export function useSpecData() {
  const s = useContext(DataCtx)
  if (!s) throw new Error("SpecProvider がありません")
  return s
}

export function useUI() {
  const s = useContext(UICtx)
  if (!s) throw new Error("SpecProvider がありません")
  return s
}

export type Issue = { message: string; path: string; tone: "error" | "warn"; id?: string; key: string }

/** 検証のエラーと警告を1つのリストにする(トップバーの検証結果で使う) */
export function useIssues(): Issue[] {
  const { validation, model } = useSpecData()
  return useMemo(
    () =>
      [...validation.errors.map((x) => ({ ...x, tone: "error" as const })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" as const }))].map((x) => ({
        message: x.message,
        path: x.path,
        tone: x.tone,
        id: pathToId(model.spec, x.path),
        key: `${x.tone}:${x.path}:${x.message}`,
      })),
    [validation, model.spec],
  )
}
