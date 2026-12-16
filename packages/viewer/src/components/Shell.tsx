import type { Loaded, Model } from "@/lib/model"
import { GitHubLink, NavLabel, pageLink } from "./ReaderFrame"
import { ChevronRight, FileText, Moon, Search, Sun } from "lucide-react"
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn, docScroller, theme as currentTheme } from "@/lib/utils"
import { storage } from "../lib/storage"
import { focusHeading, JUMP_EVENT, jumpToHeading } from "../lib/doc"
import { pageUrl } from "../lib/nav"
import { inToc, type DocHeading } from "@shinaps/devview-schema"
import { useSpecData, useUI } from "../lib/store"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { IconButton } from "./parts"
import { PickMenu } from "./PickMenu"
import { BrightnessControl } from "./ImageBrightness"
import { SaveMenu } from "./SaveMenu"

function pageTrail(model: Model) {
  const trail = [model.page]
  while (trail[0]) trail.unshift(model.pageParents.get(trail[0]) ?? "")
  return trail
}

export function PageNav({ heads }: { heads: DocHeading[] }) {
  const { model } = useSpecData()
  if (model.pages.length === 1) return <Toc heads={heads} />
  return <PageTree key={model.spec.feature.id} heads={heads} />
}

function PageTree({ heads }: { heads: DocHeading[] }) {
  const data = useSpecData()
  const { model } = data
  const { openPage } = useUI()
  const [expanded, setExpanded] = useState(() => new Set(pageTrail(model).slice(0, -1)))
  // 本文・検索・履歴から子ページに着いたときも、パンくずと同じ経路を開く。
  const [lastPage, setLastPage] = useState(model.page)
  if (lastPage !== model.page) {
    setLastPage(model.page)
    setExpanded(new Set([...expanded, ...pageTrail(model).slice(0, -1)]))
  }
  function item(p: Model["pages"][number]) {
    const branch = p.id ? model.pageChildren.get(p.id) : undefined
    const open = expanded.has(p.id)
    return (
      <li key={p.id} className="relative">
        {branch && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={p.title + (open ? "を折りたたむ" : "を展開する")}
            className="absolute top-0 left-0 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink"
            onClick={() =>
              setExpanded((prev) => {
                const next = new Set(prev)
                if (next.has(p.id)) next.delete(p.id)
                else next.add(p.id)
                return next
              })
            }
          >
            <ChevronRight className={cn("size-4", open && "rotate-90")} />
          </button>
        )}
        <a
          href={pageUrl(p.id, undefined, data)}
          data-page-link={p.id}
          aria-current={p.id === model.page ? "page" : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
            e.preventDefault()
            if (e.detail > 0) e.currentTarget.blur()
            openPage(p.id)
          }}
          className={cn(pageLink, branch && "pl-9")}
        >
          {!branch && <FileText className="size-4 shrink-0 text-faint" />}
          <NavLabel text={p.title} />
        </a>
        {p.id === model.page && <Toc key={p.id} heads={heads} nested />}

        {branch && (
          <ol hidden={!open} className="ml-4 space-y-0.5 border-l border-line pl-1">
            {branch.map(item)}
          </ol>
        )}
      </li>
    )
  }
  return (
    <nav aria-label="ページ">
      <ol data-page-tree className="space-y-0.5">
        {item(model.pages[0])}
        {model.pageChildren.get("")?.map(item)}
      </ol>
    </nav>
  )
}

