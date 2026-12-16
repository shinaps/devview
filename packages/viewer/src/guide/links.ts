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

export const examples = [
  ["photo-upload", "実装レビュー", "写真アップロードの設計と実装の差分"],
  ["order-payments", "注文と決済", "注文から決済までのシステム構成"],
  ["serve", "DevView の自動更新", "ファイルの保存からブラウザへの反映まで"],
  ["catalog#例: 運用手順", "運用手順", "対応の流れとチェックリスト"],
  ["infra-multicloud", "インフラ構成図", "複数のクラウドにまたがる構成"],
  ["catalog", "部品カタログ", "文書を通して部品を確認する"],
]

export const demos = [
  ["trace", "性能分析", "注文履歴の取得に、全体の 500 ms のうち 380 ms かかっています。"],
  ["architecture", "設計", "写真の保存先と API のつながりを確認できます。"],
  ["diff", "実装レビュー", "登録後すぐに写真を表示できるよう、レスポンスに URL を追加します。"],
  ["deck", "提案資料", "送信に失敗した写真だけを再送できるようにします。"],
  ["stats", "日次レポート", "注文処理の集計結果を、Slack に送る画像にまとめます。"],
  ["chart", "障害レポート", "鍵を入れ替えた後にエラー率が上がり、元に戻すと 1% を下回りました。"],
]

export function rememberExample(part: string, name: string) {
  // 見本の切り替えを履歴に積まず、検索を閉じた後も同じ見本を表示する。
  try {
    history.replaceState(history.state, "", part ? partURL(part, name) : "?example=" + encodeURIComponent(name))
  } catch {
    // 履歴を変更できない埋め込み先でも切り替え自体は使える。
  }
}
