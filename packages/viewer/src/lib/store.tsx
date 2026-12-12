import { land } from "./land"
import { revealRef } from "./select"
import { isOurPlace, pageUrl, placeTop, pushPlace, readingTop, recallSpot, rememberSpot, restorePlace, urlPage, watchPlaces } from "./nav"
import { findHeading, jumpToHeading } from "./doc"
import { docScroller } from "./utils"
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { loadSpec } from "./load"
import { buildModel, pageModel, pathToId, type Loaded, type Model } from "./model"
import type { Spec } from "@shinaps/devview-schema"

/** 文書の中身と読み込み。更新されたときだけ変わる。 */
interface DataStore extends Loaded {
  live: boolean
  openSpec: (id: string) => void
  /** いま描いているページ(最初のページは "")。model はこのページを描く中身(pageModel) */
  page: string
  /** ページを替える(描き替えるだけ。履歴と着地は UIProvider の openPage が受け持つ) */
  setPage: (page: string) => void
}

/**
 * 画面の状態。詳しい中身はすべて文書に最初から出ているので、選択や開閉の状態は持たない。持つのは「ここへ移る」だけ
 */
interface UIStore {
  /** 文書の中のその要素を画面の上端の近くまで送り、光らせてどこへ来たかを示す(land) */
  go: (id: string) => void
  /** go で移動した要素(構成図がそこへ寄せる)。n は同じ要素への再移動を区別する */
  focus: { id: string; n: number } | null
  /** ほかのページへ移る(hash はそのページの要素の ID か見出し)。履歴を積み、ブラウザの「戻る」で元のページの元の位置へ戻れる */
  openPage: (page: string, hash?: string) => void
  /** 履歴を積めない枠(サンドボックスのアーティファクト)で、ページを移ってきたときの戻り先の題。戻れなければ null */
  back: string | null
  goBack: () => void
}

/** 図の中など、UI の文脈を持たない所から「その要素へ移る」を頼む通知の名前。UIProvider が受けて go する */
const GO_EVENT = "devview:go"

/** 文書の中のその要素へ移る(go と同じ)。React の文脈の外や、memo した図の部品から呼べる */
export const goTo = (id: string) => dispatchEvent(new CustomEvent(GO_EVENT, { detail: id }))

/** 構成図の親の箱の「降りる」印から、その親の中身の図へ移るのを頼む通知の名前 */
export const DRILL_EVENT = "devview:drill"
/** 親のコンポーネントの中身の図(```devview <親>)へ移る。同じページなら同じ場所の図へ、ほかのページならそのページへ移ってから着く */
export const drillTo = (id: string) => dispatchEvent(new CustomEvent(DRILL_EVENT, { detail: id }))

/**
 * 図のコンポーネントの影響の札(「I-1 · I-3」)を押したときの受け口。押した所の文字から、どの影響の ID かを決め、その影響のカードへ移る
 * (文の中の [[I-2]] のチップと同じ動き)。押した位置の文字が分からないときは最初の影響へ。図を動かす操作やコンポーネントの選択には渡さない
 */
export function goImpactAt(e: MouseEvent<HTMLElement>) {
  e.stopPropagation()
  const el = e.currentTarget
  const ids = (el.textContent ?? "")
    .split("·")
    .map((t) => t.trim())
    .filter(Boolean)
  if (!ids.length) return
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
  const pos = doc.caretPositionFromPoint?.(e.clientX, e.clientY)
  const range = pos ? undefined : document.caretRangeFromPoint?.(e.clientX, e.clientY)
  const node = pos?.offsetNode ?? range?.startContainer
  const offset = pos?.offset ?? range?.startOffset ?? 0
  let pick = ids[0]
  if (node && el.contains(node) && node.nodeType === Node.TEXT_NODE) {
    // 札の文字の中の何文字目かから、その位置を含む ID を選ぶ
    const before = (node.textContent ?? "").slice(0, offset)
    pick = ids[Math.min(ids.length - 1, before.split("·").length - 1)] ?? pick
  }
  goTo(pick)
}

