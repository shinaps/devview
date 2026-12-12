import type { GuideItem, GuideRecipe } from "@shinaps/devview-schema"
import { ArrowRight, ArrowUpRight, Terminal } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { buttonVariants } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { example } from "./examples"
import { review, partURL } from "./links"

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
  const source = useMemo(() => example(item).preview, [item])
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
    <div className="grid gap-x-5 gap-y-7 md:grid-cols-2">
      {items.map((item) => (
        <div key={item.key} className="group relative min-w-0">
          <div className="overflow-hidden rounded-xl border border-line bg-panel transition-colors group-hover:border-faint">
            <Thumbnail item={item} />
          </div>
          <a data-guide href={partURL(item.key)} className="mt-3 flex items-center gap-2 text-sm font-semibold after:absolute after:inset-0 after:rounded-xl">
            {item.name}
            <span className="font-mono text-xs font-normal text-faint">{item.key}</span>
            <ArrowUpRight className="ml-auto size-4 text-faint group-hover:text-ink" />
          </a>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.task}</p>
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
      {filtered ? (
        <h1 className="mb-8 text-2xl font-semibold">
          検索結果 <span className="text-faint">{items.length + recipes.length} 件</span>
        </h1>
      ) : (
        <div className="mb-10 border-b border-line pb-9">
          <h1 className="text-[clamp(1.85rem,3.4vw,3.25rem)] leading-tight font-bold tracking-[-0.055em] [word-break:auto-phrase]">設計を、見てわかる形に。</h1>
          <p className="mt-4 max-w-[44rem] text-base leading-7 text-muted-foreground">
            Markdown から、図や表を操作できる一枚の HTML に。
            <br className="hidden sm:block" />
            伝えたいことに合う部品を選んで、Claude Code や Codex に依頼できます。
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <a data-guide className={buttonVariants({ size: "lg" })} href="?part=start">
              使い始める
              <ArrowRight />
            </a>
            <a data-guide href={partURL("recipe-layers")} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Terminal />
              分析レシピ
            </a>
            <a href={review} className={buttonVariants({ variant: "outline", size: "lg" })}>
              文書の例を見る
              <ArrowUpRight />
            </a>
          </div>
        </div>
      )}
      {recipes.map((x) => (
        <a key={x.key} data-guide href={partURL("recipe-" + x.key)} className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-line p-4 hover:bg-hover">
          <Terminal className="size-4" />
          <strong className="text-sm">レシピ · {x.title}</strong>
          <span className="text-sm text-muted-foreground">{x.description}</span>
        </a>
      ))}
      {!items.length && !recipes.length ? (
        <p>該当する部品がありません。名前や用途を変えて検索してください。</p>
      ) : (
        <>
          {!filtered && (
            <div className="mb-5 flex items-baseline gap-2.5">
              <h2 className="text-xl font-semibold">部品一覧</h2>
              <span className="text-sm text-faint">{items.length} 件</span>
            </div>
          )}
          <Grid items={filtered ? items : items.toSorted((a, b) => order(a.key) - order(b.key))} />
        </>
      )}
    </>
  )
}
