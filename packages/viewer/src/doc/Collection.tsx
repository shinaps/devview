import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal, flushSync } from "react-dom"
import { ChevronLeft, ChevronRight, Maximize, ImageDown } from "lucide-react"
import type { DocBlock, SelectItem } from "@shinaps/devview-schema"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { searchText } from "@/lib/searchText"
import { capturePage, download, extOf, inFrame, fileName } from "@/lib/capture"
import { onLeaveOverlays, StagedCtx, STAGE_SCREEN_H } from "@/lib/overlay"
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

function Slide({ item, render }: { item: SelectItem; render: Props["render"] }) {
  return (
    <div className="@container/slide">
      <div
        className={cn(
          "grid min-h-[50cqw] content-center gap-6 rounded-xl border border-line bg-bg p-[5cqw] wrap-anywhere",
          item.split !== undefined && "@2xl/slide:grid-cols-2 @2xl/slide:items-center",
          item.layout === "cover" && "text-center justify-items-center [&_h3]:text-[clamp(2rem,5cqw,4rem)]",
          item.layout === "media" && item.split !== undefined && "@2xl/slide:grid-cols-[1fr_2fr]",
        )}
      >
        <div className="min-w-0">
          <h3 className="mb-5 text-[clamp(1.3rem,3.5cqw,3rem)] leading-tight font-semibold tracking-tight">{item.name}</h3>
          <Blocks parts={item.parts.slice(0, item.split)} render={render} />
        </div>
        {item.split !== undefined && (
          <div className={cn("min-w-0", item.layout !== "media" && "rounded-xl bg-panel p-5")}>
            <Blocks parts={item.parts.slice(item.split)} render={render} />
          </div>
        )}
      </div>
    </div>
  )
}

// 一覧や発表中の位置を動かさず、図の描画と画像化は一枚ずつ行う。
function SlideExport({ data, render }: Pick<Props, "data" | "render">) {
  const [slide, setSlide] = useState<SelectItem>()
  const [shown, setShown] = useState<Shown>()
  const stage = useRef<HTMLElement>(null)
  const label = inFrame() ? "全スライドの画像を表示" : "全スライドを画像で保存（ZIP）"
  async function save() {
    const images: { name: string; blob: Blob }[] = []
    try {
      for (const [i, item] of data.items.entries()) {
        flushSync(() => setSlide(item))
        if (!stage.current) return
        const name = String(i + 1).padStart(String(data.items.length).length, "0") + "-" + item.name
        const page = await capturePage("webp", name, stage.current, 1280)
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
      <Button size="icon-sm" variant="ghost" aria-label={label} title={label} disabled={!!slide} onClick={save}>
        <ImageDown />
      </Button>
      {slide &&
        createPortal(
          <div inert aria-hidden="true" className="fixed top-0 -left-[100000px] w-[1280px] @container/doc">
            <StagedCtx value={STAGE_SCREEN_H}>
              <article ref={stage} className="text-base leading-[1.8]">
                <Slide key={slide.line} item={slide} render={render} />
              </article>
            </StagedCtx>
          </div>,
          document.body,
        )}
    </>
  )
}

export function Deck({ data, index, pick, render }: Props) {
  const [open, setOpen] = useState(false)
  const [notes, showNotes] = useState(false)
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
  const slide = <Slide key={index} item={item} render={render} />
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="mr-auto font-medium wrap-anywhere">{title}</span>
        {controls}
        <div data-capture-hide className="flex min-w-0 items-center gap-1">
          <SlideExport data={data} render={render} />
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-7 min-w-0 shrink py-1 whitespace-normal"
            onClick={() => {
              measure(inline.current?.offsetHeight ?? 0)
              showNotes(false)
              setOpen(true)
            }}
          >
            <Maximize />
            全体をスライドで見る
          </Button>
        </div>
      </div>
      <div ref={inline} style={open ? { height } : undefined}>
        {!open && slide}
      </div>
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
          <div className="flex min-h-14 items-center gap-3 border-b border-line pr-14 pl-4">
            {controls}
            {item.notes && (
              <Button variant="ghost" size="sm" aria-pressed={notes} onClick={() => showNotes(!notes)}>
                メモ
              </Button>
            )}
            <DialogTitle className="min-w-0 wrap-anywhere">{title || "スライド"}</DialogTitle>
          </div>
          {notes && item.notes && <aside className="max-h-[25dvh] overflow-auto border-b border-line p-4 whitespace-pre-wrap wrap-anywhere">{item.notes}</aside>}
          <div
            key={index}
            className="flex min-h-0 flex-1 overflow-auto p-4"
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
            <div className="m-auto w-full max-w-[min(1500px,170dvh)] min-w-0 @container/doc text-base leading-[1.8]">{open && slide}</div>
          </div>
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
