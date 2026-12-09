/**
 * 構成図の並べる順(層)で、逆向きに数える線を選ぶ。
 *
 * ELK の層の計算は線の向きに部品を並べ、輪になった線は自分で1本選んで逆にする。その1本が「API 呼出」になると、
 * 呼び出し元が図の一番下に置かれ、呼ぶ線が下から図の端を回って上に入る長い線になる(戻る向きの Webhook が層を決めてしまう)。
 * そこで、呼ぶ向きを先に決め、戻る向きの線を層の計算から外す(配置では逆向きの線として渡し、描くときに向きを戻す)。
 * - 戻りの手順(type: return)だけを、戻る向きに載せた線
 * - 呼ぶ向きにたどったとき、たどっている途中の部品へ戻る線(輪を閉じる線)。たどる順は、手順のある図では手順の順、
 *   ほかは接続を書いた順(先に書いた線ほど呼ぶ向き)。既にある線と逆向きの接続も、後に書いた方がこれに当たる
 * 輪のない線は逆にしない(ELK に任せた場合と層は変わらない)
 */
export function backEdges(
  conns: { from: string; to: string }[],
  steps: { from: string; to: string; type?: string }[] = [],
  edges: (number | undefined)[] = [],
): Set<number> {
  const back = new Set<number>()
  // 線ごとに、載っている手順の最初の番号と、載っている手順が戻りだけか
  const first = new Map<number, number>()
  const kinds = new Map<number, boolean[]>()
  steps.forEach((s, j) => {
    const i = edges[j]
    if (i === undefined || s.from === s.to) return
    if (!first.has(i)) first.set(i, j)
    // 戻りの手順を、呼ぶ向きの接続(api → db に載せた db からの戻り)に載せたときは、線は呼ぶ向きなので逆にしない
    kinds.set(i, [...(kinds.get(i) ?? []), s.type === "return" && conns[i]?.from === s.from])
  })
  for (const [i, ks] of kinds) if (ks.every(Boolean)) back.add(i)
  const prio = (i: number) => first.get(i) ?? steps.length + i
  const out = new Map<string, number[]>()
  conns.forEach((k, i) => {
    if (back.has(i) || k.from === k.to) return
    out.set(k.from, [...(out.get(k.from) ?? []), i])
  })
  for (const list of out.values()) list.sort((a, b) => prio(a) - prio(b))
  // たどり始める部品の順: 手順に出てくる順、次に線を書いた順(呼ぶ向きの先頭が先に来る)
  const starts = [...new Set([...steps.filter((s) => s.from !== s.to).flatMap((s) => [s.from, s.to]), ...[...conns.keys()].sort((a, b) => prio(a) - prio(b)).flatMap((i) => [conns[i].from, conns[i].to])])]
  const state = new Map<string, "open" | "done">()
  const visit = (n: string) => {
    state.set(n, "open")
    for (const i of out.get(n) ?? []) {
      const to = conns[i].to
      const st = state.get(to)
      if (st === "open") back.add(i)
      else if (!st) visit(to)
    }
    state.set(n, "done")
  }
  for (const n of starts) if (!state.has(n)) visit(n)
  return back
}
