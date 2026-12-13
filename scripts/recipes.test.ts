import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { workTime } from "../packages/cli/src/recipes/activity.ts"

test("作業記録の日付と分類で集計し、未記録の日を補間しない", () => {
  const row = { date: "2024-02-29", minutes: 45, category: "調査" }
  const report = workTime([row, { ...row, date: "2024-03-02" }, { ...row, minutes: 30, category: "実装" }]).join("\n")
  expect(report).toContain("2時間0分")
  expect(report).toContain("2024-03-01 | 0")
  expect(report).toContain("| 調査 | 90 |")
  expect(() => workTime([row, { ...row, date: "2025-02-29" }])).toThrow("2件目")
})

test("調査した作業記録を標準入力で渡してもファイルと同じ結果になる", () => {
  const dir = mkdtempSync(join(tmpdir(), "devview-work-"))
  try {
    const data = JSON.stringify([{ date: "2026-12-01", minutes: 90, category: "調査" }])
    writeFileSync(join(dir, "log.json"), data)
    for (const input of ["log.json", "-"]) {
      execFileSync(process.execPath, [join(import.meta.dir, "../packages/cli/bin/devview.js"), "recipe", "time", "--log", input, "-o", "out" + input + ".md"], {
        cwd: dir,
        input: input === "-" ? data : "",
      })
    }
    expect(readFileSync(join(dir, "out-.md"), "utf8")).toBe(readFileSync(join(dir, "outlog.json.md"), "utf8"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// 作業ツリーが違っても、同じコミットを対象にしたレポートは変えない。
test("レシピは Git の確定した内容だけを読み、出力時に既存ファイルを上書きしない", () => {
  const dir = mkdtempSync(join(tmpdir(), "devview-recipes-"))
  const cli = join(import.meta.dir, "../packages/cli/bin/devview.js")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir })
  const run = (name: string) => Bun.spawnSync([process.execPath, cli, "recipe", name, "-o", name + ".md"], { cwd: dir })
  try {
    git("init", "-q")
    mkdirSync(join(dir, "web"))
    mkdirSync(join(dir, "server"))
    writeFileSync(join(dir, "web/app.ts"), 'import {load} from "../server/data.js"; load()')
    writeFileSync(join(dir, "server/data.ts"), 'export function load(){ throw new Error("実行禁止") }')
    git("add", "web", "server")
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "example")
    writeFileSync(join(dir, "web/app.ts"), "")
    expect(run("layers").exitCode).toBe(0)
    const report = readFileSync(join(dir, "layers.md"), "utf8")
    expect(report).toContain("| web | server | 1 |")
    expect(report).not.toContain("実行禁止")
    expect(run("time").exitCode).toBe(0)
    expect(readFileSync(join(dir, "time.md"), "utf8")).toContain("実働時間は不明")
    writeFileSync(join(dir, "time.md"), "手書き")
    expect(run("time").exitCode).toBe(1)
    expect(readFileSync(join(dir, "time.md"), "utf8")).toBe("手書き")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
