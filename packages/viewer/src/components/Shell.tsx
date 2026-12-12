import { CircleAlert, CircleCheck, FileText, Moon, Search, Sun, TriangleAlert } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn, docScroller } from "@/lib/utils"
import { storage } from "../lib/storage"
import { focusHeading, JUMP_EVENT, jumpToHeading } from "../lib/doc"
import { pageUrl } from "../lib/nav"
import type { DocHeading } from "@shinaps/devview-schema"
import { useIssues, useSpecData, useUI } from "../lib/store"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { IconButton } from "./parts"
import { PickMenu } from "./PickMenu"
import { SaveMenu } from "./SaveMenu"

/**
 * 上の細いバー。画面は文書1枚なので、左のサイドバーは置かない(目次は文書の右、詳細は文書の中)。
 * ここには、文書の切り替え(複数の文書をまとめた HTML のときだけ)・検索・検証・保存(画像・HTML)・テーマだけを置く
 */
export function TopBar({ onSearch }: { onSearch: () => void }) {
  const { specs, currentId, openSpec, guide } = useSpecData()
  const mac = isMac()
  return (
    // 印刷では出さない(紙の上では検索・保存・テーマを押せない)
    <header className="@container/bar flex min-h-12 flex-none flex-wrap items-center gap-2 border-b border-line bg-panel px-3 max-md:sticky max-md:top-0 max-md:z-10 print:hidden">
      <div className="flex flex-none items-center gap-2.25 pr-2 pl-1 text-sm font-semibold tracking-[-0.01em]">
        <span className="grid size-5.5 flex-none place-items-center rounded-md bg-primary" aria-hidden="true">
          <svg viewBox="0 0 16 16" className="size-3.5 fill-none stroke-primary-foreground stroke-[1.6] [stroke-linecap:round]">
            <rect x="2" y="3" width="5" height="4" rx="1.2" />
            <rect x="9" y="9" width="5" height="4" rx="1.2" />
            <path d="M7 5h2.5a1.5 1.5 0 0 1 1.5 1.5V9" />
          </svg>
        </span>
        <span className="@max-[46rem]/bar:hidden">devview</span>
      </div>
      {guide && (
        <a href="?" className="text-sm font-medium underline underline-offset-4">
          部品一覧
        </a>
      )}
      {specs.length > 1 && (
        // 題名は省略しない。長い題名は折り返し、バーがその分だけ縦に伸びる
        <PickMenu
          label="文書を切り替える"
          data-specs={specs.length}
          icon={FileText}
          value={currentId}
          onPick={openSpec}
          options={specs.map((x) => ({
            id: x.id,
            label: x.title || x.id,
            title: x.id,
            badge: x.errors > 0 && (
              <Badge variant="destructive" className="rounded-full tabular-nums">
                {x.errors}
              </Badge>
            ),
          }))}
        />
      )}
      <Breadcrumb />
      <div className="ml-auto flex flex-none items-center gap-1">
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
        <Controls />
      </div>
    </header>
  )
}

/**
 * 続きのページにいるときの、最初のページから今のページまでの道筋(パンくず)。上のページは押すとそのページへ移り、今のページは太字の文字にする。
 * 道筋はページのつながり(リンクと降りる印)を最初のページからたどった一番近い道で決める(来た順の履歴ではない。URL で直に開いても同じ道筋になる)。
 * 上のバーに置くのは、本文を送っても見え続けて、今どの階層にいるかをいつでも読めるため(題の上に置くと、読み進めると見えなくなる)。
 * 最初のページでは出さない(1段だけの道筋は何も伝えない)。題は省略しない: 広い画面ではロゴと検索の間で折り返し、
 * 狭い画面では検索などと同じ行に入らないので、バーの2段目に幅いっぱいで置いて折り返す(横に送ると、道筋の頭か今のページが見えなくなる)。
 * 区切りは素の「/」(道筋の区切りとして通じ、アイコンより静か)。読み上げでは区切りを読まず、項目の並びとして伝える
 */
