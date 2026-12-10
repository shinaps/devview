// pnpm verify: 型・lint・ビルドを同時に走らせ、そのあとサンプルの check と smoke を通す。
// 段階ごとにかかった時間を出し、全体が目安の 75 秒を超えたら知らせる(遅くなったことに気づけるように)。
import { spawn } from "node:child_process"

const LIMIT = 75
const t0 = performance.now()
const sec = (t) => ((performance.now() - t) / 1000).toFixed(1)

/** pnpm <args> を走らせる。同時に走る段階の出力が混ざらないよう、失敗したときだけまとめて出す */
const run = (label, args) =>
  new Promise((ok, fail) => {
    const t = performance.now()
    const p = spawn("pnpm", ["--silent", ...args], { stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.stderr.on("data", (d) => (out += d))
    p.on("close", (code) => {
      console.log(`${code ? "✗" : "✓"} ${label} ${sec(t)}s`)
      if (code) {
        process.stderr.write(out)
        fail(new Error(label))
      } else ok()
    })
  })

try {
  // smoke は書き出した HTML を開くので、ビルドのあと
  await Promise.all([run("typecheck", ["typecheck"]), run("lint", ["lint"]), run("build", ["build"])])
  await run("check examples", ["check", "examples"])
  await run("smoke", ["smoke"])
} catch {
  console.error(`✗ verify に失敗しました(${sec(t0)}s)`)
  process.exit(1)
}
const total = Number(sec(t0))
console.log(`✓ verify ${total}s`)
if (total > LIMIT) console.warn(`注意: verify が ${LIMIT} 秒を超えました。SMOKE_TIME=1 pnpm smoke で遅い所を確かめてください`)
