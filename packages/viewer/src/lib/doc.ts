import { parseDoc, type Spec } from "@shinaps/devview-schema"

/**
 * 画面に出す文書。文書のないスペック(データだけ書いたもの)は、データにある種類を一覧で並べた文書を組み立てて出す
 * (画面は文書1枚なので、何も出ないよりは中身が見える方がよい)
 */
export function docText(spec: Spec): string {
  if (spec.doc?.trim()) return spec.doc
  const parts: string[] = []
  const block = (head: string, body: string) => parts.push(`## ${head}\n\n\`\`\`devview ${body}\n\`\`\``)
  if (spec.components.length) block("構成", "arch")
  if (spec.review) block("実装レビューの結果", "list review")
  if (spec.impacts.length) block("影響", "list impacts")
  if (spec.stories.length || spec.flows.length) block("ストーリー", "list stories")
  if (spec.endpoints.length) block("API", "list api")
  if (spec.data.tables.length || spec.data.buckets.length) block("データ", "list data")
  if (spec.decisions.length) block("判断", "list decisions")
  if (spec.questions.length) block("未決事項", "list questions")
  return parts.join("\n\n")
}

/** 文書の見出し(サイドバーの目次と検索に出す)。並びは画面の [data-heading] の並びと同じ */
export function outline(md: string): { level: number; text: string }[] {
  return parseDoc(md).flatMap((b) =>
    b.type === "md"
      ? b.text.split("\n").flatMap((l) => {
          const m = /^(#{1,3})\s+(.*)$/.exec(l.trimEnd())
          return m ? [{ level: m[1].length, text: m[2].replace(/\*\*|`|\[\[|\]\]/g, "") }] : []
        })
      : [],
  )
}

/** 文書の i 番目の見出しへ送る */
export function jumpToHeading(i: number) {
  document.querySelectorAll("main article [data-heading]")[i]?.scrollIntoView({ block: "start", behavior: "smooth" })
}
