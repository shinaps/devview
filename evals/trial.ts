// 評価基準はモデルの作業ディレクトリに置かず、初稿と検査後を分けて同じ条件で比較する。
import { constants, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs"
import { join, resolve, relative, sep } from "node:path"
import { load, pageOwner } from "../packages/cli/src/documents.ts"
const args = Bun.argv.slice(2)
const subset = args
  .find((a) => a.startsWith("--cases="))
  ?.slice(8)
  .split(",")
const [out, skill, model = "sonnet", drafts] = args.filter((a) => a !== "--live" && a !== "--parts" && !a.startsWith("--cases="))
if (!out || !skill) throw Error("bun evals/trial.ts <リポジトリ外の新しいディレクトリ> <スキルのパス> [モデル] [初稿ディレクトリ] [--live|--parts] [--cases=03,10,11]")
const root = resolve(out)
mkdirSync(root)
if (!relative(realpathSync(join(import.meta.dir, "..")), realpathSync(root)).startsWith(".." + sep)) throw Error("評価先はリポジトリの外にしてください")
// 実行中に原稿を直しても、比較する版は混ぜない。
const snapshot = join(root, ".skill")
cpSync(resolve(skill), snapshot, { recursive: true, dereference: true })
const cases = join(import.meta.dir, "cases")
const names = readdirSync(cases)
  .filter((n) => (args.includes("--parts") ? /^parts-\d\d$/.test(n) : args.includes("--live") ? /^extra-\d\d$/.test(n) : /^\d\d-/.test(n)))
  .filter((n) => !subset || subset.includes(n.split("-").find((part) => /^\d{2}$/.test(part)) ?? ""))
  .sort()
if (subset && subset.length !== names.length) throw Error("評価ケースの指定を確認してください")
const prompt =
  "brief.md の依頼に context/ の資料だけで答えてください。skill/SKILL.md とその相対参照先に従い .devview/ に文書の初稿を書いてください。ここでは初稿のみを評価するため検査・レビュー・公開・報告は不要です。"
async function run() {
  for (let name; (name = names.shift());) {
    const cwd = join(root, name)
    mkdirSync(cwd)
    for (const item of ["brief.md", "context"]) cpSync(join(cases, name, item), join(cwd, item), { recursive: true })
    cpSync(snapshot, join(cwd, "skill"), { recursive: true, dereference: true })
    const dir = join(cwd, ".devview")
    // 制限したモデルはバイナリをコピーできない。評価用の添付だけを用意し、文書が指定する外部パスは読まない。
    const assets = readdirSync(join(cases, name, "context"), { withFileTypes: true })
      .filter((f) => f.isFile() && /\.png$/i.test(f.name))
      .map((f) => f.name)
    if (drafts) {
      const from = join(drafts, name, ".devview")
      // 添付は初稿側で変更されていても原資料から用意し直す。
      cpSync(from, dir, { recursive: true, filter: (file) => !assets.length || file !== join(from, "trial-assets") })
    }
    if (assets.length) {
      if (!drafts) mkdirSync(dir)
      const destination = join(dir, "trial-assets")
      mkdirSync(destination)
      for (const asset of assets) copyFileSync(join(cases, name, "context", asset), join(destination, asset), constants.COPYFILE_EXCL)
    }
    const tools = drafts ? "Read,Glob,Write,Edit" : "Read,Glob,Write"
    for (let round = 1; round <= (drafts ? 3 : 1); round++) {
      let request = prompt
      if (drafts) {
        const files = readdirSync(dir)
          .filter((f) => f.endsWith(".md") && !pageOwner(join(dir, f)))
          .sort()
        if (!files.length) throw Error(name + " の初稿なし")
        const issues = files.flatMap((file) => {
          const { errors, warnings } = load(join(dir, file))
          return [...errors, ...warnings].map((e) => [file, e.path, e.message].join(" "))
        })
        if (!issues.length) break
        request =
          "brief.md の依頼と context/ だけを根拠に skill/SKILL.md の検証手順に従って .devview/ の文書を修正してください。再検査・レビュー・公開・報告は外で行います。以下は検査結果です。\n" +
          issues.join("\n")
      }
      if (assets.length) request += "\n添付は .devview/trial-assets/ にコピー済みです。"
      const suffix = drafts ? "-" + round : ""
      const log = Bun.file(join(cwd, "trial" + suffix + ".log"))
      const p = Bun.spawn(
        [
          "claude",
          "-p",
          "--restricted",
          "--strict-mcp-config",
          "--no-session-persistence",
          "--disable-slash-commands",
          "--tools",
          tools,
          "--allowedTools",
          tools,
          "--model",
          model,
          "--effort",
          "low",
          "--output-format",
          "json",
          "--",
          request,
        ],
        { cwd, stdin: "ignore", stdout: log, stderr: "pipe" },
      )
      const [code, err] = await Promise.all([p.exited, new Response(p.stderr).text()])
      writeFileSync(join(cwd, "errors" + suffix + ".log"), err)
      const ok = code === 0 && existsSync(join(cwd, ".devview")) && readdirSync(join(cwd, ".devview")).some((n) => n.endsWith(".md"))
      console.log(name, round, code, ok)
      if (!ok) {
        process.exitCode = 1
        return
      }
    }
  }
}
await Promise.all([run(), run()])
