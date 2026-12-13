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
  const waiting: { resume: () => void; order: number }[] = []
  let active = 0
  return async function schedule<T>(job: () => Promise<T>, order = 0): Promise<T> {
    if (active < limit) active++
    else
      await new Promise<void>((resume) => {
        // 待ち行列だけを並べ替える。同じ優先順位では到着順を保つ。
        waiting.push({ resume, order })
        if (waiting.length > 1 && order < waiting[waiting.length - 2].order) waiting.sort((a, b) => a.order - b.order)
      })
    try {
      return await job()
    } finally {
      const next = waiting.shift()
      if (next) next.resume()
      else active--
    }
  }
}
