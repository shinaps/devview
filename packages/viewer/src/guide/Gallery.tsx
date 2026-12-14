import { parseDoc, type GuideItem } from "@shinaps/devview-schema"
import { Terminal } from "lucide-react"
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DocExample } from "@/doc/Doc"
import type { GuideResult } from "./search"
import { partURL } from "./links"

// 一覧の縮図も本物の部品を使う。画面外の複雑な図は配置せず、操作は詳細画面で受ける。
const Thumbnail = memo(function Thumbnail({ item, mounted }: { item: GuideItem; mounted: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!mounted) return
    const outer = box.current!,
      inner = outer.firstElementChild as HTMLElement
    const resize = () => {
      const fit = outer.clientWidth / inner.offsetWidth
      const scale = Math.min(fit, Math.max(fit * 0.68, outer.clientHeight / Math.max(inner.offsetHeight, 1)))
      // 長い見本は冒頭を見せ、表や差分の文字まで縮んでしまうのを防ぐ。
      const top = Math.max(0, (outer.clientHeight - inner.offsetHeight * scale) / 2)
      inner.style.transform = `translate(-50%, ${top}px) scale(${scale})`
    }
    const observer = new ResizeObserver(resize)
    observer.observe(outer)
    observer.observe(inner)
    resize()
    return () => observer.disconnect()
  }, [mounted])
  const source = useMemo(() => {
    if (!mounted) return ""
    // 一覧では切り替え操作そのものを示す見本だけにメニューを残す。
    const [first, second] = parseDoc(item.body)
    return first?.type === "select" && !first.presentation && first.items.length > 1 && item.key !== "select"
      ? item.body
          .split("\n")
          .slice(first.items[0].line, first.items[1].line - 1)
          .join("\n")
          .trimEnd()
      : second
        ? item.body
            .split("\n")
            .slice(0, second.line - 1)
            .join("\n")
            .trimEnd()
        : item.body
  }, [item, mounted])
  return (
    <div ref={box} inert aria-hidden="true" className="pointer-events-none relative aspect-[1.8] overflow-hidden">
      {mounted && (
        <div className="absolute top-0 left-1/2 w-[580px] origin-top p-5 has-[[data-capture-busy]]:invisible [&_[data-part-tools]]:invisible">
          <DocExample source={source} thumbnail />
        </div>
      )}
    </div>
  )
})

function Grid({ items, top }: { items: GuideResult[]; top: number }) {
  const grid = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState<Set<string>>(() => new Set())
  useLayoutEffect(() => {
    const el = grid.current!
    const main = el.closest("main")!
    // 最初の通知は描画後に届く。戻る位置にあるカードは初回の描画に含め、以後は画面の近くだけ描く。
    main.scrollTop = top
    const bounds = main.getBoundingClientRect()
    const cards = new Set<string>()
    const update = () => {
      const next = new Set(cards)
      setVisible((prev) => (prev.size === next.size && [...prev].every((key) => next.has(key)) ? prev : next))
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = entry.target.getAttribute("data-key")!
          if (entry.isIntersecting) cards.add(key)
          else cards.delete(key)
        }
        update()
      },
      { root: main, rootMargin: "140px" },
    )
    for (const card of el.querySelectorAll(":scope > [data-key]")) {
      const rect = card.getBoundingClientRect()
      if (rect.bottom > bounds.top && rect.top < bounds.bottom) cards.add(card.getAttribute("data-key")!)
      observer.observe(card)
    }
    update()
    return () => observer.disconnect()
  }, [items, top])
  return (
    <div ref={grid} className="grid gap-x-5 gap-y-7 md:grid-cols-2 min-[1440px]:grid-cols-3">
      {items.map((item) =>
        "title" in item ? (
          <a
            key={"recipe-" + item.key}
            data-guide
            href={partURL("recipe-" + item.key)}
            className="flex flex-col justify-center gap-2 rounded-xl border border-line bg-panel p-4 hover:bg-hover"
          >
            <strong className="flex items-center gap-2 text-sm">
              <Terminal className="size-4" />
              レシピ · {item.title}
            </strong>
            <span className="text-sm text-muted-foreground">{item.description}</span>
          </a>
        ) : (
          <div key={item.key} data-key={item.key} className="group relative min-w-0">
            <div className="overflow-hidden rounded-xl border border-line bg-panel transition-colors group-hover:border-faint">
              <Thumbnail item={item} mounted={visible.has(item.key)} />
            </div>
            <a data-guide href={partURL(item.key, item.example)} className="mt-3 flex items-center gap-2 text-sm font-semibold after:absolute after:inset-0 after:rounded-xl">
              {item.name}
              {item.example && <span className="font-normal text-muted-foreground">{item.example}</span>}
            </a>
          </div>
        ),
      )}
    </div>
  )
}

export function Gallery({ items, query, top }: { items: GuideResult[]; query: string; top: number }) {
  const filtered = query.trim().length > 0
  const [main, basic] = useMemo(() => {
    const at = filtered ? -1 : items.findIndex((x) => "group" in x && x.group === "基本機能")
    return at < 0 ? [items, []] : [items.slice(0, at), items.slice(at)]
  }, [items, filtered])
  return (
    <>
      <h1 className="mb-6 flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
        {filtered ? "検索結果" : "部品一覧"}
        <span className="text-sm font-normal tabular-nums text-faint">{main.length}件</span>
      </h1>
      {!items.length ? <p>該当する部品やレシピはありません。</p> : <Grid items={main} top={top} />}
      {basic.length > 0 && (
        <>
          <h2 className="mt-12 mb-6 flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
            基本機能<span className="text-sm font-normal tabular-nums text-faint">{basic.length}件</span>
          </h2>
          <Grid items={basic} top={top} />
        </>
      )}
    </>
  )
}
