// 評価の自動で取れる所を集める: 文書に使われた部品の種類・devview check の結果・地の文と全体の字数(check と同じ数え方)。
// 使い方: bun evals/collect.ts <作業の置き場所> [--json]
//   作業の置き場所は、ケースごとのフォルダ(01-new-booking-service など)を並べたもの。各フォルダの .devview/*.md を読む。
//   続きのページ(<id>.<page>.md)は別の文書にせず、<id>.md と合わせて1つの文書として数える(部品も字数も全ページの和)。
//   evals/cases/<同じ名前>/rubric.md の頭の「必須:」「不適切:」の行と照らし、必須の漏れ・不適切な使用を出す。
//   作業の置き場所に examples のような .devview のないフォルダを渡すと、その中の .md を1つの文書として読む(この集計の確かめ用)。
// 部品の名前は evals/README.md の「部品の名前」と同じ。ルーブリックもこの名前だけで書く。
// 文書の読み方は devview の check と同じ parseDoc を使う(自前の読み方にすると、check が読む部品とずれる)。
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { PAGE_ID, allBlocks, docBodyProse, docProse, parseDoc, splitTitle } from "../packages/schema/src/index.ts"

const here = dirname(fileURLToPath(import.meta.url))
const cli = resolve(here, "../packages/cli/bin/devview.js")
const args = process.argv.slice(2)
const asJson = args.includes("--json")
const root = args.find((a) => !a.startsWith("--"))
if (!root) {
  console.error("使い方: bun evals/collect.ts <作業の置き場所> [--json]")
  process.exit(1)
}

/** 消すことにした部品(正解に含めない)。使えばどのケースでも不適切に数える */
const REMOVED = [
  "象限図",
  "ブロック図",
  "アクティビティ図",
  "ユースケース図",
  "オブジェクト図",
  "WBS",
  "かんばん",
  "ツリーマップ",
  "マインドマップ",
  "要件図",
  "タイミング図",
  "パケット図",
  "レーダー",
  "シーケンス図",
]

const FIGURE = { mindmap: "マインドマップ", wbs: "WBS", sankey: "サンキー", pie: "円グラフ", treemap: "ツリーマップ", radar: "レーダー", packet: "パケット図", block: "ブロック図" }
const LANE = { gantt: "ガントチャート", journey: "ユーザージャーニー", kanban: "かんばん", gitgraph: "ブランチ図", timing: "タイミング図" }
// devview から消えた部品の囲みは、ふつうのコードとして読まれる。言語の名前で消す部品に数える
const GONE = {
  quadrant: "象限図",
  block: "ブロック図",
  mindmap: "マインドマップ",
  wbs: "WBS",
  treemap: "ツリーマップ",
  radar: "レーダー",
  packet: "パケット図",
  kanban: "かんばん",
  timing: "タイミング図",
}
const LIST = { api: null, stories: "手順図", data: "ER図・テーブル", impacts: "影響のカード", decisions: "判断", questions: "未決事項", review: "レビューの結果" }

/** データの ID から部品の名前へ */
function idIndex(spec) {
  const m = new Map()
  const put = (id, part) => id && m.set(id, part)
  for (const z of spec.zones ?? []) put(z.id, "構成図")
  for (const c of spec.components ?? []) put(c.id, "構成図")
  for (const t of spec.data?.tables ?? []) put(t.name, "ER図・テーブル")
  for (const b of spec.data?.buckets ?? []) put(b.name, "ER図・テーブル")
  for (const s of spec.stories ?? []) put(s.id, "手順図")
  for (const f of spec.flows ?? []) put(f.id, "手順図")
  for (const e of spec.endpoints ?? []) put(e.id, e.method === "event" ? "イベント" : "API")
  for (const i of spec.impacts ?? []) put(i.id, "影響のカード")
  for (const d of spec.decisions ?? []) put(d.id, "判断")
  for (const q of spec.questions ?? []) put(q.id, "未決事項")
  for (const f of spec.review?.focus ?? []) put(f.id, "レビューの注目点")
  for (const v of spec.views ?? []) put(v.id, "段階の図")
  for (const x of spec.models ?? []) put(x.id, x.boxes?.length && x.boxes.every((b) => b.kind === "object") ? "オブジェクト図" : "クラス図")
  for (const x of spec.activities ?? []) put(x.id, "アクティビティ図")
  for (const x of spec.usecases ?? []) put(x.id, "ユースケース図")
  for (const x of spec.requirements ?? []) put(x.id, "要件図")
  return m
}

