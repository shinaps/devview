import { CircleAlert, CircleHelp, Lightbulb, TriangleAlert } from "lucide-react"
import { List, Page, Row, RowId, RowSide, SectionHead, Tag } from "../components/parts"
import { useSpec } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

export function Overview() {
  const { model, validation, select, selected } = useSpec()
  const s = model.spec
  const f = s.feature
  const issues = [...validation.errors.map((x) => ({ ...x, tone: "error" as const })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" as const }))]
  const label = (id: string) => model.refs.get(id)?.label ?? id
  return (
    <Page title={f.title} sub={f.summary}>
      <ArchCanvas />

      {issues.length > 0 && (
        <section>
          <SectionHead icon={TriangleAlert} title="チェック" />
          <List>
            {issues.map((x, i) => (
              <Row key={i}>
                <RowId tone={x.tone}>{x.tone === "error" ? <CircleAlert size={15} /> : <TriangleAlert size={15} />}</RowId>
                <span>{x.message}</span>
              </Row>
            ))}
          </List>
        </section>
      )}

      {s.questions.length > 0 && (
        <section>
          <SectionHead icon={CircleHelp} title="未決事項" />
          <List>
            {s.questions.map((q) => (
              <Row key={q.id} data-ref={q.id} selected={selected === q.id} onClick={() => select(q.id)}>
                <RowId tone="warn">{q.id}</RowId>
                <span>{q.text}</span>
                <RowSide>
                  <Tag>{label(q.target)}</Tag>
                </RowSide>
              </Row>
            ))}
          </List>
        </section>
      )}

      <section>
        <SectionHead icon={Lightbulb} title="判断" />
        <List>
          {s.decisions.map((d) => (
            <Row key={d.id} data-ref={d.id} selected={selected === d.id} onClick={() => select(d.id)}>
              <RowId>{d.id}</RowId>
              <span>
                {d.title}
                {d.why && <span className="mt-0.75 block text-md leading-[1.55] text-muted-foreground">{d.why}</span>}
              </span>
              <RowSide>
                {d.targets.slice(0, 2).map((t) => (
                  <Tag key={t}>{label(t)}</Tag>
                ))}
              </RowSide>
            </Row>
          ))}
        </List>
      </section>

      {s.assumptions.length > 0 && (
        <section>
          <SectionHead title="前提" />
          <ul className="grid list-disc gap-1.5 pl-4.5 text-muted-foreground marker:text-faint">
            {s.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  )
}
