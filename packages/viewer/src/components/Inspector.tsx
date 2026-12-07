import { ArrowLeft, ArrowLeftRight, ArrowRight, CircleHelp, Lightbulb, MessageSquare, MousePointerClick, Send, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { postComment } from "../lib/load"
import { CHANGE_LABEL } from "../lib/model"
import { useSpec } from "../lib/store"
import { Change, IconButton, KIND_ICON, RefChip } from "./ui"

function Prop({ k, children }: { k: string; children: ReactNode }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="insp-group">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function Inspector() {
  const { model, selected, select, setInspector } = useSpec()
  const s = model.spec
  const ref = selected ? model.refs.get(selected) : undefined

  if (!ref)
    return (
      <div className="insp-empty">
        <MousePointerClick size={20} strokeWidth={1.5} aria-hidden="true" />
        <p>要素を選ぶと、ここに詳細と関連が出ます。</p>
      </div>
    )

  const id = ref.id
  const back = [...(model.backlinks.get(id) ?? [])]
  const qs = model.questionsFor(id)
  const decisions = back.filter((b) => model.refs.get(b)?.kind === "decision")
  let head: ReactNode = null
  let body: ReactNode = null

  if (ref.kind === "component") {
    const c = s.components.find((x) => x.id === id)!
    const Icon = KIND_ICON[c.kind]
    const out = s.connections.filter((k) => k.from === id || (k.both && k.to === id))
    const inn = s.connections.filter((k) => k.to === id && !k.both)
    const name = (cid: string) => s.components.find((x) => x.id === cid)?.name ?? cid
    head = (
      <>
        <div className="insp-kind">
          <span className="kind-icon">
            <Icon size={14} strokeWidth={1.75} />
          </span>
          部品
        </div>
        <h2>{c.name}</h2>
        {c.desc && <p className="insp-desc">{c.desc}</p>}
        <dl className="props-list">
          <Prop k="状態">
            <Change change={c.change} />
          </Prop>
          <Prop k="技術">
            <span className="mono">{c.tech}</span>
          </Prop>
          {c.zone && <Prop k="境界">{s.zones.find((z) => z.id === c.zone)?.name ?? c.zone}</Prop>}
          <Prop k="ID">
            <span className="mono faint">{c.id}</span>
          </Prop>
        </dl>
      </>
    )
    body = (
      <>
        {(out.length > 0 || inn.length > 0) && (
          <Group title="接続">
            {out.map((k, i) => (
              <button key={`o${i}`} type="button" className="conn" onClick={() => select(k.from === id ? k.to : k.from)}>
                {k.both ? <ArrowLeftRight size={13} /> : <ArrowRight size={13} />}
                <span>{name(k.from === id ? k.to : k.from)}</span>
                <span className="conn-label">{k.label}</span>
              </button>
            ))}
            {inn.map((k, i) => (
              <button key={`i${i}`} type="button" className="conn" onClick={() => select(k.from)}>
                <ArrowLeft size={13} />
                <span>{name(k.from)}</span>
                <span className="conn-label">{k.label}</span>
              </button>
            ))}
          </Group>
        )}
        <Related ids={back} kinds={["endpoint", "table", "flow"]} />
      </>
    )
  } else if (ref.kind === "story") {
    const st = s.stories.find((x) => x.id === id)!
    head = (
      <>
        <div className="insp-kind">ストーリー <span className="mono faint">{st.id}</span></div>
        <h2>{st.want}</h2>
        <p className="insp-desc">
          {st.who}として。{st.why}
        </p>
      </>
    )
    body = (
      <>
        <Group title={`受け入れ条件 ${st.acceptance.length}`}>
          <ul className="checks">
            {st.acceptance.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Group>
        <Group title="実現するもの">
          <div className="chips">{st.refs.map((r) => <RefChip key={r} id={r} />)}</div>
        </Group>
      </>
    )
  } else if (ref.kind === "flow") {
    const f = s.flows.find((x) => x.id === id)!
    head = (
      <>
        <div className="insp-kind">フロー <span className="mono faint">{f.id}</span></div>
        <h2>{f.title}</h2>
        <dl className="props-list">
          <Prop k="ステップ">{f.steps.length}</Prop>
          <Prop k="非同期">{f.steps.filter((x) => x.type === "async").length}</Prop>
        </dl>
      </>
    )
    body = (
      <>
        <Group title="登場する部品">
          <div className="chips">{f.participants.map((p) => <RefChip key={p} id={p} />)}</div>
        </Group>
        <Related ids={back} kinds={["story"]} />
      </>
    )
  } else if (ref.kind === "endpoint") {
    const e = s.endpoints.find((x) => x.id === id)!
    head = (
      <>
        <div className="insp-kind">API <span className="mono faint">{e.id}</span></div>
        <h2 className="mono-title">
          <span className="method" data-method={e.method}>{e.method}</span> {e.path}
        </h2>
        <p className="insp-desc">{e.summary}</p>
        <dl className="props-list">
          <Prop k="状態"><Change change={e.change} /></Prop>
          <Prop k="実装"><RefChip id={e.component} /></Prop>
          <Prop k="認証">{e.auth || "なし"}</Prop>
          <Prop k="入力">{e.request.length} フィールド</Prop>
          <Prop k="エラー">{e.errors.length ? e.errors.map((x) => x.status).join(" · ") : "なし"}</Prop>
        </dl>
      </>
    )
    body = <Related ids={back} kinds={["story"]} />
  } else if (ref.kind === "table") {
    const t = [...s.data.tables, ...s.data.buckets].find((x) => x.name === id)!
    head = (
      <>
        <div className="insp-kind">データ</div>
        <h2>{t.name}</h2>
        <dl className="props-list">
          <Prop k="状態"><Change change={t.change} /></Prop>
          <Prop k="ストア"><RefChip id={t.store} /></Prop>
          {"file" in t && t.file && <Prop k="場所"><span className="mono">{t.file}</span></Prop>}
          {"columns" in t && <Prop k="フィールド">{t.columns.length}{t.columns.some((c) => c.change) ? `(${t.columns.filter((c) => c.change).map((c) => CHANGE_LABEL[c.change!]).length} 件に変更)` : ""}</Prop>}
        </dl>
      </>
    )
    body = "accessedBy" in t && t.accessedBy.length ? (
      <Group title="読み書きする部品">
        <div className="chips">{t.accessedBy.map((a) => <RefChip key={a} id={a} />)}</div>
      </Group>
    ) : null
  } else if (ref.kind === "decision") {
    const d = s.decisions.find((x) => x.id === id)!
    head = (
      <>
        <div className="insp-kind"><Lightbulb size={13} /> 判断 <span className="mono faint">{d.id}</span></div>
        <h2>{d.title}</h2>
        <p className="insp-desc">{d.why}</p>
      </>
    )
    body = (
      <>
        {d.alt && <Group title="見送った案"><p className="small">{d.alt}</p></Group>}
        <Group title="対象"><div className="chips">{d.targets.map((t) => <RefChip key={t} id={t} />)}</div></Group>
      </>
    )
  } else if (ref.kind === "question") {
    const q = s.questions.find((x) => x.id === id)!
    head = (
      <>
        <div className="insp-kind tone-warn"><CircleHelp size={13} /> 未決事項 <span className="mono faint">{q.id}</span></div>
        <h2>{q.text}</h2>
      </>
    )
    body = <Group title="対象"><RefChip id={q.target} /></Group>
  }

  return (
    <div className="insp" key={id}>
      <div className="insp-close">
        <IconButton label="閉じる" onClick={() => setInspector(false)}>
          <X size={14} />
        </IconButton>
      </div>
      {head}
      {body}
      {decisions.length > 0 && ref.kind !== "decision" && (
        <Group title="判断">
          {decisions.map((d) => (
            <button key={d} type="button" className="conn" onClick={() => select(d)}>
              <Lightbulb size={13} />
              <span className="truncate">{model.refs.get(d)?.title}</span>
            </button>
          ))}
        </Group>
      )}
      {qs.length > 0 && (
        <Group title="未決事項">
          {qs.map((q) => (
            <div key={q.id} className="q-line">
              <CircleHelp size={14} aria-hidden="true" />
              <span>{q.text}</span>
            </div>
          ))}
        </Group>
      )}
      <Comments target={id} />
    </div>
  )
}

function Related({ ids, kinds }: { ids: string[]; kinds: string[] }) {
  const { model } = useSpec()
  const label: Record<string, string> = { endpoint: "API", table: "データ", flow: "フロー", story: "ストーリー" }
  return (
    <>
      {kinds.map((k) => {
        const xs = ids.filter((i) => model.refs.get(i)?.kind === k)
        return xs.length ? (
          <Group key={k} title={label[k]}>
            <div className="chips">{xs.map((x) => <RefChip key={x} id={x} />)}</div>
          </Group>
        ) : null
      })}
    </>
  )
}

function Comments({ target }: { target: string }) {
  const { comments, source, currentId, reload } = useSpec()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const mine = comments.filter((c) => c.target === target)
  return (
    <section className="insp-group">
      <h3>
        <MessageSquare size={13} aria-hidden="true" /> コメント {mine.length > 0 && <span className="count">{mine.length}</span>}
      </h3>
      {mine.map((c) => (
        <div key={c.id} className="comment" data-status={c.status}>
          <div className="comment-meta">
            <span>{c.kind === "question" ? "質問" : c.kind === "ok" ? "OK" : "修正依頼"}</span>
            <span>{c.status === "resolved" ? "反映済み" : "未解決"}</span>
          </div>
          <p>{c.body}</p>
        </div>
      ))}
      {source === "api" ? (
        <form
          className="comment-form"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!text.trim()) return
            setBusy(true)
            setErr("")
            try {
              await postComment(currentId, { target, body: text.trim(), kind: "change" })
              setText("")
              await reload()
            } catch (x) {
              setErr(`送れませんでした(${(x as Error).message})`)
            } finally {
              setBusy(false)
            }
          }}
        >
          <textarea
            id={`comment-${target}`}
            aria-label="コメント"
            placeholder="気になる点を書くと、Claude Code が読んで直します"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
            }}
            rows={3}
          />
          <div className="comment-actions">
            {err && <span className="tone-warn small">{err}</span>}
            <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>
              <Send size={13} /> 送信
            </button>
          </div>
        </form>
      ) : (
        <p className="faint small">specview serve で開くとコメントできます。</p>
      )}
    </section>
  )
}
