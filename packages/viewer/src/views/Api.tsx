import type { Field } from "@specview/schema"
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox"
import { ArrowDownToLine, ArrowUpFromLine, Braces, OctagonAlert } from "lucide-react"
import { Change, RefChip, SectionHead } from "../components/ui"
import { useSpec } from "../lib/store"

function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  if (!fields.length) return <div className="row-empty">なし</div>
  return (
    <table className="fields">
      <thead>
        <tr>
          <th>フィールド</th>
          <th>型</th>
          <th>説明</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => (
          <tr key={f.name} data-change={f.change}>
            <td>
              <code className="field-name">{f.name}</code>
              {f.in && f.in !== "body" && <span className="tag">{f.in}</span>}
              {!f.required && <span className="faint small"> {optional}</span>}
              {f.change && <Change change={f.change} />}
            </td>
            <td>
              <code className="field-type">{f.type}</code>
            </td>
            <td className="muted">{f.desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Api() {
  const { model, selected, select } = useSpec()
  const eps = model.spec.endpoints
  const current = eps.find((e) => e.id === selected) ?? eps.find((e) => e.request.length > 1) ?? eps[0]
  if (!current)
    return (
      <div className="page">
        <header className="page-head"><h1>API</h1></header>
        <div className="row-empty">この機能で新しく増えるエンドポイントはありません</div>
      </div>
    )
  return (
    <div className="page">
      <header className="page-head">
        <h1>API</h1>
        <p className="page-sub">新規・変更されるエンドポイント。↑↓で切り替え。</p>
      </header>
      <SectionHead icon={Braces} title="エンドポイント" count={eps.length} />
      <Listbox aria-label="エンドポイント" className="list" value={current.id} onValueChange={(v) => v && select(String(v))}>
        {eps.map((e) => (
          <ListboxItem key={e.id} value={e.id} className="row ep-row" data-ref={e.id}>
            <span className="row-id">{e.id}</span>
            <span className="ep-path">
              <span className="method" data-method={e.method}>{e.method}</span>
              <code>{e.path}</code>
            </span>
            <span className="row-main muted truncate ep-sum">{e.summary}</span>
            <span className="row-side">
              <Change change={e.change} />
            </span>
          </ListboxItem>
        ))}
      </Listbox>

      <article className="card ep-detail">
        <div className="card-head" data-static>
          <span className="method" data-method={current.method}>{current.method}</span>
          <code className="card-title mono">{current.path}</code>
          <Change change={current.change} />
          <span className="card-meta">{current.auth}</span>
        </div>
        <div className="ep-cols">
          <section>
            <h3 className="sub-head"><ArrowDownToLine size={13} />リクエスト</h3>
            <Fields fields={current.request} optional="任意" />
          </section>
          <section>
            <h3 className="sub-head"><ArrowUpFromLine size={13} />レスポンス <code className="status">{current.response.status}</code></h3>
            <Fields fields={current.response.fields} optional="省略あり" />
          </section>
        </div>
        {current.errors.length > 0 && (
          <section className="ep-errors">
            <h3 className="sub-head"><OctagonAlert size={13} />エラー</h3>
            <table className="fields">
              <tbody>
                {current.errors.map((x) => (
                  <tr key={x.code}>
                    <td className="mono status-cell">{x.status}</td>
                    <td><code className="field-name">{x.code}</code></td>
                    <td className="muted">{x.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <div className="card-foot">
          <div className="chips">
            <RefChip id={current.component} />
            {model.spec.stories.filter((s) => s.refs.includes(current.id)).map((s) => <RefChip key={s.id} id={s.id} full />)}
          </div>
        </div>
      </article>
    </div>
  )
}
