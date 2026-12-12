import type { Guide } from "@shinaps/devview-schema"
import { ArrowUpRight, Menu, Search, Workflow, X, BookOpen, PanelsTopLeft, ExternalLink } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ThemeButton } from "@/components/Shell"
import { CopyMenu } from "@/components/CopyMenu"
import { SpecProvider } from "@/lib/store"
import type { Loaded } from "@/lib/model"
import { Detail, Start, RecipePage } from "./GuidePages"
import { Gallery } from "./Gallery"
import { repository, reader, partURL } from "./links"

const current = () => new URLSearchParams(location.search).get("part") ?? ""

function Sidebar({ guide, active }: { guide: Guide; active: string }) {
  const { items, recipes } = guide
  const link = (part: string, children: ReactNode) => (
    <a
      key={part}
      data-guide
      href={partURL(part)}
      aria-current={part === active ? "page" : undefined}
      className="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-hover hover:text-ink aria-[current=page]:bg-soft aria-[current=page]:font-semibold aria-[current=page]:text-ink"
    >
      {children}
    </a>
  )
  return (
    <nav aria-label="ガイド" className="space-y-6 pb-12">
      <div>
        {link(
          "",
          <>
            <PanelsTopLeft className="size-4" />
            部品一覧
          </>,
        )}
        {link(
          "start",
          <>
            <BookOpen className="size-4" />
            はじめに
          </>,
        )}
      </div>
      <section>
        <h2 className="mb-1.5 px-3 text-sm font-semibold">分析レシピ</h2>
        {recipes.map((x) => link("recipe-" + x.key, x.title))}
      </section>
      {[...new Set(items.map((x) => x.group))].map((group) => (
        <section key={group}>
          <h2 className="mb-1.5 px-3 text-sm font-semibold">{group}</h2>
          {items.filter((x) => x.group === group).map((x) => link(x.key, x.name))}
        </section>
      ))}
      <section>
        <h2 className="mb-2 px-3 text-sm font-semibold">文書の例</h2>
        {[
          ["serve", "DevView の自動更新"],
          ["photo-upload", "実装レビュー"],
          ["catalog#例: 運用手順", "運用手順"],
          ["catalog", "全ての部品を通して見る"],
          ["infra-multicloud", "インフラ構成図"],
        ].map(([id, name]) => (
          <a key={id} href={"?doc=" + id} className="flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground hover:text-ink">
            {name}
            <ExternalLink className="size-3.5" />
          </a>
        ))}
      </section>
    </nav>
  )
}

