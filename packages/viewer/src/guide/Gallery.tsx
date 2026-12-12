import { parseDoc, type GuideItem, type GuideRecipe } from "@shinaps/devview-schema"
import { Terminal } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DocExample } from "@/doc/Doc"
import { partURL } from "./links"

// 一覧の縮図も本物の部品を使う。画面外の複雑な図は配置せず、操作は詳細画面で受ける。
function Thumbnail({ item }: { item: GuideItem }) {
  const box = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setMounted(entry.isIntersecting), { rootMargin: "140px" })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!mounted) return
    const outer = box.current!,
      inner = outer.firstElementChild as HTMLElement
    const resize = () => {
      const fit = outer.clientWidth / inner.offsetWidth
      const scale = Math.min(fit, Math.max(fit * 0.68, outer.clientHeight / Math.max(inner.offsetHeight, 1)))
      // 長い見本は冒頭を見せ、表や差分の文字まで縮んでしまうのを防ぐ。
      const tall = inner.offsetHeight * scale > outer.clientHeight
      inner.style.top = tall ? "0" : "50%"
      inner.style.transformOrigin = tall ? "top center" : "center"
      inner.style.transform = `translate(-50%, ${tall ? "0" : "-50%"}) scale(${scale})`
    }
    const observer = new ResizeObserver(resize)
    observer.observe(outer)
    observer.observe(inner)
    resize()
    return () => observer.disconnect()
  }, [mounted])
  const source = useMemo(() => {
    // 一覧では切り替え操作そのものを示す見本だけにメニューを残す。
    const [first, second] = parseDoc(item.body)
    return first?.type === "select" && first.items.length > 1 && item.key !== "select"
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
  }, [item])
  return (
    <div ref={box} inert aria-hidden="true" className="pointer-events-none relative aspect-[1.8] overflow-hidden">
      {mounted && (
        <div className="absolute top-1/2 left-1/2 w-[580px] origin-center p-5 [&_[data-part-tools]]:invisible">
          <DocExample source={source} thumbnail />
        </div>
      )}
    </div>
  )
}

function Grid({ items }: { items: GuideItem[] }) {
  return (
    <div className="grid gap-x-5 gap-y-7 md:grid-cols-2 min-[1440px]:grid-cols-3">
      {items.map((item) => (
        <div key={item.key} className="group relative min-w-0">
          <div className="overflow-hidden rounded-xl border border-line bg-panel transition-colors group-hover:border-faint">
            <Thumbnail item={item} />
          </div>
          <a data-guide href={partURL(item.key)} className="mt-3 flex items-center gap-2 text-sm font-semibold after:absolute after:inset-0 after:rounded-xl">
            {item.name}
          </a>
        </div>
      ))}
    </div>
  )
}

// 最初の画面だけでも、図・コード・数値などの異なる使い方を比較できる順にする。
const featured = ["chart", "diff", "pie", "gantt", "architecture", "trace"]
const order = (key: string) => (featured.includes(key) ? featured.indexOf(key) : featured.length)
export function Gallery({ items, recipes, query }: { items: GuideItem[]; recipes: GuideRecipe[]; query: string }) {
  const filtered = query.trim().length > 0
  return (
    <>
      <h1 className="mb-6 flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
        {filtered ? "検索結果" : "部品一覧"}
        <span className="text-sm font-normal tabular-nums text-faint">{items.length + recipes.length}件</span>
      </h1>
      {recipes.map((x) => (
        <a key={x.key} data-guide href={partURL("recipe-" + x.key)} className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-line p-4 hover:bg-hover">
          <Terminal className="size-4" />
          <strong className="text-sm">レシピ · {x.title}</strong>
          <span className="text-sm text-muted-foreground">{x.description}</span>
        </a>
      ))}
      {!items.length && !recipes.length ? <p>該当する部品はありません。</p> : <Grid items={filtered ? items : items.toSorted((a, b) => order(a.key) - order(b.key))} />}
    </>
  )
}
