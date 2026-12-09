import { Workflow } from "lucide-react"
import { Card, CardFoot, CardHead, CardTitle, chipsClass, Page, RefChip, ImpactOf, ReviewOf, RowId, ScrollX } from "../components/parts"
import { Sequence } from "../components/Sequence"
import { useSpecData, useUI } from "../lib/store"

export function Flows() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  return (
    <Page title="フロー">
      {s.flows.map((f) => {
        // 図の帯に出ないストーリーだけをチップで添える
        const inBands = new Set(f.steps.flatMap((st) => st.story ?? []))
        const stories = s.stories.filter((x) => x.refs.includes(f.id) && !inBands.has(x.id))
        return (
          <Card key={f.id} data-ref={f.id} current={selected === f.id}>
            <CardHead onClick={() => select(f.id)} selected={selected === f.id}>
              <Workflow size={15} strokeWidth={1.75} aria-hidden="true" className="text-faint" />
              <RowId>{f.id}</RowId>
              <CardTitle>{f.title}</CardTitle>
              <span className="ml-auto flex items-center gap-2">
                <ImpactOf id={f.id} />
                <ReviewOf id={f.id} label />
              </span>
            </CardHead>
            <ScrollX className="px-1 pb-1">
              <Sequence flow={f} />
            </ScrollX>
            {stories.length > 0 && (
              <CardFoot>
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