export function TopBar({ onSearch, navigation, search, example }: { onSearch: () => void; navigation?: ReactNode; search?: ReactNode; example?: string | null }) {
  const data = useSpecData()
  const { specs, currentId, openSpec, model } = data
  const canSwitch = specs.length > 1
  const mac = isMac()
  return (
    <>
      {data.backLink && (
        <a href="?" className="text-sm font-medium underline underline-offset-4">
          {data.backLink}
        </a>
      )}
      {canSwitch && (
        <PickMenu
          label="文書を切り替える"
          data-specs={specs.length}
          iconOnly={!!model.page || !!navigation}
          icon={FileText}
          value={currentId}
          onPick={openSpec}
          options={specs.map((x) => ({
            id: x.id,
            label: x.title || x.id,
            title: x.id,
          }))}
        />
      )}
      {/* 文書名は一度だけ。子ページではパンくずの先頭を、最初のページでは切り替えボタンの題を使う。 */}
      {navigation ?? (model.page && <Breadcrumb />)}
      {!navigation && !canSwitch && !model.page && (
        <span className="min-w-0 flex-1 py-2 text-sm font-semibold wrap-anywhere [word-break:auto-phrase] @max-[26rem]/bar:order-last @max-[26rem]/bar:basis-full @max-[26rem]/bar:pt-0">
          {model.spec.feature.title}
        </span>
      )}
      {search}
      <div className={cn("flex flex-none items-center gap-1", !search && "ml-auto")}>
        {!search && (
          <Button
            variant="outline"
            size="sm"
            className="w-52 justify-start gap-2 font-normal text-faint hover:text-muted-foreground @max-[46rem]/bar:w-8 @max-[46rem]/bar:justify-center @max-[46rem]/bar:p-0"
            aria-label="検索"
            onClick={onSearch}
          >
            <Search aria-hidden="true" />
            <span className="@max-[46rem]/bar:hidden">検索</span>
            <Kbd className="ml-auto @max-[46rem]/bar:hidden">{mac ? "⌘" : "Ctrl"} K</Kbd>
          </Button>
        )}
        <ReaderActions data={data} example={example} />
      </div>
    </>
  )
}

/**
 * 続きのページにいるときの、最初のページから今のページまでの道筋(パンくず)。上のページは押すとそのページへ移り、今のページは太字の文字にする。
 * 道筋はページのつながり(リンクと降りる印)を最初のページからたどった一番近い道で決める(来た順の履歴ではない。URL で直に開いても同じ道筋になる)。
 * 上のバーに置くのは、本文を送っても見え続けて、今どの階層にいるかをいつでも読めるため(題の上に置くと、読み進めると見えなくなる)。
 * 最初のページでは出さない(1段だけの道筋は何も伝えない)。題は省略しない: 広い画面では検索の手前で折り返し、
 * 狭い画面では検索などと同じ行に入らないので、バーの2段目に幅いっぱいで置いて折り返す(横に送ると、道筋の頭か今のページが見えなくなる)。
 * 区切りは素の「/」(道筋の区切りとして通じ、アイコンより静か)。読み上げでは区切りを読まず、項目の並びとして伝える
 */
