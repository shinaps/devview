import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal, flushSync } from "react-dom"
import { ChevronLeft, ChevronRight, Maximize, ImageDown, LayoutGrid } from "lucide-react"
import type { DocBlock, SelectItem } from "@shinaps/devview-schema"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { searchText } from "@/lib/searchText"
import { capturePage, download, extOf, inFrame, fileName } from "@/lib/capture"
import { InSlide, onLeaveOverlays, StagedCtx, STAGE_SCREEN_H } from "@/lib/overlay"
import { failedOf, ImageDialog, shownOf, type Shown } from "@/components/CaptureButtons"
import { zip } from "@/lib/zip"
import { cn } from "@/lib/utils"

type Props = {
  data: Extract<DocBlock, { type: "select" }>
  index: number
  pick: (i: number) => void
  render: (b: DocBlock) => ReactNode
}

function Blocks({ parts, render }: { parts: DocBlock[]; render: Props["render"] }) {
  return (
    <div className="min-w-0 [&>:first-child]:mt-0 [&>:last-child]:mb-0">
      {parts.map((x, i) => (
        <Fragment key={i}>{render(x)}</Fragment>
      ))}
    </div>
  )
}

const slideWidth = 1280
const slideHeight = 720
const pageNumber = (n: number) => String(n).padStart(2, "0")
type SlideProps = Pick<Props, "data" | "index" | "render"> & { pick?: Props["pick"]; thumbnail?: boolean }

// 見出しと結論を除いた高さに合わせる。先にコードの行間と文字を詰め、
// まだ高いときだけ本文と図を一緒に縮める。読めなくなる量なら縦に伸ばして全文を残す。
function SlideBody({ children }: { children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = slot.current!
    const content = area.firstElementChild as HTMLElement
    const page = area.parentElement!
    const fit = () => {
      // はみ出した分だけ紙面が伸びても、基準の高さから使える領域を計算する。
      const available = area.clientHeight - page.offsetHeight + slideHeight
      if (available <= 0 || !content.offsetHeight) return
      if (content.querySelector("[data-code] pre, [data-split-diff]")) {
        // 行の折り返しや左右の段組みを含めて、収まる最大の文字サイズを選ぶ。
        for (const size of [18, 16, 14]) {
          content.style.setProperty("--code-size", size + "px")
          if (content.offsetHeight <= available) break
        }
      }
      const scale = Math.max(0.8, Math.min(1, available / content.offsetHeight))
      content.style.transform = scale === 1 ? "" : `scale(${scale})`
      area.style.minHeight = content.offsetHeight * scale > available + 0.5 ? Math.ceil(content.offsetHeight * scale) + "px" : "0px"
    }
    const observer = new ResizeObserver(fit)
    observer.observe(page)
    observer.observe(area)
    observer.observe(content)
    fit()
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={slot} className="relative flex flex-1 items-center justify-center">
      <div className="absolute w-full">{children}</div>
    </div>
  )
}

