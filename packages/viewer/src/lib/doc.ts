import { pushPlace } from "./nav"
import { arrive } from "./land"
import { matchHeading } from "@shinaps/devview-schema"

// 見出しの文字・id・自動で足す節の決め方は、check のリンクの確かめと同じものを使う(スキーマに一か所で持つ)
export { ASSUMPTIONS_HEAD, autoSections, QUESTIONS_HEAD } from "@shinaps/devview-schema"

// 本文と見出しの決め方は、描かずに図を求める処理(lib/figures)と同じものを使う
export { assumptionsEnd, docText, outline, pageHeadings } from "./outline"

/**
 * リンクの行き先(# の後ろ)に当たる見出し。照らし方は check と同じ(matchHeading)。
 * 見出しの文字は data-heading-text(書いた文字)で比べる。画面の文字ではチップが要素の名前で出るので、書いた ID と合わない
 */
export function findHeading(target: string): HTMLElement | undefined {
  const hs = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  return matchHeading(
    hs.map((el) => ({ el, id: el.id, text: el.dataset.headingText ?? el.textContent ?? "" })),
    target,
  )?.el
}

/** 見出しへ送ったことを目次に知らせる通知の名前。目次はスクロールの位置から推さず、送った見出しを現在地にする */
export const JUMP_EVENT = "devview:jump"

/**
 * 見出しへ送る(目次・検索・文書の中のリンク・開いたときの URL の # から)。目次の現在地を送った見出しに合わせ、URL の # もその見出しにする
 *(そのまま URL を渡せば、相手も同じ見出しを開ける)。文書の終わりの短い節は画面の上端まで届かないので、現在地はスクロールの位置では決められない。
 * push は履歴を積むか(pushPlace)。開いたときの # や「戻る」「進む」で送るときは積まず、# を見出しの id に書き換えるだけ
 */
/**
 * キーボードで見出しへ送ったとき(目次の項目・文書の中のリンクを Enter で押したとき)は、着いた見出しへフォーカスも移す
 *(ブラウザの # のリンクと同じく、そこから Tab で節の中へ進め、Shift+F10 で節を画像にするメニューを開ける)。マウスで押したときは移さない
 */
export function focusHeading(target: number | HTMLElement | undefined) {
  const el = typeof target === "number" ? document.querySelectorAll<HTMLElement>("main article [data-heading]")[target] : target
  if (!el) return
  if (!el.hasAttribute("tabindex")) {
    el.tabIndex = -1
    el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true })
  }
  el.focus({ preventScroll: true })
}

export function jumpToHeading(target: number | HTMLElement | undefined, push = true) {
  const el = typeof target === "number" ? document.querySelectorAll<HTMLElement>("main article [data-heading]")[target] : target
  if (!el) return
  if (push) pushPlace(el.id)
  else
    try {
      // hashchange を起こさない書き換え(起こすと、もう一度同じ所へ送り直す)。サンドボックスの枠では拒まれることがあるが、送るのには関わらない
      history.replaceState(history.state, "", `#${el.id}`)
    } catch {
      /* URL を書き換えられなくても、見出しへは送れている */
    }
  arrive(el)
  dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: el.id }))
}
