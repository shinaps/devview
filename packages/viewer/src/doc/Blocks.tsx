import { type DocBlock, type StatItem, type TreeItem } from "@shinaps/devview-schema"
import { CircleX, File, Folder, TriangleAlert, type LucideIcon } from "lucide-react"
import { Fragment, useContext, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { rem, useBoxWidth } from "@/lib/measure"
import { cn } from "@/lib/utils"
import { InCompare, InSlide } from "@/lib/overlay"
import { compareRows, sideUnits } from "@/lib/figures"
import { Markdown, shortItem } from "../components/Markdown"
import { panelClass, Pill, STRUCK } from "../components/parts"

/**
 * ファイルツリー(```tree)。実装レビューで「どこを触ったか」、設計で「どこに何を置くか」を、字下げの木で見せる。
 * 新規・変更・削除はピル、説明は名前の右に添える。幅は本文の列いっぱいにし、ピルと説明はどの行も同じ位置から始める(名前の長さで説明の頭がずれると読みにくい)
 */
export function FileTree({ items }: { items: TreeItem[] }) {
  // 名前の列幅は中身で決まるので、字下げはツリー全体の幅を基準にする。
  // 深いツリーでも親子の差を保ったまま、最深の字下げを全幅の4割までに抑える。
  const levels = items.reduce((max, x) => Math.max(max, x.depth), 8)
  return (
    <ul className={cn(panelClass, "@container/tree grid grid-cols-[fit-content(60%)_max-content_minmax(0,1fr)] gap-x-3 px-3 py-2.5 font-mono text-sm leading-6")}>
      {items.map((x, i) => {
        const Icon = x.dir ? Folder : File
        return (
          // 名前・ピル・説明の列をそろえ、説明の幅が足りないときだけ次の行へ送る
          <li key={i} className="col-span-full grid grid-cols-subgrid @max-[26rem]/tree:grid-cols-[minmax(0,1fr)_auto] @max-[26rem]/tree:gap-x-2">
            <span className="flex min-w-0 items-start gap-2 wrap-anywhere" style={{ paddingLeft: `calc(${x.depth} * min(1.25rem, 40cqi / ${levels}))` }}>
              <Icon aria-hidden="true" className={cn("mt-[5px] flex-none", x.dir ? "text-muted-foreground" : "text-faint")} />
              <span className={cn(x.dir && "font-semibold", x.change === "removed" && `text-muted-foreground ${STRUCK}`)}>
                {x.name}
                {x.dir && "/"}
              </span>
            </span>
            <span>{x.change && <Pill change={x.change} className="mt-0.5" />}</span>
            <span className="min-w-0 font-sans text-sm text-muted-foreground @max-[26rem]/tree:col-span-full @max-[26rem]/tree:pb-2 @max-[26rem]/tree:empty:hidden">
              {x.note && <Markdown text={x.note} inline />}
            </span>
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
/**
 * 悪い・注意の数に添える印。良し悪しを数字の色だけで伝えると、色の見分けにくい人には緑と赤・橙が同じに見えるので、補足の頭に形でも示す。
 * 良い数には付けない(ふつうの数と同じに読めてよい)
 */
const TONE_MARK: Partial<Record<keyof typeof TONE, { icon: LucideIcon; label: string }>> = {
  bad: { icon: CircleX, label: "悪い" },
  warn: { icon: TriangleAlert, label: "注意" },
}

/** 指標のカードの最小の幅(rem)と、カードの間(gap-3) */
const STAT_MIN = 10
const STAT_GAP = 0.75

/**
 * 指標のカードを行に分けたときの、各行の枚数。幅に入る枚数(fit)で行の数を決め、カードを行に均等に割る(5枚で4枚入るなら 3+2)。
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
  // 比べる表の中では、数のカードの枠を付けない(表の行の線の中に、もう1つ枠を重ねない)
  const slide = useContext(InSlide)
  const bare = useContext(InCompare) || slide
  const width = useBoxWidth(ref)
  const fit = Math.max(1, Math.floor((width + rem(STAT_GAP)) / rem(STAT_MIN + STAT_GAP)))
  const rows = statRows(items.length, fit)
  // どの行も、いちばん枚数の多い行の幅でカードを割る(5枚を 3+2 にしたとき、2枚の行のカードだけ広くならないように)
  const cols = Math.max(...rows)
  return (
    <div ref={ref} className={slide ? "grid gap-10" : "grid gap-3"}>
      {rows.map((count, r) => {
        const from = rows.slice(0, r).reduce((a, b) => a + b, 0)
        return (
          <div key={r} data-stat-row className={slide ? "grid gap-6" : "grid gap-3"} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {items.slice(from, from + count).map((x, i) => (
              <div
                key={i}
                data-stat-tone={x.tone}
                className={cn(
                  "grid min-w-0 content-start gap-1.5",
                  slide &&
                    "gap-4 text-center [&_[data-stat-value]]:text-[72px] [&_[data-stat-value]]:leading-tight [&_[data-stat-note]]:justify-center [&_[data-stat-note]]:text-[20px]",
                  !bare && cn(panelClass, "px-3 py-3 sm:px-5 sm:py-4"),
                )}
              >
                {/* 名前も短い1文なので、注記と同じく文節で揃えて折る(「推す案を全部やった着 / 地」のように語の途中で折れない) */}
                <span className={cn(slide ? "text-[26px] font-semibold" : "text-sm font-medium text-muted-foreground", shortItem(x.label))}>
                  <Markdown text={x.label} inline />
                </span>
                {/* 列数が確定した幅で、初回描画前に文字サイズを測り直す。 */}
                <StatValue key={cols} value={x.value} className={x.tone ? TONE[x.tone] : "text-ink"} />
                {/* 補足は説明より小さくする(同じ大きさだと、しきい値などの補足が説明と同じ重さに見える) */}
                {(x.note || (x.tone && TONE_MARK[x.tone])) && <StatNote note={x.note} tone={x.tone} />}
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** 指標のカードの補足。悪い・注意の数は、頭に形の印(× か !)を数字と同じ色で付ける */
function StatNote({ note, tone }: { note?: string; tone?: keyof typeof TONE }) {
  const mark = tone && TONE_MARK[tone]
  const Icon = mark?.icon
  return (
    <span data-stat-note className="flex items-start gap-1 text-fine text-muted-foreground">
      {mark && Icon && <Icon data-stat-mark={tone} strokeWidth={2.25} aria-label={mark.label} className={cn("mt-[0.2em] size-[1.1em] flex-none", TONE[tone!])} />}
      {/* 注記は数の補足の短い1文が多く、最後の1〜2字だけが次の行に落ちやすい。短い1文なら一覧の項目と同じく文節で揃えて折る(長い注記は流し込む) */}
      {note && (
        <span className={cn("min-w-0", shortItem(note))}>
          <Markdown text={note} inline />
        </span>
      )}
    </span>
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

/** 前後の比較の片側の、行に並べる単位(lib/figures の sideUnits。文は項目・塊に分け、trace・chart などの囲みは1つの部品で1単位) */
type Unit = string | DocBlock

const sideBody = "text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
const sideHead = "border-b border-line bg-soft px-4 py-2 text-xs font-semibold text-muted-foreground"

/**
 * 前後の比較(```compare 変更前 | 変更後)。変更前と変更後、案 A と案 B のように、同じ観点の2つを並べて違いを読ませる。
 * 左右の中身は文書と同じに読んだブロック(parts)で、trace・chart などの部品は block で描く(文書の部品と同じ描き方にする)。
 * 左右の項目の数が同じなら、項目ごとに同じ行に置き、行の高さをそろえる(長さの違う項目が並ぶと、どの左がどの右に当たるかを目で追えない)。
 * 数が違えば、対応が決められないので左右をそれぞれ上から積む。
 * 置かれた枠(@container/compare)が 44rem より狭いときは上下に積む(左の項目をまとめてから右)。
 * 44rem は、片側の中身の幅がグラフの描ける最小の幅(320px)を割らない境目(左右に並べたままだと、グラフやトレースが片側に収まらない)
 */
export function Compare({ heads, parts, block }: { heads: string[]; parts: DocBlock[][]; block: (b: DocBlock) => ReactNode }) {
  const [left, right] = parts.map(sideUnits)
  const unit = (u: Unit) => <InCompare.Provider value={true}>{typeof u === "string" ? <Markdown text={u} /> : block(u)}</InCompare.Provider>
  if (compareRows(left, right)) {
    const n = left.length
    // 狭い画面では1列になるので、左の見出しと項目、右の見出しと項目の順に並べ直す(行の順のままだと左右が交互に混ざる)
    const order = (side: number, row: number) => ({ "--o": side * (n + 1) + row }) as CSSProperties
    // 片側だけに見出しがあっても両側に置く(片側だけだと、項目が1つずつ前に詰まり、左右の行がずれる)
    const head = (i: number) =>
      heads.some(Boolean) ? (
        <h4 key={`h${i}`} className={cn(sideHead, "@max-[44rem]/compare:order-(--o)", i > 0 && "@min-[44rem]/compare:border-l @max-[44rem]/compare:border-t")} style={order(i, 0)}>
          {heads[i]}
        </h4>
      ) : null
    return (
      <div data-compare-rows={n} className={cn(panelClass, "grid grid-cols-[minmax(0,1fr)] overflow-hidden @min-[44rem]/compare:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        {head(0)}
        {head(1)}
        {left.map((_, r) =>
          [left, right].map((us, i) => (
            <div
              key={`${i}-${r}`}
              data-side={i}
              data-row={r}
              className={cn(
                sideBody,
                // 項目は行の線で1つずつ区切るので、箇条書きの点は付けない(点と線の両方で区切らない)。番号付きの箇条書きの番号は残す
                "px-4 py-2 @max-[44rem]/compare:order-(--o) [&>ul]:list-none [&>ul]:pl-0",
                r === 0 ? "pt-3" : "@min-[44rem]/compare:border-t @min-[44rem]/compare:border-line/60",
                r === n - 1 && "pb-3",
                i > 0 && "border-line @min-[44rem]/compare:border-l",
                i > 0 && r === 0 && "@max-[44rem]/compare:border-t",
              )}
              style={order(i, r + 1)}
            >
              {unit(us[r])}
            </div>
          )),
        )}
      </div>
    )
  }
  return (
    <div className={cn(panelClass, "grid grid-cols-[minmax(0,1fr)] overflow-hidden @min-[44rem]/compare:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
      {[left, right].map((us, i) => (
        <section key={i} data-side={i} className={cn("grid min-w-0 content-start", i > 0 && "border-line @max-[44rem]/compare:border-t @min-[44rem]/compare:border-l")}>
          {heads[i] && <h4 className={sideHead}>{heads[i]}</h4>}
          <div className={cn(sideBody, "min-w-0 px-4 py-3")}>
            {us.map((u, k) => (
              <Fragment key={k}>{unit(u)}</Fragment>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
