import { reveal } from "./utils"
import { parseDoc, type DocBlock, type Spec } from "@shinaps/devview-schema"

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
    return m ? [{ level: m[1].length, text: m[2].replace(/\*\*|`|\[\[|\]\]/g, "") }] : []
  })

/** 見出しより前に置いた未決事項の部品の、目次での呼び名 */
export const QUESTIONS_HEAD = "決めてほしいこと"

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
 * 文書の見出し(右の目次と検索に出す)。並びは画面の [data-heading] の並びと同じ。
 * 見出しより前の未決事項の部品は、ビューアがその前に [data-heading] の目印を置くので、ここでも項目にする
 */
export function outline(spec: Spec): { level: number; text: string }[] {
  const blocks = parseDoc(docText(spec))
  const q = headlessQuestions(spec, blocks)
  return blocks.flatMap((b, i) => (i === q ? [{ level: 2, text: QUESTIONS_HEAD }] : b.type === "md" ? headsOf(b.text) : []))
}

/** 文書の i 番目の見出しへ送る */
export function jumpToHeading(i: number) {
  reveal(document.querySelectorAll("main article [data-heading]")[i], "start")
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