export function GuideSite({ guide, initial }: { guide: Guide; initial: Loaded }) {
  const [part, setPart] = useState(current)
  const [query, setQuery] = useState("")
  const search = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  const restore = useRef(0)
  const item = guide.items.find((i) => i.key === part)
  const recipe = guide.recipes.find((x) => "recipe-" + x.key === part)
  const visible = useMemo(() => {
    const terms = query.trim().normalize("NFKC").toLowerCase().split(/\s+/)
    const matches = (...fields: string[]) => {
      const text = fields.join(" ").normalize("NFKC").toLowerCase()
      return terms.every((t) => text.includes(t))
    }
    return {
      items: guide.items.filter((x) => matches(x.key, x.name, x.use, x.group, x.how, x.task)),
      recipes: query.trim() ? guide.recipes.filter((x) => matches("分析レシピ recipe", x.key, x.title, x.description)) : [],
    }
  }, [guide, query])
  const browsing = query.trim() || (!item && !recipe && part !== "start")
  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      restore.current = event.state?.guideTop ?? 0
      setQuery(event.state?.guideQuery ?? "")
      setPart(current())
    }
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        drawer.current?.close()
        search.current?.focus()
        search.current?.select()
      }
    }
    addEventListener("popstate", pop)
    addEventListener("keydown", key)
    return () => {
      removeEventListener("popstate", pop)
      removeEventListener("keydown", key)
    }
  }, [])
  useLayoutEffect(() => {
    main.current?.scrollTo(0, restore.current)
    restore.current = 0
    document.title = (query ? "検索" : (item?.name ?? recipe?.title ?? (part === "start" ? "はじめに" : "部品一覧"))) + " – DevView"
  }, [part, item, recipe, query])
  useEffect(() => {
    const active = document.querySelector("aside [aria-current=page]")
    active?.scrollIntoView({ block: "nearest" })
  }, [part])
  const single = useMemo(() => ({ ...initial, specs: initial.specs.filter((x) => x.id === initial.currentId) }), [initial])
  const nav = <Sidebar guide={guide} active={query ? "" : part} />
  return (
    <TooltipProvider>
      <div
        className="flex h-dvh flex-col bg-bg text-ink"
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a")
          if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
          if (!a.hasAttribute("data-guide")) {
            if (a.getAttribute("href")?.startsWith("#")) {
              e.preventDefault()
              const hash = decodeURIComponent(a.hash.slice(1))
              const section = guide.items.find((x) => x.name === hash)
              location.assign(section ? partURL(section.key) : reader + a.hash)
            }
            return
          }
          e.preventDefault()
          drawer.current?.close()
          const next = new URL(a.href)
          if (next.href !== location.href) {
            try {
              history.replaceState({ guideQuery: query, guideTop: main.current?.scrollTop }, "")
              history.pushState(null, "", next)
            } catch {
              location.assign(next)
              return
            }
          }
          setPart(current())
          setQuery("")
          main.current?.scrollTo(0, 0)
          main.current?.focus({ preventScroll: true })
        }}
      >
        <header className="border-b border-line">
          <div className="mx-auto flex min-h-15 max-w-[1500px] items-center gap-2 px-3 sm:gap-4 sm:px-6 lg:px-9">
            <Button variant="ghost" size="icon" aria-label="メニューを開く" className="lg:hidden" onClick={() => drawer.current?.showModal()}>
              <Menu />
            </Button>
            <a data-guide href="?" className="flex shrink-0 items-center gap-2.5 text-lg font-bold tracking-tight">
              <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Workflow className="size-4.5" />
              </span>
              <span className="max-[365px]:hidden">DevView</span>
            </a>
            <span className="hidden font-mono text-xs text-faint md:inline">v{guide.version}</span>
            <div className="relative ml-auto flex min-w-0 max-w-xs flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 size-4 text-faint" />
              <input
                ref={search}
                value={query}
                type="search"
                aria-label="部品を検索"
                placeholder="検索"
                className="h-9 w-full min-w-0 rounded-lg border border-line bg-soft/35 pr-3 pl-9 text-sm placeholder:text-faint focus:border-faint"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === "Escape") setQuery("")
                  if (e.key === "Enter" && query.trim()) main.current?.querySelector<HTMLAnchorElement>("a[data-guide]")?.click()
                }}
              />
              {!query && (
                <kbd className="pointer-events-none absolute right-2 hidden rounded border border-line px-1.5 text-xs text-faint sm:inline">
                  {/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} K
                </kbd>
              )}
            </div>
            <a href={repository} className="hidden items-center gap-1 text-sm font-medium hover:underline sm:flex">
              GitHub
              <ArrowUpRight className="size-3.5" />
            </a>
            <ThemeButton side="bottom" />
          </div>
        </header>
        <dialog ref={drawer} aria-label="部品を選ぶ" className="m-0 h-dvh max-h-dvh w-72 max-w-[90vw] bg-bg p-4 text-ink backdrop:bg-black/40">
          <div className="mb-3 flex items-center justify-between pl-3 font-semibold">
            DevView
            <Button variant="ghost" size="icon" aria-label="閉じる" onClick={() => drawer.current?.close()}>
              <X />
            </Button>
          </div>
          {nav}
        </dialog>
        <div className="mx-auto flex min-h-0 w-full max-w-[1500px] flex-1">
          <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-line pt-7 pr-5 pl-6 lg:block">{nav}</aside>
          <main ref={main} tabIndex={-1} className="min-w-0 flex-1 overflow-auto px-3 pt-8 pb-20 outline-none sm:px-9 lg:px-12 lg:pt-12">
            <SpecProvider initial={single} reader={reader} key={browsing ? "gallery" : part}>
              <CopyMenu>
                {browsing ? (
                  <Gallery {...visible} query={query} />
                ) : recipe ? (
                  <RecipePage recipe={recipe} recipes={guide.recipes} />
                ) : item ? (
                  <Detail item={item} guide={guide} />
                ) : (
                  <Start />
                )}
              </CopyMenu>
            </SpecProvider>
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}
