import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// shadcn/ui (base-nova) の Badge。新規・変更・削除のピルと、灰色のタグに使う。
const badgeVariants = cva(
  "group/badge inline-flex w-fit max-w-full shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border border-transparent whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "h-5 bg-primary px-1.5 text-fine font-medium text-primary-foreground",
        secondary: "h-5 border-line bg-secondary px-1.5 font-sans text-fine text-muted-foreground",
        outline: "h-5 border-line px-1.5 text-fine text-foreground",
        destructive: "h-5 bg-err/13 px-1.5 text-fine font-semibold text-err",
        new: "h-5 bg-new/14 px-1.5 text-fine font-semibold text-new",
        modified: "h-5 bg-mod/15 px-1.5 text-fine font-semibold text-mod",
        // 対応の状態の「作業中」。済み(new)・決定待ち(modified)・未着手(secondary)と並べて見分ける
        progress: "h-5 bg-primary/13 px-1.5 text-fine font-semibold text-primary",
        // 障害の振り返りの部品の状態。新規・変更・削除のピルと見分けられるよう、縁を付けてアイコンを添える
        down: "h-5 border-err bg-err/13 px-1.5 text-fine font-semibold text-err",
        degraded: "h-5 border-series-4 bg-series-4/20 px-1.5 text-fine font-semibold text-ink",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

function Badge({ className, variant = "default", render, ...props }: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">({ className: cn(badgeVariants({ variant }), className) }, props),
    render,
    state: { slot: "badge", variant },
  })
}

export { Badge, badgeVariants }
