import type { ELK, ElkNode } from "elkjs/lib/elk-api"

// 図の配置(ELK)。作り方は使う側が渡す: ビューアは Worker で動かすもの(main.tsx・lib/elkWorker)、テストは主スレッドで動かすもの。
// 最初に配置するときに作り、図の種類ごとに作らず1つを共有する(配置の依頼は id で区別される)
let make: (() => ELK) | undefined
let elk: ELK | undefined

/** ELK の作り方を渡す(最初の配置より前に) */
export function provideElk(m: () => ELK) {
  make = m
}

/**
 * 最初の配置を待たずに ELK を作る。ELK の Worker の起動と読み込みを本文の最初の描画と並べる(配置を頼むのは描画の後)。
 * 図のない文書では作らない(Worker の分のメモリを使う)
 */
export function startElk() {
  if (make) elk ??= make()
}

export function elkLayout<T extends ElkNode>(graph: T) {
  if (!make) throw new Error("ELK の作り方が渡されていません(provideElk)")
  return (elk ??= make()).layout(graph)
}
