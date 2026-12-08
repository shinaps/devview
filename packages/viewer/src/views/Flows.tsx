import type { Flow } from "@specview/schema"
import { Workflow } from "lucide-react"
import { cn } from "@/lib/utils"
import { Card, CardFoot, CardHead, CardTitle, chipsClass, KindGlyph, Page, RefChip, RowId } from "../components/parts"
import { useSpecData, useUI } from "../lib/store"

/** 参加者1人分の列幅と、見出しの箱の幅 */
const COL = 168
const BOX = 148
const PAD = 12
const TOP = 16
const ROW = 40

/** 線の上でも読めるよう、文字に背景色の縁取りを付ける */
const textClass = "fill-ink font-sans text-xs [paint-order:stroke] stroke-panel stroke-5 [stroke-linejoin:round]"
const noClass = "fill-muted-foreground font-mono text-2xs"
const STEP_LINE: Record<string, string> = {
  call: "stroke-ink",
  async: "stroke-primary [stroke-dasharray:4_4]",
  return: "stroke-faint [stroke-dasharray:2_3]",
}

/** 参加者の見出し。HTML のボタンにして、名前の切り詰めとキーボード操作をブラウザに任せる */
function Participants({ ids }: { ids: string[] }) {
  const { model } = useSpecData()
  const { select } = useUI()
  return (
    <div className="flex" style={{ paddingLeft: PAD, paddingRight: PAD }}>
      {ids.map((p) => {
        const c = model.components.get(p)
        const name = c?.name ?? p
        return (
          <div key={p} className="flex flex-none justify-center" style={{ width: COL }}>
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-lg border border-line-2 bg-soft px-2.5 text-left text-sm font-medium hover:border-faint"
              style={{ width: BOX }}
              title={name}
              onClick={() => select(p)}
            >
              {c && <KindGlyph kind={c.kind} size={15} />}
              <span className="min-w-0 truncate">{name}</span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

function Sequence({ flow }: { flow: Flow }) {
  const ps = flow.participants
  const W = ps.length * COL + PAD * 2
  const H = TOP + flow.steps.length * ROW + 16
  const X = (id: string) => PAD + ps.indexOf(id) * COL + COL / 2
  const mk = (t: string) => `sq-${flow.id}-${t}`
  return (
    <div className="w-max pt-3">
      <Participants ids={ps} />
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
        {ps.map((p) => (
          <line key={p} className="stroke-line-2 [stroke-dasharray:2_4]" x1={X(p)} y1={0} x2={X(p)} y2={H - 4} />
        ))}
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
    </div>
  )
}

export function Flows() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  return (
    <Page title="フロー">
      {s.flows.map((f) => {
        const notes = f.steps.map((st, i) => (st.note ? { i: i + 1, note: st.note } : null)).filter(Boolean) as { i: number; note: string }[]
        const stories = s.stories.filter((x) => x.refs.includes(f.id))
        return (
          <Card key={f.id} data-ref={f.id} current={selected === f.id}>
            <CardHead onClick={() => select(f.id)} selected={selected === f.id}>
              <Workflow size={15} strokeWidth={1.75} aria-hidden="true" className="text-faint" />
              <RowId>{f.id}</RowId>
              <CardTitle>{f.title}</CardTitle>
            </CardHead>
            <div className="overflow-x-auto px-1 pb-1">
              <Sequence flow={f} />
            </div>
            {(notes.length > 0 || stories.length > 0) && (
              <CardFoot>
                {notes.length > 0 && (
                  <ol className="list-decimal columns-[2_22em] pl-5 text-sm text-muted-foreground marker:font-mono marker:text-2xs marker:text-muted-foreground">
                    {notes.map((n) => (
                      <li key={n.i} value={n.i}>
                        {n.note}
                      </li>
                    ))}
                  </ol>
                )}
                <div className={chipsClass}>
                  {stories.map((x) => (
                    <RefChip key={x.id} id={x.id} />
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
