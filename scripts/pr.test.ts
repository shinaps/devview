import { expect, test } from "bun:test"
import { artifactName } from "../packages/cli/src/pr.ts"
import { organizeReports } from "../packages/cli/src/pr-plan.ts"

test("資料名の再投稿は同じ名前に戻り、題の記号だけが違う別資料と衝突しない", () => {
  expect(artifactName("PR v1.2_確認-1")).toBe("PR v1.2_確認-1")
  const names = ["部品例 ｜ 構造・処理", "部品例 / 構造・処理", "⚡️", " ＃1 (変更) ", "前→後"].map(artifactName)
  expect(new Set(names).size).toBe(names.length)
  for (const name of names) {
    expect(name).toMatch(/^[\p{L}\p{N}]\p{M}*(?:[ ._-]*[\p{L}\p{N}]\p{M}*)*$/u)
    expect(artifactName(name)).toBe(name)
  }
})

test("独立した資料を分け、複数の観点をまたぐ差分はまとめる", () => {
  const plan = (...paths: string[]) =>
    organizeReports(
      "",
      paths.map((path) => ({ path, additions: 1, deletions: 2 })),
    )
  const split = plan("ui/Home.tsx", "api/index.ts", "bench/load.ts")
  expect(split.reports).toHaveLength(4)
  const joined = plan("ui/Home.tsx", "api/Home.tsx", "api/bench/load.ts")
  expect(joined.reports).toHaveLength(1)
  expect(joined.reports[0].sections.toSorted()).toEqual(joined.suggestions.map((s) => s.id).toSorted())
  expect(joined.reviewMap.reduce((n, r) => n + r.deletions, 0)).toBe(6)
})