const DataCtx = createContext<DataStore | null>(null)
/**
 * 直前の更新で変わった要素の ID(構成図の強調表示用)。文書の中身とは別の文脈にする: 保存の直後と4秒後に変わるので、
 * 中身と同じ文脈に入れると、読むだけの部品やその場の構成図(ScopedSpec)まで描き直され、図の配置がやり直される
 */
const NO_CHANGE: ReadonlySet<string> = new Set()
const ChangedCtx = createContext<ReadonlySet<string>>(NO_CHANGE)
const UICtx = createContext<UIStore | null>(null)

export function SpecProvider({ initial, children }: { initial: Loaded; children: ReactNode }) {
  const [data, setData] = useState(initial)
  const [live, setLive] = useState(false)
  // ページは文書の切り替え(UIProvider を作り直す)より上で持つ。描く中身(model)がページで変わるため
  const [page, setPage] = useState(urlPage)
  const [changed, setChanged] = useState<Set<string>>(() => new Set())
  const dataRef = useRef(data)
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    dataRef.current = data
  }, [data])

  // 最後に選ばれた文書。保存の通知で読み直すときも、切り替えの途中なら切り替え先を読む
  const want = useRef(initial.currentId)
  // 読み込みが重なったら、最後に始めたものの結果だけを使う(遅れて返った古い結果で戻さない)
  const seq = useRef(0)
  // 最後に読めた描画。編集の途中で JSON が壊れても、文書を消さずこれを出し続け(誤りは検証結果の印で知らせる)、
  // 直したら同じ位置のまま描き直す。読めた描画が一度もない文書だけ、読めないことを示す空の文書にする
  const lastGood = useRef(initial.validation.spec ? initial : null)
  const reload = useCallback(async (id?: string) => {
    if (id) want.current = id
    const n = ++seq.current
    const loaded = await loadSpec(want.current)
    if (n !== seq.current) return
    if (loaded.validation.spec) lastGood.current = loaded
    const good = lastGood.current
    const next = !loaded.validation.spec && good?.currentId === loaded.currentId ? { ...loaded, model: good.model } : loaded
    const prev = dataRef.current
    // 変わった要素の強調は、同じ文書を読み直したときだけ(別の文書との差は意味がない)
    const before = new Map([...prev.model.refs.keys()].map((k) => [k, JSON.stringify(prev.model.raw.get(k))]))
    const diff = prev.currentId === next.currentId ? new Set([...next.model.refs.keys()].filter((k) => before.get(k) !== JSON.stringify(next.model.raw.get(k)))) : new Set<string>()
    // 別の文書に切り替えたら、その文書の最初のページから
    if (prev.currentId !== next.currentId) setPage("")
    want.current = next.currentId
    dataRef.current = next
    setData(next)
    setChanged(diff)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setChanged(new Set()), 4000)
  }, [])

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  // 開いている文書のファイルで feature.id が変わったら、新しい id で読み直す(古い id のままだと別の文書に切り替わる)
  const onServerEvent = useEffectEvent((ev: MessageEvent<string>) => {
    try {
      const { id, file } = JSON.parse(ev.data) as { id?: string; file?: string }
      const cur = dataRef.current.specs.find((x) => x.id === want.current)
      if (id && file && cur?.file === file) want.current = id
    } catch {
      /* 中身が読めなくても、今の文書を読み直す */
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

  const openSpec = useCallback((id: string) => void reload(id), [reload])

  // 開いている文書を URL の ?doc= に出す(読み直し・共有・ブックマークで同じ文書を開く)。文書が1つなら URL を飾らない。
  // 履歴は積まずに今の項目を書き換える(戻る・進むの履歴は文書の中の移動が使う)。文書を切り替えたら、前の文書の # の行き先は捨てる
  const shownId = useRef(data.currentId)
  useEffect(() => {
    const switched = shownId.current !== data.currentId
    shownId.current = data.currentId
    const url = new URL(location.href)
    const had = url.searchParams.get("doc")
    if (had === data.currentId || (data.specs.length < 2 && !had)) return
    url.searchParams.set("doc", data.currentId)
    if (switched) {
      url.hash = ""
      url.searchParams.delete("page")
    }
    try {
      history.replaceState(history.state, "", url)
    } catch {
      /* サンドボックスの枠や file:// では URL を書き換えられない。表示はそのまま続ける */
    }
  }, [data.currentId, data.specs.length])

  // ない名前のページ(URL を手で書いた・ページを消した)は最初のページを描く
  const shown = data.model.pages.some((p) => p.id === page) ? page : ""
  const value = useMemo<DataStore>(() => ({ ...data, model: pageModel(data.model, shown), live, openSpec, page: shown, setPage }), [data, shown, live, openSpec])
  return (
    <DataCtx.Provider value={value}>
      <ChangedCtx.Provider value={changed}>
        {/* 構成図の寄せ先は文書ごとのもの。文書を切り替えたら作り直し、前の文書の要素IDを引きずらない */}
        <UIProvider key={data.currentId}>{children}</UIProvider>
      </ChangedCtx.Provider>
    </DataCtx.Provider>
  )
}

function UIProvider({ children }: { children: ReactNode }) {
  const [focus, setFocus] = useState<UIStore["focus"]>(null)
  const { model, page, setPage, currentId } = useSpecData()
  // 文書の id は変わらない(文書を切り替えたら UIProvider ごと作り直す)
  const now = useRef({ model, page, id: currentId })
  useEffect(() => {
    now.current = { model, page, id: currentId }
  }, [model, page, currentId])
  // ページを替えた後、描き終えてから行う着地(# の行き先・降りる先の図・「戻る」で覚えていた位置)
  const pending = useRef<{ hash?: string; drill?: string; top?: number; focus?: boolean } | null>(null)
  // 履歴を積めない枠でのページの移動の記録(戻り先のページと位置)。積めた枠ではブラウザの「戻る」を使うので空のまま
  const [memory, setMemory] = useState<{ page: string; top: number }[]>([])

  // 履歴を積まずに移る(開いたときの # と、「戻る」「進む」で位置を覚えていない項目へ)
  const move = useCallback((id: string) => {
    setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }))
    const find = () => document.querySelector(`main [data-ref="${CSS.escape(id)}"]`)
    // 行き先が選んで見るの選ばれていない項目の中なら、その項目に切り替えてから移る。
    // 図(構成図など)の中の要素は配置を終えてから現れるので、現れるまで待つ(数秒で打ち切る)
    let left = find() || !revealRef(id) ? 0 : 180
    const look = () => {
      const el = find()
      if (el || left-- <= 0) land(el)
      else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, [])
  /**
   * 要素の ID か見出しへ移る。要素の ID を先に見る(#E-2 の行き先を変えない)。要素でなければ見出しの id か見出しの文字として探す。
   * push は履歴を積むか(同じページの中のリンクから)。開いたときの # や、ページを替えた後の着地では積まない
   */
  const toHash = useCallback(
    (h: string, push = false) =>
      requestAnimationFrame(() => {
        const heading = !document.querySelector(`main [data-ref="${CSS.escape(h)}"]`) && findHeading(h)
        if (heading) jumpToHeading(heading, push)
        else move(h)
      }),
    [move],
  )
  /** ページを替える。履歴を積めたらブラウザの「戻る」で、積めない枠ではメモリの記録と「←」のボタンで戻る */
  const openPage = useCallback(
    (to: string, hash?: string, drill?: string) => {
      const cur = now.current.page
      if (to === cur) {
        // 同じページの中で降りるときも履歴を積む(「戻る」で降りる前の図の位置へ戻る。積まないと「戻る」で文書から出る)
        if (drill) pushPlace()
        return void (drill ? landDrill(drill) : hash ? toHash(hash, true) : docScroller().box.scrollTo({ top: 0 }))
      }
      const top = docScroller().box.scrollTop
      if (!pushPlace(hash, to)) setMemory((m) => [...m, { page: cur, top }])
      pending.current = { hash, drill }
      setPage(to)
    },
    [setPage, toHash],
  )
  const memoryRef = useRef(memory)
  useEffect(() => {
    memoryRef.current = memory
  }, [memory])
  const goBack = useCallback(() => {
    const last = memoryRef.current.at(-1)
    if (!last) return
    setMemory((m) => m.slice(0, -1))
    pending.current = { top: last.top }
    setPage(last.page)
  }, [setPage])
  // 押して移るときは、飛ぶ前の位置を履歴に残し、URL の # を移った先の ID にする。今のページになければ、その要素を置いたページへ移ってから着く
  const go = useCallback(
    (id: string) => {
      if (document.querySelector(`main [data-ref="${CSS.escape(id)}"]`) || revealRef(id)) pushPlace(id)
      else {
        const at = now.current.model.placements.get(id)
        if (at !== undefined && at !== now.current.page) return openPage(at, id)
      }
      move(id)
    },
    [move, openPage],
  )

  useEffect(() => {
    const on = (e: Event) => go((e as CustomEvent<string>).detail)
    const onDrill = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      const at = now.current.model.drills.get(id)
      if (at !== undefined) openPage(at, undefined, id)
    }
    addEventListener(GO_EVENT, on)
    addEventListener(DRILL_EVENT, onDrill)
    return () => {
      removeEventListener(GO_EVENT, on)
      removeEventListener(DRILL_EVENT, onDrill)
    }
  }, [go, openPage])

  // ページを替えて描き終えたら、頼まれた所へ着く。何も頼まれていなければページの頭から
  useEffect(() => {
    const p = pending.current
    pending.current = null
    if (!p) return
    if (p.focus) focusArticle()
    if (p.top !== undefined) return restoreTop(p.top)
    docScroller().box.scrollTo({ top: 0 })
    if (p.drill) landDrill(p.drill)
    else if (p.hash) afterSettle(() => toHash(p.hash!))
  }, [page, toHash])

  // #E-2 のような要素の ID で、文書の中のその要素へ移れる(レビューの指摘や文書の中のリンクで場所を指す用)
  const onHash = useEffectEvent(() => {
    let h = location.hash.slice(1)
    try {
      h = decodeURIComponent(h)
    } catch {
      /* 手で書いた不正なエンコードはそのまま使う */
    }
    if (h) toHash(h)
  })
  /** 「戻る」「進む」で別のページの項目に着いたら、そのページを描いてから、覚えていた位置(なければ # の行き先)へ */
  const onPageMove = useEffectEvent((state: unknown): boolean => {
    const to = urlPage()
    if (to === now.current.page || !now.current.model.pages.some((p) => p.id === to)) return false
    let h = location.hash.slice(1)
    try {
      h = decodeURIComponent(h)
    } catch {
      /* そのまま */
    }
    pending.current = { top: placeTop(state), hash: h || undefined }
    if (pending.current.top === undefined) delete pending.current.top
    setPage(to)
    return true
  })
  /**
   * 開いたときの位置: 再読み込み・戻ってきた項目ならその項目で最後に見ていた位置、# で来たら # の行き先、
   * どちらでもなければ開き直しとして、この文書で最後に読んでいた所(中身が変わっていれば頭から)
   */
  const onOpen = useEffectEvent(() => {
    // # で来たときも、フォーカスを置くのは最初に開いたときだけ(後で文書を切り替えたときに置かない)
    const first = !focusedOnce
    focusedOnce = true
    const reading = readingTop(currentId, page)
    const spot = reading === undefined && !location.hash ? recallSpot(currentId, docSig(model)) : undefined
    if (reading !== undefined) afterSettle(() => restoreTop(reading))
    else if (location.hash) return onHash()
    else if (spot && spot.page === page) afterSettle(() => restoreTop(spot.top))
    // 読んでいたのがほかのページなら、URL でページを選んで開いたのでないときだけ、そのページへ移ってから戻す(履歴は積まない)
    else if (spot && !new URL(location.href).searchParams.has("page") && model.pages.some((x) => x.id === spot.page)) {
      try {
        history.replaceState(history.state, "", pageUrl(spot.page))
      } catch {
        /* URL を書き換えられない枠でも、ページは移る */
      }
      // 本文はページごとに作り直すので、フォーカスは移った先のページの本文に置く
      pending.current = { top: spot.top, focus: first }
      return setPage(spot.page)
    }
    if (first) focusArticle()
  })
  useEffect(() => {
    // 「戻る」「進む」: 位置を覚えている項目ならそこへすぐ移る。覚えていなければ # の行き先へ(履歴は積まない)
    const onPop = (e: PopStateEvent) => {
      if (onPageMove(e.state)) return
      if (!restorePlace(e.state) && isOurPlace(e.state)) onHash()
    }
    // # だけが変わったとき(手で書き換えた・# のリンク)。履歴を行き来したときも popstate の後に来るので、ビューアの項目なら popstate で済んでいる
    const onHashChange = () => {
      if (!isOurPlace(history.state)) onHash()
    }
    onOpen()
    const unwatch = watchPlaces((top) => rememberSpot(now.current.id, docSig(now.current.model), now.current.page, top))
    addEventListener("popstate", onPop)
    addEventListener("hashchange", onHashChange)
    return () => {
      unwatch()
      removeEventListener("popstate", onPop)
      removeEventListener("hashchange", onHashChange)
    }
  }, [])

  const back = memory.length ? (model.pages.find((p) => p.id === memory.at(-1)!.page)?.title ?? null) : null
  const value = useMemo<UIStore>(() => ({ go, focus, openPage, back, goBack }), [go, focus, openPage, back, goBack])
  return <UICtx.Provider value={value}>{children}</UICtx.Provider>
}

