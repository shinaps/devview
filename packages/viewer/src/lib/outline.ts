import { docHeadings, parseDoc, type DocHeading, type Spec } from "@shinaps/devview-schema"
import type { Model } from "./model.ts"

/*
 * 本文と見出しの決め方。画面(lib/doc)と、描かずに図を求める処理(lib/figures。CLI からも読む)が同じものを使う。
 * CLI から読むので、DOM や画面の部品に頼るものを入れない
 */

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

/**
 * 文書の見出し(サイドバーの目次と検索に出す)。並びは画面の [data-heading] の並びと同じ。
 * ビューアが自動で足す節(autoSections)の見出しも、本文に同じ見出しを出すので項目にする。
 * 本文の見出しと目次の href は、どちらもここで決めた id を使う(ブロックごとに決めると、別のブロックにある同じ見出しが同じ id になり、目次と本文の行き先がずれる)。
 * 要素の ID(コンポーネントの api・テーブルの photos・レビューの注目点の R-1 など)とは重ねない
 */
export function outline(model: Pick<Model, "spec" | "refs" | "page" | "pages">): DocHeading[] {
  return pageHeadings(model, model.page, parseDoc(docText(model.spec)))
}

export function pageHeadings({ spec, refs, pages }: Pick<Model, "spec" | "refs" | "pages">, page: string, blocks: ReturnType<typeof parseDoc>): DocHeading[] {
  return docHeadings(spec, blocks, [...refs.keys(), ...(spec.review?.focus.map((f) => f.id) ?? [])], assumptionsEnd({ page, pages }))
}

/**
 * 前提の置き場所を書かなかったとき、このページの終わりに前提の節を足すか。足すのは最初のページだけで、ほかのページに ```devview assumptions を置いたら足さない
 * (check の見出しの確かめと同じ決め方)
 */
export function assumptionsEnd({ page, pages }: Pick<Model, "page" | "pages">): boolean {
  return page === "" && !pages.some((p) => p.id && parseDoc(p.doc).some((b) => b.type === "assumptions"))
}
