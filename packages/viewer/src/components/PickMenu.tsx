import { Check, ChevronDown, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export type PickOption = { id: string; label: string; title?: string; badge?: ReactNode }

/**
 * 1つを選ぶボタンとメニュー。上のバーの文書の切り替えと、文書の中の選んで見る(```select)が同じ部品を使う
 * (同じ「選んで切り替える」操作を、文書の外と中で違う見た目にしない)。
 * ボタンには今選んでいるものの名前を省略せずに出し(長い名前は折り返す)、押すとメニューで選ぶ。今のものには印を付ける
 */
export function PickMenu({
  label,
  value,
  options,
  onPick,
  icon: Icon,
  iconOnly,
  prefix,
  ...rest
}: { label: string; value: string; options: PickOption[]; onPick: (id: string) => void; icon?: LucideIcon; iconOnly?: boolean; prefix?: string } & Record<
  `data-${string}`,
  string | number | undefined
>) {
  const current = options.find((x) => x.id === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={label}
            aria-description={current?.label}
            data-pick-menu=""
            {...rest}
            className="h-auto min-h-8 max-w-full min-w-0 gap-1.5 @max-[28rem]/bar:order-1 py-1 font-normal whitespace-normal text-muted-foreground hover:text-ink"
          />
        }
      >
        {Icon && <Icon strokeWidth={1.75} aria-hidden="true" />}
        <span className={iconOnly ? "sr-only" : "max-w-[40ch] min-w-0 text-left wrap-anywhere"}>
          {prefix && `${prefix}: `}
          {current?.label || value}
        </span>
        <ChevronDown aria-hidden="true" className="flex-none text-faint" />
      </DropdownMenuTrigger>
      {/* ページ全体を送る狭い画面でも、開き始めの項目にフォーカスしたときに本文を送らない。 */}
      <DropdownMenuContent positionMethod="fixed" align="start" className="max-w-(--available-width) min-w-[min(16rem,var(--available-width))]">
        {options.map((x) => (
          <DropdownMenuItem key={x.id} onClick={() => onPick(x.id)} className={cn(x.id === value && "font-medium text-ink")}>
            {Icon && <Icon strokeWidth={1.75} aria-hidden="true" />}
            <span className="min-w-0 flex-1 wrap-anywhere" title={x.title}>
              {x.label}
            </span>
            {x.badge}
            {x.id === value && <Check aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
