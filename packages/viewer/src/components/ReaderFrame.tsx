import { ArrowUpRight, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react"
import { type ReactNode, useEffect, useLayoutEffect, useId, useRef, useState } from "react"
import { Button } from "./ui/button"
import { cn } from "@/lib/utils"
import { storage } from "@/lib/storage"
import { repository } from "@/guide/links"

export const pageLink =
  "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm wrap-anywhere text-muted-foreground hover:bg-hover hover:text-ink aria-[current=page]:bg-soft aria-[current=page]:font-semibold aria-[current=page]:text-ink"

// 本文の見出しとリンク名は全文を保ち、目次の中だけ1行に制限する。
export function NavLabel({ text }: { text: string }) {
  return (
    <span data-nav-label title={text} className="truncate">
      {text}
    </span>
  )
}

function Credit() {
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
    </dialog>
  )
}

export function ReaderFrame({ nav, toolbar, children, guide = false }: { nav?: ReactNode; toolbar: ReactNode; children: ReactNode; guide?: boolean }) {
  const [open, setOpen] = useState(false)
  const sidebarId = useId()
  const key = guide ? "devview:guide-sidebar" : "devview:page-sidebar"
  const [collapsed, setCollapsed] = useState(() => storage.getItem(key) === "closed")
  const toggle = collapsed ? "サイドバーを開く" : "サイドバーを閉じる"
  const menu = guide ? (
    <>
      {nav}
      <div className="px-3">
        <Credit />
      </div>
    </>
  ) : (
    nav
  )
  const side = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const active = side.current?.querySelector('[aria-current="page"]')
    active?.scrollIntoView({ block: "nearest" })
  }, [nav, collapsed])
  return (
    <>
      <header className="@container/bar flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-bg px-3 sm:px-6 max-md:sticky max-md:top-0 max-md:z-10 print:hidden">
        {nav && (
          <Button variant="ghost" size="icon-sm" aria-label="メニューを開く" className="lg:hidden" onClick={() => setOpen(true)}>
            <Menu />
          </Button>
        )}
        {nav && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={toggle}
            title={toggle}
            aria-expanded={!collapsed}
            aria-controls={sidebarId}
            className="hidden lg:inline-flex"
            onClick={() => {
              setCollapsed(!collapsed)
              try {
                storage.setItem(key, collapsed ? "open" : "closed")
              } catch {}
            }}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        )}
        {toolbar}
      </header>
      {nav && open && <Drawer nav={menu} close={() => setOpen(false)} />}
      <div className={cn("mx-auto flex min-h-0 w-full flex-1 print:block", guide && "max-w-[1500px]")}>
        {nav && (
          <aside
            id={sidebarId}
            ref={side}
            inert={collapsed}
            className={cn(
              "relative hidden shrink-0 overflow-clip motion-safe:transition-[width,visibility] motion-safe:duration-200 motion-safe:ease-out lg:block print:hidden",
              collapsed ? "invisible w-0" : "w-60",
            )}
          >
            {/* 開閉中もメニューの列幅を固定し、ラベルの折り返しやスクロール位置の変化を防ぐ。 */}
            <div className="absolute inset-y-0 right-0 flex w-60 flex-col border-r border-line pt-6">
              <div className="min-h-0 flex-1 overflow-y-auto px-4">{nav}</div>
              {guide && (
                <div className="px-4">
                  <Credit />
                </div>
              )}
            </div>
          </aside>
        )}
        {children}
      </div>
    </>
  )
}
