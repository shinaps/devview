import { Toc } from "@/components/Shell"
import { Fragment } from "react"
import type { DocHeading, Guide } from "@shinaps/devview-schema"
import { ArrowLeft, ArrowRight, Blocks, Search } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useReducer } from "react"
import { pageLink, NavLabel } from "@/components/ReaderFrame"
import { buttonVariants } from "@/components/ui/button"
import { PreviewScope, useSpecData } from "@/lib/store"
import type { MouseEvent } from "react"
import { Detail } from "./GuidePages"
import { Manual, TopNav } from "./Manual"
import { guideSearch } from "./search"
import { Gallery } from "./Gallery"
import { siteDocument } from "@/lib/load"
import { keepTop } from "@/lib/keepCenter"
import { urlPage } from "@/lib/nav"
import { partURL } from "./links"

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

const current = () => {
  const params = new URLSearchParams(location.search)
  const example = params.get("example") ?? undefined
  return { part: urlPage(), example }
}

function Sidebar({ guide, active, heads }: { guide: Guide; active?: string; heads?: DocHeading[] }) {
  const gallery = guide.pages.find((p) => p.gallery)
  // ガイドの章と部品の分類は同名でも別の階層。部品一覧へのリンク自体を分類の親にする。
  const sections = (entries: (Guide["pages"][number] | Guide["items"][number])[], nested = false) => {
    const groups = new Map<string, typeof entries>()
    for (const entry of entries) {
      const group = entry.group ?? ""
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group)!.push(entry)
    }
    const Heading = nested ? "h3" : "h2"
    return Array.from(groups, ([name, items]) => (
      <section key={name}>
        {name && <Heading className={nested ? "mb-1 px-0.5 text-xs font-semibold text-ink" : "mb-1.5 px-3 text-sm font-semibold"}>{name}</Heading>}
        {items.map((entry) => (
          <Fragment key={entry.key}>
            <a data-guide href={partURL(entry.key)} aria-current={entry.key === active ? "page" : undefined} className={pageLink}>
              <NavLabel text={"name" in entry ? entry.name : entry.title} />
            </a>
            {heads?.length && entry.key === active ? <Toc heads={heads} nested /> : null}
          </Fragment>
        ))}
      </section>
    ))
  }
  return (
    <nav aria-label="ガイド" className="space-y-6 pb-12">
      {sections(guide.pages.filter((p) => !p.gallery))}
      {gallery && (
        <section className="border-t border-line">
          <h2 className="sticky top-0 z-10 bg-bg py-2 max-lg:static">
            <a
              data-guide
              href={partURL(gallery.key)}
              aria-current={gallery.key === active ? "page" : undefined}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold hover:bg-hover aria-[current=page]:bg-soft"
            >
              <Blocks className="size-4 shrink-0" aria-hidden />
              <NavLabel text={gallery.title} />
            </a>
          </h2>
          <div className="ml-5 space-y-5 border-l border-line pl-2 [&_a]:scroll-mt-16">{sections(guide.items, true)}</div>
        </section>
      )}
    </nav>
  )
}

