import { CircleAlert, CircleHelp, Lightbulb, TriangleAlert } from "lucide-react"
import { SectionHead } from "../components/ui"
import { useSpec } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

export function Overview() {
  const { model, validation, select, selected } = useSpec()
  const s = model.spec
  const f = s.feature
  const issues = [...validation.errors.map((x) => ({ ...x, tone: "error" as const })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" as const }))]
  const label = (id: string) => model.refs.get(id)?.label ?? id
  return (
    <div className="page">
      <header className="page-head">
        <h1>{f.title}</h1>
        {f.summary && <p className="page-sub">{f.summary}</p>}
      </header>

      <ArchCanvas />

      {issues.length > 0 && (
        <section>
          <SectionHead icon={TriangleAlert} title="チェック" />
          <div className="list">
            {issues.map((x, i) => (
              <div key={i} className="row" data-static>
                <span className="row-id" data-tone={x.tone}>{x.tone === "error" ? <CircleAlert size={15} /> : <TriangleAlert size={15} />}</span>
                <span className="row-main">{x.message}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {s.questions.length > 0 && (
        <section>
          <SectionHead icon={CircleHelp} title="未決事項" />
          <div className="list">
            {s.questions.map((q) => (
              <button key={q.id} type="button" className="row" data-ref={q.id} aria-pressed={selected === q.id} onClick={() => select(q.id)}>
                <span className="row-id tone-warn">{q.id}</span>
                <span className="row-main">{q.text}</span>
                <span className="row-side"><span className="tag">{label(q.target)}</span></span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionHead icon={Lightbulb} title="判断" />
        <div className="list">
          {s.decisions.map((d) => (
            <button key={d.id} type="button" className="row" data-ref={d.id} aria-pressed={selected === d.id} onClick={() => select(d.id)}>
              <span className="row-id">{d.id}</span>
              <span className="row-main">
                {d.title}
                {d.why && <span className="row-sub">{d.why}</span>}
              </span>
              <span className="row-side">{d.targets.slice(0, 2).map((t) => <span key={t} className="tag">{label(t)}</span>)}</span>
            </button>
          ))}
        </div>
      </section>

      {s.assumptions.length > 0 && (
        <section>
          <SectionHead title="前提" />
          <ul className="plain-list">
            {s.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
