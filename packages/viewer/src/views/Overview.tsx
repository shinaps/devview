import { CircleAlert, CircleHelp, Lightbulb, Sparkles, TriangleAlert } from "lucide-react"
import { SectionHead } from "../components/ui"
import { useSpec } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

export function Overview() {
  const { model, validation, select, selected } = useSpec()
  const s = model.spec
  const f = s.feature
  const n = (xs: { change?: string }[], c: string) => xs.filter((x) => x.change === c).length
  const issues = [...validation.errors.map((x) => ({ ...x, tone: "error" as const })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" as const }))]
  return (
    <div className="page">
      <header className="page-head">
        <h1>{f.title}</h1>
        {f.summary && <p className="page-sub">{f.summary}</p>}
        <div className="props">
          {f.updated && <span className="prop">更新 <b>{f.updated}</b></span>}
          <span className="prop">部品 <b>{s.components.length}</b><span className="dot" data-change="new" />{n(s.components, "new")}<span className="dot" data-change="modified" />{n(s.components, "modified")}</span>
          <span className="prop">API <b>{s.endpoints.length}</b><span className="dot" data-change="new" />{n(s.endpoints, "new")}</span>
          <span className="prop" data-tone={s.questions.length ? "warn" : undefined}><CircleHelp size={13} />未決 <b>{s.questions.length}</b></span>
        </div>
      </header>

      <ArchCanvas />

      <div className="grid-2">
        <section>
          <SectionHead icon={Lightbulb} title="判断" count={s.decisions.length} />
          <div className="list">
            {s.decisions.map((d) => (
              <button key={d.id} type="button" className="row" data-ref={d.id} aria-pressed={selected === d.id} onClick={() => select(d.id)}>
                <span className="row-id">{d.id}</span>
                <span className="row-main">{d.title}</span>
                <span className="row-side">{d.targets.slice(0, 2).map((t) => <span key={t} className="tag">{model.refs.get(t)?.label ?? t}</span>)}</span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <SectionHead icon={CircleHelp} title="未決事項" count={s.questions.length} />
          <div className="list">
            {s.questions.map((q) => (
              <button key={q.id} type="button" className="row" data-ref={q.id} aria-pressed={selected === q.id} onClick={() => select(q.id)}>
                <span className="row-id tone-warn">{q.id}</span>
                <span className="row-main">{q.text}</span>
                <span className="row-side"><span className="tag">{model.refs.get(q.target)?.label ?? q.target}</span></span>
              </button>
            ))}
            {!s.questions.length && <div className="row-empty">未決事項はありません</div>}
          </div>
          <SectionHead icon={Sparkles} title="前提(推測)" count={s.assumptions.length} />
          <div className="list">
            {s.assumptions.map((a, i) => (
              <div key={a} className="row" data-static>
                <span className="row-id">A-{i + 1}</span>
                <span className="row-main">{a}</span>
              </div>
            ))}
          </div>
          {issues.length > 0 && (
            <>
              <SectionHead icon={TriangleAlert} title="チェック結果" count={issues.length} />
              <div className="list">
                {issues.map((x, i) => (
                  <div key={i} className="row" data-static>
                    <span className="row-id" data-tone={x.tone}>{x.tone === "error" ? <CircleAlert size={14} /> : <TriangleAlert size={14} />}</span>
                    <span className="row-main">{x.message}</span>
                    <span className="row-side mono faint small">{x.path}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
