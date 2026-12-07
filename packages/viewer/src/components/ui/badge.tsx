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
        default: "h-5 bg-primary px-1.5 text-2xs font-medium text-primary-foreground",
        secondary: "h-5 border-line bg-secondary px-1.5 font-sans text-2xs text-muted-foreground",
        outline: "h-5 border-line px-1.5 text-2xs text-foreground",
        destructive: "h-4.5 bg-err/13 px-1.5 text-3xs leading-none font-semibold text-err",
        new: "h-4.5 bg-new/13 px-1.5 text-3xs leading-none font-semibold text-new",
        modified: "h-4.5 bg-mod/14 px-1.5 text-3xs leading-none font-semibold text-mod",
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
