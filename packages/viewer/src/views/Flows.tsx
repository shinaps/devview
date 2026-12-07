import type { Flow } from "@specview/schema"
import { Workflow } from "lucide-react"
import { KIND_ICON, RefChip } from "../components/ui"
import { useSpec } from "../lib/store"

const COL = 156
const TOP = 64
const ROW = 40

function Sequence({ flow }: { flow: Flow }) {
  const { model, select } = useSpec()
  const ps = flow.participants
  const W = ps.length * COL + 24
  const H = TOP + flow.steps.length * ROW + 16
  const X = (id: string) => 12 + ps.indexOf(id) * COL + COL / 2
  const mk = (t: string) => `sq-${flow.id}-${t}`
  return (
    <svg className="seq" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${flow.title}のシーケンス図`}>
      <defs>
        {[
          ["call", "var(--ink)"],
          ["return", "var(--faint)"],
          ["async", "var(--accent)"],
        ].map(([t, c]) => (
          <marker key={t} id={mk(t)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0L10,5L0,10z" fill={c} />
          </marker>
        ))}
      </defs>
      {ps.map((p) => {
        const c = model.spec.components.find((x) => x.id === p)
        const Icon = c ? KIND_ICON[c.kind] : null
        const x = X(p)
        return (
          <g key={p} className="seq-head" onClick={() => select(p)}>
            <rect x={x - 66} y={10} width={132} height={34} rx={8} />
            {Icon && <Icon x={x - 56} y={19} width={15} height={15} strokeWidth={1.75} className="seq-icon" />}
            <text x={x - 36} y={32}>{c?.name ?? p}</text>
            <line className="seq-life" x1={x} y1={44} x2={x} y2={H - 4} />
          </g>
        )
      })}
      {flow.steps.map((st, i) => {
        const y = TOP + i * ROW + 22
        const x1 = X(st.from)
        const x2 = X(st.to)
        const t = st.type ?? "call"
        if (x1 === x2)
          return (
            <g key={i} className="seq-step" data-type={t}>
              <path d={`M${x1},${y - 8} h30 v16 h-28`} markerEnd={`url(#${mk(t)})`} />
              <text x={x1 + 38} y={y + 4}><tspan className="seq-no">{i + 1}</tspan>  {st.label}</text>
            </g>
          )
        const d = x2 > x1 ? 1 : -1
        return (
          <g key={i} className="seq-step" data-type={t}>
            <line x1={x1 + d * 3} y1={y} x2={x2 - d * 4} y2={y} markerEnd={`url(#${mk(t)})`} />
            <text x={(x1 + x2) / 2} y={y - 8} textAnchor="middle">
              <tspan className="seq-no">{i + 1}</tspan>
              {"  "}
              {st.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function Flows() {
  const { model, select, selected } = useSpec()
  const s = model.spec
  return (
    <div className="page">
      <header className="page-head">
        <h1>フロー</h1>
        <p className="page-sub">
          <span className="legend-inline"><i className="legend-line" />呼び出し</span>
          <span className="legend-inline"><i className="legend-line" data-return />戻り</span>
          <span className="legend-inline"><i className="legend-line" data-async />非同期</span>
        </p>
      </header>
      {s.flows.map((f) => {
        const notes = f.steps.map((st, i) => (st.note ? { i: i + 1, note: st.note } : null)).filter(Boolean) as { i: number; note: string }[]
        const stories = s.stories.filter((x) => x.refs.includes(f.id))
        return (
          <article key={f.id} className="card" data-ref={f.id} aria-current={selected === f.id || undefined}>
            <button type="button" className="card-head" onClick={() => select(f.id)}>
              <Workflow size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="row-id">{f.id}</span>
              <span className="card-title">{f.title}</span>
              <span className="card-meta">
                {f.steps.length} ステップ · {f.participants.length} 部品
              </span>
            </button>
            <div className="scroll-x seq-wrap">
              <Sequence flow={f} />
            </div>
            {(notes.length > 0 || stories.length > 0) && (
              <div className="card-foot">
                {notes.length > 0 && (
                  <ol className="notes">
                    {notes.map((n) => (
                      <li key={n.i} value={n.i}>{n.note}</li>
                    ))}
                  </ol>
                )}
                <div className="chips">{stories.map((x) => <RefChip key={x.id} id={x.id} full />)}</div>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
