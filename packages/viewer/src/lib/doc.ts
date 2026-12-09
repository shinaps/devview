import { reveal } from "./utils"
import { parseDoc, type DocBlock, type Spec } from "@shinaps/devview-schema"
import type { Model } from "./model"

/**
 * 画面に出す文書。文書のないスペック(データだけ書いたもの)は、データにある種類を一覧で並べた文書を組み立てて出す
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

const HEADING = /^(#{1,3})\s+(.*)$/
const headsOf = (text: string) =>
  text.split("\n").flatMap((l) => {
    const m = HEADING.exec(l.trimEnd())
    return m ? [{ level: m[1].length, text: m[2].replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1").replace(/\*\*|`|\[\[|\]\]/g, "") }] : []
  })

/** 見出しより前に置いた未決事項の部品の前に、ビューアが足す見出し */
export const QUESTIONS_HEAD = "決めてほしいこと"
/** 前提の置き場所を書かなかった文書の終わりに、ビューアが足す節の見出し */
export const ASSUMPTIONS_HEAD = "前提"

/**
 * 最初の見出しより前に置いた未決事項の部品(```devview Q-1 や ```devview questions)のブロックの番号。なければ -1。
 * 文書の冒頭で「決めてほしいこと」を先に見せる書き方はよくあるが、見出しがないと目次から辿れないので、目次に項目を足す。
 * 見出しの下に置いた部品は、その見出しから辿れるので足さない
 */
export function headlessQuestions(spec: Spec, blocks: DocBlock[]): number {
  const ids = new Set(spec.questions.map((q) => q.id))
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.type === "md" && headsOf(b.text).length) return -1
    if ((b.type === "embed" && b.ids.some((id) => ids.has(id))) || (b.type === "list" && b.what === "questions")) return i
  }
  return -1
}

/**
 * ビューアが自動で足す節。questions は見出しを足す未決事項のブロックの番号(なければ -1)、end は文書の終わりに前提の節を足すか
 * (データに前提があり、書き手が置き場所 ```devview assumptions を選ばなかったとき)。
 * 本文の描画(Doc)と目次(outline)の両方がこれで決める(別々に決めると、目次にあって本文にない見出しや、その逆ができる)
 */
export function autoSections(spec: Spec, blocks: DocBlock[]) {
  return { questions: headlessQuestions(spec, blocks), end: spec.assumptions.length > 0 && !blocks.some((b) => b.type === "assumptions") }
}

/** 見出しの送り先の名前(id)の素。GitHub と同じく、英字は小文字、空白は -、記号は落とす。日本語はそのまま残す(「## 手順 A」→「手順-a」) */
export const slug = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")

/** 見出しの文字どうしを、空白・記号・大文字小文字を無視して比べるための形(リンクに「#手順A」と書いても「手順 A」へ飛べるように) */
const loose = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** 見出しの id にしない名前(ビューアが使う要素の id とぶつかると、その要素を見失う) */
const RESERVED = ["root"]

export type Head = { level: number; text: string; id: string; block: number | "end" }

/**
 * 文書の見出し(右の目次と検索に出す)。並びは画面の [data-heading] の並びと同じ。
 * ビューアが自動で足す節(autoSections)の見出しも、本文に同じ見出しを出すので項目にする。
 * id は文書の中で一意にする(同じ見出しが2つ目からは -2・-3 を付ける)。本文の見出しと目次の href は、どちらもここで決めた id を使う
 *(ブロックごとに id を決めると、別のブロックにある同じ見出しが同じ id になり、目次と本文の行き先がずれる)。
 * 要素の ID(部品の api・テーブルの photos・見るべき所の R-1 など)とも重ねない。# の行き先は要素を先に探すので、
 * 「## API」の id が api だと、目次や渡した URL が見出しではなく api の部品へ送ってしまう
 */
export function outline({ spec, refs }: Pick<Model, "spec" | "refs">): Head[] {
  const blocks = parseDoc(docText(spec))
  const auto = autoSections(spec, blocks)
  const raw = [
    ...blocks.flatMap((b, i) => [...(i === auto.questions ? [{ level: 2, text: QUESTIONS_HEAD, block: i }] : []), ...(b.type === "md" ? headsOf(b.text).map((h) => ({ ...h, block: i })) : [])]),
    ...(auto.end ? [{ level: 2, text: ASSUMPTIONS_HEAD, block: "end" as const }] : []),
  ]
  const used = new Set([...RESERVED, ...refs.keys(), ...(spec.review?.focus.map((f) => f.id) ?? [])])
  return raw.map((h) => {
    const base = slug(h.text) || "section"
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    return { ...h, id }
  })
}

/**
 * リンクの行き先(# の後ろ)に当たる見出し。id がそのまま合うもの、書いた文字を id と同じ規則にしたものが合うもの、
 * 空白・記号を無視して見出しの文字が合うものの順に探す(書き手は見出しの文字をそのまま書きがちなので、どれでも飛べるようにする)
 */
export function findHeading(target: string): HTMLElement | undefined {
  const hs = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  return hs.find((h) => h.id === target) ?? hs.find((h) => h.id === slug(target)) ?? hs.find((h) => loose(h.textContent ?? "") === loose(target))
}

/** 見出しへ送ったことを目次に知らせる通知の名前。目次はスクロールの位置から推さず、送った見出しを現在地にする */
export const JUMP_EVENT = "devview:jump"

/**
 * 見出しへ送る(目次・検索・文書の中のリンク・開いたときの URL の # から)。目次の現在地を送った見出しに合わせ、URL の # もその見出しにする
 *(そのまま URL を渡せば、相手も同じ見出しを開ける)。文書の終わりの短い節は画面の上端まで届かないので、現在地はスクロールの位置では決められない
 */
export function jumpToHeading(target: number | HTMLElement | undefined) {
  const el = typeof target === "number" ? document.querySelectorAll<HTMLElement>("main article [data-heading]")[target] : target
  if (!el) return
  reveal(el, "start")
  dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: el.id }))
  try {
    // hashchange を起こさない書き換え(起こすと、もう一度同じ所へ送り直す)。サンドボックスの枠では拒まれることがあるが、送るのには関わらない
    history.replaceState(history.state, "", `#${el.id}`)
  } catch {
    /* URL を書き換えられなくても、見出しへは送れている */
  }
}

/**
 * 文書のどこかに手順図として描かれるフローの ID。フローの ID を直接置いたもの、置いたストーリーのフロー、ストーリーの一覧のすべて。
 * データにあっても文書に描かれないフローは、そこへのリンクを付けても行き先がないので入れない
 */
export function drawnFlows(spec: Spec, flowsOf: (storyId: string) => { id: string }[]): Set<string> {
  const flows = new Set(spec.flows.map((f) => f.id))
  const out = new Set<string>()
  for (const b of parseDoc(docText(spec))) {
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
  for (const b of parseDoc(docText(spec))) {
    if (b.type === "list" && b.what === "api") ids.forEach((id) => out.add(id))
    if (b.type === "embed") for (const id of b.ids) if (ids.has(id)) out.add(id)
  }
  return [...out]
}
