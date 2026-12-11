import { pushPlace } from "./nav"
import { reveal } from "./utils"
import { allBlocks, docHeadings, matchHeading, parseDoc, type DocHeading, type Spec } from "@shinaps/devview-schema"
import type { Model } from "./model"

/**
 * 画面に出す文書。地の文のない文書(データだけ書いたもの)は、データにある種類を一覧で並べた文書を組み立てて出す
 * (画面は文書1枚なので、何も出ないよりは中身が見える方がよい)
 */
export function docText(spec: Spec): string {
  if (spec.doc?.trim()) return spec.doc
  const parts: string[] = []
  const block = (head: string, body: string) => parts.push(`## ${head}\n\n\`\`\`devview ${body}\n\`\`\``)
  if (spec.components.length) block("構成", "components")
  if (spec.review) block("実装レビューの結果", "review")
  if (spec.impacts.length) block("影響", "impacts")
  if (spec.stories.length || spec.flows.length) block("ストーリー", "stories")
  if (spec.endpoints.length) block("API", "api")
  if (spec.data.tables.length || spec.data.buckets.length) block("データ", "data")
  if (spec.decisions.length) block("判断", "decisions")
  if (spec.questions.length) block("未決事項", "questions")
  return parts.join("\n\n")
}

// 見出しの文字・id・自動で足す節の決め方は、check のリンクの確かめと同じものを使う(スキーマに一か所で持つ)
export { ASSUMPTIONS_HEAD, autoSections, QUESTIONS_HEAD } from "@shinaps/devview-schema"

type Head = DocHeading

/**
 * 文書の見出し(右の目次と検索に出す)。並びは画面の [data-heading] の並びと同じ。
 * ビューアが自動で足す節(autoSections)の見出しも、本文に同じ見出しを出すので項目にする。
 * 本文の見出しと目次の href は、どちらもここで決めた id を使う(ブロックごとに決めると、別のブロックにある同じ見出しが同じ id になり、目次と本文の行き先がずれる)。
 * 要素の ID(コンポーネントの api・テーブルの photos・レビューの注目点の R-1 など)とは重ねない
 */
export function outline(model: Pick<Model, "spec" | "refs" | "page" | "pages">): Head[] {
  const { spec, refs } = model
  return docHeadings(spec, parseDoc(docText(spec)), [...refs.keys(), ...(spec.review?.focus.map((f) => f.id) ?? [])], assumptionsEnd(model))
}

/**
 * 前提の置き場所を書かなかったとき、このページの終わりに前提の節を足すか。足すのは最初のページだけで、ほかのページに ```devview assumptions を置いたら足さない
 * (check の見出しの確かめと同じ決め方)
 */
export function assumptionsEnd({ page, pages }: Pick<Model, "page" | "pages">): boolean {
  return page === "" && !pages.some((p) => p.id && parseDoc(p.doc).some((b) => b.type === "assumptions"))
}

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
  reveal(el, "start")
  dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: el.id }))
}

/**
 * 文書のどこかに描かれる手順図の ID。手順図の ID を直接置いたもの、置いたストーリーの手順図、ストーリーの一覧のすべて。
 * データにあっても文書に描かれない手順図は、そこへのリンクを付けても行き先がないので入れない
 */
export function drawnFlows(spec: Spec, flowsOf: (storyId: string) => { id: string }[]): Set<string> {
  const flows = new Set(spec.flows.map((f) => f.id))
  const out = new Set<string>()
  for (const b of allBlocks(parseDoc(docText(spec)))) {
    if (b.type === "list" && b.what === "stories") flows.forEach((id) => out.add(id))
    if (b.type === "embed") for (const id of b.ids) (flows.has(id) ? [{ id }] : flowsOf(id)).forEach((f) => out.add(f.id))
  }
  return out
}

/**
 * 文書に API のカードが出てくる順の API の ID(同じ API が2度出るときは最初の所)。```devview api の一覧はデータの順で並ぶ。
 * 「前の API と同じ経路」を、読み手がすでに見た図を指すように決めるため
 */
export function placedEndpoints(spec: Spec): string[] {
  const ids = new Set(spec.endpoints.map((e) => e.id))
  const out = new Set<string>()
  for (const b of allBlocks(parseDoc(docText(spec)))) {
    if (b.type === "list" && b.what === "api") ids.forEach((id) => out.add(id))
    if (b.type === "embed") for (const id of b.ids) if (ids.has(id)) out.add(id)
  }
  return [...out]
}
