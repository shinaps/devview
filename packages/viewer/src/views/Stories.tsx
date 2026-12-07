import { Grid3x3, Users } from "lucide-react"
import { RefChip, SectionHead } from "../components/ui"
import { useSpec } from "../lib/store"

export function Stories() {
  const { model, select, selected } = useSpec()
  const s = model.spec
  const cols = [...s.flows.map((f) => f.id), ...s.endpoints.map((e) => e.id)]
  const orphan = cols.filter((c) => !s.stories.some((st) => st.refs.includes(c)))
  return (
    <div className="page">
      <header className="page-head">
        <h1>ストーリー</h1>
        <p className="page-sub">受け入れ条件が完成の定義。</p>
      </header>
      <SectionHead icon={Users} title="ストーリー" count={s.stories.length} />
      <div className="list">
        {s.stories.map((st) => (
          <div key={st.id} className="story" data-ref={st.id} aria-current={selected === st.id || undefined}>
            <button type="button" className="row" aria-pressed={selected === st.id} onClick={() => select(st.id)}>
              <span className="row-id">{st.id}</span>
              <span className="row-main">
                <span className="who">{st.who}</span>
                {st.want}
              </span>
              <span className="row-side faint small">{st.acceptance.length} 条件</span>
            </button>
            <div className="story-body">
              <ul className="checks">
                {st.acceptance.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <div className="chips">{st.refs.map((r) => <RefChip key={r} id={r} />)}</div>
            </div>
          </div>
        ))}
      </div>

      <SectionHead icon={Grid3x3} title="トレーサビリティ">
        {orphan.length > 0 && <span className="tone-warn small">紐づかない {orphan.length}</span>}
      </SectionHead>
      <div className="list scroll-x">
        <table className="matrix">
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c} title={model.refs.get(c)?.title} data-orphan={orphan.includes(c) || undefined}>
                  <button type="button" className="mono" onClick={() => select(c)}>{c}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.stories.map((st) => (
              <tr key={st.id}>
                <td>
                  <span className="row-id">{st.id}</span> <span className="truncate">{st.want}</span>
                </td>
                {cols.map((c) => (
                  <td key={c}>{st.refs.includes(c) ? <span className="mx-dot" aria-label="関連あり" /> : null}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
