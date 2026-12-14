import { Fragment, useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal, flushSync } from "react-dom"
import { ChevronLeft, ChevronRight, Maximize, ImageDown } from "lucide-react"
import type { DocBlock, SelectItem } from "@shinaps/devview-schema"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { PickMenu } from "@/components/PickMenu"
import { capturePage, download, extOf, inFrame, fileName } from "@/lib/capture"
import { onLeaveOverlays, StagedCtx, STAGE_SCREEN_H } from "@/lib/overlay"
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
        )}
      >
        <div className="min-w-0">
          <h3 className="mb-5 text-[clamp(1.3rem,3.5cqw,3rem)] leading-tight font-semibold tracking-tight">{item.name}</h3>
          <Blocks parts={item.parts.slice(0, item.split)} render={render} />
        </div>
        {item.split !== undefined && (
          <div className="min-w-0 rounded-xl bg-panel p-5">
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
  const [failed, setFailed] = useState(false)
  const stage = useRef<HTMLElement>(null)
  if (inFrame()) return null
  async function save() {
    setFailed(false)
    const images: { name: string; blob: Blob }[] = []
    try {
      for (const [i, item] of data.items.entries()) {
        flushSync(() => setSlide(item))
        if (!stage.current) return
        const name = String(i + 1).padStart(String(data.items.length).length, "0") + "-" + item.name
        const page = await capturePage("webp", name, stage.current, 1280)
        for (const image of page.images) images.push({ name: image.name + "." + extOf(image.blob), blob: image.blob })
      }
      download(await zip(images), fileName(data.title) || "slides")
    } catch {
      setFailed(true)
    } finally {
      setSlide(undefined)
    }
  }
  return (
    <>
      {failed && <span role="alert">保存できませんでした</span>}
      <Button size="icon-sm" variant="ghost" aria-label="全スライドを画像で保存（ZIP）" title="全スライドを画像で保存（ZIP）" disabled={!!slide} onClick={save}>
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
          <Button variant="outline" size="sm" className="h-auto min-h-7 min-w-0 shrink py-1 whitespace-normal" onClick={() => setOpen(true)}>
            <Maximize />
            全体をスライドで見る
          </Button>
        </div>
      </div>
      {slide}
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
            <DialogTitle className="min-w-0 wrap-anywhere">{title || "スライド"}</DialogTitle>
          </div>
          <div key={index} className="flex min-h-0 flex-1 overflow-auto p-4">
            <div className="m-auto w-full max-w-[min(1500px,170dvh)] min-w-0 @container/doc text-base leading-[1.8]">{slide}</div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function Directory({ data, index, pick, render }: Props) {
  const [search, setSearch] = useState("")
  const [group, setGroup] = useState("")
  const [table, setTable] = useState(false)
  const { items, columns = [], title } = data
  const groups = [...new Set(items.map((x) => x.values?.[0]).filter((x): x is string => !!x))]
  function filter(text: string, category: string) {
    const query = text.trim().toLowerCase()
    return items
      .map((item, i) => ({ item, i }))
      .filter(({ item }) => (!category || item.values?.[0] === category) && [item.name, ...(item.values ?? [])].join(" ").toLowerCase().includes(query))
  }
  const rows = filter(search, group)
  const current = rows.find((r) => r.i === index) ?? rows[0]
  // 絞り込みで表示項目が変わるときも、画像名とジャンプ先に使う親の選択を合わせる。
  function narrow(text: string, category: string) {
    setSearch(text)
    setGroup(category)
    const matches = filter(text, category)
    if (matches.length && !matches.some((r) => r.i === index)) pick(matches[0].i)
  }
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
          onChange={(e) => narrow(e.target.value, group)}
          className="h-9 min-w-0 flex-1 basis-36 rounded-lg border border-line bg-bg px-3"
        />
        {groups.length > 1 && (
          <PickMenu
            label={columns[0] + "で絞り込む"}
            value={group}
            options={[{ id: "", label: "すべて" }, ...groups.map((id) => ({ id, label: id }))]}
            onPick={(id) => narrow(search, id)}
          />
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
            setGroup("")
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
              {rows.map(({ item, i }) => (
                <tr key={i} className="border-t border-line align-top">
                  <th className="p-3">
                    <button className="cursor-pointer text-left underline underline-offset-4" onClick={() => choose(i)}>
                      {item.name}
                    </button>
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
          <div className="max-h-48 overflow-auto @2xl/list:max-h-[60dvh]">
            {rows.map(({ item, i }) => (
              <Button
                key={i}
                variant="ghost"
                className="h-auto w-full flex-col items-start gap-1 px-3 py-2 text-left whitespace-normal"
                aria-pressed={i === current.i}
                onClick={() => choose(i)}
              >
                {item.name}
                <span className="text-xs text-muted-foreground">{item.values?.[0]}</span>
              </Button>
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
