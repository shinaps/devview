export const repository = "https://github.com/shinaps/devview"
export const reader = "?doc=catalog"
export const review = "?doc=photo-upload"
export const partURL = (part: string, example?: string) => (part ? "?part=" + encodeURIComponent(part) + (example ? "&example=" + encodeURIComponent(example) : "") : "?")

// 旧ガイドをブックマークした人と、同じ名前で検索した人を同じ見本へ案内する。
const moved = [
  ["stage-views", "段階の図", "architecture"],
  ["story", "ストーリー", "flow"],
  ["pie", "円グラフ", "chart"],
  ["list", "種類ごとの一覧", "api", "実装レビュー"],
  ["decision", "判断", "prose"],
  ["impact", "影響", "prose"],
  ["review-focus", "レビューの注目点", "prose"],
  ["assumptions", "前提", "prose"],
] as const

export function movedExample(key: string, variant?: string) {
  const entry = moved.find(([id, name]) => key === id || key === name)
  if (!entry) return
  const [id, name, part, example] = entry
  if (id === "list" && variant === "テーブル") return { part: "table", example: "テーブル一覧" }
  if (id === "pie" && variant === "ドーナツ") return { part, example: variant }
  return { part, example: example ?? name }
}
