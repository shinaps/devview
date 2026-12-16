import type { Loaded } from "./model"
import { storage } from "./storage"
import { docScroller } from "./utils"

/**
 * 文書の中で飛ぶ(チップ・目次・リンク・検索)たびに、ブラウザの履歴を1つ積む。「戻る」で飛ぶ前の位置へ、「進む」で飛んだ先へ戻れるように
 * (積まないと、「戻る」で文書そのものから出てしまう)。履歴の state には、その項目で最後に見ていた本文のスクロールの位置を持つ。
 * サンドボックスの枠(claude.ai のアーティファクトなど)では履歴の書き換えが拒まれることがある。そのときは履歴を積まず、今までどおり飛ぶだけにする
 */
type Place = { devview: { top?: number; doc?: string; page?: string } }

const placeOf = (state: unknown): Place["devview"] | undefined => (state && typeof state === "object" && "devview" in state ? (state as Place).devview : undefined)

/**
 * いまの履歴の項目に、本文のスクロールの位置を書き込む。どの文書のどのページの位置かも添える
 * (保存で文書が入れ替わったときに、前の文書の位置を次の文書に当てないため)
 */
function saveTop(): Place["devview"] {
  const a = document.querySelector<HTMLElement>("main article[data-doc-id]")
  const place = { top: docScroller().box.scrollTop, doc: a?.dataset.docId, page: a?.dataset.page }
  try {
    history.replaceState({ ...(history.state ?? {}), devview: place } satisfies Place, "")
  } catch {
    /* 書き換えられない枠では、位置を覚えない */
  }
  return place
}

/**
 * 飛ぶ前に呼ぶ。いまの位置を今の項目に残し、飛び先の項目を積む。id を渡すと URL の # をそれにする(そのまま URL を渡せば、相手も同じ所を開ける)。
 * 同じ # へもう一度飛ぶときは積まない(同じチップを何度押しても、「戻る」が同じ所で足踏みしないように)。
 * page を渡すとほかのページへ移る項目にし、URL の ?page= をそのページにする(最初のページ "" なら外す)。
 * 履歴を積めたら true。サンドボックスの枠などで積めなければ false(呼び手はページの移動をメモリに覚え、戻るボタンを出す)
 */
export function pushPlace(id?: string, page?: string): boolean {
  const hash = id === undefined ? undefined : `#${id}`
  if (page === undefined && hash !== undefined && safeDecode(location.hash) === hash) return true
  return pushUrl(page === undefined ? hash : pageUrl(page, id))
}

export function pushUrl(url?: string): boolean {
  saveTop()
  try {
    history.pushState({ devview: {} } satisfies Place, "", url)
    return true
  } catch {
    // 積めない枠でも、URL の # だけは飛び先にしておく(書き換えも拒まれたら何もしない)
    try {
      if (url) history.replaceState(history.state, "", url)
    } catch {
      /* 履歴も URL も触れない枠では、飛ぶだけ */
    }
    return false
  }
}

/** そのページ(と # の行き先)を開く URL。いまの URL の ?doc= などはそのまま */
export function pageUrl(page: string, id?: string, data?: Pick<Loaded, "currentId" | "specs" | "guide">): string {
  const url = new URL(location.href)
  // 文書を切り替えた直後は履歴への反映より先にリンクが描画される。別タブにも表示中の文書を渡す。
  if (data && (data.specs.length > 1 || data.guide || url.searchParams.has("doc"))) {
    url.searchParams.set("doc", data.currentId)
  }
  url.searchParams.delete("part")
  url.searchParams.delete("example")
  if (page) url.searchParams.set("page", page)
  else url.searchParams.delete("page")
  url.hash = id ? `#${id}` : ""
  return url.href
}

/** URL の ?page=(なければ最初のページ "") */
export const urlPage = () => {
  const params = new URL(location.href).searchParams
  return params.get("page") ?? params.get("part") ?? ""
}

/** 「戻る」「進む」で着いた項目の、覚えている本文のスクロールの位置 */
export const placeTop = (state: unknown): number | undefined => placeOf(state)?.top

/** 再読み込み・戻ってきたいまの項目に、その文書のそのページで最後に見ていた位置があればそれ(ほかの文書・ページの位置は使わない) */
export function readingTop(doc: string, page: string): number | undefined {
  const p = placeOf(history.state)
  return p && p.doc === doc && (p.page ?? "") === page ? p.top : undefined
}

/**
 * 開き直したときのための、文書ごとの最後に読んでいた所(localStorage)。sig は文書の中身の手がかりで、中身が変わったら位置は意味を失うので使わない。
 * 文書が増えても膨らまないよう、新しいものから SPOTS_MAX 件だけ残す
 */
