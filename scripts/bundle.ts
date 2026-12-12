import { inlineData } from "../packages/cli/src/html.ts"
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
  await Bun.build({ entrypoints: ["packages/cli/src/index.ts"], target: "bun", outdir: join(cli, "src"), external: ["playwright-core"] })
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

  // npm 版は PATH に CLI を置かないため、ガイドからコピーするコマンドも bunx に揃える。
  writeFileSync(join(cli, "package.json"), JSON.stringify({ version, type: "module", npm: true }))
  const catalog = join(cli, "dist/catalog.json")
  const data = JSON.parse(readFileSync(catalog, "utf8"))
  data.guide.npm = true
  for (const recipe of data.guide.recipes) recipe.source = recipe.source.replace(/^devview recipe /gm, `bunx ${name}@latest recipe `)
  writeFileSync(catalog, inlineData(data))

  // npm はシンボリックリンクを収録しない。スキルの相対参照をパッケージ内だけで解決できるようにする。
  const skills = ".claude/skills"
  rmSync(join(stage, skills), { recursive: true })
  for (const skill of ["devview", "devview-review"]) {
    cpSync(join(skills, skill), join(stage, skills, skill), { recursive: true, dereference: true })
  }
  writeFileSync(
    join(stage, "README.md"),
    `# DevView

Bun 1.4 以上で実行できます。

- 部品ガイドを開くための HTML を生成: \`bunx ${name}@latest catalog\`
- Claude Code・Codex にスキルを登録（初回のみ）: \`bunx ${name}@latest setup\`
- コードの構成を可視化: \`bunx ${name}@latest recipe layers\`

[使い方](https://github.com/shinaps/devview#readme)
`,
  )
  const manifest = {
    name,
    version,
    description,
    type: "module",
    bin: { devview: "./devview" },
    engines: { bun: ">=1.4.0" },
    repository: { type: "git", url: "git+https://github.com/shinaps/devview.git" },
    dependencies: { "playwright-core": JSON.parse(readFileSync(join(stage, "node_modules/playwright-core/package.json"), "utf8")).version },
    files: ["devview", "packages", ".claude/skills"],
  }
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2))
  const pkg = resolve("dist/devview.tgz")
  execFileSync(process.execPath, ["pm", "pack", "--ignore-scripts", "--filename", pkg], { cwd: stage })
  // 展開した実物を使う。開発用のリンクや起動元の作業ディレクトリに依存するとここで失敗する。
  execFileSync("tar", ["-xzf", pkg, "-C", dir])
  const npmCli = join(dir, "package/devview")
  const npmHome = join(dir, "npm-home")
  const npmOpts = { cwd: dir, env: { ...env, HOME: npmHome }, encoding: "utf8" as const }
  execFileSync(npmCli, ["setup"], npmOpts)
  for (const skill of ["devview", "devview-review"]) {
    const path = execFileSync(npmCli, ["skill", skill], npmOpts).trim()
    realpathSync(path)
    realpathSync(join(path, "..", "catalog.md"))
    for (const client of [".claude", ".agents"])
      if (!readFileSync(join(npmHome, client, "skills", skill, "SKILL.md"), "utf8").includes(name + "@latest skill " + skill)) throw new Error("スキルが最新版を参照していません")
  }
  console.log(pkg)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
