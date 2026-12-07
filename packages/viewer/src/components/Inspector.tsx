import { ArrowLeft, ArrowLeftRight, ArrowRight, CircleHelp, Lightbulb, MessageSquare, MousePointerClick, Send, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { postComment } from "../lib/load"
import { useSpec } from "../lib/store"
import { Change, Checks, chipsClass, cn, IconButton, KindIcon, Method, RefChip } from "./ui"

const groupClass = "mt-5 border-t border-line pt-4"
const groupHeadClass = "mb-2.5 flex items-center gap-1.5 text-xs font-medium text-faint"
const h2Class = "text-2xl leading-[1.35] font-semibold tracking-[-0.01em]"
const idLineClass = "mb-2 font-mono text-xs text-faint"
const descClass = "mt-3 text-base leading-[1.6] text-muted"
const metaClass = "mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted"
const connClass = "-mx-1.5 box-border flex h-7 w-[calc(100%+12px)] cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-md hover:bg-hover [&>svg]:flex-none [&>svg]:text-faint"
const connLabelClass = "ml-auto pl-2 text-xs whitespace-nowrap text-faint"

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={groupClass}>
      <h3 className={groupHeadClass}>{title}</h3>
      {children}
    </section>
  )
}

export function Inspector() {
  const { model, selected, select } = useSpec()
  const s = model.spec
  const ref = selected ? model.refs.get(selected) : undefined

  if (!ref)
    return (
      <div className="grid h-full min-h-50 place-content-center justify-items-center gap-2 p-6 text-center text-md text-faint">
        <MousePointerClick size={20} strokeWidth={1.5} aria-hidden="true" />
        <p className="max-w-[22em]">要素を選ぶと、ここに詳細と関連が出ます。</p>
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
    const out = s.connections.filter((k) => k.from === id || (k.both && k.to === id))
    const inn = s.connections.filter((k) => k.to === id && !k.both)
    const name = (cid: string) => s.components.find((x) => x.id === cid)?.name ?? cid
    head = (
      <>
        <div className="flex items-center gap-3 pr-8">
          <KindIcon kind={c.kind} size={32} iconSize={16} className="rounded-xl" />
          <h2 className={h2Class}>{c.name}</h2>
        </div>
        <div className={metaClass}>
          <Change change={c.change} quiet />
          <span className="font-mono text-[0.89em]">{c.tech}</span>
          {c.zone && <span>{s.zones.find((z) => z.id === c.zone)?.name ?? c.zone}</span>}
        </div>
        {c.desc && <p className={descClass}>{c.desc}</p>}
      </>
    )
    body = (
      <>
        {(out.length > 0 || inn.length > 0) && (
          <Group title="接続">
            {out.map((k, i) => (
              <button key={`o${i}`} type="button" className={connClass} onClick={() => select(k.from === id ? k.to : k.from)}>
                {k.both ? <ArrowLeftRight size={13} /> : <ArrowRight size={13} />}
                <span>{name(k.from === id ? k.to : k.from)}</span>
                <span className={connLabelClass}>{k.label}</span>
              </button>
            ))}
            {inn.map((k, i) => (
              <button key={`i${i}`} type="button" className={connClass} onClick={() => select(k.from)}>
                <ArrowLeft size={13} />
                <span>{name(k.from)}</span>
                <span className={connLabelClass}>{k.label}</span>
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
        <div className={idLineClass}>{st.id}</div>
        <h2 className={cn(h2Class, "mr-7 mb-1.5")}>{st.want}</h2>
        <p className={descClass}>
          {st.who}として。{st.why}
        </p>
      </>
    )
    body = (
      <>
        <Group title="受け入れ条件">
          <Checks items={st.acceptance} />
        </Group>
        <Group title="実現するもの">
          <div className={chipsClass}>
            {st.refs.map((r) => (
              <RefChip key={r} id={r} />
            ))}
          </div>
        </Group>
      </>
    )
  } else if (ref.kind === "flow") {
    const f = s.flows.find((x) => x.id === id)!
    head = (
      <>
        <div className={idLineClass}>{f.id}</div>
        <h2 className={cn(h2Class, "mr-7 mb-1.5")}>{f.title}</h2>
      </>
    )
    body = (
      <>
        <Group title="登場する部品">
          <div className={chipsClass}>
            {f.participants.map((p) => (
              <RefChip key={p} id={p} />
            ))}
          </div>
        </Group>
        <Related ids={back} kinds={["story"]} />
      </>
    )
  } else if (ref.kind === "endpoint") {
    const e = s.endpoints.find((x) => x.id === id)!
    head = (
      <>
        <div className={idLineClass}>{e.id}</div>
        <h2 className={cn(h2Class, "mr-7 mb-1.5 flex flex-wrap items-center gap-2 font-mono text-base")}>
          <Method method={e.method} />
          <span className="break-all">{e.path}</span>
        </h2>
        <div className={metaClass}>
          <Change change={e.change} quiet />
          {e.auth && <span>{e.auth}</span>}
        </div>
        <p className={descClass}>{e.summary}</p>
        <div className={cn(chipsClass, "mt-3")}>
          <RefChip id={e.component} />
        </div>
      </>
    )
    body = <Related ids={back} kinds={["story"]} />
  } else if (ref.kind === "table") {
    const t = [...s.data.tables, ...s.data.buckets].find((x) => x.name === id)!
    head = (
      <>
        <h2 className={cn(h2Class, "mr-7 mb-1.5")}>{t.name}</h2>
        <div className={metaClass}>
          <Change change={t.change} quiet />
          {"file" in t && t.file && <span className="font-mono text-[0.89em]">{t.file}</span>}
        </div>
      </>
    )
    body =
      "accessedBy" in t && t.accessedBy.length ? (
        <Group title="使う部品">
          <div className={chipsClass}>
            {t.accessedBy.map((a) => (
              <RefChip key={a} id={a} />
            ))}
          </div>
        </Group>
      ) : null
  } else if (ref.kind === "decision") {
    const d = s.decisions.find((x) => x.id === id)!
    head = (
      <>
        <div className={idLineClass}>{d.id}</div>
        <h2 className={cn(h2Class, "mr-7 mb-1.5")}>{d.title}</h2>
        <p className={descClass}>{d.why}</p>
      </>
    )
    body = (
      <>
        {d.alt && (
          <Group title="見送った案">
            <p className="text-xs">{d.alt}</p>
          </Group>
        )}
        <Group title="対象">
          <div className={chipsClass}>
            {d.targets.map((t) => (
              <RefChip key={t} id={t} />
            ))}
          </div>
        </Group>
      </>
    )
  } else if (ref.kind === "question") {
    const q = s.questions.find((x) => x.id === id)!
    head = (
      <>
        <div className={cn(idLineClass, "text-mod")}>{q.id}</div>
        <h2 className={cn(h2Class, "mr-7 mb-1.5")}>{q.text}</h2>
      </>
    )
    body = (
      <Group title="対象">
        <RefChip id={q.target} />
      </Group>
    )
  }

  return (
    <div className="relative animate-page-in px-6 pt-6 pb-12 motion-reduce:animate-none" key={id}>
      <div className="absolute top-3 right-3">
        <IconButton label="閉じる" shortcut="Esc" onClick={() => select(null)}>
          <X size={14} />
        </IconButton>
      </div>
      {head}
      {body}
      {decisions.length > 0 && ref.kind !== "decision" && (
        <Group title="判断">
          {decisions.map((d) => (
            <button key={d} type="button" className={connClass} onClick={() => select(d)}>
              <Lightbulb size={13} />
              <span className="truncate">{model.refs.get(d)?.title}</span>
            </button>
          ))}
        </Group>
      )}
      {qs.length > 0 && (
        <Group title="未決事項">
          {qs.map((q) => (
            <div key={q.id} className="flex gap-2 py-0.75 text-md">
              <CircleHelp size={14} aria-hidden="true" className="mt-0.75 flex-none text-mod" />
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
            <div className={chipsClass}>
              {xs.map((x) => (
                <RefChip key={x} id={x} />
              ))}
            </div>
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
    <section className={groupClass}>
      <h3 className={groupHeadClass}>
        <MessageSquare size={13} aria-hidden="true" /> コメント {mine.length > 0 && <span className="text-muted">{mine.length}</span>}
      </h3>
      {mine.map((c) => (
        <div key={c.id} className={cn("mb-1.5 rounded-xl border border-line bg-panel px-2.5 py-2", c.status === "resolved" && "opacity-60")}>
          <div className="flex justify-between text-2xs text-faint">
            <span>{c.kind === "question" ? "質問" : c.kind === "ok" ? "OK" : "修正依頼"}</span>
            <span>{c.status === "resolved" ? "反映済み" : "未解決"}</span>
          </div>
          <p className="mt-0.5 text-md">{c.body}</p>
        </div>
      ))}
      {source === "api" ? (
        <form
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
            className="block min-h-18 w-full resize-y rounded-xl border border-line-2 bg-panel px-2.5 py-2 text-base text-ink placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_3px_var(--color-accent-ring)] focus:outline-none"
          />
          <div className="mt-1.5 flex items-center justify-end gap-2">
            {err && <span className="text-xs text-mod">{err}</span>}
            <button
              type="submit"
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-white disabled:cursor-default disabled:opacity-45"
              disabled={busy || !text.trim()}
            >
              <Send size={13} /> 送信
            </button>
          </div>
        </form>
      ) : (
        <p className="text-xs text-faint">specview serve で開くとコメントできます。</p>
      )}
    </section>
  )
}
