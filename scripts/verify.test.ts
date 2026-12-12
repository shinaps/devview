import { queue } from "./parallel.ts"
import { runCommand, verify } from "./verify.ts"
import { expect, test } from "bun:test"

// シグナルで中断するプロセスだけを実行する。ほかの検査も起動すると、高負荷時に中断を検証する前に時間切れになる。
test("smoke がシグナルで終了したら verify も失敗する", async () => {
  const lines: string[] = []
  const log = (message: string) => lines.push(message)
  const code = await verify(
    "--full",
    async ([, , name, ...args], jobs) => {
      if (name === "smoke") return runCommand(["sh", "-c", "kill -TERM $$"], jobs)
      return name !== "skill" || args[0] === "--check"
    },
    { log, error: log, warn: log },
  )
  expect(lines.join("\n")).toContain("✓ skill")
  expect(lines.join("\n")).toContain("✗ smoke")
  expect(code).toBe(1)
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
