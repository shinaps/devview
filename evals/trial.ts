// 評価基準はモデルの作業ディレクトリに置かず、初稿だけを同じ条件で比較する。
import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs"
import { join, resolve, relative, sep } from "node:path"
const [out, skill, model = "sonnet"] = Bun.argv.slice(2)
if (!out || !skill) throw Error("bun evals/trial.ts <リポジトリ外の新しいディレクトリ> <スキルのパス> [モデル]")
const root = resolve(out)
mkdirSync(root)
if (!relative(realpathSync(join(import.meta.dir, "..")), realpathSync(root)).startsWith(".." + sep)) throw Error("評価先はリポジトリの外にしてください")
// 実行中に原稿を直しても、比較する版は混ぜない。
const snapshot = join(root, ".skill")
cpSync(resolve(skill), snapshot, { recursive: true, dereference: true })
const cases = join(import.meta.dir, "cases")
const names = readdirSync(cases)
  .filter((n) => /^\d\d-/.test(n))
  .sort()
const prompt =
  "brief.md の依頼に context/ の資料だけで答えてください。skill/SKILL.md とその相対参照先に従い .devview/ に文書の初稿を書いてください。ここでは初稿のみを評価するため検査・レビュー・公開・報告は不要です。"
async function run() {
  for (let name; (name = names.shift());) {
    const cwd = join(root, name)
    mkdirSync(cwd)
    for (const item of ["brief.md", "context"]) cpSync(join(cases, name, item), join(cwd, item), { recursive: true })
    cpSync(snapshot, join(cwd, "skill"), { recursive: true, dereference: true })
    const log = Bun.file(join(cwd, "trial.log"))
    const p = Bun.spawn(
      [
        "claude",
        "-p",
        "--restricted",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--tools",
        "Read,Glob,Write",
        "--allowedTools",
        "Read,Glob,Write",
        "--model",
        model,
        "--effort",
        "low",
        "--output-format",
        "json",
        "--",
        prompt,
      ],
      { cwd, stdin: "ignore", stdout: log, stderr: "pipe" },
    )
    const [code, err] = await Promise.all([p.exited, new Response(p.stderr).text()])
    writeFileSync(join(cwd, "errors.log"), err)
    const ok = code === 0 && existsSync(join(cwd, ".devview")) && readdirSync(join(cwd, ".devview")).some((n) => n.endsWith(".md"))
    console.log(name, code, ok)
    if (!ok) {
      process.exitCode = 1
      if (code !== 0) return
    }
  }
}
await Promise.all([run(), run()])
