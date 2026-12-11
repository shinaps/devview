// スキルの手引きの生成部分を作り直す。早見表はスキーマ(packages/schema)から、表現の名前の早見表は catalog/parts.md から。
// --check ならずれているかだけを見る(smoke が使う)
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isFenceClose } from "../packages/schema/src/index.ts"
import { referenceTable } from "../packages/schema/src/reference"
import { catalogItems, expressions, groupsOf } from "./catalog-doc.ts"

const root = join(import.meta.dirname, "..")
const file = join(root, ".claude/skills/devview/devview.md")

/**
 * 表現の名前の早見表。利用者がキーか名前で頼んだとき(「flow で」「手順図で」)、書き手がその書き方と、カタログの節の行の範囲を引けるようにする。
 * 選ぶときの列(カタログの向くこと)は、頼まれずに書き手が部品を選ぶときの手掛かり。書き方だけを並べると、書き手は前に使った部品・慣れた部品を
 * 繰り返しやすいので、どの問いに答えるときに選ぶか(選ばないときの代わり)を同じ行に置く。
 * キー・名前・まとめ・向くこと・書き方は catalog/parts.md の頭の「表現の名前」の表から、行の範囲はその名前の見出しから次の見出しの前まで
 *(カタログは千行を超え、一度に読める量を超えるので、要る節だけを行の範囲で読む)。
 * 囲み(``` / ````)の中の見出しは書き方の例なので数えず、その例を描いた見出し(囲みの中と同じ見出し)も節の切れ目にしない
 */
function expressionTable(): string {
  const md = readFileSync(join(root, "catalog/parts.md"), "utf8")
  const lines = md.replace(/\n$/, "").split("\n")
  const heads: { title: string; line: number }[] = []
  const inFence = new Set<string>()
  let fence = ""
  lines.forEach((l, i) => {
    // 閉じの読み方は parseDoc と同じ(isFenceClose)
    if (fence) {
      if (isFenceClose(l, fence)) fence = ""
    } else fence = /^(`{3,})/.exec(l)?.[1] ?? ""
    const h = /^#{2,3} (.+)$/.exec(l)
    if (!h) return
    if (fence) inFence.add(h[1])
    else heads.push({ title: h[1], line: i + 1 })
  })
  const sections = heads.filter((h) => !inFence.has(h.title))
  // 表の行を節の範囲より先に確かめる(catalogItems が、名前の表と節の見出しが1対1かを見る)
  catalogItems(md)
  const names = expressions(md)
  // 囲みで書く部品のキーは囲みの名前と同じにする(キーと書く名前が2つあると、書き手も読み手もどちらが正しいか迷う)
  for (const x of names) {
    const fence = /^`([a-z]+)[^`]*` の囲み/.exec(x.how)?.[1]
    if (fence && fence !== x.key) throw new Error(`表現の名前の表で、キー \`${x.key}\` が囲みの名前 \`${fence}\` と違います。キーを囲みの名前に揃えてください`)
  }
  const range = (name: string) => {
    const k = sections.findIndex((h) => h.title === name)
    return `${sections[k].line}–${(sections[k + 1]?.line ?? lines.length + 1) - 1}`
  }
  return groupsOf(names)
    .map((g) => [`**${g}**`, "", "| キー | 名前 | 選ぶとき | 書き方 | 行 |", "| --- | --- | --- | --- | --- |", ...names.filter((x) => x.group === g).map((x) => `| \`${x.key}\` | ${x.name} | ${x.use} | ${x.how} | ${range(x.name)} |`)].join("\n"))
    .join("\n\n")
}

const parts = [
  { start: "<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->", end: "<!-- 早見表ここまで -->", body: referenceTable },
  { start: "<!-- 表現の名前: catalog/parts.md から生成。手で直さず pnpm skill を実行する -->", end: "<!-- 表現の名前ここまで -->", body: expressionTable },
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
    console.error("devview.md の早見表か表現の名前の早見表が、スキーマ・catalog/parts.md とずれています。pnpm skill を実行してください")
    process.exit(1)
  }
} else writeFileSync(file, next)
