// スキルの早見表を、スキーマ(packages/schema)から作り直す。--check ならずれているかだけを見る(smoke が使う)
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { referenceTable } from "../packages/schema/src/reference"

const file = join(import.meta.dirname, "../.claude/skills/devview-design/devview.md")
const START = "<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->"
const END = "<!-- 早見表ここまで -->"
const text = readFileSync(file, "utf8")
const a = text.indexOf(START)
const b = text.indexOf(END)
if (a < 0 || b < a) throw new Error(`devview.md に早見表の目印(${START} … ${END})がありません`)
const next = `${text.slice(0, a + START.length)}\n${referenceTable()}\n${text.slice(b)}`
if (process.argv.includes("--check")) {
  if (next !== text) {
    console.error("devview.md の早見表がスキーマとずれています。pnpm skill を実行してください")
    process.exit(1)
  }
} else writeFileSync(file, next)