function Breadcrumb() {
  const { model } = useSpecData()
  const { openPage } = useUI()
  if (!model.page) return null
  // 上のページは最初のページからたどった木なので、上へたどれば必ず最初のページ "" に着く
  const trail = [model.page]
  while (trail[0]) trail.unshift(model.pageParents.get(trail[0]) ?? "")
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
              <span aria-current="page" data-crumb={id} className="min-w-0 font-semibold text-ink [word-break:auto-phrase]">
                {title(id)}
              </span>
            ) : (
              <a
                href={pageUrl(id)}
                data-crumb={id}
                onClick={(e) => {
                  e.preventDefault()
                  if (e.detail > 0) e.currentTarget.blur()
                  openPage(id)
                }}
                className="min-w-0 rounded-sm text-muted-foreground [word-break:auto-phrase] underline-offset-4 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
 * 本文の列の右に置く目次。置き場所と幅は本文の列が決める(doc/Doc の Column)。visible でないとき(狭い画面・本文の列を広げきって畳んだ間)は出さない
 *(display: none なので「目次へ」のリンクも出ない)。onWidth には全部の項目を1行で出したときの幅(px。目次がなければ 0)を知らせる。
 * 押すとその見出しへ送り、スクロールに合わせて、いま読んでいる見出しを光らせる。
 * 光らせるのは「本文の箱の上から3割の線を過ぎた最後の見出し」。いちばん下まで読んだときは、画面に入っている最後の見出しにする(短い節が最後にあると、上端まで届かないため)。
 * 目次・リンク・URL の # で見出しへ送ったときは、送った見出しが画面にある間はそれを光らせる(終わりの短い節は上端まで届かず、
 * スクロールの位置からは別の見出しが光る)。読み手が自分でスクロールし始めたら、位置から決める光らせ方に戻す。
 * heads は本文の見出しの id を決めた outline そのもの(Doc が文書ごとに1度作る。別に作ると描くたびに文書を読み直す)
 */