export function usePageNavigation(heads: DocHeading[]) {
  const initial = useSpecData()
  const { guide, model, setPage } = initial
  // 同じ部品でも検索経由で開き直した履歴には、別々の読み位置がある。
  const initialPlace = { ...current(), query: "", top: 0, beforeSearch: 0, visit: 0 }
  // メニュー操作では本文を保つ。同じ部品への再移動時には、直前の選択を持ち越さず URL の見本から開く。
  const [place, setPlace] = useReducer((prev: typeof initialPlace, next: Omit<typeof initialPlace, "visit">) => ({ ...next, visit: prev.visit + 1 }), initialPlace)
  const { query, top, beforeSearch } = place
  const part = initial.route ?? urlPage()
  const search = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const savePlace = (value = query, position = main.current?.scrollTop) => {
    try {
      history.replaceState({ ...history.state, guideQuery: value, guideTop: position, beforeSearch }, "")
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
  const item = guide?.items.find((i) => i.key === part)
  const gallery = guide?.pages.find((x) => x.gallery)
  const find = useMemo(() => guide && guideSearch(guide), [guide])
  const visible = useMemo(() => find?.(query) ?? [], [find, query])
  const page = guide?.pages.find((x) => x.key === part) ?? guide?.pages.find((x) => !x.key)
  const definition = model.spec.layout?.pages.find((p) => p.key === page?.key)
  const native = !item && !definition?.gallery && !definition?.document && !definition?.source && model.pages.some((p) => p.id === page?.key)
  const index = !!guide && (guide.pages.length > 1 || !!definition?.source || !!page?.sections?.length || !!page?.nav || !!page?.document)
  const browsing = !!query.trim() || (!item && page?.gallery === true)
  useEffect(() => {
    if (!index) return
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
  }, [guide, index])
  useLayoutEffect(() => {
    if (!guide || !page || !index) return
    if (browsing || !native) document.title = (query.trim() ? "検索" : (item?.name ?? page.title)) + " – " + guide.title
    const el = main.current!
    // 先行する図が遅れて広がっても、指定した見本の見出しを読み始めにする。
    const target =
      !top && !browsing && item && place.example ? Array.from(el.querySelectorAll<HTMLElement>("[data-example]")).find((x) => x.dataset.example === place.example) : undefined
    if (target) {
      const align = () => {
        el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top
        keepTop(target)
      }
      align()
      const observer = new ResizeObserver(align)
      observer.observe(target.closest("article")!)
      const cancel = new AbortController()
      const stop = () => {
        observer.disconnect()
        cancel.abort()
      }
      for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) window.addEventListener(event, stop, { capture: true, passive: true, signal: cancel.signal })
      return stop
    }
    const restore = () => {
      el.scrollTop = top
      // 履歴の復元中は遅れて配置される図の中心よりも、保存した上端を優先する。
      if (top) keepTop(el.querySelector("[data-column]"))
    }
    restore()
    // 非同期で図が広がるまで、元の位置がスクロール範囲の外にある場合だけ待つ。
    if (el.scrollTop + 1 >= top) return
    let last = el.scrollTop
    const observer = new ResizeObserver(() => {
      // 配置を待つ間に利用者が読み進めたら、その位置を優先する。
      if (el.scrollTop !== last) return observer.disconnect()
      restore()
      last = el.scrollTop
      if (el.scrollTop + 1 >= top || !el.querySelector("[data-capture-busy]")) observer.disconnect()
    })
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [place, item, page, guide, query, top, index, native, browsing])
  const doc = !browsing && !item ? page?.document : undefined
  const single = useMemo(() => (doc ? siteDocument(initial, doc) : initial), [initial, doc])
  const active = query.trim() ? undefined : (item?.key ?? page?.key)
  const nav = useMemo(
    () => guide && (guide.pages.length > 1 || guide.items.length > 0) && <Sidebar guide={guide} active={active} heads={native ? heads : undefined} />,
    [guide, active, heads, native],
  )
  if (!guide || !page || !index) return { main }
  const onClick = (e: MouseEvent) => {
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
    setPage(urlPage())
    setPlace({ ...current(), query: "", top: 0, beforeSearch: 0 })
    // キーボードでも Enter を繰り返せるよう、ページ送りにフォーカスを残す。
    if ((a.rel !== "prev" && a.rel !== "next") || !next.search) main.current?.focus({ preventScroll: true })
  }
  const navigation = !guide.pages.some((p) => p.nav) ? (
    native ? undefined : (
      <span className="text-sm font-semibold">{guide.title}</span>
    )
  ) : (
    <>
      <TopNav guide={guide} active={!browsing && item ? gallery?.key : active} />
      {!browsing && item && <PartPager guide={guide} index={guide.items.indexOf(item)} />}
    </>
  )
  const field = (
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
  )
  const example = browsing ? null : native ? undefined : guide.title + "-" + (item?.key ?? (page.key || "index"))
  const content =
    !browsing && native ? undefined : (
      <PreviewScope key={browsing ? "gallery" : place.visit} data={single}>
        {browsing ? (
          <Gallery items={visible} query={query} top={top} title={gallery?.title} divider={gallery?.divider} />
        ) : item && gallery ? (
          <Detail guide={guide} gallery={gallery} item={item} />
        ) : (
          <Manual page={page} guide={guide} example={place.example} />
        )}
      </PreviewScope>
    )
  return { nav, navigation, field, example, content, main, onClick, onScrollEnd: () => savePlace(), search }
}