type Spot = { page: string; top: number; sig: string; at: number }
const SPOTS_KEY = "devview:spots"
const SPOTS_MAX = 50
const spots = (): Record<string, Spot> => {
  try {
    return JSON.parse(storage.getItem(SPOTS_KEY) ?? "{}") ?? {}
  } catch {
    return {}
  }
}
export function rememberSpot(doc: string, sig: string, page: string, top: number) {
  const all = { ...spots(), [doc]: { page, top, sig, at: Date.now() } }
  const kept = Object.fromEntries(
    Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, SPOTS_MAX),
  )
  try {
    storage.setItem(SPOTS_KEY, JSON.stringify(kept))
  } catch {
    /* 保存先がいっぱいでも、読むのは続けられる */
  }
}
export function recallSpot(doc: string, sig: string): { page: string; top: number } | undefined {
  const s = spots()[doc]
  return s && s.sig === sig ? { page: s.page, top: s.top } : undefined
}

export const renderedRef = (id: string) => document.querySelector(`main [data-ref="${CSS.escape(id)}"]`)

export function readerUrl(reader: string, page: string, id?: string) {
  const url = new URL(reader, location.href)
  url.searchParams.delete("part")
  url.searchParams.delete("example")
  if (page) url.searchParams.set("page", page)
  url.hash = id ?? ""
  return url.href
}

/**
 * その節・要素を開く URL(いまの URL の # をその id にしたもの)。相手もそのまま開ける所で開いているときだけ返す:
 * file:// は相手の手元にないパスになり、埋め込みの枠の中の URL は読み手に見えている URL ではない(枠を置いたページのもの)ので返さない。
 * page を渡すと ?page= をそのページにする(ほかのページに置いた要素のチップから写したとき。開いたときの # はいまのページの中だけを探す)
 */
export function shareUrl(id: string, page?: string, reader?: string): string | undefined {
  if (!/^https?:$/.test(location.protocol)) return undefined
  try {
    if (window.self !== window.top) return undefined
  } catch {
    return undefined
  }
  // 見本固有の要素はその見本で開く。見本にない参照先だけ、クリックと同じく全文に移す。
  if (reader && !renderedRef(id)) return readerUrl(reader, page ?? "", id)
  if (page !== undefined) return pageUrl(page, id)
  const url = new URL(location.href)
  url.hash = id
  return url.href
}

const safeDecode = (h: string) => {
  try {
    return decodeURIComponent(h)
  } catch {
    return h
  }
}

/**
 * 「戻る」「進む」で着いた項目の位置へ移る(すぐ移る。なめらかに送ると、どこへ戻ったのかが分かりにくい)。
 * 位置を覚えている項目なら true。覚えていない項目(手で # を書き換えた・位置を書く前に離れた)は false を返し、呼び手が # の行き先へ送る
 */
export function restorePlace(state: unknown): boolean {
  const top = placeOf(state)?.top
  if (typeof top !== "number") return false
  docScroller().box.scrollTo({ top, behavior: "auto" })
  return true
}

/** 履歴の項目が、ビューアの積んだもの(か位置を書き込んだもの)か。hashchange の重ね受けを見分ける */
export const isOurPlace = (state: unknown) => placeOf(state) !== undefined

/**
 * 本文を自分でスクロールし終えるたびに、いまの項目の位置を書き直す(「進む」で戻ってきたとき・再読み込みしたときも、離れたときの位置に戻すため)。
 * onSave には書いた位置を渡す(開き直したときのために、文書ごとにも覚える)。
 * ブラウザの自動の位置の復元は切る(広い画面で動くのはページではなく <main> なので、ブラウザの復元はこちらの復元とずれる)
 */
export function watchPlaces(onSave?: (top: number) => void): () => void {
  try {
    history.scrollRestoration = "manual"
  } catch {
    /* 変えられない枠では、ブラウザに任せる */
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const on = (e: Event) => {
    const { box } = docScroller()
    if (e.target !== box && !(e.target === document && box === document.scrollingElement)) return
    // 履歴の書き換えは短い間に何度も呼ぶとブラウザに止められるので、まとめて書く
    clearTimeout(timer)
    timer = setTimeout(() => onSave?.(saveTop().top ?? 0), 150)
  }
  // 「戻る」「進む」の後に、離れた項目の位置を書きかけていたら捨てる(着いた項目に前の項目の位置を書かない)
  const drop = () => clearTimeout(timer)
  document.addEventListener("scrollend", on, { passive: true, capture: true })
  addEventListener("popstate", drop, true)
  return () => {
    clearTimeout(timer)
    document.removeEventListener("scrollend", on, { capture: true })
    removeEventListener("popstate", drop, true)
  }
}
