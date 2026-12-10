import * as React from "react"
import { cn } from "@/lib/utils"

// shadcn/ui (base-nova) の Card。見出し・本文・フッターの間は罫線で区切る。
// 角の丸みからのはみ出しは overflow-clip で切る(overflow-hidden はスクロールの箱になり、中の sticky(手順図の再生の操作)が画面の下に留まらない)
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card" className={cn("group/card flex flex-col overflow-clip rounded-xl border border-line bg-card text-card-foreground shadow-xs", className)} {...props} />
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("flex w-full flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4.5 py-3.5 text-left", className)} {...props} />
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-title" className={cn("text-base font-semibold", className)} {...props} />
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-description" className={cn("text-sm text-muted-foreground", className)} {...props} />
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-action" className={cn("ml-auto", className)} {...props} />
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-4.5 py-3.5", className)} {...props} />
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-footer" className={cn("grid gap-2 border-t border-line px-4.5 pt-3 pb-3.5", className)} {...props} />
}

export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent }
