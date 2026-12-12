import { traceOverflows, traceParents, type Span } from "@shinaps/devview-schema"

// 並行している子区間を単純に足すと、同じ時間を二度引いてしまう。
// 親の範囲に収め、直前までに覆われた部分を除いてから合計する。
function coverage(span: Pick<Span, "start" | "ms">, children: Span[]) {
  if (!children.length) return { self: span.ms, parallel: false }
  const error = Number.EPSILON * Math.max(Math.abs(span.start), span.ms) * (children.length + 1)
  let parallel = false
  let covered = 0
  let cursor = 0
  for (const child of children.sort((a, b) => a.start - b.start)) {
    const from = child.start - span.start
    const until = Math.min(span.ms, from + child.ms)
    if (child.ms > 0 && from < cursor - error && until > 0) parallel = true
    covered += Math.max(0, until - Math.max(cursor, from))
    cursor = Math.max(cursor, until)
  }
  const own = span.ms - covered
  return { self: own <= error ? 0 : own, parallel }
}

export function traceTiming(spans: Span[]) {
  const parents = traceParents(spans)
  const children = spans.map(() => [] as Span[])
  const roots: number[] = []
  const start = Math.min(0, ...spans.map((s) => s.start))
  const end = Math.max(0, ...spans.map((s) => s.start + s.ms))
  const elapsed = end - start
  parents.forEach((parent, i) => {
    if (parent !== undefined) children[parent].push(spans[i])
    roots.push(parent === undefined ? i : roots[parent])
  })
  // 変更前後など複数の実行が同じ軸にある場合も、割合は各実行を基準にする。
  const nested = children.some((list) => list.length)
  const rows = spans.map((span, i) => ({
    span,
    i,
    root: roots[i],
    total: nested ? spans[roots[i]].ms : elapsed,
    ...coverage(span, children[i]),
    parent: parents[i] === undefined ? undefined : spans[parents[i]],
  }))
  const invalid = traceOverflows(spans, parents).length > 0
  const parallel = !invalid && (nested ? rows.some((row) => row.parallel) : coverage({ start, ms: elapsed }, [...spans]).parallel)
  return { rows, start, elapsed, nested, parallel, invalid }
}
