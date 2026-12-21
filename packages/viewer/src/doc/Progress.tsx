import type { parseProgress, ProgressState } from "@shinaps/devview-schema"
import { ChevronRight } from "lucide-react"
import { Prose } from "@/components/Markdown"
import { Badge } from "@/components/ui/badge"
import { SERIES } from "@/lib/seriesColors"
import { List } from "@/components/parts"
import { cva } from "class-variance-authority"
import { cn } from "@/lib/utils"

type Board = ReturnType<typeof parseProgress>
const statusIcon = cva("size-4 shrink-0", {
  variants: { state: { 未着手: "text-faint", 作業中: "text-series-1", 確認待ち: "text-mod", 問題発生: "text-err", 完了: "text-new" } },
})

// 扇形は工程の状態を区別する印。作業量の割合は推定しない。
function Status({ state }: { state: ProgressState }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={statusIcon({ state })}>
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" fill={state === "完了" ? "currentColor" : "none"} />
      {state === "作業中" && <path fill="currentColor" d="M8 3.6a4.4 4.4 0 0 1 0 8.8Z" />}
      {state === "確認待ち" && <path fill="currentColor" d="M8 8V3.6A4.4 4.4 0 1 1 3.6 8Z" />}
      {state === "完了" && <path d="m4.8 8 2.1 2.1 4.3-4.3" fill="none" className="stroke-panel" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
      {state === "問題発生" && <path d="M8 4.8v3.6m0 2.6v.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  )
}

export function Progress({ board }: { board: Board }) {
  const colors = new Map<string, string>()
  for (const { tag } of board.items) {
    if (tag && !colors.has(tag)) colors.set(tag, SERIES[colors.size % SERIES.length])
  }
  return (
    <List className="@container text-sm wrap-anywhere">
      {board.items.map((item) => {
        const current = item.updates.at(-1)
        if (!current) return null
        const { state, at } = current
        const color = item.tag && colors.get(item.tag)
        return (
          <details key={item.id} className="group/issue">
            <summary
              className={cn(
                "grid cursor-pointer list-none grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 px-4 py-3 hover:bg-hover focus-visible:outline-offset-[-2px]",
                // ラベルがない Issue も同じ列幅にし、長い分類名は列内で折り返す。
                colors.size > 0 && "grid-cols-[1rem_minmax(0,1fr)_min(48%,10rem)]",
              )}
            >
              <ChevronRight size={15} className="text-muted-foreground group-open/issue:rotate-90" />
              <span className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", colors.size > 0 && "@max-lg:contents")}>
                <span className="font-mono text-fine text-muted-foreground">{item.id}</span>
                <span className="col-start-2 -col-end-1 flex min-w-0 items-center gap-2">
                  <span title={state} className="shrink-0">
                    <Status state={state} />
                    <span className="sr-only">{state}</span>
                  </span>
                  <strong className="font-semibold">{item.title}</strong>
                </span>
              </span>
              {item.tag && (
                <Badge
                  variant="outline"
                  className="col-start-3 row-start-1 h-auto min-h-6 justify-self-end whitespace-normal rounded-xl px-2.5 py-0.5 font-medium leading-4"
                  style={{
                    color: `color-mix(in srgb, ${color} 48%, var(--color-ink))`,
                    backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                    borderColor: `color-mix(in srgb, ${color} 24%, transparent)`,
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">{item.tag}</span>
                </Badge>
              )}
              <span className="col-start-2 -col-end-1 leading-relaxed text-muted-foreground">
                <Prose text={current.detail} />
              </span>
            </summary>
            <div className="space-y-3 pr-4 pb-4 pl-10">
              <div className="flex flex-wrap gap-x-3 text-muted-foreground">
                <span>{item.owner}</span>
                <time dateTime={at.replace(" ", "T")}>{at.replaceAll("-", "/")} 更新</time>
              </div>
              <ol aria-label="作業" className="space-y-0.5">
                {item.steps.map((title, i) => {
                  const done = state === "完了" || i < current.step
                  const active = !done && i === current.step && state !== "未着手"
                  const stepState = done ? "完了" : active ? state : "未着手"
                  return (
                    <li
                      key={title}
                      aria-current={active ? "step" : undefined}
                      className={cn("flex items-center gap-2 rounded-md py-1 -mx-2 px-2 text-muted-foreground", active && "bg-secondary font-semibold text-ink")}
                    >
                      <Status state={stepState} />
                      <span className="sr-only">{stepState}</span>
                      {title}
                    </li>
                  )
                })}
              </ol>
              {item.updates.length > 1 && (
                <details className="group/history border-t border-line pt-2 text-muted-foreground">
                  <summary className="flex gap-1.5 items-center cursor-pointer list-none hover:text-ink">
                    <ChevronRight size={13} className="group-open/history:rotate-90" />
                    履歴
                  </summary>
                  <ol className="space-y-2 pt-3">
                    {item.updates.slice(0, -1).map((u, i) => (
                      <li key={i} className="grid items-baseline gap-x-4 gap-y-1 @lg:grid-cols-[max-content_minmax(0,1fr)]">
                        <time className="tabular-nums" dateTime={u.at.replace(" ", "T")}>
                          {u.at.replaceAll("-", "/")}
                        </time>
                        <span>
                          <Prose text={u.detail} />
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          </details>
        )
      })}
    </List>
  )
}
