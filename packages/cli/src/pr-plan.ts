import { execFileSync } from "node:child_process"
import { checkPrUrl } from "./pr.js"

// ファイル名だけで変更意図を決めない。候補ごとに、エージェントが実際の差分で確かめる箇所を返す。
const presets = [
  {
    id: "visual-diff",
    match: /\.(tsx|jsx|vue|svelte|css|scss|html|swift|xib|storyboard|png|webp)$|\b(ui|screens?|views?|components?)\//i,
    guide: "UI変更を同じ条件で撮影。compare に同サイズの画像を左右1枚ずつ。端末別は select、注目点は画像の注釈。",
  },
  {
    id: "performance",
    match: /\b(perf|performance|bench(mark)?s?|profil(e|ing)|latency|metrics?)\b|高速化|計測|メモリ|遅延|性能/i,
    guide: "変更前後の同条件の実測を単位・回数とともに chart や stats で比較。処理別の内訳は trace。実測がなければ計測手順だけ書く。",
  },
  {
    id: "architecture",
    match: /\b(architecture|infra|services?|api|routes?|database|migrations?|schema|workers?|server|terraform)\b|構成|依存関係|設計変更/i,
    guide: "境界をまたぐ変更を確認し、構成は components と connections、呼び出す順序は flows。前後を見比べるときは select。",
  },
  {
    id: "code-tour",
    match: /\.(ts|tsx|js|jsx|mjs|go|rs|py|swift|kt|java|rb|cs|cpp|php|vue|sh)$/i,
    guide: "入口から結果まで読む順に見出しで案内。各見出しの本文に判断理由と対象SHAのファイル・行へのリンクを添える。",
  },
  {
    id: "review",
    match: /.+/,
    guide: "利用者への影響、重点的に読む箇所、検証結果と未確認の操作を短くまとめる。CIの状態と実操作を区別する。",
  },
]

export function planReport(url: string) {
  checkPrUrl(url)
  const pr = JSON.parse(
    execFileSync("gh", ["pr", "view", url, "--json", "url,title,body,baseRefOid,headRefOid,files,changedFiles,statusCheckRollup"], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  )
  const paths = pr.files.map((file: { path: string }) => file.path)
  const suggestions = presets.flatMap(({ id, match, guide }) => {
    const files = paths.filter((path: string) => match.test(path))
    if (id !== "review" && !files.length && !match.test(pr.title)) return []
    return [{ id, guide, files: files.slice(0, 5) }]
  })
  return { suggestions, partial: paths.length !== pr.changedFiles, pr }
}
