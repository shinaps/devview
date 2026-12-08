import type { ReviewStatusKind } from "@specview/schema"
import { ArrowRight, CircleHelp, Lightbulb, ListChecks, ScanSearch } from "lucide-react"
import { ChipText, List, Page, Prose, RefTag, REVIEW_META, ReviewMark, Row, RowId, RowSide, Section } from "../components/parts"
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
        {s.review && <ReviewSummary />}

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

/** 実装レビューの件数だけを出し、中身は実装レビューのビューで見る */
function ReviewSummary() {
  const { model } = useSpecData()
  const { setView } = useUI()
  const r = model.spec.review!
  const count = (st: ReviewStatusKind) => r.items.filter((x) => x.status === st).length
  return (
    <Section icon={ScanSearch} title="実装レビュー">
      <button
        type="button"
        onClick={() => setView("review")}
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line px-4.5 py-3 text-left text-sm text-muted-foreground hover:bg-hover"
      >
        <span className="text-ink">見るべき所 {r.focus.length}</span>
        {(["ok", "diff", "missing"] as const).map((st) => (
          <span key={st} className="inline-flex items-center gap-1.5">
            <ReviewMark status={st} />
            {REVIEW_META[st].label}
            <span className="text-ink tabular-nums">{count(st)}</span>
          </span>
        ))}
        <ArrowRight size={14} aria-hidden="true" className="ml-auto text-faint" />
      </button>
    </Section>
  )
}