/** 地の文(md のかたまり)の中の部品: 表・チェックリスト・注記 */
function mdParts(text) {
  const out = []
  const lines = text.split("\n")
  if (lines.some((l, i) => /^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? ""))) out.push("表")
  if (lines.some((l) => /^\s*[-*] \[[ xX]\] /.test(l))) out.push("チェックリスト")
  if (lines.some((l) => /^\s*> \[!(IMPORTANT|WARNING|CAUTION|NOTE|TIP)\]/.test(l))) out.push("注記")
  // 1行だけの画像と、表のセルの画像。画像の数だけ数える
  for (const l of lines) for (const _ of l.matchAll(/!\[[^\]]*\]\([^)\s]+\)/g)) out.push("画像")
  return out
}

/** <id>.<page>.md の <page>。同じフォルダに <id>.md があるときだけページとみなす(devview の CLI と同じ決まり) */
function pageOf(mdFile) {
  const m = /^(.+)\.([^.]+)\.md$/.exec(basename(mdFile))
  return m && PAGE_ID.test(m[2]) && existsSync(join(dirname(mdFile), `${m[1]}.md`)) ? m[2] : undefined
}

/** 文書の続きのページのファイル(<id>.<page>.md) */
function pagesOf(mdFile) {
  const base = basename(mdFile, ".md")
  return readdirSync(dirname(mdFile))
    .filter((f) => f.startsWith(`${base}.`) && f.endsWith(".md") && PAGE_ID.test(f.slice(base.length + 1, -3)))
    .sort()
    .map((f) => join(dirname(mdFile), f))
}

/** 1つの文書(続きのページと、あれば同じ名前の JSON)に使われた部品の名前と数 */
export function partsOf(mdFile) {
  const pages = [mdFile, ...pagesOf(mdFile)].map((f) => splitTitle(readFileSync(f, "utf8")).body)
  const doc = pages.join("\n")
  const jsonFile = mdFile.replace(/\.md$/, ".json")
  const spec = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, "utf8")) : {}
  const ids = idIndex(spec)
  const parts = new Map<string, number>()
  const add = (p) => p && parts.set(p, (parts.get(p) ?? 0) + 1)
  for (let i = 1; i < pages.length; i++) add("ページ")
  const blocks = pages.flatMap((p) => allBlocks(parseDoc(p)))
  for (const b of blocks) {
    switch (b.type) {
      case "md":
        mdParts(b.text).forEach(add)
        break
      case "arch":
        add("構成図")
        break
      case "er":
        add("ER図・テーブル")
        break
      case "assumptions":
        add("前提")
        break
      case "list":
        add(b.what === "api" ? ((spec.endpoints ?? []).every((e) => e.method === "event") && spec.endpoints?.length ? "イベント" : "API") : LIST[b.what])
        break
      case "embed":
        new Set(b.ids.map((id) => ids.get(id) ?? (id.includes(".") ? "ER図・テーブル" : "不明な ID"))).forEach(add)
        break
      case "timeline":
        add("タイムライン")
        break
      case "diff":
        add("差分")
        break
      case "code":
        add(b.lang === "mermaid" ? (/sequenceDiagram/.test(b.text) ? "シーケンス図" : "Mermaid") : (GONE[b.lang] ?? "コードブロック"))
        break
      case "states":
        add("状態遷移図")
        break
      case "tree":
        add("ファイルツリー")
        break
      case "stats":
        add("指標のカード")
        break
      case "chart":
        add(b.chart.waterfall ? "増減グラフ" : "時系列グラフ")
        break
      case "trace":
        add("トレース")
        break
      case "compare":
        add("前後の比較")
        break
      case "select":
        add("選んで見る")
        break
      case "image-notes":
        add("画像")
        break
      case "figure":
        add(FIGURE[b.figure.kind])
        break
      default:
        add(LANE[b.type] ?? b.type)
    }
  }
  // 段階ごとの図は、表の [[V-n]] のチップや手順・部品の attach からも開ける
  if (spec.views?.length && !parts.has("段階の図") && (/\[\[V-\d+\]\]/.test(doc) || /"attach"/.test(JSON.stringify(spec)))) add("段階の図")
  // 前提はデータに書けば、置かなくても文書の終わりに出る
  if (spec.assumptions?.length && !parts.has("前提")) add("前提")
  // check と同じく、題名になる最初の「# 題」の行は地の文に数えない(各ページの題も)。字数は全ページの和と、最初のページ
  const sum = (f) => pages.reduce((n, p) => n + f(p), 0)
  return { parts, prose: sum(docProse), bodyProse: sum(docBodyProse), firstProse: docProse(pages[0]), pages: pages.length, doc }
}

