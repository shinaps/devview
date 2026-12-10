// pnpm verify: 型・lint・ビルド・サンプルの check を同時に走らせ、そのあと smoke を通す。
// 普段(push の前)は速い確かめ: smoke は通常の表示のライトと主な幅・テーマの組だけ(目安 30 秒)。
// pnpm verify --full は全部の確かめ: 埋め込みの枠・構成図の全部の幅なども含めた smoke(目安 60 秒)。release の前はこちら。
// 段階ごとにかかった時間を出し、全体が目安(空いた機械で)を超えたら知らせる(遅くなったことに気づけるように)。
import { spawn } from "node:child_process"

const full = process.argv.includes("--full")
const LIMIT = full ? 60 : 30
const t0 = performance.now()
const sec = (t) => ((performance.now() - t) / 1000).toFixed(1)

/** pnpm <args> を走らせる。同時に走る段階の出力が混ざらないよう、失敗したときだけまとめて出す(echo は成功しても出す行) */
const run = (label, args, env = {}, echo = () => false) =>
  new Promise((ok, fail) => {
    const t = performance.now()
    const p = spawn("pnpm", ["--silent", ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } })
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.stderr.on("data", (d) => (out += d))
    p.on("close", (code) => {
      console.log(`${code ? "✗" : "✓"} ${label} ${sec(t)}s`)
      if (code) {
        process.stderr.write(out)
        fail(new Error(label))
      } else {
        for (const l of out.split("\n").filter(echo)) console.log(`  ${l}`)
        ok()
      }
    })
  })

try {
  // check はスキーマで確かめるだけでビルドを使わないので一緒に走らせる。smoke は書き出した HTML を開くので、ビルドのあと
  await Promise.all([run("typecheck", ["typecheck"]), run("lint", ["lint"]), run("build", ["build"]), run("check examples", ["check", "examples"])])
  // 速い確かめでは、smoke が外した組の名前(終わりの1行)も出す
  await run(full ? "smoke(全部)" : "smoke", ["smoke"], full ? { SMOKE_FULL: "1" } : {}, (l) => l.includes("外した組"))
} catch {
  console.error(`✗ verify に失敗しました(${sec(t0)}s)`)
  process.exit(1)
}
const total = Number(sec(t0))
console.log(`✓ verify${full ? " --full" : ""} ${total}s`)
if (total > LIMIT) console.warn(`注意: verify${full ? " --full" : ""} が ${LIMIT} 秒を超えました。ほかに重い処理が走っていなければ(uptime の負荷)、SMOKE_TIME=1 ${full ? "SMOKE_FULL=1 " : ""}pnpm smoke で遅い所を確かめてください`)
