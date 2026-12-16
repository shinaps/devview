import type { Guide } from "@shinaps/devview-schema"
import { ArrowLeft, ArrowRight, Search } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useReducer } from "react"
import { ReaderFrame, pageLink, NavLabel } from "@/components/ReaderFrame"
import { buttonVariants } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ReaderActions } from "@/components/Shell"
import { CopyMenu } from "@/components/CopyMenu"
import { SpecProvider } from "@/lib/store"
import type { Loaded } from "@/lib/model"
import { Detail } from "./GuidePages"
import { Manual, TopNav } from "./Manual"
import { guideSearch } from "./search"
import { Gallery } from "./Gallery"
import { siteDocument } from "@/lib/load"
import { partURL, movedExample } from "./links"

// 見本の高さや移動先の名前が変わっても、同じ位置で続けてページを送れるようにする。
function PartPager({ guide, index }: { guide: Guide; index: number }) {
  const gallery = guide.pages.find((x) => x.gallery)!
  return (
    <nav aria-label="見本の移動" className="flex shrink-0 gap-0.5">
      {([-1, 1] as const).map((step) => {
        const destination = guide.items[index + step]
        const label = (step < 0 ? "前へ" : "次へ") + "（" + (destination?.name ?? gallery.title) + "）"
        return (
          <a
            key={step}
            data-guide
            rel={step < 0 ? "prev" : "next"}
            href={partURL(destination?.key ?? gallery.key)}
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

const current = (guide: Guide) => {
  const params = new URLSearchParams(location.search)
  const part = params.get("part") ?? "",
    example = params.get("example") ?? undefined
  return movedExample(guide.aliases, part, example) ?? { part, example }
}

function Sidebar({ guide, active }: { guide: Guide; active?: string }) {
  const groups = new Map<string, string[][]>()
  for (const entry of [...guide.pages, ...guide.items]) {
    const group = entry.group ?? ""
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push([entry.key, "name" in entry ? entry.name : entry.title])
  }
  const link = (part: string, children: string) => (
    <a key={part} data-guide href={partURL(part)} aria-current={part === active ? "page" : undefined} className={pageLink}>
      <NavLabel text={children} />
    </a>
  )
  return (
    <nav aria-label="ガイド" className="space-y-6 pb-12">
      {Array.from(groups, ([name, entries]) => (
        <section key={name}>
          {name && <h2 className="mb-1.5 px-3 text-sm font-semibold">{name}</h2>}
          {entries.map(([key, title]) => link(key, title))}
        </section>
      ))}
    </nav>
  )
}

export function GuideSite({ guide, initial }: { guide: Guide; initial: Loaded }) {
  // 同じ部品でも検索経由で開き直した履歴には、別々の読み位置がある。
  const initialPlace = { ...current(guide), query: "", top: 0, beforeSearch: 0, visit: 0 }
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
    setPlace({ ...current(guide), query: next, top: next.trim() ? 0 : origin, beforeSearch: origin })
  }
  const item = guide.items.find((i) => i.key === part)
  const gallery = guide.pages.find((x) => x.gallery)
  const find = useMemo(() => guideSearch(guide), [guide])
  const visible = useMemo(() => find(query), [find, query])
  const page = guide.pages.find((x) => x.key === part) ?? guide.pages.find((x) => !x.key)!
  const browsing = !!query.trim() || (!item && page.gallery === true)
  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      setPlace({ ...current(guide), query: event.state?.guideQuery ?? "", top: event.state?.guideTop ?? 0, beforeSearch: event.state?.beforeSearch ?? 0 })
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
  }, [guide])
  useLayoutEffect(() => {
    document.title = (query.trim() ? "検索" : (item?.name ?? page.title)) + " – " + guide.title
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
  }, [place, item, page, guide, query, top])
  const doc = !browsing && !item ? page.document : undefined
  const single = useMemo(() => siteDocument(initial, doc), [initial, doc])
  const active = query.trim() ? undefined : (item?.key ?? page.key)
  const nav = useMemo(() => <Sidebar guide={guide} active={active} />, [guide, active])
  return (
    <TooltipProvider>
      <div
        className="flex h-dvh flex-col bg-bg text-ink"
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a")
          if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
          if (!a.hasAttribute("data-guide")) return
          const next = new URL(a.href)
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
          setPlace({ ...current(guide), query: "", top: 0, beforeSearch: 0 })
          // キーボードでも Enter を繰り返せるよう、ページ送りにフォーカスを残す。
          if ((a.rel !== "prev" && a.rel !== "next") || !next.search) main.current?.focus({ preventScroll: true })
        }}
      >
        <ReaderFrame
          guide
          nav={nav}
          toolbar={
            <>
              <TopNav guide={guide} active={!browsing && item ? gallery?.key : active} />
              {!browsing && item && <PartPager guide={guide} index={guide.items.indexOf(item)} />}
              <div className="relative ml-auto flex min-w-0 max-w-xs flex-1 items-center @max-[22.5rem]/bar:order-last @max-[22.5rem]/bar:basis-full @max-[22.5rem]/bar:mb-2">
                <Search className="pointer-events-none absolute left-3 size-4 text-faint" />
                <input
                  ref={search}
                  value={query}
                  type="search"
                  aria-label="ガイドを検索"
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
              <ReaderActions data={single} example={!browsing ? guide.title + "-" + (item?.key ?? (page.key || "index")) : null} />
            </>
          }
        >
          <main ref={main} onScrollEnd={() => savePlace()} tabIndex={-1} className="min-w-0 flex-1 overflow-auto px-3 pt-8 pb-20 outline-none sm:px-9 lg:px-12 lg:pt-12">
            <SpecProvider initial={single} reader={"?doc=" + encodeURIComponent(single.currentId)} key={browsing ? "gallery" : place.visit}>
              <CopyMenu>
                {browsing ? (
                  <Gallery items={visible} query={query} top={top} title={gallery?.title} divider={gallery?.divider} />
                ) : item && gallery ? (
                  <Detail guide={guide} gallery={gallery} item={item} example={place.example} />
                ) : (
                  <Manual page={page} guide={guide} example={place.example} />
                )}
              </CopyMenu>
            </SpecProvider>
          </main>
        </ReaderFrame>
      </div>
    </TooltipProvider>
  )
}
