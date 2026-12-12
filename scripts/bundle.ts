// ビューアをビルドした環境で配布物を完成させ、利用者の端末での依存解決を不要にする。
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { documentData } from "../packages/cli/src/html.ts"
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
  if (documentData(readFileSync(join(dir, "devview-catalog.html"), "utf8")) !== readFileSync("packages/cli/dist/catalog.json", "utf8"))
    throw new Error("配布版の部品カタログが一致しません")
  console.log(archive)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
