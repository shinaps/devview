import { cli } from "../runtime.js"

export const recipes = [
  { key: "time", title: "開発時間", description: "Git で活動日を確認する。作業記録があれば工数も集計する。" },
  { key: "layers", title: "コードの構成", description: "JavaScript・TypeScript の配置と、ディレクトリをまたぐ参照をたどる。" },
  { key: "hotspots", title: "変更の集中", description: "最近繰り返し変更されたファイルを探す。" },
]

export const recipeHelp = [
  `${cli} recipe <名前> [-o 出力先.html または .md]`,
  ...recipes.map((x) => x.key.padEnd(12) + x.description),
  "",
  "対象は現在の Git リポジトリの HEAD。未コミットの変更は含みません。",
  `作業別の実績は ${cli} recipe time --log <ファイル> で集計します。標準入力は --log -。`,
  'JSON の例  [{"date":"2026-12-01","minutes":90,"category":"設計"}]',
].join("\n")
