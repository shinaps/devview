import { docScroller } from "./utils"

/**
 * 文書の中で飛ぶ(チップ・目次・リンク・検索)たびに、ブラウザの履歴を1つ積む。「戻る」で飛ぶ前の位置へ、「進む」で飛んだ先へ戻れるように
 * (積まないと、「戻る」で文書そのものから出てしまう)。履歴の state には、その項目で最後に見ていた本文のスクロールの位置を持つ。
 * サンドボックスの枠(claude.ai のアーティファクトなど)では履歴の書き換えが拒まれることがある。そのときは履歴を積まず、今までどおり飛ぶだけにする
 */
type Place = { devview: { top?: number } }

const placeOf = (state: unknown): Place["devview"] | undefined => (state && typeof state === "object" && "devview" in state ? (state as Place).devview : undefined)

/** いまの履歴の項目に、本文のスクロールの位置を書き込む */
function saveTop() {
  try {
    history.replaceState({ ...(history.state ?? {}), devview: { top: docScroller().box.scrollTop } } satisfies Place, "")
  } catch {
    /* 書き換えられない枠では、位置を覚えない */
  }
}

/**
 * 飛ぶ前に呼ぶ。いまの位置を今の項目に残し、飛び先の項目を積む。id を渡すと URL の # をそれにする(そのまま URL を渡せば、相手も同じ所を開ける)。
 * 同じ # へもう一度飛ぶときは積まない(同じチップを何度押しても、「戻る」が同じ所で足踏みしないように)
 */
export function pushPlace(id?: string) {
  const hash = id === undefined ? undefined : `#${id}`
  if (hash !== undefined && safeDecode(location.hash) === hash) return
  saveTop()
  try {
    history.pushState({ devview: {} } satisfies Place, "", hash)
  } catch {
    // 積めない枠でも、URL の # だけは飛び先にしておく(書き換えも拒まれたら何もしない)
    try {
      if (hash) history.replaceState(history.state, "", hash)
    } catch {
      /* 履歴も URL も触れない枠では、飛ぶだけ */
    }
  }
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
 * 本文を自分でスクロールし終えるたびに、いまの項目の位置を書き直す(「進む」で戻ってきたときも、離れたときの位置に戻すため)。
 * ブラウザの自動の位置の復元は切る(広い画面で動くのはページではなく <main> なので、ブラウザの復元はこちらの復元とずれる)
 */
export function watchPlaces(): () => void {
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
    timer = setTimeout(saveTop, 150)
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