function Breadcrumb() {
  const data = useSpecData()
  const { model } = data
  const { openPage } = useUI()
  const trail = pageTrail(model)
  const title = (id: string) => (id ? (model.pages.find((p) => p.id === id)?.title ?? id) : model.spec.feature.title)
  return (
    <nav aria-label="パンくず" data-breadcrumb="" className="min-w-0 flex-1 py-2 text-sm leading-snug max-md:order-last max-md:basis-full max-md:pt-0">
      <ol className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        {trail.map((id, k) => (
          <li key={id || "-"} className="flex min-w-0 items-baseline gap-x-1.5">
            {k > 0 && (
              <span aria-hidden="true" className="text-faint">
                /
              </span>
            )}
            {id === model.page ? (
              <span aria-current="page" data-crumb={id} className="min-w-0 font-semibold text-ink wrap-anywhere [word-break:auto-phrase]">
                {title(id)}
              </span>
            ) : (
              <a
                href={pageUrl(id, undefined, data)}
                data-crumb={id}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
                  e.preventDefault()
                  if (e.detail > 0) e.currentTarget.blur()
                  openPage(id)
                }}
                className="min-w-0 rounded-sm text-muted-foreground wrap-anywhere [word-break:auto-phrase] underline-offset-4 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {title(id)}
              </a>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * 押すとその見出しへ送り、スクロールに合わせて、いま読んでいる見出しを光らせる。
 * 光らせるのは「本文の箱の上から3割の線を過ぎた最後の見出し」。いちばん下まで読んだときは、画面に入っている最後の見出しにする(短い節が最後にあると、上端まで届かないため)。
 * 目次・リンク・URL の # で見出しへ送ったときは、送った見出しが画面にある間はそれを光らせる(終わりの短い節は上端まで届かず、
 * スクロールの位置からは別の見出しが光る)。読み手が自分でスクロールし始めたら、位置から決める光らせ方に戻す。
 * heads は本文の見出しの id を決めた outline そのもの(Shell が文書ごとに1度作る。別に作ると描くたびに文書を読み直す)
 */
export function Toc({ heads, nested = false }: { heads: DocHeading[]; nested?: boolean }) {
  const [active, setActive] = useState(0)
  const nav = useRef<HTMLElement>(null)
  const key = heads.map((h) => h.id).join("\n")
  useEffect(() => {
    let frame = 0
    // 送った見出しの id と、送り終えたときのスクロールの位置(送っている途中は undefined)。そこから動いたら留めるのをやめる
    let pinned: string | undefined
    let settled: number | undefined
    let moved = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // 本文をスクロールする箱は毎回決め直す(読み込み直後はスタイルがまだ効いていない枠など)。目次の祖先から探すと、目次自身のスクロールの箱を拾うことがあった
    const scroller = docScroller
    const update = () => {
      frame = 0
      const { page, box } = scroller()
      const top = page ? 0 : box.getBoundingClientRect().top
      const height = page ? innerHeight : box.clientHeight
      const els = [...document.querySelectorAll("main article [data-heading]")]
      const hs = els.map((h) => h.getBoundingClientRect().top - top)
      if (pinned !== undefined) {
        if (settled === undefined) moved = true
        else if (Math.abs(box.scrollTop - settled) > 4) pinned = undefined
      }
      const pin = pinned === undefined ? -1 : els.findIndex((h) => h.id === pinned)
      if (pin >= 0 && hs[pin] >= -1 && hs[pin] < height) return setActive(pin)
      // 「読んでいる」とみなす線は、本文の箱の上から3割(狭くても 120px)。見出しが上端に着くまで前の節のままだと、
      // 見出しが画面の上の方(160px ほど)に来て次の節を読み始めていても、目次が前の節を指す
      const line = Math.max(120, height * 0.3)
      let i = hs.findLastIndex((y) => y <= line)
      if (box.scrollTop > 0 && box.scrollTop + height >= box.scrollHeight - 2)
        i = Math.max(
          i,
          hs.findLastIndex((y) => y < height),
        )
      setActive(Math.max(i, 0))
    }
    const on = () => (frame ||= requestAnimationFrame(update))
    const settle = () => {
      if (pinned !== undefined && settled === undefined) settled = scroller().box.scrollTop
    }
    const onJump = (e: Event) => {
      pinned = (e as CustomEvent<string>).detail
      settled = undefined
      moved = false
      clearTimeout(timer)
      // 送り終わりは scrollend で知る。もう送る先にいて動かなかったときは scrollend が来ないので、少し待って動いていなければ送り終えたとみなす
      timer = setTimeout(() => !moved && settle(), 300)
      on()
    }
    update()
    // スクロールの通知は泡立たないので、どの箱のスクロールも拾えるよう捕捉の段階で受ける
    document.addEventListener("scroll", on, { passive: true, capture: true })
    document.addEventListener("scrollend", settle, { passive: true, capture: true })
    addEventListener(JUMP_EVENT, onJump)
    return () => {
      document.removeEventListener("scroll", on, { capture: true })
      document.removeEventListener("scrollend", settle, { capture: true })
      removeEventListener(JUMP_EVENT, onJump)
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [key])
  // 目次に載せるのは ### まで(#### より下は細かく、目次が長くなって今どこかを見失う)。#### 以下を読んでいるときは、その上の見出しを光らせる
  const shown = heads.flatMap((h, i) => (inToc(h) ? [i] : []))
  const current = shown.findLast((i) => i <= active) ?? shown[0]
  // 本文とナビは独立してスクロールする。現在地が変わったときだけ追従し、手動で別の節を探す動作を妨げない。
  useLayoutEffect(() => {
    const item = nav.current?.querySelector<HTMLElement>('[aria-current="location"]')
    if (item && !item.closest("[inert]")) item.scrollIntoView({ block: "nearest" })
  }, [current, key])
  if (shown.length < 2) return null
  // 一番上の段の見出し(ふつうは ##)ごとにまとめ、その下の見出しを従える。一番上の段より前にある下の段の見出しは、頭のないまとまりにする
  const top = Math.min(...shown.map((i) => heads[i].level))
  const groups: { head?: number; kids: number[] }[] = []
  for (const i of shown) {
    if (heads[i].level === top) groups.push({ head: i, kids: [] })
    else if (groups.length) groups.at(-1)!.kids.push(i)
    else groups.push({ kids: [i] })
  }
  const link = (i: number) => {
    const h = heads[i]
    const head = h.level === top
    return (
      <a
        href={`#${h.id}`}
        data-toc-level={head ? "head" : "sub"}
        aria-current={i === current ? "location" : undefined}
        className={cn(
          "flex items-center rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-hover hover:text-ink aria-[current]:bg-soft aria-[current]:font-medium aria-[current]:text-ink focus-visible:-outline-offset-2",
          !head && "pl-6",
          h.level - top > 1 && "pl-9",
        )}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return
          e.preventDefault()
          // マウスで押したときは、フォーカスの枠を残さない(残ると、送った後も押した項目に枠が付き、現在地の印と食い違う)。
          // キーボード(Enter は detail が 0)では、着いた見出しへフォーカスを移す(そこから Tab で節の中へ進める。focusHeading)
          if (e.detail > 0) e.currentTarget.blur()
          jumpToHeading(i)
          if (e.detail === 0) focusHeading(i)
        }}
      >
        <NavLabel text={h.text} />
      </a>
    )
  }
  // まとまりの間を空け、1つの見出しとその下の見出しが1塊に見えるようにする(区切り線は引かない。余白で足りる)
  const list = (
    <ol className="space-y-0.5">
      {groups.map((g) => (
        <li key={heads[g.head ?? g.kids[0]].id}>
          {g.head !== undefined && link(g.head)}
          {g.kids.length > 0 && (
            <ol>
              {g.kids.map((i) => (
                <li key={heads[i].id}>{link(i)}</li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  )
  return (
    <nav ref={nav} aria-label="目次" className={cn(nested && "my-1.5 ml-5 border-l border-line pl-2")}>
      {list}
    </nav>
  )
}

/** 目次が画面に出ているか(狭い画面では畳む。見出しが1つ以下なら出さない) */
const tocShown = () => {
  const n = document.querySelector('nav[aria-label="目次"]')
  return !!n?.getClientRects().length && !n.closest("[inert]")
}

/**
 * キーボードで最初に届く、本文へ・目次へ飛ぶリンク。ふだんは見えず、フォーカスが来たときだけ左上に出る。
 * 押すと飛び先へフォーカスを移すだけで、URL の # や履歴は変えない(# のリンクにすると、文書の中の移動として履歴が積まれる)。
 * 目次へのリンクは、目次が出ているときだけ置く
 */
export function SkipLinks() {
  const [toc, setToc] = useState(false)
  useEffect(() => {
    const on = () => setToc(tocShown())
    on()
    addEventListener("resize", on)
    return () => removeEventListener("resize", on)
  }, [])
  const jump = (el: HTMLElement | null | undefined) => {
    if (!el) return
    if (!el.matches("a[href], button")) {
      el.tabIndex = -1
      el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true })
    }
    el.focus()
  }
  const link =
    "sr-only rounded-md border border-line bg-panel text-sm font-medium text-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-70 focus:px-3 focus:py-1.5"
  return (
    // 目次の有無は、Tab で届いたときにも確かめ直す(幅を変えずに目次の見出しが変わることがある)
    <div onFocus={() => setToc(tocShown())}>
      <a href="#" className={link} onClick={(e) => (e.preventDefault(), jump(document.querySelector<HTMLElement>("main article")))}>
        本文へ
      </a>
      {toc && (
        <a
          href="#"
          className={link}
          onClick={(e) => {
            e.preventDefault()
            const nav = document.querySelector('nav[aria-label="目次"]')
            jump(nav?.querySelector<HTMLElement>("a[aria-current]") ?? nav?.querySelector<HTMLElement>("a"))
          }}
        >
          目次へ
        </a>
      )}
    </div>
  )
}

/** テーマ。保存するのは切り替えたときだけで、未設定なら OS の設定に従う */
function useTheme() {
  const [theme, setTheme] = useState(currentTheme)
  useEffect(() => {
    if (document.documentElement.dataset.theme) return
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const on = () => !document.documentElement.dataset.theme && setTheme(currentTheme())
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    try {
      storage.setItem("devview:theme", next)
    } catch {
      /* 保存できなくても表示は続ける */
    }
    setTheme(next)
  }
  return [theme, toggle] as const
}

function isMac() {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform || nav.userAgent)
}

export function ThemeButton({ side }: { side: "top" | "bottom" }) {
  const [theme, toggle] = useTheme()
  return (
    <IconButton label={theme === "dark" ? "ライトにする" : "ダークにする"} onClick={toggle} side={side}>
      {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </IconButton>
  )
}

export function ReaderActions({ data, example }: { data: Loaded; example?: string | null }) {
  return (
    <div className="flex shrink-0 items-center gap-1 @max-[20rem]/bar:ml-auto">
      {data.guide ? data.guide.repository && <GitHubLink repository={data.guide.repository} /> : <GitHubLink repository="https://github.com/shinaps/devview" />}
      <SaveMenu data={data} example={example} />
      <BrightnessControl />
      <ThemeButton side="bottom" />
    </div>
  )
}
