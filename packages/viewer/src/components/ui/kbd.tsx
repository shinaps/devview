import { cn } from "@/lib/utils"

// shadcn/ui (base-nova) の Kbd。ツールチップの中では暗い面に合わせる。
function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-4.5 w-fit min-w-4.5 items-center justify-center gap-0.5 rounded-xs border border-line bg-muted px-1.25 font-sans text-3xs leading-none font-medium text-faint select-none [&_svg:not([class*='size-'])]:size-3",
        "in-data-[slot=tooltip-content]:border-white/12 in-data-[slot=tooltip-content]:bg-white/8 in-data-[slot=tooltip-content]:text-tip-ink/80",
        className,
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return <kbd data-slot="kbd-group" className={cn("inline-flex items-center gap-1", className)} {...props} />
}

export { Kbd, KbdGroup }
