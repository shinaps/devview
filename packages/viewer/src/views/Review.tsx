import { ASPECT_LABEL, type FocusAspectKind, type ReviewStatusKind } from "@shinaps/devview-schema"
import { CircleHelp, Database, Eraser, Gauge, LifeBuoy, MousePointerClick, Puzzle, Shapes, ShieldCheck, Zap, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { Card, chipsClass, CodeLocations, List, Page, Prose, RefChip, RefTag, ReviewCounts, ReviewMark, Row, RowId, Section } from "../components/parts"
import { useSpecData } from "../lib/store"

const ASPECT_ICON: Record<FocusAspectKind, LucideIcon> = {
  ux: MousePointerClick,
  design: Shapes,
  extensibility: Puzzle,
  performance: Gauge,
  security: ShieldCheck,
  data: Database,
  reliability: LifeBuoy,
  cleanup: Eraser,
  impact: Zap,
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
  return (
    <Page title="実装レビュー" sub={r.summary}>
      <p className="-mt-3 mb-8 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <ReviewCounts items={r.items} />
        {r.source && <code className="text-xs">{r.source}</code>}
        {r.updated && <span className="text-xs">{r.updated}</span>}
      </p>

      {r.focus.length > 0 && (
        <Section title="見るべき所" count={r.focus.length}>
          {r.focus.map((f) => {
            const Icon = ASPECT_ICON[f.aspect]
            return (
              <Card key={f.id} data-ref={f.id} className="p-0">
                <div className="grid gap-3 px-4.5 py-4">
                  {/* 題・説明・聞きたいこと・関係する要素は ID の列の右で頭をそろえる(観点の札の幅で題の位置が変わらないよう、札は右端に置く)。コードは幅を使うので左端から */}
                  <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-x-3">
                    <RowId>{f.id}</RowId>
                    <h3 className="text-base font-semibold">{f.title}</h3>
                    <Badge variant="secondary">
                      <Icon aria-hidden="true" />
                      {ASPECT_LABEL[f.aspect]}
                    </Badge>
                  </div>
                  {f.why && <p className="ml-14 max-w-[80ch] text-sm text-muted-foreground max-md:ml-0">{f.why}</p>}
                  {f.ask && (
                    <p className="ml-14 flex max-w-[80ch] gap-2 rounded-lg bg-primary-soft px-3 py-2 text-sm max-md:ml-0">
                      <CircleHelp size={15} aria-hidden="true" className="mt-0.5 flex-none text-primary" />
                      {f.ask}
                    </p>
                  )}
                  {f.targets.length > 0 && (
                    <div className={cn(chipsClass, "ml-14 max-md:ml-0")}>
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
