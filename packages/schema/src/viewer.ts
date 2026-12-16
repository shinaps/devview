import type { DocBlock, Spec, Validation } from "./index.js"

export type Report = { title: string; dark: boolean; blocks: Extract<DocBlock, { type: "chart" | "stats" | "trace" }>[] }
export type DrawReport = (input: Report) => Promise<{ width: number; height: number }>

/** 画像は埋め込んだ data URL と、本文に描く大きさ(CSS px)。 */
export type DocImage = { src: string; w: number; h: number }
export type SpecSummary = { id: string; title: string; errors: number; file?: string }

export type LiveExample = { framework: "react" | "vue"; text: string; script: string; render?: string; css?: string }
export type LiveRuntimes = Partial<Record<LiveExample["framework"], string>>
export type ViewerDocument = {
  live?: LiveExample[]
  spec: Spec
  file: string
  langs: Record<string, string>
  images: Record<string, DocImage>
}

// HTML では全文書で一組を共有し、serve では開いた文書の分だけを返す。
export type SitePreview = { title?: string; description?: string; image?: string }
export type ViewerResources<Grammar> = {
  previews?: Record<string, SitePreview>
  runtimes?: LiveRuntimes
  grammars: Grammar[]
  icons: Record<string, string>
  linkIcons: Record<string, string>
}
export type GuideItem = { key: string; name: string; group: string; how: string; use: string; body: string }
export type GuideRecipe = { key: string; title: string; description: string; source: string }
export type GuidePage = GuideRecipe & { kind: "page" }
export type Guide = { pages?: GuidePage[]; items: GuideItem[]; recipes: GuideRecipe[] }
export type Published<Grammar> = ViewerResources<Grammar> & { specs: ViewerDocument[]; guide?: Guide }
export type Served<Grammar> = { validation: Omit<Validation, "spec"> } & ((ViewerDocument & ViewerResources<Grammar>) | { spec: null; images: Record<string, DocImage> })

/** 一覧と本文は同じ時点のもの。接続までに保存が挟まったら revision の違いで検知する。 */
export type LiveView<Grammar> = {
  answerScope?: string
  hear?: boolean
  revision: string
  specs: Required<SpecSummary>[]
} & ({ currentId: string; document: Served<Grammar> } | { currentId: null; document: null })
