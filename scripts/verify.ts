// smoke はビルド済みの HTML を開く。静的検査とサンプル検証はビルドに依存しない。
const mode = process.argv.slice(2).join(" ")
if (!["", "--extended", "--full"].includes(mode)) throw new Error("使い方: bun run verify [--extended | --full]")
const full = mode === "--full"
const start = performance.now()
const elapsed = (since: number) => ((performance.now() - since) / 1000).toFixed(2)
async function run(name: string, ...args: string[]) {
  const t = performance.now()
  const proc = Bun.spawn([process.execPath, "run", name, ...args], {
    env: { ...process.env, SMOKE_FULL: full ? "1" : "0", SMOKE_ONLY: "" },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const passed = code === 0 && !proc.signalCode
  console.log(`${passed ? "✓" : "✗"} ${name} ${elapsed(t)}s`)
  if (!passed || process.env.SMOKE_TIME) process.stderr.write(stdout + stderr)
  return passed
}

const checks = await Promise.all([run("unit"), run("skill", "--check"), run("typecheck"), run("lint"), run("format:check"), run("build"), run("check", "examples")])
if (!checks.every(Boolean) || !(await run("daily")) || (mode && !(await run("smoke")))) {
  console.error(`✗ verify ${elapsed(start)}s`)
  process.exit(1)
}
console.log(`✓ verify${mode ? " " + mode : " (日常確認)"} ${elapsed(start)}s`)
if (!mode && performance.now() - start > 10000) console.warn("目標の10秒を超えました。SMOKE_TIME=1 で計測の内訳を確認できます。")
