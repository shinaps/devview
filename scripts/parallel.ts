import { availableParallelism, loadavg, totalmem } from "node:os"

// 他のビルドや Simulator と同居するときに、最大数の Chrome とコンパイラを重ねない。
// loadavg はメモリ残量ではなく、同時に別の処理も走っている目安にだけ使う。
export function verificationJobs() {
  const override = process.env.DEVVIEW_JOBS ?? process.env.SMOKE_JOBS
  const cpus = availableParallelism()
  const gib = totalmem() / 1024 ** 3
  // 1分平均でコア数の倍を超える混雑時は、ブラウザ検査を1組ずつに抑える。
  const load = loadavg()[0]
  const normal = gib <= 8 || cpus <= 2 || load > 2 * cpus ? 1 : gib <= 16 || cpus <= 4 || load > cpus ? 2 : 4
  return Math.min(4, Math.max(1, Math.floor(Number(override) || normal)))
}

// Promise を作る前に枠を取る。準備の CLI も1組と数え、子プロセスの一斉起動を防ぐ。
export function queue(limit: number) {
  const waiting: (() => void)[] = []
  let active = 0
  return async function schedule<T>(job: () => Promise<T>): Promise<T> {
    if (active < limit) active++
    else await new Promise<void>((resume) => waiting.push(resume))
    try {
      return await job()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}
