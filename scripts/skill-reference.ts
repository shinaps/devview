// スキルの手引きの生成部分を作り直す。データのセクション早見表はスキーマ(packages/schema)から、表現の名前の早見表は catalog/parts.md から。
// 手引きはエージェントが1回の読み取りで全部受け取れる大きさに分けてある(Codex はシェルの出力を約1万トークンで途中を切る)ので、
// 全部のファイルの1行の字数と大きさも確かめる。--check ならずれているかだけを見る(verify が使う)
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { isFenceClose } from "../packages/schema/src/index.ts"
import { dataReference, LINE_MAX } from "../packages/schema/src/reference"
import { catalogItems, expressions, groupsOf } from "./catalog-doc.ts"

const root = join(import.meta.dirname, "..")
const skill = join(root, ".claude/skills/devview")
/** 1ファイルの大きさの上限(バイト)。日本語の手引きは 4 バイトで約1トークンなので約8千トークン。Codex の1回の読み取り(約1万トークン)に余裕を持って収める */
const FILE_MAX_BYTES = 32_000

/**
 * 表現の名前の早見表。キー・名前・まとめ・向くこと・書き方は catalog/parts.md の頭の「表現の名前」の表から、行の範囲はその名前の見出しから次の見出しの前まで
 *(カタログは千行を超え、一度に読める量を超えるので、要る節だけを行の範囲で読む)。
 * 囲み(``` / ````)の中の見出しは書き方の例なので数えず、その例を描いた見出し(囲みの中と同じ見出し)も節の切れ目にしない。
 * choose(核の devview.md): 頼まれずに書き手が部品を選ぶときの手掛かり。書き方だけを並べると、書き手は前に使った部品・慣れた部品を
 * 繰り返しやすいので、どの問いに答えるときに選ぶか(選ばないときの代わり)を置く。
 * how(syntax.md): 利用者がキーか名前で頼んだとき(「flow で」「手順図で」)に、書き方を引く。
 */
function expressionTable(kind: "choose" | "how"): string {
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
  const head = kind === "choose" ? ["| キー | 名前 | 選ぶとき | カタログの行 |", "| --- | --- | --- | --- |"] : ["| キー | 名前 | 書き方 |", "| --- | --- | --- |"]
  const row = (x: (typeof names)[number]) => (kind === "choose" ? `| \`${x.key}\` | ${x.name} | ${x.use} | ${range(x.name)} |` : `| \`${x.key}\` | ${x.name} | ${x.how} |`)
  return groupsOf(names)
    .map((g) => [`**${g}**`, "", ...head, ...names.filter((x) => x.group === g).map(row)].join("\n"))
    .join("\n\n")
}

const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const parts = [
  ...["SKILL.md", "../devview-review/SKILL.md", "../devview-pr/SKILL.md"].map((file) => ({
    file,
    start: "<!-- CLI -->",
    end: "<!-- /CLI -->",
    // Skills CLI はスキルごとに更新する。片方だけ更新しても対応するレンダラーを使う。
    body: () =>
      `起動手順で CLI を指定された場合はその指示に従う。それ以外では、手元の \`devview --version\` が \`${version}\` のときだけその CLI を使う。未導入または別の版なら、以下と手引きの \`devview\` を \`bunx -p https://github.com/shinaps/devview/releases/download/v${version}/devview.tgz devview\` に置き換える。`,
  })),
  { file: "data-sections.md", start: "<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->", end: "<!-- 早見表ここまで -->", body: dataReference },
  {
    file: "devview.md",
    start: "<!-- 表現の名前: catalog/parts.md から生成。手で直さず pnpm skill を実行する -->",
    end: "<!-- 表現の名前ここまで -->",
    body: () => expressionTable("choose"),
  },
  {
    file: "syntax.md",
    start: "<!-- 表現の書き方: catalog/parts.md から生成。手で直さず pnpm skill を実行する -->",
    end: "<!-- 表現の書き方ここまで -->",
    body: () => expressionTable("how"),
  },
]
const check = process.argv.includes("--check")
const stale: string[] = []
for (const file of new Set(parts.map((p) => p.file))) {
  const path = join(skill, file)
  const text = readFileSync(path, "utf8")
  let next = text
  for (const p of parts.filter((p) => p.file === file)) {
    const a = next.indexOf(p.start)
    const b = next.indexOf(p.end)
    if (a < 0 || b < a) throw new Error(`${file} に目印(${p.start} … ${p.end})がありません`)
    next = `${next.slice(0, a + p.start.length)}\n${p.body()}\n${next.slice(b)}`
  }
  if (next === text) continue
  if (check) stale.push(file)
  else writeFileSync(path, next)
}
if (stale.length) {
  console.error(`${stale.join("・")} の生成部分が、スキーマ・catalog/parts.md とずれています。pnpm skill を実行してください`)
  process.exit(1)
}

// スキルの Markdown(リンクのカタログは千行を超えるので行の範囲で読む前提で除く)の1行の字数と大きさ
const mdFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? mdFiles(join(dir, e.name)) : e.isFile() && e.name.endsWith(".md") ? [join(dir, e.name)] : []))
const problems = mdFiles(join(root, ".claude/skills")).flatMap((f) => {
  const text = readFileSync(f, "utf8")
  const name = relative(root, f)
  const long = text.split("\n").flatMap((l, i) => ([...l].length > LINE_MAX ? [`${name}:${i + 1} が ${[...l].length} 字(${LINE_MAX} 字まで)`] : []))
  const bytes = Buffer.byteLength(text)
  return bytes > FILE_MAX_BYTES ? [...long, `${name} が ${bytes} バイト(${FILE_MAX_BYTES} バイトまで。ファイルを分ける)`] : long
})
if (problems.length) {
  console.error(`スキルの手引きは、エージェントが1回の読み取りで切られずに読める形にします:\n${problems.join("\n")}`)
  process.exit(1)
}
