// スキルの手引きの生成部分を作り直す。早見表はスキーマ(packages/schema)から、カタログの節の一覧は catalog/parts.md から。
// --check ならずれているかだけを見る(smoke が使う)
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { referenceTable } from "../packages/schema/src/reference"

const root = join(import.meta.dirname, "..")
const file = join(root, ".claude/skills/devview/devview.md")

/**
 * カタログの節と行の範囲。カタログは千行を超え、書き手のエージェントが一度に読める量を超えるので、
 * 要る節だけを行の範囲を指定して読めるようにする(人が見るカタログの書き出しは変えない)。
 * 囲み(``` / ````)の中の見出しは書き方の例なので数えず、その例を描いた見出し(囲みの中と同じ見出し)も節にしない
 */
function catalogIndex(): string {
  const lines = readFileSync(join(root, "catalog/parts.md"), "utf8").replace(/\n$/, "").split("\n")
  const heads: { level: number; title: string; line: number }[] = []
  const inFence = new Set<string>()
  let fence = ""
  lines.forEach((l, i) => {
    const f = /^(`{3,})/.exec(l)?.[1]
    if (f && !fence) fence = f
    else if (f && fence && l.trim() === fence) fence = ""
    const h = /^(#{2,3}) (.+)$/.exec(l)
    if (!h) return
    if (fence) inFence.add(h[2])
    else heads.push({ level: h[1].length, title: h[2], line: i + 1 })
  })
  const sections = heads.filter((h) => !inFence.has(h.title))
  const end = (k: number) => (sections[k + 1]?.line ?? lines.length + 1) - 1
  // 大きい節(##)は1行、その下の節(###)は同じ行に「名前 始まり–終わり」で並べる
  const out: string[] = []
  sections.forEach((h, k) => {
    if (h.level === 2) {
      const last = sections.findIndex((x, j) => j > k && x.level === 2)
      out.push(`- **${h.title}** ${h.line}–${last < 0 ? lines.length : sections[last].line - 1}${sections[k + 1]?.level === 3 ? ":" : ""}`)
    } else out[out.length - 1] += `${sections[k - 1].level === 3 ? " /" : ""} ${h.title} ${h.line}–${end(k)}`
  })
  return out.join("\n")
}

const parts = [
  { start: "<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->", end: "<!-- 早見表ここまで -->", body: referenceTable },
  { start: "<!-- カタログの節: catalog/parts.md から生成。手で直さず pnpm skill を実行する -->", end: "<!-- カタログの節ここまで -->", body: catalogIndex },
]
const text = readFileSync(file, "utf8")
let next = text
for (const p of parts) {
  const a = next.indexOf(p.start)
  const b = next.indexOf(p.end)
  if (a < 0 || b < a) throw new Error(`devview.md に目印(${p.start} … ${p.end})がありません`)
  next = `${next.slice(0, a + p.start.length)}\n${p.body()}\n${next.slice(b)}`
}
if (process.argv.includes("--check")) {
  if (next !== text) {
    console.error("devview.md の早見表かカタログの節が、スキーマ・catalog/parts.md とずれています。pnpm skill を実行してください")
    process.exit(1)
  }
} else writeFileSync(file, next)
