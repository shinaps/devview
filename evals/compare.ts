import { checkFacts } from "./facts.ts"
import { load } from "../packages/cli/src/documents.ts"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"

const [a, b, flag] = Bun.argv.slice(2)
const live = flag === "--live"
const cases = readdirSync(join(import.meta.dir, "cases"))
  .filter((n) => (live ? /^extra-\d\d$/.test(n) : /^\d\d-/.test(n)))
  .sort()
type Row = { case: string; rubric: boolean; doc: string | null; check: { ok: boolean; warns: number }; missing: string[]; misused: string[] }
function score(folder: string) {
  const rows: Row[] = JSON.parse(execFileSync(process.execPath, [join(import.meta.dir, "collect.ts"), folder, "--json"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }))
  const documents = new Map<string, string>()
  const scores = cases.map((name) => {
    const docs = rows.filter((r) => r.case === name)
    if (!docs.length || docs.some((d) => !d.rubric || !d.doc)) throw Error(folder + " で文書または採点基準ファイルなし: " + name)
    if (quality) {
      const text = docs
        .map((d) => {
          const file = join(folder, name, ".devview", d.doc)
          if (!readFileSync(file, "utf8").trim()) throw Error(file + " が空です")
          const { spec } = load(file)
          return [spec?.doc, ...(spec?.pages ?? []).map((p) => p.doc)].join("\n")
        })
        .join("\n")
      documents.set(name, text)
    }
    return [docs.some((r) => !r.check.ok), docs.some((r) => r.check.warns > 0), docs.some((r) => r.missing.length > 0), docs.some((r) => r.misused.length > 0)]
  })
  return { scores, facts: quality ? checkFacts(documents) : [] }
}
if (!a || !b || (flag && !live && flag !== "--quality")) throw Error("bun evals/compare.ts <変更前> <変更後> [--quality|--live]")
const quality = flag === "--quality"
if (quality && cases.length !== 30) throw Error("評価には30ケース必要です")
const { scores: before, facts: initial } = score(a),
  { scores: after, facts: final } = score(b)
for (const [i, key] of ["エラー", "警告", "不足", "不適切", "静的検査合格（事実の照合を除く）"].entries()) {
  const selected = (row: boolean[]) => (i === 4 ? !row.some(Boolean) : row[i])
  const count = (rows: boolean[][]) => rows.filter(selected).length
  const changed = cases.filter((_, j) => selected(before[j]) !== selected(after[j]))
  console.log(key, count(before), "→", count(after), "変化", changed.map((n) => (live ? n : n.slice(0, 2))).join(","))
}

if (quality) {
  console.table(final.map(({ topic, 対照例, 照合 }, i) => ({ 対象: topic, 対照例, 初稿: initial[i].照合, 修正後: 照合 })))
  const clean = after.filter((row) => !row[0]).length
  const passed = after.filter((row) => !row.some(Boolean)).length
  console.log("エラーなし", clean, "/30 (29以上)、静的検査合格", passed, "/30 (20以上)")
  if (clean < 29 || passed < 20) process.exitCode = 1
}

if (live && (cases.length !== 4 || after.some((row) => row.some(Boolean)))) process.exitCode = 1