// 図の折り返しや目盛りを変えず、一覧・発表・書き出しで同じ紙面を使う。
function Slide({ data, index, render, pick, thumbnail }: SlideProps) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const outer = box.current!
    const inner = outer.firstElementChild as HTMLElement
    const resize = () => {
      const scale = !thumbnail ? outer.clientWidth / slideWidth : Math.min(outer.clientWidth / slideWidth, (outer.clientWidth * slideHeight) / (slideWidth * inner.offsetHeight))
      inner.style.transform = `translateX(${(outer.clientWidth - slideWidth * scale) / 2}px) scale(${scale})`
      outer.style.height = Math.ceil(inner.offsetHeight * scale) + "px"
    }
    const observer = new ResizeObserver(resize)
    observer.observe(outer)
    observer.observe(inner)
    resize()
    return () => observer.disconnect()
  }, [thumbnail])
  const item = data.items[index]
  const chapters = data.items.flatMap((x, i) => (x.chapter ? [{ name: x.chapter, start: i }] : []))
  const chapter = chapters.findLastIndex((x) => x.start <= index)
  const { layout, split } = item
  const hero = layout === "cover" || layout === "focus" || layout === "quote"

  const title = (
    <h3
      className={cn(
        "text-[44px] leading-tight font-bold tracking-tight text-balance [word-break:auto-phrase]",
        hero && "mb-6 text-[64px]",
        layout === "quote" && "text-[54px] font-medium",
        layout === "focus" && "text-[112px] text-code-fn tabular-nums",
      )}
    >
      {item.name}
    </h3>
  )
  return (
    <div ref={box} className="relative w-full overflow-hidden">
      <div style={{ width: slideWidth }} className="@container/doc origin-top-left">
        <div
          data-slide={index + 1}
          style={{ minHeight: slideHeight }}
          className={cn(
            "relative flex flex-col gap-5 rounded-xl border border-line bg-bg px-20 py-10 text-[24px] leading-relaxed wrap-anywhere",
            item.detail && "gap-4 py-9",
            // 矢印の上の文字や固定列は、図の下の線が透けないよう紙面と同色で塗る。
            "[&_[data-figure-part]]:[--color-panel:var(--color-bg)] [&_:is([data-thumb],[data-figure-part]_figure)]:bg-transparent [&_:is([data-thumb],[data-figure-part]_figure):not(:focus-visible)]:border-transparent",
            "[&_[data-part-tools]]:hidden [&_[data-figure-bar]:has(>div:first-child:empty)]:hidden",
            "[&_[data-code]_pre]:text-[length:var(--code-size,18px)] [&_[data-emphasis]]:text-[1.2em] [&_[data-code]_pre]:leading-[1.45] [&_[data-code]_pre]:p-4 [&_[data-code]_code>span]:h-auto",
            "[&_[data-diff-hunk]]:text-[length:min(16px,var(--code-size,16px))] [&_[data-diff-hunk]]:leading-[1.5]",
          )}
        >
          <div className="flex items-baseline gap-4 text-[20px] font-medium text-muted-foreground">
            {chapter >= 0 ? (
              <>
                <span className="font-mono text-code-fn">{pageNumber(chapter + 1)}</span>
                {chapters[chapter].name}
              </>
            ) : (
              data.title || "スライド"
            )}
          </div>
          {!hero && title}
          {(item.subtitle || item.detail) && (
            <div className="-mt-2 grid gap-2">
              {item.subtitle && <p className="text-[26px] leading-snug text-balance">{item.subtitle}</p>}
              {item.detail && <p className="text-[22px] leading-normal whitespace-pre-line text-muted-foreground">{item.detail}</p>}
            </div>
          )}
          <InSlide value>
            <SlideBody>
              {item.contents ? (
                <div className={cn("my-auto grid gap-x-16", chapters.length > 5 && "grid-cols-2")}>
                  {chapters.map(({ name, start }, i) => (
                    <button
                      key={start}
                      type="button"
                      onClick={() => pick?.(start)}
                      className="flex items-baseline gap-8 border-b border-line py-5 text-left text-[30px] font-medium hover:text-code-fn"
                    >
                      <span className="font-mono text-[22px] text-code-fn">{pageNumber(i + 1)}</span>
                      {name}
                      <span className="ml-auto font-mono text-[20px] text-muted-foreground">{pageNumber(start + 1)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className={cn(
                    "my-auto grid items-center gap-9",
                    split !== undefined && layout !== "stack" && (layout === "media" ? "grid-cols-[1fr_2fr]" : "grid-cols-2"),
                    layout === "feature" && split !== undefined && "[&>div:last-child]:order-first",
                    layout === "stack" && "gap-5",
                    layout === "compare" && "items-start gap-16 [&_p:first-child>strong:only-child]:text-[29px]",
                    hero && split === undefined && "text-center",
                  )}
                >
                  <div className="min-w-0">
                    {hero && title}
                    <Blocks parts={item.parts.slice(0, split)} render={render} />
                  </div>
                  {split !== undefined && (
                    <div className="min-w-0">
                      <Blocks parts={item.parts.slice(split)} render={render} />
                    </div>
                  )}
                </div>
              )}
            </SlideBody>
          </InSlide>
          {item.takeaway && <p className="mb-4 text-center text-[30px] leading-snug font-bold text-balance">{item.takeaway}</p>}
          <span className="absolute right-6 bottom-4 text-sm leading-none text-faint tabular-nums">{pageNumber(index + 1)}</span>
        </div>
      </div>
    </div>
  )
}

// 一覧や発表中の位置を動かさず、図の描画と画像化は一枚ずつ行う。
function SlideExport({ data, render }: Pick<Props, "data" | "render">) {
  const [slide, setSlide] = useState<Pick<Props, "data" | "index">>()
  const [shown, setShown] = useState<Shown>()
  const stage = useRef<HTMLElement>(null)
  const label = inFrame() ? "全スライドの画像を表示" : "全スライドを画像で保存（ZIP）"
  async function save() {
    const images: { name: string; blob: Blob }[] = []
    try {
      for (const [i, item] of data.items.entries()) {
        flushSync(() => setSlide({ data, index: i }))
        if (!stage.current) return
        const name = String(i + 1).padStart(String(data.items.length).length, "0") + "-" + item.name
        const page = await capturePage("webp", name, stage.current, slideWidth)
        images.push(...page.images)
      }
      if (inFrame()) setShown(shownOf(images))
      else download(await zip(images.map(({ name, blob }) => ({ name: name + "." + extOf(blob), blob }))), fileName(data.title) || "slides")
    } catch (error) {
      setShown(failedOf(error))
    } finally {
      setSlide(undefined)
    }
  }
  return (
    <>
      <ImageDialog shown={shown} label="スライド" onClose={() => setShown(undefined)} />
      <Button size="icon-sm" variant="ghost" aria-label={label} title={label} disabled={slide !== undefined} onClick={save}>
        <ImageDown />
      </Button>
      {slide !== undefined &&
        createPortal(
          <div inert aria-hidden="true" style={{ width: slideWidth }} className="fixed top-0 -left-[100000px] @container/doc">
            <StagedCtx value={STAGE_SCREEN_H}>
              <article ref={stage} className="text-base leading-[1.8]">
                <Slide key={slide.index} {...slide} render={render} />
              </article>
            </StagedCtx>
          </div>,
          document.body,
        )}
    </>
  )
}

// 一覧の縮図も発表時のレイアウトで描く。画面外の図には描画コストをかけない。
function SlideTile({ data, render, index, suspended, onOpen }: SlideProps & { suspended: boolean; onOpen: () => void }) {
  const item = data.items[index]
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const outer = box.current!
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "160px" })
    observer.observe(outer)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="relative min-w-0 group/tile">
      <div ref={box} inert aria-hidden="true" className="relative aspect-video overflow-hidden rounded-lg border border-line bg-bg group-hover/tile:border-faint">
        {visible && !suspended && (
          <div className="@container/doc [&_[data-capture-hide]]:invisible [&_[data-copy-code]]:invisible">
            <StagedCtx value={STAGE_SCREEN_H}>
              <Slide thumbnail data={data} index={index} render={render} />
            </StagedCtx>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-2 flex w-full items-baseline gap-2 text-left text-sm font-medium after:absolute after:inset-0 focus-visible:after:ring-2"
      >
        <span className="font-mono text-xs text-faint">{String(index + 1).padStart(2, "0")}</span>
        <span className="wrap-anywhere">{item.name}</span>
      </button>
    </div>
  )
}
function Presenter({ win, data, index, render, pick, controls }: Props & { win: Window; controls: ReactNode }) {
  const item = data.items[index]
  const next = data.items[index + 1]
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === "ArrowRight" && next) pick(index + 1)
      if (event.key === "ArrowLeft" && index > 0) pick(index - 1)
    }
    win.addEventListener("keydown", key)
    return () => win.removeEventListener("keydown", key)
  }, [win, index, next, pick])
  return createPortal(
    <div className="flex h-dvh flex-col bg-bg text-foreground">
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        {controls}
        <Button variant="outline" onClick={() => win.close()}>
          発表者画面を閉じる
        </Button>
      </header>
      <main key={index} className="grid min-h-0 gap-7 overflow-auto p-6 md:grid-cols-2">
        <section className="min-w-0 wrap-anywhere">
          <h1 className="mb-6 text-2xl font-bold">{item.name}</h1>
          <p className="text-xl leading-relaxed whitespace-pre-wrap">{item.notes}</p>
        </section>
        <section className="min-w-0">
          {next ? (
            <>
              <h2 className="mb-3 text-muted-foreground">次のスライド</h2>
              <div inert className="@container/doc [&_[data-capture-hide]]:invisible [&_[data-copy-code]]:invisible">
                <StagedCtx value={STAGE_SCREEN_H}>
                  <Slide thumbnail data={data} index={index + 1} render={render} />
                </StagedCtx>
              </div>
              <p className="mt-3 text-lg font-medium wrap-anywhere">{next.name}</p>
            </>
          ) : (
            <p className="text-muted-foreground">最後のスライドです</p>
          )}
        </section>
      </main>
    </div>,
    win.document.body,
  )
}

