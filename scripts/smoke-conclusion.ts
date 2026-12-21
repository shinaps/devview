// 結論の言い切りの注意(packages/schema/src/conclusion.ts)の確かめ。document.test.ts から呼ぶ。
// 比べで両方の書き手に残った形(戻せない境目のない切り替えの結論・確かめていない「満たす」・ぼかした量・ずれたときの線のない目標の日付)で出ること、
// 境目・条件・数・ずれたときの線を書けば消えること、見本(examples・部品カタログ)で出ないことを見る
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseDoc, validate } from "../packages/schema/src/index.ts"
import { conclusionIssues } from "../packages/schema/src/conclusion.ts"

export function conclusionChecks(root, fail) {
  const feature = { id: "x", title: "x" }
  const issues = (data) => conclusionIssues(validate({ feature, ...data }).spec, [parseDoc(data.doc)])
  const expect = (name, data, word) => {
    const got = issues(data)
    if (got.length !== 1 || !got[0].message.includes(word)) fail(`${name}で「${word}」の注意が1つ出ない(${got.map((w) => w.message).join(" / ") || "なし"})`)
  }
  const quiet = (name, data) => {
    const got = issues(data)
    if (got.length) fail(`${name}で注意が出る(${got.map((w) => `${w.path} ${w.message}`).join(" / ")})`)
  }

  const cutover = "\n\n## 切り替えの段取り\n\n| 段階 | やること | 進む基準 |\n|---|---|---|\n| 1 | 照合 | 差分 0 |\n"
  quiet("移行の所要だけを試算", { doc: "設計案を比べる。\n\n## 移行時間\n\n3時間かかる。" })
  quiet("復旧手順が未定", { doc: `切り替え後の復旧手順は未定。${cutover}` })
  expect("戻せない境目のない切り替えの結論", { doc: `D1 を分け、A で受け付けて B は待機させる。${cutover}` }, "どの段階から戻せないか")
  quiet("戻せない境目を書いた結論", { doc: `D1 を分け、A で受け付けた後は今の D1 へ戻せない。${cutover}` })
  quiet("戻し方が決まっていないと書いた結論", { doc: `D1 を分ける。今の D1 へ戻す手順は材料で決まっていない。${cutover}` })
  // 状態の図だけ(画面・注文の状態)は切り替えの計画ではない
  quiet("状態の図だけの文書", { doc: "購入手続きの状態を作り直す。\n\n## 今の状態\n\n```states\n入力 -> 確認: 次へ\n```\n" })

  expect(
    "前提で確かめていない事柄を「満たす」と言い切る要約",
    { feature: { ...feature, summary: "RTO 4 時間を大阪の待機で満たす。" }, doc: "大阪に待機を置く。\n\n## 前提\n\n- RTO 4 時間に収まるかは未測定。段階3の訓練で測る。" },
    "「満たす」",
  )
  quiet("未確認を含む動作確認", { doc: "処理時間は実測で目標を満たす。\n\n## 動作確認\n\n- [x] 未確認のメールアドレスで登録できない" })
  quiet("条件を付けた要約", {
    feature: { ...feature, summary: "訓練で測って 4 時間以内なら、大阪の待機で満たす。" },
    doc: "大阪に待機を置く。\n\n## 前提\n\n- RTO 4 時間に収まるかは未測定。段階3の訓練で測る。",
  })
  quiet("確かめていない前提のない言い切り", { feature: { ...feature, summary: "RTO 4 時間を大阪の待機で満たす。" }, doc: "大阪に待機を置く。" })

  expect("量をぼかして大きく言う結論", { doc: "一般発売の間、決済の多くが失敗した。原因は接続の上限。" }, "「の多く」")
  quiet("量を数で言う結論", { doc: "一般発売の間、決済の約 26% が失敗した。" })
  quiet("量を言わない結論", { doc: "一般発売の間、決済が失敗した。原因は接続の上限。" })

  expect("ずれたときの線のない目標の日付", { doc: "1/6 に申請し、1/21 の全体公開を目指す。" }, "ずれたときの線")
  quiet("ずれたときの線を書いた目標の日付", { doc: "1/6 に申請し、1/21 の全体公開を目指す。揃わなければ次の営業日に順延する。" })

  // 見本は書き方の手本なので出ない。部品カタログ(parts.md)は計画ではなく、段階表の書き方の見本を含むので見ない
  for (const f of readdirSync(join(root, "examples")).filter((f) => /^[^.]+\.md$/.test(f))) {
    const data = JSON.parse(readFileSync(join(root, "examples", f.replace(/\.md$/, ".json")), "utf8"))
    const doc = readFileSync(join(root, "examples", f), "utf8").replace(/^# .*\n/, "")
    for (const x of conclusionIssues(validate({ ...data, doc }).spec, [parseDoc(doc)])) fail(`見本の examples/${f} に結論の注意が出る(${x.path} ${x.message})`)
  }
}
