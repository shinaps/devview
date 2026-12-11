// 図で見せるべきことを文だけで書いた段落・箇条書きの注意(packages/schema/src/proseFigures.ts)の確かめ。smoke.mjs から呼ぶ。
// 典型の形(手順を文で並べた段落・数の比べを並べた箇条書き・構成のつながりを並べた箇条書き)で出ること、
// すぐ隣に同じ種類の部品があれば出ないこと、見本(examples・fixtures・部品カタログ)で1つも出ないことを見る
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseDoc, validate } from "../packages/schema/src/index.ts"
import { proseFigures } from "../packages/schema/src/proseFigures.ts"

export function proseFigureChecks(root, fail) {
  const feature = { id: "x", title: "x" }
  const components = ["web", "api", "db", "queue", "worker"].map((id) => ({ id, name: id, kind: "worker" }))
  const flows = [{ id: "F-1", title: "注文", participants: ["web", "api"], steps: [{ from: "web", to: "api", label: "送る" }] }]
  const data = { feature, components, flows }
  const warned = (doc) => validate({ ...data, doc }).warnings.filter((w) => w.message.includes("一目で読めます"))
  const expect = (name, doc, word) => {
    const got = warned(doc)
    if (got.length !== 1 || !got[0].message.includes(word)) fail(`${name}で「${word}」の注意が1つ出ない(${got.map((w) => w.message).join(" / ") || "なし"})`)
  }
  const quiet = (name, doc) => {
    const got = warned(doc)
    if (got.length) fail(`${name}で注意が出る(${got.map((w) => `${w.path} ${w.message}`).join(" / ")})`)
  }

  const steps = "まず [[web]] が [[api]] に注文を送る。次に [[api]] が [[db]] に注文を書く。その後 [[api]] が [[queue]] にジョブを送る。最後に [[worker]] が [[queue]] からジョブを読む。"
  const numbers = "- 案A は p95 820ms、月額 32万円\n- 案B は p95 340ms、月額 41万円\n- 案C は p95 290ms、月額 55万円"
  const structure = "- [[web]] は [[api]] を呼ぶ\n- [[api]] は [[db]] に注文を書く\n- [[api]] は [[queue]] にジョブを送る\n- [[worker]] は [[queue]] からジョブを読む"
  expect("手順を文で並べた段落", `# x\n\n${steps}\n\n[[F-1]]`, "手順図")
  expect("矢印でつないだ流れの段落", "# x\n\n[[web]] が送る → [[api]] が受けて書く → [[db]] に保存 → [[worker]] が読む。\n\n[[F-1]]", "手順図")
  expect("人の作業を順に並べた段落", "# x\n\nまず監視の画面を開く。次に遅い所を確かめる。その後に設定を戻す。最後に知らせる。\n\n[[F-1]]", "チェックリスト")
  expect("数の比べを並べた箇条書き", `# x\n\n${numbers}\n\n[[F-1]]`, "グラフ・表・指標のカード")
  expect("構成のつながりを並べた箇条書き", `# x\n\n${structure}\n\n[[F-1]]`, "構成図")
  if (!warned(`# x\n\n${numbers}\n\n[[F-1]]`)[0]?.message.startsWith("この箇条書きは")) fail("箇条書きの注意が「この箇条書きは」で始まらない")

  // すぐ隣(前置きの1文を挟んでもよい)に同じ種類の部品があれば、文は部品の前置きか読み上げなので、この注意は出さない(繰り返しは別の確かめ)
  quiet("手順図の直前の段落", `# x\n\n${steps}\n\n\`\`\`devview F-1\n\`\`\``)
  quiet("前置きを挟んだ手順図の前の段落", `# x\n\n${steps}\n\n注文の流れを見る。\n\n\`\`\`devview F-1\n\`\`\``)
  quiet("グラフの直後の箇条書き", `# x\n\n\`\`\`chart\n案 | p95(ms)\nA | 820\nB | 340\n\`\`\`\n\n${numbers}`)
  quiet("表の隣の箇条書き", `# x\n\n| 案 | p95 |\n|---|---|\n| A | 820ms |\n\n${numbers}\n\n[[F-1]]`)
  quiet("構成図の直前の箇条書き", `# x\n\n${structure}\n\n\`\`\`devview components\n\`\`\``)
  // 図にしても情報の増えない文(1つの事実・理由・判断と、2段の前後の値)と、チェックリストの手順には出さない
  quiet("短い説明", "# x\n\nまず [[api]] を直し、次に [[web]] を出す。月額は ¥320k → ¥120k になる。\n\n- [ ] まず止める\n- [ ] 次に戻す\n- [ ] その後確かめる\n- [ ] 最後に知らせる\n\n[[F-1]]")
  // 図の部品から離れた所(見出しを挟んだ別の話題)の段落には出す
  expect("見出しを挟んだ手順図の後の段落", `# x\n\n\`\`\`devview F-1\n\`\`\`\n\n## 次の話\n\n${steps}`, "手順図")

  // 見本は、書き方の手本なので1つも出ない(しきい値はここで決めた。proseFigures.ts のしきい値のコメント)。
  // データを引かない空の材料で読む(埋め込みの種類が決まらず、隣の部品で外れる所が減るので厳しめに見る)
  const empty = validate({ feature, doc: "# x" }).spec
  const files = [
    ...readdirSync(join(root, "examples")).filter((f) => f.endsWith(".md")).map((f) => `examples/${f}`),
    ...readdirSync(join(root, "scripts/fixtures")).filter((f) => f.endsWith(".md")).map((f) => `scripts/fixtures/${f}`),
    "catalog/parts.md",
    "catalog/page-detail.md",
  ]
  for (const f of files)
    for (const x of proseFigures(empty, [parseDoc(readFileSync(join(root, f), "utf8"))])) fail(`見本の ${f} ${x.line} 行目に「図で見せるべきことを文で書いた」注意(${x.kind})が出る`)
}
