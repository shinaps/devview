import { latestCommand } from "../packages/schema/src/commands.ts"
// ビューアをビルドした環境で配布物を完成させ、利用者の端末での依存解決を不要にする。
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { name, description, dependencies } from "../packages/cli/package.json"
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
  // ライブラリはインストールした版のビューアを使う。描画時に最新版を取りに行かない。
  const entry = "packages/cli/src/render"
  await Bun.build({ entrypoints: [entry + ".ts"], target: "node", format: "esm", outdir: join(cli, "src"), external: ["playwright-core"] })
  const cloudflare = "packages/cli/src/cloudflare"
  await Bun.build({
    entrypoints: [cloudflare + ".ts"],
    target: "browser",
    outdir: join(cli, "src"),
    external: ["@cloudflare/puppeteer"],
    // Bun は外部 import の属性を落とすため、Wrangler 用の Text モジュールを出力に直接指定する。
    banner: 'import template from "../../viewer/dist/index.html" with { type: "text" };',
  })
  const worker = "packages/cli/src/worker"
  await Bun.build({ entrypoints: [worker + ".ts"], target: "browser", outdir: join(cli, "src"), external: ["@resvg/resvg-wasm", "@resvg/resvg-wasm/index_bg.wasm"] })
  execFileSync("bun", [
    "x",
    "tsrs",
    "-p",
    "packages/cli",
    "--rootDir",
    "packages/cli/src",
    "--noEmit",
    "false",
    "--declaration",
    "--emitDeclarationOnly",
    "--outDir",
    join(dir, "types"),
  ])
  const types = ["render", "render-types", "worker", "cloudflare"].map((name) => "packages/cli/src/" + name + ".d.ts")
  for (const path of types) cpSync(join(dir, "types", path.split("/").pop()!), join(stage, path))
  const entryOf = (path: string) => ({ types: "./" + path + ".d.ts", import: "./" + path + ".js" })
  const manifest = {
    exports: { ".": entryOf(entry), "./worker": entryOf(worker), "./cloudflare": entryOf(cloudflare) },
    peerDependencies: { "@cloudflare/puppeteer": dependencies["@cloudflare/puppeteer"], "@resvg/resvg-wasm": dependencies["@resvg/resvg-wasm"] },
    peerDependenciesMeta: { "@cloudflare/puppeteer": { optional: true }, "@resvg/resvg-wasm": { optional: true } },
    types: "./" + entry + ".d.ts",
    name,
    version,
    description,
    type: "module",
    bin: { devview: "./devview" },

    repository: { type: "git", url: "git+https://github.com/shinaps/devview.git" },
  }
  writeFileSync(join(stage, "package.json"), JSON.stringify({ ...manifest, engines: { bun: ">=1.4.0" } }))
  const pack = (file: string, root: string) => {
    const dest = resolve("dist", file)
    execFileSync("tar", ["-czf", dest, "-C", dir, root], { env: { ...process.env, COPYFILE_DISABLE: "1" } })
    console.log(dest)
    return dest
  }
  const pkg = pack("devview.tgz", "app")
  // npm の CLI は引き続き最新リリースを起動する。ライブラリには描画に必要なものだけを入れる。
  const npm = join(dir, "package")
  mkdirSync(npm)
  for (const path of [entry + ".js", worker + ".js", cloudflare + ".js", ...types, "packages/viewer/dist/index.html"]) cpSync(join(stage, path), join(npm, path))
  const npmManifest = {
    ...manifest,
    dependencies: { "playwright-core": dependencies["playwright-core"] },
    bin: { devview: "launcher.ts" },
    homepage: "https://shinaps.github.io/devview/",
  }
  writeFileSync(join(npm, "package.json"), JSON.stringify(npmManifest, null, 2))
  writeFileSync(join(npm, "launcher.ts"), readFileSync("scripts/launcher.ts"), { mode: 0o755 })
  writeFileSync(
    join(npm, "README.md"),
    `# DevView

[Bun](https://bun.com/) 1.4+ · macOS / Linux

    ${latestCommand} catalog
    ${latestCommand} recipe layers

Runs the latest DevView CLI from GitHub Releases. [Guide](${npmManifest.homepage})

## Render a PNG in Node.js or Bun

    import { render } from "@shinaps/devview"
    const png = await render({ type: "stats", data: [{ label: "Orders", value: 1250 }] })

Requires Chrome or Chromium. [Cloudflare Workers](https://github.com/shinaps/devview/blob/main/docs/workers.md) supports WebAssembly or Browser Run. [Batch rendering and Slack](https://github.com/shinaps/devview/blob/main/docs/render.md)
`,
  )

  pack("run.tgz", "package")
  // npm の公開対象だけで import と画像生成が完結することを、CLI の起動確認とは分けて確かめる。
  cpSync(join(stage, "node_modules/playwright-core"), join(npm, "node_modules/playwright-core"), { recursive: true })
  execFileSync(
    process.execPath,
    [
      "-e",
      `import {render} from "@shinaps/devview"; const png=await render({type:"stats",data:[{label:"件数",value:1}]}); if(png.toString("ascii",1,4)!=="PNG")throw new Error("PNG を生成できません")`,
    ],
    { cwd: npm },
  )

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
