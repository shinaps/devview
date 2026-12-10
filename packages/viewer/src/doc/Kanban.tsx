import type { Kanban as KanbanData } from "@shinaps/devview-schema"
import { ChevronDown, ChevronsDown, ChevronsUp, ChevronUp, Equal, UserRound } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Markdown } from "../components/Markdown"
import { HScroll } from "../components/parts"
import { cn } from "../lib/utils"
import { LaneAttach } from "./LaneAttach"

/** 優先度の印。色だけでなく矢印の向きと数で段を見分ける(高いほど上向きの矢印が増える) */
const PRIORITY = [
  { icon: ChevronsDown, text: "text-faint" },
  { icon: ChevronDown, text: "text-faint" },
  { icon: Equal, text: "text-muted-foreground" },
  { icon: ChevronUp, text: "text-mod" },
  { icon: ChevronsUp, text: "text-err" },
]

/**
 * かんばん(```kanban)。列(状態)を左から並べ、カードに題・担当・優先度・ID を出す。
 * 列の幅は読める幅より狭くしない(列が多いときは、縮めずに枠の中で横にスクロールさせる)
 */
export function Kanban({ kanban }: { kanban: KanbanData }) {
  const cols = kanban.columns
  return (
    <figure data-kanban className="rounded-xl border border-line bg-panel p-3">
      <HScroll>
      <div className="grid gap-3 text-sm" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(10rem, 1fr))` }}>
        {cols.map((c, k) => (
          <section key={k} data-kanban-column={c.name} className="flex min-w-0 flex-col gap-2 rounded-lg bg-soft p-2">
            <div className="flex items-center gap-2 px-1 pt-0.5 font-semibold text-ink">
              {c.name}
              <span className="text-muted-foreground tabular-nums">{c.cards.length}</span>
            </div>
            {c.cards.map((card, i) => {
              const p = card.priority === undefined ? undefined : PRIORITY[card.priority]
              const Icon = p?.icon
              return (
                <article key={i} data-kanban-card className="rounded-md border border-line bg-raised px-3 py-2 leading-snug shadow-xs">
                  <div className="text-ink">
                    <Markdown text={card.title} inline />
                    <LaneAttach ids={card.attach} />
                  </div>
                  {(card.assignee || p || card.id) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {card.id && (
                        <Badge variant="secondary" className="font-mono">
                          {card.id}
                        </Badge>
                      )}
                      {p && Icon && (
                        <Badge data-kanban-priority={card.priority} variant="outline" className={cn("gap-0.5 font-medium", p.text)}>
                          <Icon aria-hidden="true" />
                          {card.priorityText}
                        </Badge>
                      )}
                      {card.assignee && (
                        <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                          <UserRound className="size-3.5" aria-hidden="true" />
                          {card.assignee}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        ))}
      </div>
      </HScroll>
    </figure>
  )
}
