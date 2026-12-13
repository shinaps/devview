import type { Guide } from "@shinaps/devview-schema"
import { ArrowLeft, ArrowRight, Search, BookOpen, PanelsTopLeft, ExternalLink } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useReducer, type ReactNode } from "react"
import { ReaderFrame, pageLink } from "@/components/ReaderFrame"
import { buttonVariants } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ReaderActions } from "@/components/Shell"
import { CopyMenu } from "@/components/CopyMenu"
import { SpecProvider } from "@/lib/store"
import type { Loaded } from "@/lib/model"
import { Detail, Start, RecipePage } from "./GuidePages"
import { guideSearch } from "./search"
import { Gallery } from "./Gallery"
import { reader, partURL } from "./links"

// 見本の高さや移動先の名前が変わっても、同じ位置で続けてページを送れるようにする。
function PartPager({ guide, index }: { guide: Guide; index: number }) {
  return (
    <nav aria-label="部品の移動" className="flex shrink-0 gap-0.5">
      {([-1, 1] as const).map((step) => {
        const destination = guide.items[index + step]
        const label = (step < 0 ? "前へ" : "次へ") + "（" + (destination?.name ?? "部品一覧") + "）"
        return (
          <a
            key={step}
            data-guide
            rel={step < 0 ? "prev" : "next"}
            href={partURL(destination?.key ?? "")}
            aria-label={label}
            title={label}
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            {step < 0 ? <ArrowLeft /> : <ArrowRight />}
          </a>
        )
      })}
    </nav>
  )
}

const current = () => {
  const params = new URLSearchParams(location.search)
  return { part: params.get("part") ?? "", example: params.get("example") ?? undefined }
}

