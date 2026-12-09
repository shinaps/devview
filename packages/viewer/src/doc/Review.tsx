import { ASPECT_LABEL, type Focus, type FocusAspectKind, type ReviewStatusKind } from "@shinaps/devview-schema"
import { CircleHelp, Database, Eraser, Gauge, LifeBuoy, MousePointerClick, Puzzle, Shapes, ShieldCheck, Zap, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { Card, chipsClass, CodeLocations, List, RefChip, RefTag, ReviewCounts, ReviewMark, Row, RowId } from "../components/parts"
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
 * 実装レビューの結果の一覧(```devview list review)。設計との違い・未実装を先に、理由とコードの場所つきで並べ、
 * 設計どおりのものは名前だけまとめる(全部を同じ重さで並べると、違う所が埋もれる)
 */
export function ReviewList() {
  const { model } = useSpecData()
  const r = model.spec.review
  if (!r) return null
  const problems = r.items.filter((x) => PROBLEMS.includes(x.status)).sort((a, b) => PROBLEMS.indexOf(a.status) - PROBLEMS.indexOf(b.status))
  const ok = r.items.filter((x) => !PROBLEMS.includes(x.status))
  return (
    <div className="grid gap-3">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <ReviewCounts items={r.items} />
        {r.source && <code className="text-xs">{r.source}</code>}
      </p>
      {problems.length > 0 && (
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
      )}
      {ok.length > 0 && (
        <div className={cn(chipsClass, "items-center")}>
          <ReviewMark status="ok" label />
          {ok.map((x) => (
            <RefChip key={x.target} id={x.target} />
          ))}
        </div>
      )}
      {r.omitted && <p className="text-sm text-muted-foreground">見なくてよい変更: {r.omitted}</p>}
    </div>
  )
}

/** 見るべき所1件のカード(題・観点・理由・聞きたいこと・関係する要素・コード) */
export function FocusCard({ f }: { f: Focus }) {
  const Icon = ASPECT_ICON[f.aspect]
  return (
    <Card data-ref={f.id} className="p-0">
      <div className="grid gap-3 px-4.5 py-4">
        {/* 文の部分は本文の列の幅で折り返す。カードが差分のために列からはみ出して広がっても、文の行は長くしない */}
        <div className="grid max-w-[calc(var(--col,100%)-2.25rem)] gap-3">
          {/* 題・説明・聞きたいこと・関係する要素は ID の列の右で頭をそろえる(観点の札の幅で題の位置が変わらないよう、札は右端に置く)。コードは幅を使うので左端から */}
          <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-x-3">
            <RowId>{f.id}</RowId>
            <h3 className="text-base font-semibold">{f.title}</h3>
            <Badge variant="secondary">
              <Icon aria-hidden="true" />
              {ASPECT_LABEL[f.aspect]}
            </Badge>
          </div>
          {f.why && <p className="ml-14 text-sm text-muted-foreground max-md:ml-0">{f.why}</p>}
          {f.ask && (
            <p className="ml-14 flex gap-2 rounded-lg bg-primary-soft px-3 py-2 text-sm max-md:ml-0">
              <CircleHelp aria-hidden="true" className="mt-0.5 flex-none text-primary" />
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
        </div>
        <CodeLocations code={f.code} />
      </div>
    </Card>
  )
}