/** 文書の中身の手がかり(全ページの文書とデータ)。開き直したとき、読んでいた位置がまだ同じ所を指すかを見分ける */
const sigs = new WeakMap<Model["pages"], string>()
function docSig(model: Model): string {
  let sig = sigs.get(model.pages)
  if (sig === undefined) {
    const text = JSON.stringify({ ...model.spec, doc: model.pages[0]?.doc })
    // FNV-1a。読み手の手元で見分けるだけなので、短く速いものでよい
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    sigs.set(model.pages, (sig = `${text.length}:${(h >>> 0).toString(36)}`))
  }
  return sig
}

let focusedOnce = false
/**
 * 開いた直後に本文へフォーカスを置く(PageDown・Space・矢印キーで、すぐ本文を送れるように。フォーカスがどこにもないと、キーは動かない外のページに行く)。
 * 最初に開いたときだけ呼ぶ(文書の切り替えでは動かさない。UIProvider の onOpen)。ほかの所へフォーカスが行っているときと、埋め込みの枠の中(置いたページの入力欄などからフォーカスを奪う)では置かない。
 * 置いても位置は動かさず、輪郭も出さない(読み手が選んだのではない)。tabindex は「本文へ」のリンクと同じく、離れたら外す
 */
function focusArticle() {
  try {
    if (window.self !== window.top) return
  } catch {
    return
  }
  // 本文は図の部品の読み込みを待って描かれることがあるので、現れるまで待つ(3秒まで)
  let left = 180
  const step = () => {
    if (document.activeElement && document.activeElement !== document.body) return
    const a = document.querySelector<HTMLElement>("main article")
    if (!a) return void (left-- > 0 && requestAnimationFrame(step))
    a.tabIndex = -1
    a.addEventListener("blur", () => a.removeAttribute("tabindex"), { once: true })
    a.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }
  step()
}

