import type { ReviewStatusKind } from "@specview/schema"
import { ArrowRight, CircleHelp, Lightbulb, ListChecks, ScanSearch, Trash2, Zap } from "lucide-react"
import { ChipText, ImpactFacts, impactSevere, List, Page, Prose, RefTag, REVIEW_META, ReviewMark, Row, RowId, RowSide, Section } from "../components/parts"
import { refTitle } from "../lib/model"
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
      {/* 影響は、細部を読まなくても目に入るよう、構成図より上(概要のいちばん上)に出す */}
      {s.impacts.length > 0 && (
        <Prose className="mb-10">
          <Section icon={Zap} title="影響">
            <List className="border-[color-mix(in_srgb,var(--color-mod)_40%,var(--color-line))]">
              {s.impacts.map((x) => (
                <Row key={x.id} data-ref={x.id} selected={selected === x.id} onClick={() => select(x.id)}>
                  <RowId tone={impactSevere(x) ? "error" : "warn"}>{x.id}</RowId>
                  <span>
                    <span className="font-medium">{x.when}</span>
                    <span className="mt-0.5 flex gap-1.5">
                      <ArrowRight size={14} aria-hidden="true" className="mt-1 flex-none text-mod" />
                      <span>{x.then}</span>
                    </span>
                    <ImpactFacts impact={x} className="mt-1.5" />
                    {x.why && <span className="mt-1 block text-sm text-muted-foreground">{x.why}</span>}
                  </span>
                  <RowSide>
                    {x.targets.slice(0, MAX_TARGETS).map((t) => (
                      <RefTag key={t} id={t} />
                    ))}
                    {x.targets.length > MAX_TARGETS && <ChipText>+{x.targets.length - MAX_TARGETS}</ChipText>}
                  </RowSide>
                </Row>
              ))}
            </List>
          </Section>
        </Prose>
      )}
      <ArchCanvas />

      <Prose className="mt-10">
        {s.review && <ReviewSummary />}

        <Removed />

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

/**
 * なくなるもの。削除は図や表の中では目立ちにくいので、要素・つながり・ステップ・フィールドを1か所に集める。
 * 置き換え先があれば並べ、リファクタリングで何が何に移ったかを追えるようにする。
 */
function Removed() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  const gone = (x: { change?: string }) => x.change === "removed"
  const items = [
    ...s.components.filter(gone).map((c) => ({ id: c.id, desc: c.desc, replacedBy: c.replacedBy })),
    ...s.endpoints.filter(gone).map((e) => ({ id: e.id, desc: e.summary, replacedBy: e.replacedBy })),
    ...[...s.data.tables, ...s.data.buckets].filter(gone).map((t) => ({ id: t.name, desc: "", replacedBy: t.replacedBy })),
  ]
  const name = (id: string) => model.components.get(id)?.name ?? id
  const conns = s.connections.filter(gone).map((k) => ({ text: `${name(k.from)} → ${name(k.to)}`, sub: k.label }))
  const steps = s.flows.flatMap((f) => f.steps.map((st, i) => ({ st, i, f })).filter(({ st }) => gone(st)).map(({ st, i, f }) => ({ flow: f.id, text: `${i + 1}. ${st.label}`, sub: `${name(st.from)} → ${name(st.to)}` })))
  // フィールドは入れ子もたどって、どのエンドポイント・テーブルのどの位置かを名前の連なりで示す
  type F = { name: string; change?: string; fields?: F[] }
  const walk = (fs: F[] | undefined, path: string[], owner: string, out: { owner: string; text: string }[]) =>
    fs?.forEach((f) => {
      if (gone(f)) out.push({ owner, text: [...path, f.name].join(" › ") })
      walk(f.fields, [...path, f.name], owner, out)
    })
  const fields: { owner: string; text: string }[] = []
  s.endpoints.forEach((e) => {
    walk(e.request, [], e.id, fields)
    walk(e.response.fields, [], e.id, fields)
  })
  s.data.tables.forEach((t) => walk(t.columns, [], t.name, fields))
  const total = items.length + conns.length + steps.length + fields.length
  if (!total) return null
  return (
    <Section icon={Trash2} title="なくなるもの" count={total}>
      <List>
        {items.map((x) => (
          <Row key={x.id} data-ref={x.id} selected={selected === x.id} onClick={() => select(x.id)}>
            <RowId tone="error">削除</RowId>
            <span className="min-w-0">
              <span className="line-through decoration-err/70">{refTitle(model, x.id)}</span>
              {x.desc && <span className="mt-1 block text-sm text-muted-foreground">{x.desc}</span>}
            </span>
            {x.replacedBy && (
              <RowSide className="items-center">
                <ArrowRight size={14} aria-label="置き換え先" className="text-faint" />
                <RefTag id={x.replacedBy} />
              </RowSide>
            )}
          </Row>
        ))}
        {conns.map((x, i) => (
          <Row key={`c${i}`}>
            <RowId tone="error">接続</RowId>
            <span className="line-through decoration-err/70">{x.text}</span>
            <RowSide>{x.sub && <ChipText>{x.sub}</ChipText>}</RowSide>
          </Row>
        ))}
        {steps.map((x, i) => (
          <Row key={`s${i}`} onClick={() => select(x.flow)} selected={selected === x.flow}>
            <RowId tone="error">手順</RowId>
            <span className="min-w-0">
              <span className="line-through decoration-err/70">{x.text}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{x.sub}</span>
            </span>
            <RowSide>
              <RefTag id={x.flow} />
            </RowSide>
          </Row>
        ))}
        {fields.map((x, i) => (
          <Row key={`f${i}`} onClick={() => select(x.owner)} selected={selected === x.owner}>
            <RowId tone="error">項目</RowId>
            <code className="line-through decoration-err/70">{x.text}</code>
            <RowSide>
              <RefTag id={x.owner} />
            </RowSide>
          </Row>
        ))}
      </List>
    </Section>
  )
}
