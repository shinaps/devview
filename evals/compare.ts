import { readdirSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"

const cases = readdirSync(join(import.meta.dir, "cases"))
  .filter((n) => /^\d\d-/.test(n))
  .sort()
type Row = { case: string; rubric: boolean; doc: string | null; check: { ok: boolean; warns: number }; missing: string[]; misused: string[] }
function score(folder: string) {
  const rows: Row[] = JSON.parse(execFileSync(process.execPath, [join(import.meta.dir, "collect.ts"), folder, "--json"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }))
  return cases.map((name) => {
    const docs = rows.filter((r) => r.case === name)
    if (!docs.length || docs.some((d) => !d.rubric || !d.doc)) throw Error(folder + " で文書または採点基準ファイルなし: " + name)
    return [docs.some((r) => !r.check.ok), docs.some((r) => r.check.warns > 0), docs.some((r) => r.missing.length > 0), docs.some((r) => r.misused.length > 0)]
  })
}
const [a, b] = Bun.argv.slice(2)
if (!a || !b) throw Error("bun evals/compare.ts <変更前> <変更後>")
const before = score(a),
  after = score(b)
for (const [i, key] of ["エラー", "警告", "不足", "不適切", "静的検査合格（事実の照合を除く）"].entries()) {
  const selected = (row: boolean[]) => (i === 4 ? !row.some(Boolean) : row[i])
  const count = (rows: boolean[][]) => rows.filter(selected).length
  const changed = cases.filter((_, j) => selected(before[j]) !== selected(after[j]))
  console.log(key, count(before), "→", count(after), "変化", changed.map((n) => n.slice(0, 2)).join(","))
}
