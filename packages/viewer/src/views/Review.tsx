import type { FocusAspectKind, ReviewStatusKind } from "@specview/schema"
import { CircleHelp, Database, Eraser, Gauge, LifeBuoy, MousePointerClick, Puzzle, Shapes, ShieldCheck, Zap, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, chipsClass, CodeLocations, List, Page, Prose, RefChip, RefTag, REVIEW_META, ReviewMark, Row, RowId, Section } from "../components/parts"
import { useSpecData } from "../lib/store"

const ASPECT: Record<FocusAspectKind, { label: string; icon: LucideIcon }> = {
  ux: { label: "体験", icon: MousePointerClick },
  design: { label: "設計", icon: Shapes },
  extensibility: { label: "拡張性", icon: Puzzle },
  performance: { label: "性能", icon: Gauge },
  security: { label: "セキュリティ", icon: ShieldCheck },
  data: { label: "データ", icon: Database },
  reliability: { label: "信頼性", icon: LifeBuoy },
  cleanup: { label: "削除・整理", icon: Eraser },
  impact: { label: "設計にない影響", icon: Zap },
}

const PROBLEMS: ReviewStatusKind[] = ["diff", "missing"]

/**
 * 実装レビュー。差分全体ではなく、人が判断すべき所(見るべき所)と設計との違いだけを並べる。
 * 見るべき所は、説明・判断してほしいこと・関係する設計の要素・コードを1枚のカードにまとめ、行き来せずに読めるようにする。
 */
export function Review() {
  const { model } = useSpecData()
  const r = model.spec.review
  if (!r) return null
  const problems = r.items.filter((x) => PROBLEMS.includes(x.status)).sort((a, b) => PROBLEMS.indexOf(a.status) - PROBLEMS.indexOf(b.status))
  const count = (st: ReviewStatusKind) => r.items.filter((x) => x.status === st).length
  return (
    <Page title="実装レビュー" sub={r.summary}>
      <p className="-mt-3 mb-8 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {(["ok", "diff", "missing"] as const).map((st) => (
          <span key={st} className="inline-flex items-center gap-1.5">
            <ReviewMark status={st} />
            {REVIEW_META[st].label}
            <span className="text-ink tabular-nums">{count(st)}</span>
          </span>
        ))}
        {r.source && <code className="text-xs">{r.source}</code>}
        {r.updated && <span className="text-xs">{r.updated}</span>}
      </p>

      {r.focus.length > 0 && (
        <Section title="見るべき所" count={r.focus.length}>
          {r.focus.map((f) => {
            const A = ASPECT[f.aspect]
            return (
              <Card key={f.id} data-ref={f.id} className="p-0">
                <div className="grid gap-3 px-4.5 py-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <RowId>{f.id}</RowId>
                    <Badge variant="secondary">
                      <A.icon aria-hidden="true" />
                      {A.label}
                    </Badge>
                    <h3 className="text-base font-semibold">{f.title}</h3>
                  </div>
                  {f.why && <p className="max-w-[80ch] text-sm text-muted-foreground">{f.why}</p>}
                  {f.ask && (
                    <p className="flex max-w-[80ch] gap-2 rounded-lg bg-primary-soft px-3 py-2 text-sm">
                      <CircleHelp size={15} aria-hidden="true" className="mt-0.5 flex-none text-primary" />
                      {f.ask}
                    </p>
                  )}
                  {f.targets.length > 0 && (
                    <div className={chipsClass}>
                      {f.targets.map((t) => (
                        <RefChip key={t} id={t} />
                      ))}
                    </div>
                  )}
                  <CodeLocations code={f.code} />
                </div>
              </Card>
            )
          })}
        </Section>
      )}

      {problems.length > 0 && (
        <Section title="設計との違い" count={problems.length}>
          <List>
            {problems.map((x) => (
              // 行を押せるボタンにしない(中のコードの場所もボタンなので入れ子になる)。要素へは RefTag で移る
              <Row key={x.target} lead="icon" data-copy={x.target}>
                <ReviewMark status={x.status} className="h-5.5" />
                <span className="grid min-w-0 justify-items-start gap-1">
                  <RefTag id={x.target} />
                  {x.note}
                  <span className="w-full">
                    <CodeLocations code={x.code} />
                  </span>
                </span>
              </Row>
            ))}
          </List>
        </Section>
      )}

      {r.omitted && (
        <Prose className="mt-10">
          <Section title="見なくてよい変更">
            <p className="text-sm text-muted-foreground">{r.omitted}</p>
          </Section>
        </Prose>
      )}
    </Page>
  )
}
