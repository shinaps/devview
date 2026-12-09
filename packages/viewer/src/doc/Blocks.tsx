import type { StatItem, TreeItem } from "@shinaps/devview-schema"
import { File, Folder } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { Markdown } from "../components/Markdown"
import { Pill } from "../components/parts"

/**
 * ファイルツリー(```tree)。実装レビューで「どこを触ったか」、設計で「どこに何を置くか」を、字下げの木で見せる。
 * 新規・変更・削除はピル、説明は名前の右に添える。幅は本文の列いっぱいにし、ピルと説明はどの行も同じ位置から始める(名前の長さで説明の頭がずれると読みにくい)
 */
export function FileTree({ items }: { items: TreeItem[] }) {
  return (
    <ul className="grid grid-cols-[max-content_max-content_minmax(0,1fr)] gap-x-3 rounded-xl border border-line bg-panel px-3 py-2.5 font-mono text-sm leading-6">
      {items.map((x, i) => {
        const Icon = x.dir ? Folder : File
        return (
          // 行は contents にして、名前・ピル・説明を ul の3つの列に載せる
          <li key={i} className="contents">
            <span className="flex min-w-0 items-start gap-2" style={{ paddingLeft: `${x.depth * 1.25}rem` }}>
              <Icon aria-hidden="true" className={cn("mt-[5px] flex-none", x.dir ? "text-primary" : "text-faint")} />
              <span className={cn(x.dir && "font-semibold", x.change === "removed" && "text-muted-foreground line-through decoration-err/70")}>
                {x.name}
                {x.dir && "/"}
              </span>
            </span>
            <span>{x.change && <Pill change={x.change} className="mt-0.5" />}</span>
            <span className="min-w-0 font-sans text-sm text-muted-foreground">{x.note && <Markdown text={x.note} inline />}</span>
          </li>
        )
      })}
    </ul>
  )
}

const TONE = {
  good: "text-new",
  bad: "text-err",
  warn: "text-mod",
} as const

/** 数値のカードの最小の幅(rem)と、カードの間(gap-3) */
const STAT_MIN = 12
const STAT_GAP = 0.75

/**
 * 数値のカードを行に分けたときの、各行の枚数。幅に入る枚数(fit)で行の数を決め、カードを行に均等に割る(5枚で4枚入るなら 3+2)。
 * 1枚だけの行と2枚以上の行が混ざる割り方はしない(1枚だけ残った行は、ほかと別の扱いの数に見える)。避けられない狭い幅では1枚ずつ縦に積む
 */
function statRows(n: number, fit: number): number[] {
  const rows = Math.ceil(n / Math.max(1, Math.min(fit, n)))
  const base = Math.floor(n / rows)
  if (rows > 1 && base < 2) return Array.from({ length: n }, () => 1)
  return Array.from({ length: rows }, (_, i) => base + (i < n % rows ? 1 : 0))
}

/**
 * 数値の強調(```stats)。しきい値・目標・計測の結果のように、判断の決め手になる数を大きく並べる。
 * 良い・悪い・注意は数字の色で、補足(目標やしきい値)は下に小さく。行ごとに、その行の枚数で幅を等分する
 */
export function Stats({ items }: { items: StatItem[] }) {
  const ref = useRef<HTMLDivElement>(null)
  // 幅を測るまでは、本文の列の既定の幅(4枚入る)で割る
  const [fit, setFit] = useState(4)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setFit(Math.max(1, Math.floor((el.clientWidth + STAT_GAP * rem) / ((STAT_MIN + STAT_GAP) * rem))))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const rows = statRows(items.length, fit)
  return (
    <div ref={ref} className="grid gap-3">
      {rows.map((count, r) => {
        const from = rows.slice(0, r).reduce((a, b) => a + b, 0)
        return (
          <div key={r} data-stat-row className="grid gap-3" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
            {items.slice(from, from + count).map((x, i) => (
              <div key={i} className="grid content-start gap-1 rounded-xl border border-line bg-panel px-4 py-3.5">
                <StatValue value={x.value} className={x.tone ? TONE[x.tone] : "text-ink"} />
                <span className="text-sm font-medium">
                  <Markdown text={x.label} inline />
                </span>
                {x.note && (
                  <span className="text-xs text-muted-foreground">
                    <Markdown text={x.note} inline />
                  </span>
                )}
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/**
 * 数値の値。1行に収め、カードの幅に入らなければ文字を小さくする(「約 2,100万円」が数字の途中で折れると、別の2つの数に読める)。
 * 小さくするのは 1rem まで(本文より小さい数字は決め手の数に見えない)
 */
function StatValue({ value, className }: { value: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.fontSize = ""
      const full = parseFloat(getComputedStyle(el).fontSize)
      if (el.scrollWidth <= el.clientWidth) return
      const min = parseFloat(getComputedStyle(document.documentElement).fontSize)
      el.style.fontSize = `${Math.max(min, Math.floor(full * (el.clientWidth / el.scrollWidth) * 10) / 10)}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [value])
  return (
    // min-w-0 で幅をカードに留める(グリッドの子は既定で文字の幅まで広がり、はみ出しが測れず小さくならない)
    <span ref={ref} data-stat-value className={cn("block min-w-0 text-stat font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums", className)}>
      {value}
    </span>
  )
}

/**
 * 左右の比較(```compare 変更前 | 変更後)。変更前と変更後、案 A と案 B のように、同じ観点の2つを並べて違いを読ませる。
 * 狭い画面では上下に積む
 */
export function Compare({ heads, sides }: { heads: string[]; sides: string[] }) {
  return (
    <div className="grid overflow-hidden rounded-xl border border-line bg-panel md:grid-cols-2">
      {sides.map((side, i) => (
        <section key={i} className={cn("grid content-start", i > 0 && "border-line max-md:border-t md:border-l")}>
          {heads[i] && <h4 className="border-b border-line bg-soft px-4 py-2 text-xs font-semibold text-muted-foreground">{heads[i]}</h4>}
          <div className="px-4 py-3 text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
            <Markdown text={side} />
          </div>
        </section>
      ))}
    </div>
  )
}
