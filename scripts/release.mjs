// 版を上げて出す: pnpm release patch|minor|major(または 1.2.3)
// 版を揃える → CHANGELOG の「次の版」を版の見出しにする → 全部の確かめ(verify --full)→ コミット・push → タグ・GitHub リリース → このMacで install.sh → --version を確かめる。
// 手順を1つにまとめるのは、版の付け忘れ・タグだけ忘れ・手元が古いまま、のような漏れをなくすため。
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts })
const out = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim()
const die = (msg) => {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const bump = process.argv[2]
if (!bump) die("使い方: pnpm release patch|minor|major(または 1.2.3)。修正は patch、機能追加は minor")

// 手元の変更を巻き込まない・古い main から出さない
if (out("git", ["status", "--porcelain"])) die("コミットしていない変更があります。先にコミットしてください")
if (out("git", ["branch", "--show-current"]) !== "main") die("main で実行してください")
run("git", ["fetch", "-q", "origin", "main"])
if (out("git", ["rev-parse", "HEAD"]) !== out("git", ["rev-parse", "origin/main"])) die("origin main と一致していません(pull か push してから)")

const files = ["package.json", "packages/cli/package.json", "packages/schema/package.json", "packages/viewer/package.json"]
const cur = JSON.parse(readFileSync("package.json", "utf8")).version
const [a, b, c] = cur.split(".").map(Number)
const next = { major: `${a + 1}.0.0`, minor: `${a}.${b + 1}.0`, patch: `${a}.${b}.${c + 1}` }[bump] ?? bump
if (!/^\d+\.\d+\.\d+$/.test(next)) die(`版の指定がわかりません: ${bump}`)

const log = readFileSync("CHANGELOG.md", "utf8")
const m = log.match(/## 次の版\n([\s\S]*?)(?=\n## )/)
if (!m || !m[1].trim()) die("CHANGELOG.md の「## 次の版」に変更が書かれていません")
const notes = m[1].trim()

for (const f of files) writeFileSync(f, readFileSync(f, "utf8").replace(`"version": "${cur}"`, `"version": "${next}"`))
// 次の変更を書く「次の版」の見出しは残す(なくすと、次の変更の書き場所がなくなり書き忘れる)
writeFileSync("CHANGELOG.md", log.replace("## 次の版\n", `## 次の版\n\n## ${next}\n`))

try {
  // 出す版は全部の確かめで見る(普段の verify は速い確かめで、埋め込みの枠や構成図の全部の幅を外している)
  run("pnpm", ["verify", "--full"])
} catch {
  // 版を上げたファイルを元に戻す(残すと、次の実行が「コミットしていない変更」で止まり、手で戻す手間が要った)
  run("git", ["checkout", "--", ...files, "CHANGELOG.md"])
  die("verify に失敗したので、版は上げずに元に戻しました")
}
run("git", ["add", ...files, "CHANGELOG.md"])
run("git", ["commit", "-q", "-m", `版を ${next} にする`])
run("git", ["push", "-q", "origin", "main"])
run("git", ["tag", "-a", `v${next}`, "-m", `devview ${next}`])
run("git", ["push", "-q", "origin", `v${next}`])
run("gh", ["release", "create", `v${next}`, "--title", `devview ${next}`, "--notes", `${notes}\n\nインストール・更新の手順は README の「エージェント向け: インストール手順」。`])

// このMacの CLI とスキルを新しい版にし、実際に呼ばれる devview の版を確かめる
run("bash", ["scripts/install.sh"])
const got = out("devview", ["--version"])
if (got !== next) die(`devview --version が ${got} のままです(${next} のはず)`)
console.log(`✓ devview ${next} を出し、このMacも ${next} になりました`)