export function Deck({ data: source, index, pick, render }: Props) {
  const dual = !source.handout && source.items.some((item) => item.detail)
  const [edition, setEdition] = useState("配布用")
  const reading = !!source.handout || (dual && edition === "配布用")
  const data = useMemo(
    () => (dual || reading ? { ...source, items: source.items.map((item) => (reading ? { ...item, notes: undefined } : { ...item, detail: undefined })) } : source),
    [source, dual, reading],
  )
  const editions = dual && (
    <div role="group" aria-label="スライドの用途" className="flex shrink-0 rounded-lg border border-line p-0.5" data-capture-hide>
      {["配布用", "発表用"].map((label) => (
        <Button
          key={label}
          variant="ghost"
          size="sm"
          aria-pressed={edition === label}
          onClick={() => {
            setEdition(label)
            showNotes(false)
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  )
  const staged = useContext(StagedCtx) !== null
  const [overview, showOverview] = useState(!!data.overview)
  const grid = overview && !staged
  const present = (i: number) => {
    report("")
    measure(inline.current?.offsetHeight ?? 0)
    pick(i)
    setOpen(true)
  }

  const [open, setOpen] = useState(false)
  const [notes, showNotes] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const [speaker, setSpeaker] = useState<Window | null>(null)
  const [problem, report] = useState("")
  const separate = () => {
    if (speaker && !speaker.closed) return speaker.focus()
    // 観客側を同じ文書に保ち、別窓にも同じスライドの選択状態を渡す。
    const win = window.open("", "_blank", "popup,width=1050,height=690")
    if (!win) return report("発表者画面を開くにはポップアップを許可してください。")
    const doc = win.document
    doc.title = "発表者画面 · " + data.title
    const theme = document.documentElement.dataset.theme
    if (theme) doc.documentElement.dataset.theme = theme
    for (const style of document.head.querySelectorAll('style,link[rel="stylesheet"]')) doc.head.append(style.cloneNode(true))
    report("")
    showNotes(false)
    setSpeaker(win)
  }
  useEffect(() => {
    if (!speaker) return
    const close = () => speaker.close()
    const clear = () => setSpeaker(null)
    if (speaker.closed) {
      clear()
      return
    }
    speaker.addEventListener("pagehide", clear)
    window.addEventListener("pagehide", close)
    if (!open || reading) clear()
    return () => {
      window.removeEventListener("pagehide", close)
      speaker.removeEventListener("pagehide", clear)
      close()
    }
  }, [speaker, open, reading])
  const touch = useRef<{ x: number; y: number } | null>(null)
  const inline = useRef<HTMLDivElement>(null)
  const [height, measure] = useState(0)
  useEffect(() => (open ? onLeaveOverlays(() => setOpen(false)) : undefined), [open])
  const { items, title } = data
  const item = items[index]
  const controls = (
    <div className="flex items-center gap-1" data-capture-hide>
      <Button size="icon" variant="ghost" aria-label="前のスライド" aria-disabled={!index} className="aria-disabled:opacity-45" onClick={() => index > 0 && pick(index - 1)}>
        <ChevronLeft />
      </Button>
      <span aria-live="polite" className="text-sm tabular-nums">
        {index + 1} / {items.length}
      </span>
      <Button
        size="icon"
        variant="ghost"
        aria-label="次のスライド"
        aria-disabled={index === items.length - 1}
        className="aria-disabled:opacity-45"
        onClick={() => index < items.length - 1 && pick(index + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  )
  const toggleNotes = item.notes && !speaker && (
    <Button variant="ghost" size="sm" aria-pressed={notes} onClick={() => showNotes(!notes)}>
      スピーカーノート
    </Button>
  )
  const notePanel = notes && item.notes && !speaker && (
    <aside key={index} data-capture-hide aria-label="スピーカーノート" className="max-h-[30dvh] shrink-0 overflow-auto border-t border-line bg-panel p-4">
      <p className="mx-auto max-w-[48em] text-lg leading-relaxed whitespace-pre-wrap wrap-anywhere">{item.notes}</p>
    </aside>
  )
  const slide = <Slide key={index} data={data} index={index} pick={pick} render={render} />
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="mr-auto font-medium wrap-anywhere">{title}</span>
        {editions}
        {!grid && controls}
        {!grid && <div data-capture-hide>{toggleNotes}</div>}
        <div data-capture-hide className="flex min-w-0 items-center gap-1">
          <Button variant="ghost" size="sm" aria-pressed={grid} onClick={() => showOverview(!grid)}>
            <LayoutGrid />
            {grid ? "1枚ずつ" : "一覧"}
          </Button>
          <SlideExport data={data} render={render} />
          <Button variant="outline" size="sm" className="h-auto min-h-7 min-w-0 shrink py-1 whitespace-normal" onClick={() => present(grid ? 0 : index)}>
            <Maximize />
            {reading ? (grid ? "最初から読む" : "大きく見る") : grid ? "最初から発表" : "発表"}
          </Button>
        </div>
      </div>
      <div ref={inline} style={open && !grid ? { height } : undefined}>
        {grid ? (
          <div className="@container/deck">
            <div className="grid gap-x-4 gap-y-6 @min-[38rem]/deck:grid-cols-2 @min-[66rem]/deck:grid-cols-3">
              {items.map((it, i) => (
                <SlideTile suspended={open} key={it.line} data={data} index={i} render={render} onOpen={() => present(i)} />
              ))}
            </div>
          </div>
        ) : (
          !open && (
            <>
              {slide}
              {notePanel}
            </>
          )
        )}
      </div>
      {speaker && !speaker.closed && <Presenter win={speaker} data={data} index={index} pick={pick} render={render} controls={controls} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="h-dvh w-screen gap-0 rounded-none border-0 bg-bg p-0"
          onKeyDown={(e) => {
            if (
              e.defaultPrevented ||
              e.altKey ||
              e.ctrlKey ||
              e.metaKey ||
              !(e.target instanceof HTMLElement) ||
              e.target.closest("input,textarea,select,[contenteditable],[role=slider]")
            )
              return
            const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
            if (delta) {
              e.preventDefault()
              pick(Math.max(0, Math.min(items.length - 1, index + delta)))
            }
          }}
        >
          <div className="flex min-h-14 flex-wrap items-center gap-2 border-b border-line py-1 pr-14 pl-4">
            {controls}
            {editions}
            {items.some((x) => x.contents) && !item.contents && (
              <Button variant="ghost" size="sm" onClick={() => pick(items.findIndex((x) => x.contents))}>
                目次
              </Button>
            )}
            {toggleNotes}
            {!reading && (
              <Button variant="outline" size="sm" onClick={separate}>
                {speaker ? "発表者画面を表示" : "2画面で発表"}
              </Button>
            )}
            {document.fullscreenEnabled && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  report("")
                  void screen.current?.requestFullscreen().catch(() => report("全画面表示を開始できませんでした。"))
                }}
              >
                全画面
              </Button>
            )}
            <DialogTitle className="min-w-0 wrap-anywhere max-md:sr-only">{title || "スライド"}</DialogTitle>
          </div>
          {problem && (
            <p role="status" className="px-4">
              {problem}
            </p>
          )}
          <div
            ref={screen}
            tabIndex={-1}
            className="group/screen flex min-h-0 flex-1 overflow-auto bg-bg p-4 [container-type:size] [&:fullscreen]:p-0"
            onTouchStart={(e) => {
              const t = e.touches[0]
              touch.current = null
              if (e.touches.length !== 1 || !(e.target instanceof Element) || e.target.closest("input,textarea,button,a,[role=slider],iframe")) return
              // 表や図の横スクロール中はページを送らない。
              for (let el: Element | null = e.target; el && el !== e.currentTarget; el = el.parentElement)
                if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return
              touch.current = { x: t.clientX, y: t.clientY }
            }}
            onTouchCancel={() => (touch.current = null)}
            onTouchEnd={(e) => {
              const point = touch.current
              touch.current = null
              if (!point || e.touches.length || !getSelection()?.isCollapsed) return
              const t = e.changedTouches[0],
                dx = point.x - t.clientX
              if (Math.abs(dx) > Math.max(56, Math.abs(point.y - t.clientY) * 2)) pick(Math.max(0, Math.min(items.length - 1, index + Math.sign(dx))))
            }}
          >
            <div className="m-auto w-full max-w-[min(1500px,177.77778cqh)] min-w-0 @container/doc text-base leading-[1.8] group-[:fullscreen]/screen:max-w-[177.77778cqh] group-[:fullscreen]/screen:[&_[data-capture-hide]]:invisible group-[:fullscreen]/screen:[&_[data-copy-code]]:invisible">
              {open && slide}
            </div>
          </div>
          {notePanel}
        </DialogContent>
      </Dialog>
    </>
  )
}

// 一覧と比較表で同じ件数に切り、行の高さが変わる日本語の文章も省略しない。
const PAGE = 50
const collator = new Intl.Collator("ja", { numeric: true })
export function Directory({ data, index, pick, render }: Props) {
  const { items, columns = [], title } = data
  const [search, setSearch] = useState("")
  const [criteria, setCriteria] = useState<Record<number, string>>({})
  const [sort, setSort] = useState(0)
  const [table, setTable] = useState(false)
  const [checked, setChecked] = useState(new Set<number>())
  const [only, setOnly] = useState(false)
  const indexed = useMemo(
    () =>
      items.map((item, i) => ({
        i,
        item,
        text: searchText([item.name, ...(item.values ?? []), ...item.parts.map((b) => (b.type === "md" ? b.text : b.type === "code" ? b.text : ""))].join(" ")),
      })),
    [items],
  )
  const filters = useMemo(
    () =>
      columns
        .map((name, j) => ({ name, j, values: [...new Set(items.map((x) => x.values?.[j] ?? ""))].sort(collator.compare) }))
        .filter((x) => x.values.length > 1 && x.values.length <= 50),
    [items, columns],
  )
  const rows = useMemo(() => {
    const words = searchText(search).trim().split(/\s+/)
    const conditions = Object.entries(criteria)
    const list = indexed.filter(
      ({ i, item, text }) => (!only || checked.has(i)) && words.every((w) => text.includes(w)) && conditions.every(([j, value]) => !value || item.values?.[+j] === value),
    )
    if (sort) {
      const col = Math.abs(sort) - 2
      const value = (x: SelectItem) => (col < 0 ? x.name : (x.values?.[col] ?? ""))
      list.sort((a, b) => Math.sign(sort) * collator.compare(value(a.item), value(b.item)))
    }
    return list
  }, [search, criteria, sort, only, checked, indexed])
  const at = rows.findIndex((r) => r.i === index)
  const current = rows[Math.max(0, at)]
  const start = Math.floor(Math.max(0, at) / PAGE) * PAGE
  const visible = rows.slice(start, start + PAGE)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (current && current.i !== index) pick(current.i)
  }, [current, index, pick])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [start, search, criteria, only, sort])
  const checkbox = (item: SelectItem, i: number) => (
    <input
      data-capture-hide
      type="checkbox"
      className="size-4 shrink-0 accent-primary"
      aria-label={item.name + "を比較対象にする"}
      checked={checked.has(i)}
      onChange={() => {
        const next = new Set(checked)
        if (next.has(i)) next.delete(i)
        else next.add(i)
        if (!next.size) setOnly(false)
        setChecked(next)
      }}
    />
  )
  const choose = (i: number) => {
    pick(i)
    setTable(false)
  }
  return (
    <div className="@container/list grid grid-cols-1 gap-4 wrap-anywhere">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm" data-capture-hide>
        <input
          type="search"
          aria-label={title + "を検索"}
          placeholder="検索"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 min-w-0 flex-1 basis-36 rounded-lg border border-line bg-bg px-3"
        />
        {filters.map(({ j, name, values }) => (
          <select
            key={j}
            className="h-9 max-w-full rounded-lg border border-line bg-bg px-2"
            aria-label={name + "で絞り込む"}
            value={criteria[j] ?? ""}
            onChange={(e) => setCriteria({ ...criteria, [j]: e.target.value })}
          >
            <option value="">{name}</option>
            {values.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        ))}
        <select className="h-9 max-w-full rounded-lg border border-line bg-bg px-2" aria-label="並び順" value={sort} onChange={(e) => setSort(Number(e.target.value))}>
          <option value="0">掲載順</option>
          {[title, ...columns].map((x, i) => (
            <Fragment key={i}>
              <option value={i + 1}>{x} ↑</option>
              <option value={-i - 1}>{x} ↓</option>
            </Fragment>
          ))}
        </select>
        {checked.size > 0 && (
          <Button
            variant="secondary"
            aria-pressed={only}
            onClick={() => {
              setOnly(!only)
              if (!only) {
                setTable(true)
                setCriteria({})
                setSearch("")
              }
            }}
          >
            {only ? "全件に戻る" : checked.size + "件を比較"}
          </Button>
        )}
        {rows.length > PAGE && (
          <div className="flex items-center gap-2">
            <Button size="icon-sm" variant="ghost" disabled={!start} aria-label="前の50件" onClick={() => pick(rows[start - PAGE].i)}>
              <ChevronLeft />
            </Button>
            {start + 1}–{start + visible.length}
            <Button variant="ghost" size="icon-sm" disabled={start + PAGE >= rows.length} aria-label="次の50件" onClick={() => pick(rows[start + PAGE].i)}>
              <ChevronRight />
            </Button>
          </div>
        )}
        <span role="status" className="text-muted-foreground">
          {rows.length}件
        </span>
        <Button variant="outline" onClick={() => setTable(!table)}>
          {table ? "詳細" : "比較表"}
        </Button>
      </div>
      {!current ? (
        <Button
          variant="secondary"
          onClick={() => {
            setCriteria({})
            setOnly(false)
            setSearch("")
          }}
        >
          条件をクリア
        </Button>
      ) : table ? (
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {[title, ...columns].map((x, i) => (
                  <th key={i} className="min-w-32 p-3">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ item, i }) => (
                <tr key={i} className="border-t border-line align-top">
                  <th className="p-3">
                    <div className="flex items-center gap-2">
                      {checkbox(item, i)}
                      <button className="cursor-pointer text-left underline underline-offset-4" onClick={() => choose(i)}>
                        {item.name}
                      </button>
                    </div>
                  </th>
                  {item.values?.map((v, j) => (
                    <td key={j} className="p-3">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-start gap-4 @2xl/list:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div ref={list} className="max-h-48 overflow-auto @2xl/list:max-h-[60dvh]">
            {visible.map(({ item, i }) => (
              <div key={i} className="flex items-center gap-2 pl-1">
                {checkbox(item, i)}
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 flex-col items-start gap-1 px-3 py-2 text-left whitespace-normal"
                  aria-pressed={i === current.i}
                  onClick={() => choose(i)}
                >
                  {item.name}
                  <span className="text-xs text-muted-foreground">{item.values?.[0]}</span>
                </Button>
              </div>
            ))}
          </div>
          <section key={current.i} className="grid min-w-0 gap-4 rounded-xl border border-line bg-panel p-5">
            <h3 className="text-lg font-semibold">{current.item.name}</h3>
            <dl className="grid gap-3 text-sm">
              {columns.map((x, i) => (
                <div key={i}>
                  <dt className="text-muted-foreground">{x}</dt>
                  <dd>{current.item.values?.[i]}</dd>
                </div>
              ))}
            </dl>
            <Blocks parts={current.item.parts} render={render} />
          </section>
        </div>
      )}
    </div>
  )
}