function Sidebar({ guide, active }: { guide: Guide; active: string }) {
  const { items, recipes } = guide
  const link = (part: string, children: ReactNode) => (
    <a key={part} data-guide href={partURL(part)} aria-current={part === active ? "page" : undefined} className={pageLink}>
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
          ["order-payments", "注文と決済の構成"],
          ["catalog#例: 運用手順", "運用手順"],
          ["catalog", "部品カタログ"],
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
  // 同じ部品でも検索経由で開き直した履歴には、別々の読み位置がある。
  const initialPlace = { ...current(), query: "", top: 0, beforeSearch: 0, visit: 0 }
  // メニュー操作では本文を保つ。同じ部品への再移動時には、直前の選択を持ち越さず URL の見本から開く。
  const [place, setPlace] = useReducer((prev: typeof initialPlace, next: Omit<typeof initialPlace, "visit">) => ({ ...next, visit: prev.visit + 1 }), initialPlace)
  const { part, query, top, beforeSearch } = place
  const search = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const savePlace = (value = query, position = main.current?.scrollTop) => {
    try {
      history.replaceState({ guideQuery: value, guideTop: position, beforeSearch }, "")
    } catch {
      // 埋め込み先が履歴の書き換えを許可しない場合も閲覧を続ける。
    }
  }
  const changeQuery = (next: string) => {
    if (next === query) return
    const origin = query.trim() ? beforeSearch : (main.current?.scrollTop ?? 0)
    // 検索前も現在も先頭なら scrollend は発生しない。
    if (!next.trim()) savePlace("", origin)
    setPlace({ ...current(), query: next, top: next.trim() ? 0 : origin, beforeSearch: origin })
  }
  const item = guide.items.find((i) => i.key === part)
  const recipe = guide.recipes.find((x) => "recipe-" + x.key === part)
  const find = useMemo(() => guideSearch(guide), [guide])
  const visible = useMemo(() => find(query), [find, query])
  const browsing = query.trim() || (!item && !recipe && part !== "start")
  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      setPlace({ ...current(), query: event.state?.guideQuery ?? "", top: event.state?.guideTop ?? 0, beforeSearch: event.state?.beforeSearch ?? 0 })
    }
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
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
    document.title = (query ? "検索" : (item?.name ?? recipe?.title ?? (part === "start" ? "はじめに" : "部品一覧"))) + " – DevView"
    const el = main.current!
    el.scrollTop = top
    // 非同期で図が広がるまで、元の位置がスクロール範囲の外にある場合だけ待つ。
    if (el.scrollTop + 1 >= top) return
    let last = el.scrollTop
    const observer = new ResizeObserver(() => {
      // 配置を待つ間に利用者が読み進めたら、その位置を優先する。
      if (el.scrollTop !== last) return observer.disconnect()
      el.scrollTop = top
      last = el.scrollTop
      if (el.scrollTop + 1 >= top || !el.querySelector("[data-capture-busy]")) observer.disconnect()
    })
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [place, part, item, recipe, query, top])
  const single = useMemo(() => ({ ...initial, specs: initial.specs.filter((x) => x.id === initial.currentId) }), [initial])
  const active = query.trim() ? "" : part
  const nav = useMemo(() => <Sidebar guide={guide} active={active} />, [guide, active])
  return (
    <TooltipProvider>
      <div
        className="flex h-dvh flex-col bg-bg text-ink"
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a")
          if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
          let next = new URL(a.href)
          if (!a.hasAttribute("data-guide")) {
            if (!a.getAttribute("href")?.startsWith("#")) return
            const hash = decodeURIComponent(a.hash.slice(1))
            const section = guide.items.find((x) => x.name === hash)
            if (!section) {
              e.preventDefault()
              location.assign(reader + a.hash)
              return
            }
            // 部品間の参照でも単一 HTML 全体を再ロードしない。
            next = new URL(partURL(section.key), location.href)
          }
          e.preventDefault()
          if (next.href !== location.href || query.trim()) {
            try {
              savePlace()
              history.pushState(null, "", next)
            } catch {
              location.assign(next)
              return
            }
          }
          setPlace({ ...current(), query: "", top: 0, beforeSearch: 0 })
          // キーボードでも Enter を繰り返せるよう、ページ送りにフォーカスを残す。
          if ((a.rel !== "prev" && a.rel !== "next") || !next.search) main.current?.focus({ preventScroll: true })
        }}
      >
        <ReaderFrame
          guide
          nav={nav}
          toolbar={
            <>
              {!browsing && item && <PartPager guide={guide} index={guide.items.indexOf(item)} />}
              <div className="relative ml-auto flex min-w-0 max-w-xs flex-1 items-center @max-[22.5rem]/bar:order-last @max-[22.5rem]/bar:basis-full @max-[22.5rem]/bar:mb-2">
                <Search className="pointer-events-none absolute left-3 size-4 text-faint" />
                <input
                  ref={search}
                  value={query}
                  type="search"
                  aria-label="部品を検索"
                  placeholder="検索"
                  className="h-9 w-full min-w-0 rounded-lg border border-line bg-soft/35 pr-3 pl-9 text-sm placeholder:text-faint focus:border-faint"
                  onChange={(e) => changeQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === "Escape") changeQuery("")
                    if (e.key === "Enter" && query.trim()) main.current?.querySelector<HTMLAnchorElement>("a[data-guide]")?.click()
                  }}
                />
                {!query && (
                  <kbd className="pointer-events-none absolute right-2 hidden rounded border border-line px-1.5 text-xs text-faint sm:inline">
                    {/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} K
                  </kbd>
                )}
              </div>
              <ReaderActions data={single} example={!browsing && (item || recipe) ? part : null} />
            </>
          }
        >
          <main ref={main} onScrollEnd={() => savePlace()} tabIndex={-1} className="min-w-0 flex-1 overflow-auto px-3 pt-8 pb-20 outline-none sm:px-9 lg:px-12 lg:pt-12">
            <SpecProvider initial={single} reader={reader} key={browsing ? "gallery" : place.visit}>
              <CopyMenu>
                {browsing ? (
                  <Gallery items={visible} query={query} top={top} />
                ) : recipe ? (
                  <RecipePage recipe={recipe} />
                ) : item ? (
                  <Detail item={item} example={place.example} />
                ) : (
                  <Start />
                )}
              </CopyMenu>
            </SpecProvider>
          </main>
        </ReaderFrame>
      </div>
    </TooltipProvider>
  )
}
