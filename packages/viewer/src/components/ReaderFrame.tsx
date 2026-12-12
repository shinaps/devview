import { ArrowUpRight, Menu, X } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { Button } from "./ui/button"
import { cn } from "@/lib/utils"
import { repository } from "@/guide/links"

export const pageLink =
  "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm wrap-anywhere text-muted-foreground hover:bg-hover hover:text-ink aria-[current=page]:bg-soft aria-[current=page]:font-semibold aria-[current=page]:text-ink"

export function Credit() {
  return <footer className="shrink-0 px-3 py-4 text-fine text-faint print:hidden">Created by DevView</footer>
}

export function GitHubLink() {
  return (
    <a href={repository} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-1.5 text-sm text-muted-foreground hover:text-ink">
      GitHub <ArrowUpRight className="hidden size-3.5 sm:block" />
    </a>
  )
}

function Drawer({ nav, close }: { nav: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" })
    const wide = matchMedia("(min-width: 64rem)")
    const dismiss = () => el.close()
    wide.addEventListener("change", dismiss)
    return () => wide.removeEventListener("change", dismiss)
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label="ページ一覧"
      onClose={close}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") dialog.current?.close()
      }}
      onClick={(e) => {
        if ((e.target as Element).closest("a")) dialog.current?.close()
      }}
      className="m-0 h-dvh max-h-dvh w-72 max-w-[90vw] bg-bg px-4 text-ink backdrop:bg-black/40"
    >
      <div className="sticky top-0 z-10 flex justify-end bg-bg py-2">
        <Button variant="ghost" size="icon" aria-label="閉じる" onClick={() => dialog.current?.close()}>
          <X />
        </Button>
      </div>
      {nav}
      <Credit />
    </dialog>
  )
}

export function ReaderFrame({ nav, toolbar, children, guide = false }: { nav?: ReactNode; toolbar: ReactNode; children: ReactNode; guide?: boolean }) {
  const [open, setOpen] = useState(false)
  const side = useRef<HTMLElement>(null)
  useEffect(() => {
    const active = side.current?.querySelector('[aria-current="page"]')
    active?.scrollIntoView({ block: "nearest" })
  }, [nav])
  return (
    <>
      <header className="@container/bar flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-bg px-3 sm:px-6 max-md:sticky max-md:top-0 max-md:z-10 print:hidden">
        {nav && (
          <Button variant="ghost" size="icon-sm" aria-label="メニューを開く" className="lg:hidden" onClick={() => setOpen(true)}>
            <Menu />
          </Button>
        )}
        {toolbar}
      </header>
      {nav && open && <Drawer nav={nav} close={() => setOpen(false)} />}
      <div className={cn("mx-auto flex min-h-0 w-full flex-1 print:block", guide && "max-w-[1500px]")}>
        {nav && (
          <aside ref={side} className="hidden w-60 shrink-0 flex-col border-r border-line pt-6 lg:flex print:hidden">
            <div className="min-h-0 flex-1 overflow-y-auto px-4">{nav}</div>
            <div className="px-4">
              <Credit />
            </div>
          </aside>
        )}
        {children}
      </div>
    </>
  )
}
