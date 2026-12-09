import { ArrowRight, CircleHelp, Lightbulb, ListChecks, ScanSearch, Trash2, Zap } from "lucide-react"
import type { Impact } from "@shinaps/devview-schema"
import { Fragment } from "react"
import { Card, CardHead, ChipText, chipsClass, List, Page, RefChip, RefTag, ReviewCounts, Row, RowId, RowSide, Section, SevereBadge } from "../components/parts"
import { impactFacts, refTitle, viewsFor } from "../lib/model"
import { cn } from "../lib/utils"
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
        <div className="mb-10">
          <Section icon={Zap} title="影響" count={s.impacts.length}>
            {s.impacts.map((x) => (
              <ImpactCard key={x.id} impact={x} selected={selected === x.id} onSelect={() => select(x.id)} />
            ))}
          </Section>
        </div>
      )}
      <ArchCanvas />

      {/* 一覧は構成図と同じ幅に並べ、右端をそろえる(文の長さは行の中で抑える) */}
      <div className="mt-10">
        {viewsFor(s).includes("review") && <ReviewSummary />}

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
            <ul className="grid max-w-[80ch] list-disc gap-1.5 pl-4.5 text-muted-foreground marker:text-faint">
              {s.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </Page>
  )
}

/** 実装レビューの件数だけを出し、中身は実装レビューのビューで見る */
function ReviewSummary() {
  const { model } = useSpecData()
  const { setView } = useUI()
  const r = model.spec.review!
  return (
    <Section icon={ScanSearch} title="実装レビュー">
      <button
        type="button"
        onClick={() => setView("review")}
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line px-4.5 py-3 text-left text-sm text-muted-foreground hover:bg-hover"
      >
        <span className="text-ink">見るべき所 {r.focus.length}</span>
        <ReviewCounts items={r.items} />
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

/**
 * 影響1件のカード。一覧の1行に詰めると、きっかけ・起きること・性質の区別がつかないので、1件ずつ場所を取る。
 * 左に「何をすると何が起きるか」、右に判断の材料(範囲・元に戻せるか・費用・関係する要素)を、見出し付きで並べる。
 * 戻せない・費用が増えるものは、カードの縁と見出しの札を強い色にして、読む前に目に入るようにする
 */
function ImpactCard({ impact: x, selected, onSelect }: { impact: Impact; selected: boolean; onSelect: () => void }) {
  const facts = impactFacts(x)
  const severe = facts.filter((f) => f.severe)
  return (
    <Card data-ref={x.id} current={selected} className={cn("@container", severe.length > 0 && !selected && "border-[color-mix(in_srgb,var(--color-err)_40%,var(--color-line))]")}>
      <CardHead onClick={onSelect} selected={selected}>
        <RowId tone={severe.length ? "error" : "warn"} className="w-8 flex-none">{x.id}</RowId>
        <span className="min-w-0 flex-1 text-base font-semibold">{x.when}</span>
        {severe.map((f) => (
          <SevereBadge key={f.label}>{f.label === "元に戻せるか" ? "元に戻せない" : "費用・負荷が増える"}</SevereBadge>
        ))}
      </CardHead>
      {/* 中身は題の頭(ID の列の右)にそろえる。左右に並べるのはカードが広いときだけ(狭いと両方が細く折り返して読みにくい) */}
      {/* 本文を押しても選べるようにする(キーボードでは見出しのボタンで選ぶ)。中のチップは自分の移動を優先する */}
      <div
        className="grid cursor-pointer gap-x-8 gap-y-4 pt-1 pr-4.5 pb-4.5 pl-[62px] @min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        onClick={(e) => !(e.target as Element).closest("button") && onSelect()}
      >
        <div className="grid content-start gap-3">
          <p className="-ml-6 flex gap-2 text-[15px] leading-relaxed">
            <ArrowRight size={16} aria-hidden="true" className="mt-1 flex-none text-mod" />
            <span>{x.then}</span>
          </p>
          {x.why && <p className="text-sm text-muted-foreground">{x.why}</p>}
        </div>
        <dl className="grid content-start gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {facts.map((f) => (
            <Fragment key={f.label}>
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className={cn(f.severe && "font-medium text-err")}>
                {f.value}
                {f.note && <span className="block text-xs font-normal text-muted-foreground">{f.note}</span>}
              </dd>
            </Fragment>
          ))}
          {x.targets.length > 0 && (
            <>
              <dt className="text-muted-foreground">関係する要素</dt>
              <dd className={chipsClass}>
                {x.targets.map((t) => (
                  <RefChip key={t} id={t} />
                ))}
              </dd>
            </>
          )}
        </dl>
      </div>
    </Card>
  )
}