/**
 * ほかのページから「戻る」で着いたときの位置へ送る。図の配置は描いた後に非同期で決まり、着いた直後のページはまだ背が低いので、
 * 一度で送ると位置が頭の側に縮められる。その位置まで送れるだけの高さになるまで(3秒まで)待って送り直す
 */
function restoreTop(top: number) {
  let left = 180
  const step = () => {
    const { box } = docScroller()
    box.scrollTo({ top, behavior: "auto" })
    if (Math.abs(box.scrollTop - top) > 1 && left-- > 0) requestAnimationFrame(step)
  }
  step()
}

/**
 * 替えたページの高さが落ち着いてから(図の配置は非同期で、描いた直後のページは短い)fn を呼ぶ。
 * 短いうちに見出しへ送ると、送れる所までで止まり、図が組み上がった後に見出しが画面の下に残る。
 * 本文の高さが数フレーム続けて変わらなければ落ち着いたとみなし、どんなに長くても 3 秒で打ち切る
 */
function afterSettle(fn: () => void) {
  let left = 180
  let last = -1
  let still = 0
  const step = () => {
    const h = docScroller().box.scrollHeight
    still = h === last ? still + 1 : 0
    last = h
    if (still >= 6 || left-- <= 0) fn()
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/** 親の中身の図(```devview <親>)へ着く。図は配置を終えてから現れるので、現れるまで待つ */
function landDrill(id: string) {
  let left = 180
  const look = () => {
    // 光らせるのは中の部品の枠(包みの箱は角が丸くないので、輪の角が部品の丸い角からはみ出す)
    const el = document.querySelector(`main [data-drill="${CSS.escape(id)}"] > *`)
    if (el || left-- <= 0) land(el)
    else requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

/**
 * 文書の中にその場で書いた構成図のように、データとは別の1枚の図を描くときに、その中だけデータを差し替える。
 * 部品はそのデータを読むので、図の部品に手を入れずに同じ描き方を使える
 */
/**
 * その場の構成図の中身。同じ spec なら、作り直した部品(開くたびに描く添付の図のモーダル・縮図の吹き出し)でも同じ中身を使う
 * (中身が同じものなら、構成図はその配置の結果を使い回せる。ArchCanvas の layoutOnce)
 */
const scopedModels = new WeakMap<Spec, Model>()
const scopedModel = (spec: Spec) => {
  let m = scopedModels.get(spec)
  if (!m) scopedModels.set(spec, (m = buildModel(spec)))
  return m
}

export function ScopedSpec({ spec, children }: { spec: Spec; children: ReactNode }) {
  const outer = useSpecData()
  // 組み立てた中身は spec だけから決める(外の文脈が接続の切り替えなどで変わっても、新しい中身を作らない。作ると図の配置がやり直される)
  const model = useMemo(() => scopedModel(spec), [spec])
  const value = useMemo(() => ({ ...outer, model }), [outer, model])
  // 差し替えた図は文書のデータとは別の1枚なので、保存で変わった要素の強調は付けない
  return (
    <DataCtx.Provider value={value}>
      <ChangedCtx.Provider value={NO_CHANGE}>{children}</ChangedCtx.Provider>
    </DataCtx.Provider>
  )
}

/** 直前の更新で変わった要素の ID(ChangedCtx) */
export const useChanged = () => useContext(ChangedCtx)

/** 文書の中身だけを使うときはこちら(移動で描き直さない) */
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

/** 検証の指摘を、画面に出す形(重さと、移れる要素)にしたもの */
type ShownIssue = { message: string; path: string; tone: "error" | "warn"; id?: string; key: string }

/** 検証のエラーと警告を1つのリストにする(トップバーの検証結果で使う) */
export function useIssues(): ShownIssue[] {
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
