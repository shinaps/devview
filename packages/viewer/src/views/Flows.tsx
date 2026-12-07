import type { Flow } from "@specview/schema"
import { Workflow } from "lucide-react"
import { Card, CardFoot, CardHead, CardTitle, chipsClass, cn, KIND_ICON, Page, RefChip, RowId } from "../components/parts"
import { useSpec } from "../lib/store"

const COL = 156
const TOP = 64
const ROW = 40

/** 線の上でも読めるよう、文字に背景色の縁取りを付ける */
const textClass = "fill-ink font-sans text-xs [paint-order:stroke] stroke-panel stroke-5 [stroke-linejoin:round]"
const noClass = "fill-faint font-mono text-[10.5px]"
/** 参加者の箱(文字幅およそ94px)に収まるよう、名前を見積もりで切り詰める */
function fit(name: string, max = 94) {
  let w = 0
  const out: string[] = []
  for (const ch of name) {
    w += ch.charCodeAt(0) > 255 ? 12.5 : 7
    if (w > max) return out.join("") + "…"
    out.push(ch)
  }
  return name
}

const STEP_LINE: Record<string, string> = {
  call: "stroke-ink",
  async: "stroke-primary [stroke-dasharray:4_4]",
  return: "stroke-faint [stroke-dasharray:2_3]",
}

function Sequence({ flow }: { flow: Flow }) {
  const { model, select } = useSpec()
  const ps = flow.participants
  const W = ps.length * COL + 24
  const H = TOP + flow.steps.length * ROW + 16
  const X = (id: string) => 12 + ps.indexOf(id) * COL + COL / 2
  const mk = (t: string) => `sq-${flow.id}-${t}`
  return (
    <svg className="block" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${flow.title}のシーケンス図`}>
      <defs>
        {[
          ["call", "var(--color-ink)"],
          ["return", "var(--color-faint)"],
          ["async", "var(--color-primary)"],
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
          <g key={p} className="group cursor-pointer" data-kind={c?.kind ?? "none"} onClick={() => select(p)}>
            <rect x={x - 66} y={10} width={132} height={34} rx={8} className="fill-soft stroke-line-2 group-hover:stroke-faint" />
            {Icon && <Icon x={x - 56} y={19} width={15} height={15} strokeWidth={1.75} className="text-kind" />}
            <text x={x - 36} y={32} className={cn(textClass, "text-[12.5px] font-medium")}>
              <title>{c?.name ?? p}</title>
              {fit(c?.name ?? p)}
            </text>
            <line className="stroke-line-2 [stroke-dasharray:2_4]" x1={x} y1={44} x2={x} y2={H - 4} />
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
            <g key={i}>
              <path d={`M${x1},${y - 8} h30 v16 h-28`} markerEnd={`url(#${mk(t)})`} className={cn("fill-none stroke-[1.2]", STEP_LINE[t])} />
              <text x={x1 + 38} y={y + 4} className={cn(textClass, t === "return" && "fill-muted-foreground")}>
                <tspan className={noClass}>{i + 1}</tspan> {st.label}
              </text>
            </g>
          )
        const d = x2 > x1 ? 1 : -1
        return (
          <g key={i}>
            <line x1={x1 + d * 3} y1={y} x2={x2 - d * 4} y2={y} markerEnd={`url(#${mk(t)})`} className={cn("fill-none stroke-[1.2]", STEP_LINE[t])} />
            <text x={(x1 + x2) / 2} y={y - 8} textAnchor="middle" className={cn(textClass, t === "return" && "fill-muted-foreground")}>
              <tspan className={noClass}>{i + 1}</tspan>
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
    <Page title="フロー">
      {s.flows.map((f) => {
        const notes = f.steps.map((st, i) => (st.note ? { i: i + 1, note: st.note } : null)).filter(Boolean) as { i: number; note: string }[]
        const stories = s.stories.filter((x) => x.refs.includes(f.id))
        return (
          <Card key={f.id} data-ref={f.id} current={selected === f.id}>
            <CardHead onClick={() => select(f.id)}>
              <Workflow size={14} strokeWidth={1.75} aria-hidden="true" />
              <RowId>{f.id}</RowId>
              <CardTitle>{f.title}</CardTitle>
            </CardHead>
            <div className="overflow-x-auto px-1 pt-1.5 pb-0.5">
              <Sequence flow={f} />
            </div>
            {(notes.length > 0 || stories.length > 0) && (
              <CardFoot>
                {notes.length > 0 && (
                  <ol className="list-decimal columns-[2_22em] pl-5 text-md text-muted-foreground marker:font-mono marker:text-3xs marker:text-faint">
                    {notes.map((n) => (
                      <li key={n.i} value={n.i}>
                        {n.note}
                      </li>
                    ))}
                  </ol>
                )}
                <div className={chipsClass}>
                  {stories.map((x) => (
                    <RefChip key={x.id} id={x.id} full />
                  ))}
                </div>
              </CardFoot>
            )}
          </Card>
        )
      })}
    </Page>
  )
}
