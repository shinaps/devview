import { queue, verificationJobs } from "./parallel.ts"

export async function runCommand(command: string[], jobs: number) {
  const proc = Bun.spawn(command, {
    env: { ...process.env, SMOKE_ONLY: "", DEVVIEW_JOBS: String(jobs) },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const passed = code === 0 && !proc.signalCode
  if (!passed || process.env.SMOKE_TIME) process.stderr.write(stdout + stderr)
  return passed
}

export async function verify(mode: string, execute = runCommand, report: Pick<Console, "log" | "error" | "warn"> = console) {
  // smoke はビルド済みの HTML を開く。静的検査とサンプル検証はビルドに依存しない。
  if (!["", "--extended", "--full"].includes(mode)) throw new Error("使い方: bun run verify [--extended | --full]")
  const start = performance.now()
  const jobs = verificationJobs()
  const schedule = queue(jobs)
  report.log(`検査は最大 ${jobs} 並列`)
  const elapsed = (since: number) => ((performance.now() - since) / 1000).toFixed(2)
  async function run(name: string, ...args: string[]) {
    const t = performance.now()
    const passed = await execute([process.execPath, "run", name, ...args], jobs)
    report.log(`${passed ? "✓" : "✗"} ${name} ${elapsed(t)}s`)
    return passed
  }
  // ビルドだけで 500 MiB を超えるため、負荷が高いときは静的検査と重ねない。
  // 時間のかかる単体テストを先に始め、ブラウザはほかの検査が終わってから開く。
  const build = () => run("build")
  const tasks = [["unit"], ["typecheck"], ["lint"], ["format:check"], ["skill", "--check"], ["check", "examples"]]
  const parallelBuild = jobs > 2 ? schedule(build) : undefined
  const staticChecks = Promise.all(tasks.map(([name, ...args]) => schedule(() => run(name, ...args))))
  const [built, checks] = await Promise.all([parallelBuild ?? staticChecks.then(build), staticChecks])
  if (built) checks.push(await run(mode ? "smoke" : "daily"))
  if (!built || !checks.every(Boolean)) {
    report.error(`✗ verify ${elapsed(start)}s`)
    return 1
  }
  report.log(`✓ verify${mode ? " " + mode : " (日常確認)"} ${elapsed(start)}s`)
  const budget = mode ? 30 : 10
  if (performance.now() - start > budget * 1000) report.warn(`目標の${budget}秒を超えました。SMOKE_TIME=1 で計測の内訳を確認できます。`)
  return 0
}

if (import.meta.main) process.exitCode = await verify(process.argv.slice(2).join(" "))
