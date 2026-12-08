import * as React from "react"
import { cn } from "@/lib/utils"

// shadcn/ui (base-nova) の Textarea。フォーカスはアクセント色の枠と輪。
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-18 w-full resize-y rounded-lg border border-input bg-panel px-2.5 py-2 text-base text-foreground transition-[border-color,box-shadow] outline-none placeholder:text-faint focus-visible:border-ring focus-visible:shadow-[0_0_0_3px_var(--color-primary-ring)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
