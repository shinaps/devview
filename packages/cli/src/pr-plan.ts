import { execFileSync } from "node:child_process"
import { checkPrUrl } from "./pr.js"

// ファイル名だけで変更意図を決めない。候補ごとに、エージェントが実際の差分で確かめる箇所を返す。
const presets = [
  {
    id: "visual-diff",
    match: /\.(tsx|jsx|vue|svelte|css|scss|html|swift|xib|storyboard|png|webp)$|\b(ui|screens?|views?|components?)\//i,
    guide: "UI変更を同じ条件で撮影。compare に同サイズの画像を左右1枚ずつ。差分を強調して確認。端末別や操作状態は select、注目点は画像の注釈。",
  },
  {
    id: "performance",
    match: /\b(perf|performance|bench(mark)?s?|profil(e|ing)|latency|metrics?)\b|高速化|計測|メモリ|遅延|性能/i,
    guide:
      "変更前後の同条件の実測を単位・回数とともに chart や stats で比較。trace に同じ開始時刻で前後の根を並べ、差・変化率と最も時間のかかる区間を示す。実測がなければ計測手順だけ書く。",
  },
  {
    id: "architecture",
    match: /\b(architecture|infra|services?|api|routes?|database|migrations?|schema|workers?|server|terraform)\b|構成|依存関係|設計変更/i,
    guide: "境界をまたぐ変更を確認し、構成は components と connections、呼び出す順序は flows。変更前と変更後の構成を select に入れ、同じ要素の ID と配置を揃える。",
  },
  {
    id: "code-tour",
    match: /\.(ts|tsx|js|jsx|mjs|go|rs|py|swift|kt|java|rb|cs|cpp|php|vue|sh)$/i,
    guide: "入口から結果まで読む順に select の各項目で案内。各項目の本文に判断理由と対象SHAのファイル・行へのリンクを添える。",
  },
  {
    id: "review",
    match: /.+/,
    guide: "利用者への影響、重点的に読む箇所、検証結果と未確認の操作を短くまとめる。CIの状態と実操作を区別する。",
  },
]

type FileChange = { path: string; additions: number; deletions: number }

// 同じファイルを読む観点はまとめる。独立した根拠があるときだけ別資料を提案する。
export function organizeReports(title: string, files: FileChange[]) {
  const paths = files.map((f) => f.path)
  const candidates = presets.flatMap(({ id, match, guide }) => {
    const matches = paths.filter((path) => match.test(path))
    if (id !== "review" && !matches.length && !match.test(title)) return []
    return [{ id, guide, files: matches, paths: new Set(matches) }]
  })
  const groups: { sections: string[]; paths: string[] }[] = []
  for (const candidate of candidates) {
    if (candidate.id === "review" || candidate.id === "code-tour" || !candidate.files.length) continue
    const overlap = groups.filter((group) => group.paths.some((path) => candidate.paths.has(path)))
    const merged = { sections: [...overlap.flatMap((g) => g.sections), candidate.id], paths: [...new Set([...overlap.flatMap((g) => g.paths), ...candidate.files])] }
    for (const group of overlap) groups.splice(groups.indexOf(group), 1)
    groups.push(merged)
  }
  const common = candidates.filter((c) => c.id === "review" || c.id === "code-tour" || !c.files.length).map((c) => c.id)
  const reports = groups.length < 2 ? [{ sections: [...common, ...(groups[0]?.sections ?? [])], paths }] : [{ sections: common, paths }, ...groups]
  const areas = new Map<string, FileChange[]>()
  for (const file of files) {
    const area = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "."
    const entries = areas.get(area) ?? []
    entries.push(file)
    areas.set(area, entries)
  }
  const reviewMap = Array.from(areas, ([area, entries]) => ({
    area,
    files: entries.length,
    additions: entries.reduce((n, f) => n + f.additions, 0),
    deletions: entries.reduce((n, f) => n + f.deletions, 0),
    topics: candidates.filter((c) => c.id !== "review" && entries.some((f) => c.paths.has(f.path))).map((c) => c.id),
  }))
  return { reports, reviewMap, suggestions: candidates.map(({ id, guide, files }) => ({ id, guide, files: files.slice(0, 5) })) }
}

export function planReport(url: string) {
  checkPrUrl(url)
  const pr = JSON.parse(
    execFileSync("gh", ["pr", "view", url, "--json", "url,title,body,baseRefOid,headRefOid,files,changedFiles,statusCheckRollup"], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  )
  return { ...organizeReports(pr.title, pr.files), partial: pr.files.length !== pr.changedFiles, pr }
}