export function Toc({ visible, heads, onWidth }: { visible: boolean; heads: DocHeading[]; onWidth: (px: number) => void }) {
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
      if (box.scrollTop + height >= box.scrollHeight - 2)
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
  // 目次が画面の高さに入らないときも、目次だけのスクロールは作らない(本文のスクロールの中にもう1つスクロールがあると、
  // どちらが動くのか分からず、ホイールが目次の端で本文へ抜けたり抜けなかったりする)。
  // 代わりに本文のスクロールに連動して目次を送る: 本文をどれだけ読み進めたかの割合で、目次のはみ出す分のうちどこまで上へずらすかを決める
  //(先頭では目次の頭、終わりでは目次の終わりが見える)。見出しの偏った文書で今の項目が外れるときは、今の項目が見える所までずらす。
  // ずらすのは sticky の top を負にして行う(transform で動かすと、列の下端で sticky が押し上げる分と二重に動く)
  useLayoutEffect(() => {
    const n = nav.current
    if (!n) return
    let frame = 0
    const place = () => {
      frame = 0
      const { page, box } = docScroller()
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const top = 2.25 * rem
      const view = page ? innerHeight : box.clientHeight
      const over = n.scrollHeight - (view - top - 1.5 * rem)
      if (over <= 0) return void (n.style.top = "")
      const range = box.scrollHeight - box.clientHeight
      let shift = range > 0 ? (over * box.scrollTop) / range : 0
      const a = n.querySelector<HTMLElement>("[aria-current=location]") ?? n.querySelector<HTMLElement>("[aria-current]")
      if (a) {
        const y = a.getBoundingClientRect().top - n.getBoundingClientRect().top
        const avail = view - top - 1.5 * rem
        shift = Math.min(Math.max(shift, y + a.offsetHeight - avail + 8), y - 8)
      }
      n.style.top = `${top - Math.min(Math.max(shift, 0), over)}px`
    }
    const on = () => (frame ||= requestAnimationFrame(place))
    place()
    document.addEventListener("scroll", on, { passive: true, capture: true })
    addEventListener("resize", on)
    // 目次の中身(ページを移ったときの項目)や本文の高さが変わったときも置き直す
    const ro = new ResizeObserver(on)
    ro.observe(n)
    ro.observe(docScroller().box)
    return () => {
      document.removeEventListener("scroll", on, { capture: true })
      removeEventListener("resize", on)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [active, key])
  // 目次に載せるのは ### まで(#### より下は細かく、目次が長くなって今どこかを見失う)。#### 以下を読んでいるときは、その上の見出しを光らせる
  const shown = heads.flatMap((h, i) => (h.level <= 3 ? [i] : []))
  const current = shown.findLast((i) => i <= active) ?? shown[0]
  const { model } = useSpecData()
  const { openPage } = useUI()
  const paged = model.pages.length > 1
  const none = shown.length < 2 && !paged
  // 全部の項目を1行で出したときの幅を本文の列に知らせる(列はこれと右の空きから目次の幅を決める)。
  // 今の位置の項目は太字になるので、全部を太字にして測る(測らないと、読み進めて太字が移るたびに幅が変わる)。
  // 目次を畳んでいる間(display: none)も測れるよう、測る間だけ画面の外に出す
  useLayoutEffect(() => {
    const n = nav.current
    if (!n) return onWidth(0)
    let live = true
    const run = () => {
      if (!live) return
      n.dataset.measure = ""
      const w = Math.ceil(n.getBoundingClientRect().width)
      delete n.dataset.measure
      onWidth(w)
    }
    run()
    // 字の形が後から読み込まれると幅が変わるので、読み込み終えたら測り直す
    void document.fonts?.ready.then(run)
    return () => {
      live = false
    }
  }, [key, model.page, none, onWidth])
  if (none) return null
  // 一番上の段の見出し(ふつうは ##)ごとにまとめ、その下の見出しを従える。一番上の段より前にある下の段の見出しは、頭のないまとまりにする
  const top = Math.min(...shown.map((i) => heads[i].level))
  const groups: { head?: number; kids: number[] }[] = []
  for (const i of shown) {
    if (heads[i].level === top) groups.push({ head: i, kids: [] })
    else if (groups.length) groups.at(-1)!.kids.push(i)
    else groups.push({ kids: [i] })
  }
  const here = groups.find((g) => g.head === current || g.kids.includes(current))
  // 番号は上の段の見出しが2つ以上あるときだけ振る(1つだけの「1」は、数も順も伝えない)
  const numbered = groups.filter((g) => g.head !== undefined).length > 1
  const link = (i: number) => {
    const h = heads[i]
    const head = h.level === top
    return (
      <a
        href={`#${h.id}`}
        data-toc-level={head ? "head" : "sub"}
        aria-current={i === current ? "location" : undefined}
        // 1行で出すのが基本(目次の幅は1行に入るまで広げる)。右の空きが足りず入らない項目だけ折り返し、日本語は文節の区切りで折って行の長さを揃える
        //(「既存アカウン/トとの紐付け」のように語の途中で折れると読めない。auto-phrase の効かないブラウザでは1文字ずつの折り方に戻る)。
        // 段の差は、上の段を太く濃く大きく、下の段を細く薄く小さくし、上の段の字の頭まで字下げして示す。
        // 上の段の番号は、文書が何の話をいくつ、どの順でするかを目次だけで分かるようにする(本文の見出しの字は変えないので、::before の数え上げで出す)。
        // 今の位置は、太い文字と控えめな地の色で示す(左の色の縦線で目印にすると、生成 AI の UI に典型的な形になる)。
        // 下の段を読んでいるときは、そのまとまりの番号を濃くして、どの話の中にいるかを示す(地の色は今の位置の1つだけに使う)
        className={cn(
          "flex items-baseline gap-2 rounded-md py-1 pr-2 pl-2 text-balance [word-break:auto-phrase] hover:text-ink aria-[current]:bg-soft aria-[current]:font-semibold aria-[current]:text-ink focus-visible:-outline-offset-2 [[data-measure]_&]:font-semibold [[data-measure]_&]:whitespace-nowrap",
          // 字の大きさは 1rem が下限(styles.css)なので、## を1段大きくし、### は下限の大きさにする。行の高さは大きさの指定の後に置く(大きさの指定が行の高さも決めるため)
          head ? "text-base leading-snug font-semibold text-ink" : cn("text-sm leading-snug text-muted-foreground", numbered ? "pl-9" : "pl-5"),
          head &&
            numbered &&
            "[counter-increment:toc] before:w-5 before:flex-none before:text-right before:text-sm before:font-normal before:text-faint before:tabular-nums before:content-[counter(toc)]",
          head && numbered && here?.head === i && "before:font-semibold before:text-ink",
          // # で節を分け、## の下に ### がある文書では、### をもう1段下げる
          h.level - top > 1 && (numbered ? "pl-13" : "pl-9"),
        )}
        onClick={(e) => {
          e.preventDefault()
          // マウスで押したときは、フォーカスの枠を残さない(残ると、送った後も押した項目に枠が付き、現在地の印と食い違う)。
          // キーボード(Enter は detail が 0)では、着いた見出しへフォーカスを移す(そこから Tab で節の中へ進める。focusHeading)
          if (e.detail > 0) e.currentTarget.blur()
          jumpToHeading(i)
          if (e.detail === 0) focusHeading(i)
        }}
      >
        {h.text}
      </a>
    )
  }
  // まとまりの間を空け、1つの見出しとその下の見出しが1塊に見えるようにする(区切り線は引かない。余白で足りる)
  const list = (
    <ol className={cn("[counter-reset:toc]", paged && "mt-0.5 mb-2", paged && (model.page ? "pl-9" : "pl-5"))}>
      {groups.map((g) => (
        <li key={heads[g.head ?? g.kids[0]].id} className="[&+li]:mt-2">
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
    <nav
      ref={nav}
      aria-label="目次"
      className={cn(
        // 印刷では出さない(紙では押して送れず、本文の右に置くと本文の幅を削る)
        "sticky top-9 print:hidden data-measure:invisible data-measure:fixed data-measure:top-0 data-measure:left-0 data-measure:block data-measure:w-max",
        !visible && "hidden",
      )}
    >
      {/* 「目次」の字は置かない(本文の右の見出しの並びで目次と分かる。読み上げには nav の名前で伝わる) */}
      {paged ? (
        // ページの木: 最初のページの下にほかのページ。今のページは太い字で示し、その下に今のページの見出しを並べる。
        // ページの行はアイコンで見出しの行と見分ける(どちらも押すと移るが、ページは別の画面に替わる)
        <ol data-page-tree>
          {model.pages.map((p, k) => (
            <li key={p.id}>
              <a
                href={pageUrl(p.id)}
                data-page-link={p.id}
                aria-current={p.id === model.page ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  if (e.detail > 0) e.currentTarget.blur()
                  openPage(p.id)
                }}
                className={cn(
                  "flex items-start gap-1.5 rounded-md py-1 pr-2 pl-2 text-base leading-snug text-balance [word-break:auto-phrase] text-muted-foreground hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink focus-visible:-outline-offset-2 [[data-measure]_&]:font-semibold [[data-measure]_&]:whitespace-nowrap",
                  k > 0 && "pl-6",
                )}
              >
                <FileText aria-hidden="true" className="mt-1 size-3.5 flex-none" />
                {p.id ? p.title : model.spec.feature.title}
              </a>
              {p.id === model.page && shown.length > 0 && list}
            </li>
          ))}
        </ol>
      ) : (
        list
      )}
    </nav>
  )
}

/** 目次が画面に出ているか(狭い画面では畳む。見出しが1つ以下なら出さない) */
const tocShown = () => {
  const n = document.querySelector('nav[aria-label="目次"]')
  return !!n && getComputedStyle(n).display !== "none"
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

const TONE_ICON = { ok: "text-new", warn: "text-mod", error: "text-err" }

/** テーマ。保存するのは切り替えたときだけで、未設定なら OS の設定に従う */
function useTheme() {
  const system = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const t = document.documentElement.dataset.theme
    return t === "light" || t === "dark" ? t : system()
  })
  useEffect(() => {
    if (document.documentElement.dataset.theme) return
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const on = () => !document.documentElement.dataset.theme && setTheme(system())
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

function ValidationButton({ side }: { side: "top" | "bottom" }) {
  const { validation } = useSpecData()
  const { go } = useUI()
  const issues = useIssues()
  const errs = validation.errors.length
  const warns = validation.warnings.length
  const tone = errs ? "error" : warns ? "warn" : "ok"
  const StatusIcon = errs ? CircleAlert : warns ? TriangleAlert : CircleCheck
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" aria-label="検証結果" />}>
        <StatusIcon aria-hidden="true" className={TONE_ICON[tone]} />
        {errs || warns ? <span className="tabular-nums">{errs || warns}</span> : null}
      </PopoverTrigger>
      <PopoverContent className="w-95 max-w-[calc(100vw-24px)]" side={side} align={side === "top" ? "start" : "end"}>
        <PopoverHeader>
          <PopoverTitle>検証結果</PopoverTitle>
        </PopoverHeader>
        {issues.length === 0 && <p className="mx-2 mt-1 mb-2 text-xs text-muted-foreground">スキーマと参照に問題はありません。</p>}
        <ScrollArea className="min-h-0 *:data-[slot=scroll-area-viewport]:max-h-90">
          {issues.map((x) => (
            <button
              key={x.key}
              type="button"
              className="flex w-full items-start gap-2 rounded-md px-2 py-1.75 text-left text-sm enabled:cursor-pointer enabled:hover:bg-hover"
              onClick={() => x.id && go(x.id)}
              disabled={!x.id}
            >
              {x.tone === "error" ? (
                <CircleAlert aria-hidden="true" className="mt-0.75 flex-none text-err" />
              ) : (
                <TriangleAlert aria-hidden="true" className="mt-0.75 flex-none text-mod" />
              )}
              <span className="min-w-0">
                {x.message} <code className="wrap-anywhere text-muted-foreground">{x.path}</code>
              </span>
            </button>
          ))}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}

/**
 * 検証・保存(画像・HTML)・テーマ・接続状態。上のバーの右端に置く。
 * 検証結果は書いている最中(serve・開発)だけに出す。書き出した HTML(embedded)を開くのは読み手で、
 * 書き手(エージェント)への注意を直せないのに、文書に問題があるように見えるため
 */
function Controls() {
  const { live, source } = useSpecData()
  return (
    <>
      {source !== "embedded" && <ValidationButton side="bottom" />}
      <SaveMenu />
      <ThemeButton side="bottom" />
      {source === "api" && (
        <span
          className={cn("mx-2 size-2 rounded-full", live ? "bg-new" : "bg-faint")}
          title={live ? "保存すると自動で更新されます" : "serve との接続が切れています"}
          role="status"
          aria-label={live ? "接続中" : "切断"}
        />
      )}
    </>
  )
}
