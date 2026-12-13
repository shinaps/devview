import { latestCommand } from "../packages/schema/src/commands.ts"
// ビューアをビルドした環境で配布物を完成させ、利用者の端末での依存解決を不要にする。
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { name, description } from "../packages/cli/package.json"
import { version } from "../package.json"

const dir = mkdtempSync(join(tmpdir(), "devview-bundle-"))
const stage = join(dir, "app")
const archive = resolve("dist/devview.tar.gz")
try {
  const cli = join(stage, "packages/cli")
  mkdirSync(join(cli, "src"), { recursive: true })
  mkdirSync("dist", { recursive: true })
  // Playwright はブラウザ起動時に相対パスで補助ファイルを読むため、パッケージ単位で同梱する。
  // スキルが毎回確認する --version では、文書検証やコードの色付け用のファイルを読み込まない。
  await Bun.build({ entrypoints: ["packages/cli/src/index.ts"], target: "bun", splitting: true, outdir: join(cli, "src"), external: ["playwright-core"] })
  cpSync(realpathSync("node_modules/playwright-core"), join(stage, "node_modules/playwright-core"), { recursive: true })
  writeFileSync(join(cli, "package.json"), JSON.stringify({ version, type: "module" }))
  writeFileSync(join(stage, "devview"), '#!/usr/bin/env bun\nimport "./packages/cli/src/index.js"\n', { mode: 0o755 })
  for (const path of ["packages/viewer/dist/index.html", "packages/cli/dist/catalog.json", ".claude/skills/devview", ".claude/skills/devview-review", "catalog"]) {
    cpSync(path, join(stage, path), { recursive: true, verbatimSymlinks: true })
  }
  execFileSync("tar", ["-czf", archive, "-C", stage, "."], { env: { ...process.env, COPYFILE_DISABLE: "1" } })
  // 公開するアーカイブを空のホームに入れ、checkout の外からも CLI とスキルのリンクが使えることを確かめる。
  const env = { HOME: dir, PATH: process.env.PATH }
  const opts = { cwd: dir, env }
  execFileSync("bash", [resolve("scripts/setup.sh"), archive], opts)
  const installed = join(dir, ".local/bin/devview")
  if (execFileSync(installed, ["--version"], { ...opts, encoding: "utf8" }).trim() !== version) throw new Error("配布版のバージョンが一致しません")
  for (const client of [".claude", ".agents"]) {
    for (const skill of ["devview", "devview-review"]) realpathSync(join(dir, client, "skills", skill, "catalog.md"))
  }
  execFileSync(installed, ["catalog"], opts)
  if (!readFileSync(join(dir, "devview-catalog.html")).equals(readFileSync("dist/site/index.html"))) throw new Error("配布版の部品ガイドとサイトが一致しません")
  console.log(archive)

  // bunx はリンクを展開しないため、手引きを実体にする。Playwright も同梱しレジストリへのアクセスを不要にする。
  writeFileSync(join(cli, "package.json"), JSON.stringify({ version, type: "module", bunx: true }))
  const skills = ".claude/skills"
  rmSync(join(stage, skills), { recursive: true })
  for (const skill of ["devview", "devview-review"]) {
    cpSync(join(skills, skill), join(stage, skills, skill), { recursive: true, dereference: true })
  }
  const manifest = {
    name,
    version,
    description,
    type: "module",
    bin: { devview: "./devview" },
    engines: { bun: ">=1.4.0" },
    repository: { type: "git", url: "git+https://github.com/shinaps/devview.git" },
  }
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest))
  const pack = (file: string, root: string) => {
    const dest = resolve("dist", file)
    execFileSync("tar", ["-czf", dest, "-C", dir, root], { env: { ...process.env, COPYFILE_DISABLE: "1" } })
    console.log(dest)
    return dest
  }
  const pkg = pack("devview.tgz", "app")
  // npm には起動部分だけを置く。本体の更新は GitHub Releases だけで既存の利用者にも届く。
  const npm = join(dir, "package")
  mkdirSync(npm)
  const npmManifest = { ...manifest, bin: { devview: "launcher.ts" }, homepage: "https://shinaps.github.io/devview/" }
  writeFileSync(join(npm, "package.json"), JSON.stringify(npmManifest, null, 2))
  writeFileSync(join(npm, "launcher.ts"), readFileSync("scripts/launcher.ts"), { mode: 0o755 })
  writeFileSync(
    join(npm, "README.md"),
    `# DevView

[Bun](https://bun.com/) 1.4+ · macOS / Linux

    ${latestCommand} catalog
    ${latestCommand} recipe layers

Runs the latest DevView CLI from GitHub Releases. [Guide](${npmManifest.homepage})
`,
  )

  pack("run.tgz", "package")
  const bunxHome = join(dir, "bunx-home")
  mkdirSync(bunxHome)
  const optsX = { cwd: bunxHome, env: { ...env, HOME: bunxHome, BUN_INSTALL_CACHE_DIR: join(bunxHome, "cache") }, encoding: "utf8" as const }
  const invoke = (...args: string[]) => execFileSync(process.execPath, ["x", "--registry", "http://127.0.0.1:1", "-p", pkg, "devview", ...args], optsX).trim()
  // 分割した文書処理も、配布物だけで読み込めることを確かめる。
  invoke("check", resolve("examples/order-payments.md"))
  invoke("setup")
  for (const skill of ["devview", "devview-review"]) {
    const path = invoke("skill", skill)
    realpathSync(path)
    realpathSync(join(path, "..", "catalog.md"))
    for (const client of [".claude", ".agents"])
      if (!readFileSync(join(bunxHome, client, "skills", skill, "SKILL.md"), "utf8").includes(latestCommand + " skill " + skill))
        throw new Error("スキルが最新版を参照していません")
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