/** devview check の結果(✓ / ✗・error と warn の数) */
function checkOf(mdFile) {
  const jsonFile = mdFile.replace(/\.md$/, ".json")
  const target = existsSync(jsonFile) ? jsonFile : mdFile
  let out = ""
  let ok = true
  try {
    out = execFileSync("bun", [cli, "check", target], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  } catch (e) {
    out = `${e.stdout ?? ""}${e.stderr ?? ""}`
    ok = false
  }
  const plain = Bun.stripANSI(out)
  const errors = (plain.match(/^\s+error\s/gm) ?? []).length
  const warns = (plain.match(/^\s+warn\s/gm) ?? []).length
  return { ok: ok && !errors, errors, warns, text: plain.trim() }
}

/** rubric.md の頭の「必須:」「推奨:」「不適切:」の行。必須の「A|B」はどちらかがあればよい */
function rubricOf(caseName) {
  const f = join(here, "cases", caseName, "rubric.md")
  if (!existsSync(f)) return undefined
  const head = readFileSync(f, "utf8").split("\n").slice(0, 20)
  const line = (k) =>
    (head.find((l) => l.startsWith(`${k}:`)) ?? `${k}:`)
      .slice(k.length + 1)
      .split(/[,、]/)
      .map((s) => s.trim())
      .filter((s) => s && s !== "なし")
  return { must: line("必須"), recommend: line("推奨"), bad: line("不適切") }
}

/** 作業の置き場所から、ケースの名前と文書のパスを集める */
function docsIn(dir) {
  const out = []
  const mds = (d) =>
    existsSync(d)
      ? readdirSync(d)
          .filter((f) => f.endsWith(".md"))
          .map((f) => join(d, f))
          .filter((f) => !pageOf(f))
      : []
  const subs = readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory() && !f.startsWith("."))
  for (const s of subs.sort()) for (const md of mds(join(dir, s, ".devview"))) out.push({ caseName: s, md })
  if (!out.length) for (const md of [...mds(join(dir, ".devview")), ...mds(dir)]) out.push({ caseName: basename(dir), md })
  return out
}

const rows = docsIn(resolve(root)).map(({ caseName, md }) => {
  const { parts, prose, bodyProse, firstProse, pages } = partsOf(md)
  const check = checkOf(md)
  const r = rubricOf(caseName)
  const used = [...parts.keys()]
  const missing = r ? r.must.filter((m) => !m.split("|").some((alt) => parts.has(alt.trim()))) : []
  const misused = [...new Set([...(r ? r.bad.filter((b) => parts.has(b)) : []), ...used.filter((u) => REMOVED.includes(u))])]
  return { case: caseName, doc: basename(md), parts: Object.fromEntries(parts), missing, misused, check, prose, bodyProse, firstProse, pages, rubric: Boolean(r) }
})

if (asJson) console.log(JSON.stringify(rows, null, 2))
else {
  const cell = (s) => String(s).replace(/\|/g, "／").replace(/\n/g, " ")
  console.log("| ケース | 選んだ部品 | 必須の漏れ | 不適切な使用 | 文章の点 | check の結果 | コメント |")
  console.log("|---|---|---|---|---|---|---|")
  for (const r of rows) {
    const parts = Object.entries(r.parts)
      .map(([k, n]) => (n > 1 ? `${k}×${n}` : k))
      .join("、")
    // ページがあれば、字数は全ページの和で、最初のページの全体を添える(check の 2500 字の上限はページごと)
    const size = r.pages > 1 ? `地の文 ${r.bodyProse}字・全体 ${r.prose}字(${r.pages}ページの和。最初のページ ${r.firstProse}字)` : `地の文 ${r.bodyProse}字・全体 ${r.prose}字`
    const check = `${r.check.ok ? "✓" : "✗"} error ${r.check.errors} / warn ${r.check.warns} / ${size}`
    const note = r.rubric ? "" : "rubric なし"
    // 1つのケースに文書が2つ以上あれば、どの文書の行かを添える
    const name = rows.filter((x) => x.case === r.case).length > 1 ? `${r.case}(${r.doc})` : r.case
    console.log(`| ${cell(name)} | ${cell(parts)} | ${cell(r.missing.join("、") || "なし")} | ${cell(r.misused.join("、") || "なし")} |  | ${cell(check)} | ${cell(note)} |`)
  }
}
