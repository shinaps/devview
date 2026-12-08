import { Workflow } from "lucide-react"
import { Card, CardFoot, CardHead, CardTitle, chipsClass, Page, RefChip, RowId } from "../components/parts"
import { FlowNotes, Sequence } from "../components/Sequence"
import { useSpecData, useUI } from "../lib/store"

export function Flows() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  return (
    <Page title="フロー">
      {s.flows.map((f) => {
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
            {(f.steps.some((st) => st.note) || stories.length > 0) && (
              <CardFoot>
                <FlowNotes flow={f} />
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
