import { cli } from "../runtime.js"
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { buildHtml } from "../delivery.js"
import { load } from "../documents.js"
import { activity, workTime, hotspots } from "./activity.js"
import { layers } from "./layers.js"
import { git } from "./report.js"

import { recipes } from "./menu.js"
export const recipeHelp = [
  `${cli} recipe <名前> [-o 出力先.html または .md]`,
  ...recipes.map((x) => x.key.padEnd(12) + x.description),
  "",
  "対象は現在の Git リポジトリの HEAD。未コミットの変更は含みません。",
  `実働時間は ${cli} recipe time --log work.json で集計できます。`,
  'work.json の例  [{"date":"2026-12-01","minutes":90,"category":"設計"}]',
].join("\n")

export function recipe(name: string, log?: string) {
  if (!recipes.some((x) => x.key === name) || (log && name !== "time")) throw new Error(recipeHelp)
  if (log) return workTime(JSON.parse(readFileSync(log, "utf8"))).join("\n\n") + "\n"
  const ref = git(["rev-parse", "--verify", "HEAD"]).toString().trim()
  const shallow = name !== "layers" && git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true"
  const report = name === "layers" ? layers(ref) : name === "time" ? activity(ref) : hotspots(ref, shallow)
  report.push("集計対象は Git の `" + ref.slice(0, 12) + "` です。" + (shallow ? "浅いクローンのため、手元にある履歴に限ります。" : ""))
  return report.join("\n\n") + "\n"
}

export async function writeRecipe(name: string, log?: string, out?: string) {
  const md = recipe(name, log)
  const dir = mkdtempSync(join(tmpdir(), "devview-recipe-"))
  // 指定がなければ一時ディレクトリに結果だけを残し、同じコマンドを繰り返しても上書きしない。
  const dest = out ? resolve(out) : join(dir, name + ".html")
  const file = join(dir, name + ".md")
  let saved = false
  try {
    let content = md
    if (dest.endsWith(".html")) {
      writeFileSync(file, md)
      const input = load(file)
      const built = await buildHtml([input], [name], false)
      if ("problems" in built) throw new Error(input.errors.map((e) => e.message).join("\n") || built.problems.join("\n"))
      content = built.html
    }
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content, { flag: "wx" })
    saved = true
    return dest
  } finally {
    if (out || !saved) rmSync(dir, { recursive: true, force: true })
    else rmSync(file, { force: true })
  }
}
