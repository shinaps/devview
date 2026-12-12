import { queue } from "./parallel.ts"
import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

// 実際の検証を二重に走らせず、子の中断をリリースの成功として扱わないことを確かめる。
test("smoke がシグナルで終了したら verify も失敗する", () => {
  const cwd = mkdtempSync(join(tmpdir(), "devview-verify-"))
  try {
    const scripts = Object.fromEntries(["unit", "skill", "daily", "typecheck", "lint", "build", "format:check", "check"].map((name) => [name, "true"]))
    scripts.skill = "test --check ="
    scripts.smoke = "bun -e 'process.kill(process.pid, \"SIGTERM\")'"
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts }))
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "verify.ts"), "--full"], { cwd })
    expect(result.stdout.toString()).toContain("✓ skill")
    expect(result.stdout.toString()).toContain("✗ smoke")
    expect(result.exitCode).toBe(1)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test("途中で失敗しても枠を返し、待機中の検査が上限内で完了する", async () => {
  const schedule = queue(2)
  let active = 0,
    peak = 0
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, (_, i) =>
      schedule(async () => {
        peak = Math.max(peak, ++active)
        await Promise.resolve()
        active--
        if (i < 2) throw new Error("中断")
      }),
    ),
  )
  expect(peak).toBe(2)
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4)
})
