// 図で見せるべきことを文だけで書いた段落・箇条書きの注意(packages/schema/src/proseFigures.ts)の確かめ。document.test.ts から呼ぶ。
// 典型の形(手順を文で並べた段落・数の比べを並べた箇条書き・構成のつながりを並べた箇条書き)で出ること、
// すぐ隣に同じ種類の部品があれば出ないこと、見本(examples・fixtures・部品カタログ)で1つも出ないことを見る
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseDoc, validate } from "../packages/schema/src/index.ts"
import { longCells, proseFigures } from "../packages/schema/src/proseFigures.ts"

export function proseFigureChecks(root, fail) {
  const feature = { id: "x", title: "x" }
  const components = ["web", "api", "db", "queue", "worker"].map((id) => ({ id, name: id, kind: "worker" }))
  const flows = [{ id: "F-1", title: "注文", participants: ["web", "api"], steps: [{ from: "web", to: "api", label: "送る", say: "注文内容を渡して受け付けを依頼します。" }] }]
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

  const phases = "| 段階 | 作業 |\n|---|---|\n| 1 | 12/18 準備 |\n| 2 | 12/25 公開 |\n| 3 | 1/8 廃止 |"
  quiet("年を特定できない工程表", phases)
  const timeline = phases.replace("12/18", "2026-12-18").replace("12/25", "2026-12-25").replace("1/8", "2027-01-08")
  expect("年をまたぐ工程表", timeline, "ガントチャート")
  quiet("工程の実績", "## 実績\n" + timeline)
  const stages = "| 段階 | 作業 |\n|---|---|\n| 1 | 新しい列を追加 |\n| 2 | 旧列を削除 |"
  expect("段階ごとに列が変わる", stages, "views")
  quiet("列の並びは同じ", stages.replace("旧列を削除", "行を削除"))
  const dates = "- 2027-01-10 告知\n- 2027-05-01 切り替え\n- 2027-07-10 停止"
  expect("移行日程", "## 移行計画\n" + dates, "ガントチャート")
  if (!validate({ ...data, feature: { ...feature, title: "移行計画" }, doc: dates }).warnings.some((w) => w.message.includes("ガントチャート"))) fail("表題の計画を見落とす")
  quiet("進捗の分数", "## 移行計画\n- A 1/3件\n- B 2/3件\n- C 3/3件")
  quiet("作業の経緯", "## 移行の経緯\n" + dates)
  quiet("期日は同じ", "## 移行予定\n" + dates.replaceAll(/2027-..-../g, "2027-01-10"))
  quiet("隣に工程表", "## 移行計画\n" + dates + "\n\n```gantt\n告知 | 2027-01-10 | 1日\n```")
  const steps =
    "まず [[web]] が [[api]] に注文を送る。次に [[api]] が [[db]] に注文を書く。その後 [[api]] が [[queue]] にジョブを送る。最後に [[worker]] が [[queue]] からジョブを読む。"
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
  quiet(
    "短い説明",
    "# x\n\nまず [[api]] を直し、次に [[web]] を出す。月額は ¥320k → ¥120k になる。\n\n- [ ] まず止める\n- [ ] 次に戻す\n- [ ] その後確かめる\n- [ ] 最後に知らせる\n\n[[F-1]]",
  )
  // 図の部品から離れた所(見出しを挟んだ別の話題)の段落には出す
  expect("見出しを挟んだ手順図の後の段落", `# x\n\n\`\`\`devview F-1\n\`\`\`\n\n## 次の話\n\n${steps}`, "手順図")

  // 見本は、書き方の手本なので1つも出ない(しきい値はここで決めた。proseFigures.ts のしきい値のコメント)。
  // データを引かない空の材料で読む(埋め込みの種類が決まらず、隣の部品で外れる所が減るので厳しめに見る)
  const empty = validate({ feature, doc: "# x" }).spec
  const files = [
    ...readdirSync(join(root, "examples"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `examples/${f}`),
    ...readdirSync(join(root, "scripts/fixtures"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `scripts/fixtures/${f}`),
    "catalog/parts.md",
    "catalog/page-detail.md",
  ]
  for (const f of files)
    for (const x of proseFigures(empty, [parseDoc(readFileSync(join(root, f), "utf8"))]))
      fail(`見本の ${f} ${x.line} 行目に「図で見せるべきことを文で書いた」注意(${x.kind})が出る`)
  // 決まりや事実を並べた箇条書き(評価のケースの材料)は数の比べではない。単位がばらばらで、同じ単位の数は1つの項目の内訳に固まる
  for (const f of [
    "08-search-latency/context/es-popular-note.md",
    "10-security-review/context/cs-operations.md",
    "11-api-v2-breaking/context/deprecation-policy.md",
    "20-alert-design/context/slo-draft.md",
  ])
    for (const x of proseFigures(empty, [parseDoc(readFileSync(join(root, "evals/cases", f), "utf8"))]))
      if (x.kind === "numbers") fail(`決まりや事実を並べた evals/cases/${f} ${x.line} 行目に数の比べの注意が出る`)
  // 同じ単位の数が1つの項目に固まった内訳は、項目を並べた比べではない(同じ項目の同じ単位は1つに数える)
  quiet(
    "1つの項目に固まった同じ単位の内訳",
    "# x\n\n- CS は 42 人。うち在宅が 15 人、個人の PC が 6 人、委託が 8 人\n- 1 日 平均 60 件、月末に 1 回 200 件\n- 手配に 1 か月\n\n[[F-1]]",
  )

  // 長い表のセル・チェックリストの項目(1行に文を詰め込むと変な所で折り返される)。長い文・2文で長いもの・長い項目に出し、列の名前を添える
  const cells = (doc) => validate({ feature, doc }).warnings.filter((w) => w.message.includes("長い文です"))
  const long = "初回のログインで外部の ID と既存のアカウントを結び、結んだ記録を監査用のテーブルに残し、失敗したら次回のログインでもう一度やり直す"
  const two = "同じ冪等キーで決済の代行に送り直す。3回続けて失敗したら注文を取り消し、利用者にメールで知らせる"
  for (const [name, doc, word] of [
    ["長いセル", `# x\n\n| 手順 | すること |\n|---|---|\n| 結ぶ | ${long} |`, "「すること」の列のセル"],
    ["2文で長いセル", `# x\n\n| 失敗 | 対応 |\n|---|---|\n| 時間切れ | ${two} |`, "「対応」の列のセル"],
    ["長いチェックリストの項目", `# x\n\n- [ ] ${long}`, "チェックリストの項目"],
  ]) {
    const got = cells(doc)
    if (got.length !== 1 || !got[0].message.includes(word)) fail(`${name}で「${word}」の注意が1つ出ない(${got.map((w) => w.message).join(" / ") || "なし"})`)
  }
  // 短い2文・画像だけ・リンクの URL・コマンドは長さに入れない(コマンドは折り返しても読め、運用手順の項目は「1文とコマンド」)
  const quietCells = [
    "| 失敗 | 対応 |\n|---|---|\n| 時間切れ | 同じ冪等キーで再送。3回失敗したら PaymentFailed(timeout) |",
    "| 前 | 後 |\n|---|---|\n| ![送信中はボタンが押せなくなるだけの画面で、進み具合も中止のボタンもない](a.png) | 後 |",
    "| 規約 |\n|---|\n| [商標の規約](https://www.cloudflare.com/trademark/)・[ドキュメントのライセンス](https://developers.cloudflare.com/license/) |",
    "- [ ] 止める `kubectl -n payments scale deploy/payments-worker --replicas=0 && kubectl -n payments rollout status deploy/payments-worker`",
  ]
  for (const doc of quietCells) if (cells(`# x\n\n${doc}`).length) fail(`短いセル・項目に長い文の注意が出る(${doc.split("\n").at(-1)})`)
  // 見本で出ない(部品カタログ parts.md の頭の「表現の名前」の表とアイコンの規約の表も、セルを短い句にしてあるので例外にしない)
  for (const f of files)
    for (const x of longCells([parseDoc(readFileSync(join(root, f), "utf8"))]))
      // fixtures/text.md は長い文の折り返しを確かめる材料で、長いセルをわざと置いている
      if (f !== "scripts/fixtures/text.md") fail(`見本の ${f} ${x.line} 行目に長いセル・項目の注意が出る`)
}
