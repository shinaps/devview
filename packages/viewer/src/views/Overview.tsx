import { CircleHelp, Lightbulb, ListChecks } from "lucide-react"
import { ChipText, List, Page, Prose, RefTag, Row, RowId, RowSide, Section } from "../components/parts"
import { useSpecData, useUI } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

const MAX_TARGETS = 2

export function Overview() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  const f = s.feature
  return (
    <Page title={f.title} sub={f.summary}>
      <ArchCanvas />

      <Prose className="mt-10">
        {s.questions.length > 0 && (
          <Section icon={CircleHelp} title="未決事項">
            <List>
              {s.questions.map((q) => (
                <Row key={q.id} data-ref={q.id} selected={selected === q.id} onClick={() => select(q.id)}>
                  <RowId tone="warn">{q.id}</RowId>
                  <span>{q.text}</span>
                  <RowSide>
                    <RefTag id={q.target} />
                  </RowSide>
                </Row>
              ))}
            </List>
          </Section>
        )}

        {s.decisions.length > 0 && (
          <Section icon={Lightbulb} title="判断">
            <List>
              {s.decisions.map((d) => (
                <Row key={d.id} data-ref={d.id} selected={selected === d.id} onClick={() => select(d.id)}>
                  <RowId>{d.id}</RowId>
                  <span>
                    {d.title}
                    {d.why && <span className="mt-1 block text-sm text-muted-foreground">{d.why}</span>}
                  </span>
                  <RowSide>
                    {d.targets.slice(0, MAX_TARGETS).map((t) => (
                      <RefTag key={t} id={t} />
                    ))}
                    {d.targets.length > MAX_TARGETS && <ChipText>+{d.targets.length - MAX_TARGETS}</ChipText>}
                  </RowSide>
                </Row>
              ))}
            </List>
          </Section>
        )}

        {s.assumptions.length > 0 && (
          <Section icon={ListChecks} title="前提">
            <ul className="grid list-disc gap-1.5 pl-4.5 text-muted-foreground marker:text-faint">
              {s.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Section>
        )}
      </Prose>
    </Page>
  )
}
