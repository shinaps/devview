// 版を上げて出す: pnpm release patch|minor|major(または 1.2.3)
// 版を揃える → CHANGELOG の「次の版」を版の見出しにする → 全部の確かめ(verify --full)→ コミット → タグ・GitHub の下書き → npm → GitHub 公開 → main に push → このMacで install.sh → --version を確かめる。
// 手順を1つにまとめるのは、版の付け忘れ・タグだけ忘れ・手元が古いまま、のような漏れをなくすため。
// 途中(コミットの後)で止まったら、pnpm release <今の版> で続きから出し直す。版を上げるコミットまでは済んでいるので、
// push・タグ・GitHub リリース・npm のうち済んでいないものだけを行い、install.sh と --version の確かめまで進める。
import { checkPublisher, publishNpm } from "./npm-release.ts"
import { basename } from "node:path"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts })
const out = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
/** 終了コードが 0 か(出力は捨てる) */
const ok = (cmd, args) => {
  try {
    execFileSync(cmd, args, { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}
const die = (msg) => {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const bump = process.argv[2]
if (!bump) die("使い方: pnpm release patch|minor|major(または 1.2.3)。修正は patch、機能追加は minor。途中で止まったら pnpm release <今の版> で続きから")

// 4つの package.json の版が揃っていなければ、どれを上げるかがわからないので止める(置き換えが一部だけ効いて、版がずれたまま出るのを防ぐ)
const files = ["package.json", "packages/cli/package.json", "packages/schema/package.json", "packages/viewer/package.json"]
const versions = files.map((f) => JSON.parse(readFileSync(f, "utf8")).version)
if (new Set(versions).size !== 1)
  die(`版が揃っていません(${files.map((f, i) => `${f} ${versions[i]}`).join("・")})。4つの "version" を同じ版に直してコミットしてから実行してください`)
const cur = versions[0]
// 今の版を渡したら、前の実行の続き(版を上げるコミットは済んでいる)
const resume = bump === cur
const [a, b, c] = cur.split(".").map(Number)
const next = resume ? cur : ({ major: `${a + 1}.0.0`, minor: `${a}.${b + 1}.0`, patch: `${a}.${b}.${c + 1}` }[bump] ?? bump)
if (!/^\d+\.\d+\.\d+$/.test(next)) die(`版の指定がわかりません: ${bump}`)
if (!resume && Bun.semver.order(cur, next) >= 0) die("今の版より新しい版を指定してください")
const tag = `v${next}`

// 版を上げる前に、後の段で要るものを確かめる(版を上げてから足りないことに気づくと、途中で止まった版が残る)
if (!ok("gh", ["auth", "status"])) die("gh で GitHub にログインしていません。gh auth login でログインしてから実行してください")
if (!ok("sh", ["-c", "command -v devview"])) die("devview が PATH にありません。~/.local/bin を PATH に足してから実行してください(最後に devview --version で出した版を確かめます)")

// gh の既定リポジトリが別のプロジェクトを指しても、公開とダウンロードは同じ正本を使う。
process.env.GH_REPO = "github.com/shinaps/devview"
await checkPublisher(next, resume)

// 手元の変更を巻き込まない・古い main から出さない
if (out("git", ["status", "--porcelain"])) die("コミットしていない変更があります。先にコミットしてください")
if (out("git", ["branch", "--show-current"]) !== "main") die("main で実行してください")
/** origin とのやりとり(fetch・ls-remote)。版を上げる前の段の失敗は、スタックトレースではなく何を確かめるかの1行で止める */
const remote = (f) => {
  try {
    return f()
  } catch {
    die("origin に届きませんでした。ネットワークと git の認証を確かめてから実行してください")
  }
}
remote(() => run("git", ["fetch", "-q", "--tags", "origin", "main"]))
const head = out("git", ["rev-parse", "HEAD"])
const remoteHead = out("git", ["rev-parse", "origin/main"])
const hasTag = () => ok("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}`])
const remoteTag = () => !!out("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`])

let notes
let commit
if (resume) {
  // 版を上げたコミット。タグはこれに付ける(後に別のコミットが積まれていても、確かめた版に付ける)
  commit = out("git", ["log", "-n1", "--format=%H", "--fixed-strings", `--grep=版を ${next} にする`])
  if (!commit) die(`「版を ${next} にする」のコミットがありません。新しい版を出すなら pnpm release patch|minor|major で実行してください`)
  // push していない版のコミットは、手元の先頭がそれのとき(確かめていないコミットを一緒に push しない)だけ続きから出す
  const pushed = ok("git", ["merge-base", "--is-ancestor", commit, "origin/main"])
  if (!pushed && (head !== commit || !ok("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"])))
    die(`版を ${next} にしたコミットのあとに別のコミットがあるか、origin main と分かれています。git log で確かめてから実行してください`)
  const log = readFileSync("CHANGELOG.md", "utf8")
  notes = log.match(new RegExp(`\\n## ${next.replace(/\./g, "\\.")}\\n([\\s\\S]*?)(?=\\n## |$)`))?.[1].trim()
  if (!notes) die(`CHANGELOG.md に「## ${next}」の変更が書かれていません`)
} else {
  if (head !== remoteHead) {
    // 前の実行が版を上げるコミットの後(push など)で止まったときは、版はもう上がっている。新しい版ではなく、その版の続きを案内する
    const ahead = ok("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"])
    if (ahead && out("git", ["log", "-n1", "--format=%s"]) === `版を ${cur} にする`)
      die(`前の実行が版を ${cur} にしたところで止まっています。pnpm release ${cur} で続きから出してください`)
    die("origin main と一致していません(pull か push してから)")
  }
  if (hasTag() || remote(remoteTag)) die(`タグ ${tag} が既にあります。前の実行の続きなら pnpm release ${next}、別の版を出すなら版を指定して実行してください`)

  const log = readFileSync("CHANGELOG.md", "utf8")
  const m = log.match(/## 次の版\n([\s\S]*?)(?=\n## )/)
  if (!m || !m[1].trim()) die("CHANGELOG.md の「## 次の版」に変更が書かれていません")
  notes = m[1].trim()

  run("bun", ["run", "skill", "--check"])
  for (const f of files) writeFileSync(f, readFileSync(f, "utf8").replace(`"version": "${cur}"`, `"version": "${next}"`))
  // 次の変更を書く「次の版」の見出しは残す(なくすと、次の変更の書き場所がなくなり書き忘れる)
  writeFileSync("CHANGELOG.md", log.replace("## 次の版\n", `## 次の版\n\n## ${next}\n`))

  const skills = ["devview", "devview-review", "devview-pr"].map((s) => `.claude/skills/${s}/SKILL.md`)
  try {
    run("bun", ["run", "skill"])
    // 出す版は全部の確かめで見る(普段の verify は速い確かめで、埋め込みの枠や構成図の全部の幅を外している)
    run("bun", ["run", "verify", "--full"])
  } catch {
    // 版を上げたファイルを元に戻す(残すと、次の実行が「コミットしていない変更」で止まり、手で戻す手間が要った)
    run("git", ["checkout", "--", ...files, ...skills, "CHANGELOG.md"])
    die("verify に失敗したので、版は上げずに元に戻しました")
  }
  run("git", ["add", ...files, ...skills, "CHANGELOG.md"])
  run("git", ["commit", "-q", "-m", `版を ${next} にする`])
  commit = out("git", ["rev-parse", "HEAD"])
}

// ここからは、済んだ段を飛ばして何度でも流せる。途中で落ちたら同じ版で続きから出し直す
try {
  run("git", ["fetch", "-q", "origin", "main"])
  const published = ok("git", ["merge-base", "--is-ancestor", commit, "origin/main"])
  if (!published && !ok("git", ["merge-base", "--is-ancestor", "origin/main", commit])) die("検証中に origin/main が進みました。公開前に履歴を確認してください。")
  // 初回は配布物を添えて公開し、再開時も別の版のビルドを既存タグに載せない。
  const released = ok("gh", ["release", "view", tag])
  const release = released ? JSON.parse(out("gh", ["release", "view", tag, "--json", "assets,isDraft"])) : undefined
  const assets = ["devview.tar.gz", "devview.tgz", "run.tgz", "site/index.html"]
    .filter((file) => {
      const existing = release?.assets.find((asset) => asset.name === basename(file))
      if (existing && (existing.state !== "uploaded" || !(existing.size > 0))) die(`${tag} の ${file} がアップロード途中です。GitHub Release を確認してください`)
      return !existing
    })
    .map((file) => "dist/" + file)
  if (assets.length) {
    if (out("git", ["rev-parse", "HEAD"]) !== commit) die("配布ファイルは対象コミットで作成してください")
    run("bun", ["run", "bundle"])
  }
  // 配布物を作れなかった版のタグが公開されると、修正後に同じ版で再開できない。
  if (!hasTag()) run("git", ["tag", "-a", tag, "-m", `devview ${next}`, commit])
  if (out("git", ["rev-parse", `refs/tags/${tag}^{commit}`]) !== commit) die(`${tag} が配布するコミットと一致しません`)
  if (!remoteTag()) run("git", ["push", "-q", "origin", tag])
  else run("git", ["fetch", "-q", "origin", `refs/tags/${tag}:refs/tags/${tag}`])
  if (assets.length) {
    if (released) run("gh", ["release", "upload", tag, ...assets])
    else
      run("gh", [
        "release",
        "create",
        tag,
        ...assets,
        "--verify-tag",
        "--draft",
        "--title",
        `devview ${next}`,
        "--notes",
        `${notes}\n\nインストール・更新の手順は README の「エージェント向け: インストール手順」。`,
      ])
  }

  // npm の認証待ちで CLI の latest だけ先に切り替わらないようにする。
  await publishNpm(next, resume && process.argv[3] === "--retry-npm")
  if (!released || release.isDraft) run("gh", ["release", "edit", tag, "--draft=false"])
  // Skills CLI は main から取得する。指定した版の配布物を取得できるようになってから更新する。
  if (!published && !ok("git", ["push", "-q", "origin", "main"]))
    die(`${tag} は公開済みです。origin/main と分岐した場合はタグのコミットを保持してマージし、検証後 main に push して pnpm release ${next} で再開してください。`)

  // このMacの CLI とスキルを新しい版にし、実際に呼ばれる devview の版を確かめる
  run("bash", ["scripts/install.sh"])
} catch (error) {
  if (error instanceof Error) console.error(error.message)
  die(`途中で止まりました(上の出力を見てください)。直したら pnpm release ${next} で続きから出し直せます`)
}
const got = out("devview", ["--version"])
if (got !== next) die(`devview --version が ${got} のままです(${next} のはず)。PATH の devview がこのリポジトリを指しているか確かめ、pnpm release ${next} で出し直してください`)
console.log(`✓ devview ${next} を出し、このMacも ${next} になりました`)
