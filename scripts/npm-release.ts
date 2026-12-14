import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { name } from "../packages/cli/package.json"

const npm = "npm-devview"
// pnpm が子プロセスへ渡す独自設定は npm の設定ではない。認証用の環境は維持する。
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_config_(npm_globalconfig|verify_deps_before_run|_jsr_registry)$/i.test(key)))
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { env, encoding: "utf8" }).trim()
async function registry() {
  const res = await fetch("https://registry.npmjs.org/" + name.replace("/", "%2f"), { signal: AbortSignal.timeout(15000), headers: { "cache-control": "no-cache" } })
  if (!res.ok) throw Error("npm の配布状態を確認できません")
  return res.json()
}

export async function checkPublisher(version: string, resume: boolean) {
  if (process.platform !== "darwin" || process.env.CI || run(npm, "whoami") !== "shinaps") throw Error("オーナーの Mac で npm-devview の認証を確認してください")
  const data = await registry()
  const order = Bun.semver.order(data["dist-tags"].latest, version)
  if (order > 0 || (!resume && (order === 0 || data.versions[version]))) throw Error("npm に同じ版か新しい版があります")
}

export function verifyVersion(current: string, target: string, existing: string | undefined, integrity: string) {
  if (existing && existing !== integrity) throw Error("npm にある同じ版の内容が GitHub と異なります")
  if (current === target && existing === integrity) return "done"
  if (Bun.semver.order(current, target) > 0) throw Error("npm の latest を自動で変更できません。版と配布物を確認してください")
  // npm のパッケージ本体と latest が同時に見えるとは限らない。再送せず両方の反映を待つ。
  if (existing || current === target) return "pending"
  return "publish"
}

// 再開時も作業ツリーや dist を信用せず、GitHub にアップロード済みの配布物をそのまま渡す。
export async function publishNpm(version: string, retry = false) {
  const dir = mkdtempSync(join(tmpdir(), "devview-npm-"))
  try {
    const tag = "v" + version
    run("gh", "release", "download", tag, "--pattern", "run.tgz", "--dir", dir)
    const file = join(dir, "run.tgz")
    const manifest = JSON.parse(run("tar", "-xOf", file, "package/package.json"))
    if (manifest.name !== name || manifest.version !== version) throw Error("GitHub のパッケージ名または版が一致しません")
    const integrity = "sha512-" + createHash("sha512").update(readFileSync(file)).digest("base64")
    async function state() {
      const data = await registry()
      return verifyVersion(data["dist-tags"].latest, version, data.versions[version]?.dist.integrity, integrity)
    }
    // 公開前のスキャン中はレジストリに版が現れない。中断後も同じ Mac から二重送信しない。
    const receipt = run("git", "rev-parse", "--git-path", "devview-npm-" + version)
    const status = await state()
    const recorded = existsSync(receipt)
    if (recorded && readFileSync(receipt, "utf8") !== integrity) throw Error("npm の送信記録と一致しません: " + receipt)
    const recovery = `送信記録: ${receipt}。npm 側で未受理を確認した場合だけ pnpm release ${version} --retry-npm で再送してください`
    if (status === "publish") {
      console.log(recovery)
      if (!recorded || retry) {
        // publish の直後にプロセスが止まっても、再開時はまず反映を待つ。
        if (!recorded) writeFileSync(receipt, integrity, { flag: "wx" })
        execFileSync(npm, ["publish", file, "--access", "public"], { env, stdio: "inherit" })
      }
    }
    // npm の公開前スキャンは混雑時に15分を超える。応答が一時的に欠けても再開できる。
    if (status !== "done") {
      console.log("npm の公開を確認中 " + version)
      const deadline = Date.now() + 30 * 60_000
      for (;;) {
        await Bun.sleep(15000)
        if ((await state()) === "done") break
        if (Date.now() >= deadline) throw Error("npm の反映を確認できません。" + recovery)
      }
    }
    rmSync(receipt, { force: true })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
