import { Archive, FileJson } from "lucide-react"
import { Change, KIND_ICON, RefChip } from "../components/ui"
import { useSpec } from "../lib/store"

export function Data() {
  const { model, select, selected } = useSpec()
  const s = model.spec
  const comp = (id: string) => s.components.find((c) => c.id === id)
  return (
    <div className="page">
      <header className="page-head">
        <h1>データ</h1>
        <p className="page-sub">ストアごとのデータの形。</p>
      </header>
      {s.data.tables.map((t) => {
        const Icon = comp(t.store) ? KIND_ICON[comp(t.store)!.kind] : FileJson
        return (
          <article key={t.name} className="card" data-ref={t.name} aria-current={selected === t.name || undefined}>
            <button type="button" className="card-head" onClick={() => select(t.name)}>
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="card-title">{t.name}</span>
              <Change change={t.change} />
              {t.file && <code className="faint small truncate">{t.file}</code>}
              <span className="card-meta">{t.columns.length} フィールド</span>
            </button>
            <div className="scroll-x">
              <table className="fields">
                <thead>
                  <tr>
                    <th>フィールド</th>
                    <th>型</th>
                    <th>キー</th>
                    <th>説明</th>
                  </tr>
                </thead>
                <tbody>
                  {t.columns.map((c) => (
                    <tr key={c.name} data-change={c.change}>
                      <td>
                        <code className="field-name">{c.name}</code>
                        {c.change && <Change change={c.change} />}
                      </td>
                      <td><code className="field-type">{c.type}</code></td>
                      <td className="mono small">{c.key && <span className="tag">{c.key}</span>}</td>
                      <td className="muted">{c.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {t.accessedBy.length > 0 && (
              <div className="card-foot">
                <div className="chips">{t.accessedBy.map((a) => <RefChip key={a} id={a} />)}</div>
              </div>
            )}
          </article>
        )
      })}
      {s.data.buckets.map((b) => (
        <article key={b.name} className="card" data-ref={b.name}>
          <button type="button" className="card-head" onClick={() => select(b.name)}>
            <Archive size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className="card-title">{b.name}</span>
            <Change change={b.change} />
            <code className="faint small">{b.key}</code>
          </button>
          <ul className="checks pad">{b.rules.map((r) => <li key={r}>{r}</li>)}</ul>
        </article>
      ))}
    </div>
  )
}
