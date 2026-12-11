/**
 * 選んで見る(```select)の、選ばれていない項目の中へ移るための口。
 * 選ばれていない項目は描かないので、チップ・URL の #・検索で移る先(data-ref の要素)が文書にないことがある。
 * 移る側は、行き先が文書になければ revealRef を呼ぶ。行き先を持つ項目の select がその項目に切り替え(同期で描き直す)、true を返す
 */
const REVEAL_EVENT = "devview:reveal"

type Reveal = { id: string; done: boolean }

/** 行き先の ID を持つ、選ばれていない項目へ切り替える。切り替えたら true(呼び手は描き終わるのを待ってから移る) */
export function revealRef(id: string): boolean {
  const detail: Reveal = { id, done: false }
  dispatchEvent(new CustomEvent<Reveal>(REVEAL_EVENT, { detail }))
  return detail.done
}

/** select が、項目ごとの行き先の ID を見て、頼まれた ID を持つ項目を選ぶ。最初に名乗り出た select だけが切り替える */
export function onReveal(pick: (id: string) => boolean): () => void {
  const on = (e: Event) => {
    const d = (e as CustomEvent<Reveal>).detail
    if (!d.done && pick(d.id)) d.done = true
  }
  addEventListener(REVEAL_EVENT, on)
  return () => removeEventListener(REVEAL_EVENT, on)
}

/**
 * 項目を番号で選ばせる口(devview image が、選ばれていない項目の中の図も書き出すため)。el は select の部品の要素([data-select-count])。
 * 選べたら true(同期で描き直す)
 */
const CHOOSE_EVENT = "devview:select-choose"
type Choose = { el: Element; item: number; done: boolean }
export function chooseItem(el: Element, item: number): boolean {
  const detail: Choose = { el, item, done: false }
  dispatchEvent(new CustomEvent<Choose>(CHOOSE_EVENT, { detail }))
  return detail.done
}
export function onChoose(el: () => Element | null, pick: (item: number) => void): () => void {
  const on = (e: Event) => {
    const d = (e as CustomEvent<Choose>).detail
    if (d.done || d.el !== el()) return
    pick(d.item)
    d.done = true
  }
  addEventListener(CHOOSE_EVENT, on)
  return () => removeEventListener(CHOOSE_EVENT, on)
}
