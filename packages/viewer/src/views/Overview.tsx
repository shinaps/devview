import type { ReviewStatusKind } from "@specview/schema"
import { CircleHelp, Lightbulb, ListChecks, ScanSearch } from "lucide-react"
import { ChipText, CodeLocations, List, Page, Prose, RefTag, REVIEW_META, ReviewMark, Row, RowId, RowSide, Section } from "../components/parts"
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
        {s.review && <ImplReview />}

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

const PROBLEMS: ReviewStatusKind[] = ["diff", "missing"]

/** 実装レビュー。設計どおりでない要素だけを並べ、設計どおりのものは件数だけ出す(人が判断するのは違う所なので) */
function ImplReview() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const r = model.spec.review!
  const problems = r.items.filter((x) => PROBLEMS.includes(x.status)).sort((a, b) => PROBLEMS.indexOf(a.status) - PROBLEMS.indexOf(b.status))
  const ok = r.items.length - problems.length
  return (
    <Section icon={ScanSearch} title="実装レビュー">
      <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {(["ok", "diff", "missing"] as const).map((st) => (
          <span key={st} className="inline-flex items-center gap-1.5">
            <ReviewMark status={st} />
            {REVIEW_META[st].label}
            <span className="text-ink tabular-nums">{st === "ok" ? ok : problems.filter((x) => x.status === st).length}</span>
          </span>
        ))}
        {r.source && <code className="ml-auto text-xs">{r.source}</code>}
      </p>
      {problems.length > 0 && (
        <List>
          {problems.map((x) => (
            <Row key={x.target} selected={selected === x.target} onClick={() => select(x.target)}>
              <ReviewMark status={x.status} className="w-11" />
              <span className="min-w-0">
                {x.note}
                <CodeLocations code={x.code} />
              </span>
              <RowSide>
                <RefTag id={x.target} />
              </RowSide>
            </Row>
          ))}
        </List>
      )}
    </Section>
  )
}
