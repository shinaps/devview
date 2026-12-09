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

type Plan = {
  zones: { id: string; in?: string }[]
  components: { id: string; zone?: string }[]
  connections: { from: string; to: string; async?: boolean }[]
}

/**
 * 兄弟のゾーンの並べる順(層)の決め方。利用者に近い呼び出しの経路(入口から同期で呼ばれる側)を上(先)に置く。
 *
 * 入口(どこからも呼ばれず、同期で呼ぶ部品)から同期の線でたどった段の数を部品ごとに数え、ゾーンの段は中の部品のいちばん浅い段にする。
 * 非同期の線の先(イベント → 集計 → 学習 → 配備のような裏の処理。日次・週次のバッチもたいていここ)は段を持たないので、ゾーンの順を決めない。
 *
 * back: 2つの兄弟のゾーンの間に両向きの線があるとき、段の深いゾーンから浅いゾーンへ入る線(学習・集計の結果を配信へ書き戻す線など)。
 * 層の計算では逆向きに数える。ELK に任せると、本数の多い向き(裏から配信へ書き戻す線)が勝ち、利用者が呼ぶ側のゾーンが図の下へ押し出されて、
 * 入口から呼ぶ線が裏のゾーンの中を縦に貫いて長く伸びるため。片向きの線しかないゾーンの間(取り込み → 蓄積)は、線の向きのとおりに並べる。
 * 手順に載っている線(carried)は、手順の順(backEdges)を優先して逆にしない。
 *
 * side: 層の計算に渡さない線。同じ部品から振り分けて呼ぶ、段の同じ兄弟のゾーン(東京と米国の地域など)の間で、行き先のゾーンにも同じ段で同じ部品を
 * 呼ぶ部品がある線(各地域のゲートウェイが東京の DB を読む)。渡すと、この1本のために地域が縦に積まれ、横に並べられる兄弟のゾーンが図を縦に長くするため。
 * この線は配置の後で、部品を避けて引く。行き先のゾーンの中に呼ぶ部品がなければ、ゾーンの間の層(サーバー → DB)とみて渡す
 */
export function layerPlan(spec: Plan, carried: Set<number> = new Set()): { back: Set<number>; side: Set<number> } {
  const back = new Set<number>()
  const side = new Set<number>()
  const ids = new Set(spec.components.map((c) => c.id))
  const conns = spec.connections.map((k, i) => ({ ...k, i })).filter((k) => k.from !== k.to && ids.has(k.from) && ids.has(k.to))
  const incoming = new Set(conns.map((k) => k.to))
  // 定期的に動く調整役のように、非同期で書くだけの部品は入口にしない。そういう部品しかなければ、呼ばれない部品すべて
  const roots = [...ids].filter((id) => !incoming.has(id))
  const callers = roots.filter((id) => conns.some((k) => k.from === id && !k.async))
  const entries = callers.length ? callers : roots
  const depth = new Map<string, number>(entries.map((id) => [id, 0]))
  for (let queue = [...entries]; queue.length; ) {
    const next: string[] = []
    for (const id of queue)
      for (const k of conns)
        if (k.from === id && !k.async && !depth.has(k.to)) {
          depth.set(k.to, depth.get(id)! + 1)
          next.push(k.to)
        }
    queue = next
  }
  const parent = new Map(spec.zones.map((z) => [z.id, z.in]))
  // 外側から内側への並び
  const chain = (zone?: string) => {
    const out: string[] = []
    for (let z = zone; z && parent.has(z) && !out.includes(z); z = parent.get(z)) out.unshift(z)
    return out
  }
  const zoneOf = new Map(spec.components.map((c) => [c.id, chain(c.zone)]))
  const rank = new Map<string, number>()
  for (const c of spec.components) {
    const d = depth.get(c.id)
    if (d !== undefined) for (const z of zoneOf.get(c.id)!) rank.set(z, Math.min(rank.get(z) ?? Infinity, d))
  }
  const inside = (id: string, z: string) => zoneOf.get(id)!.includes(z)
  /** 線の両端がそれぞれ入っている、別々の兄弟のゾーン。片方が共通の親のゾーンに直に置かれた部品なら、なし(層の順に任せる) */
  const siblings = (k: { from: string; to: string }): [string, string] | undefined => {
    const a = zoneOf.get(k.from)!
    const b = zoneOf.get(k.to)!
    let n = 0
    while (n < a.length && n < b.length && a[n] === b[n]) n++
    return n < a.length && n < b.length ? [a[n], b[n]] : undefined
  }
  for (const k of conns) {
    const pair = siblings(k)
    if (!pair) continue
    const [za, zb] = pair
    const ra = rank.get(za) ?? Infinity
    const rb = rank.get(zb) ?? Infinity
    if (!carried.has(k.i) && ra > rb && rb < Infinity && conns.some((x) => inside(x.from, zb) && inside(x.to, za))) back.add(k.i)
    const fanned = conns.some((x) => !inside(x.from, za) && !inside(x.from, zb) && inside(x.to, za) && conns.some((y) => y.from === x.from && inside(y.to, zb)))
    const twin = conns.some((x) => x.to === k.to && x.from !== k.from && inside(x.from, zb) && depth.get(x.from) === depth.get(k.from))
    if (ra === rb && ra < Infinity && fanned && twin) side.add(k.i)
  }
  return { back, side }
}
