import { REPLY_STATUS, type DocBlock, type ReplyItem, type ReplyStatus, type StatItem, type TreeItem } from "@shinaps/devview-schema"
import { CircleX, CornerDownRight, File, Folder, TriangleAlert, UserRound, type LucideIcon } from "lucide-react"
import { Fragment, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { useSpecData } from "@/lib/store"
import { cn } from "@/lib/utils"
import { InCompare } from "@/lib/overlay"
import { Markdown, shortItem } from "../components/Markdown"
import { List, panelClass, Pill, STRUCK } from "../components/parts"
import { Badge } from "../components/ui/badge"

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
  const bare = useContext(InCompare)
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
  // どの行も、いちばん枚数の多い行の幅でカードを割る(5枚を 3+2 にしたとき、2枚の行のカードだけ広くならないように)
  const cols = Math.max(...rows)
  return (
    <div ref={ref} className="grid gap-3">
      {rows.map((count, r) => {
        const from = rows.slice(0, r).reduce((a, b) => a + b, 0)
        return (
          <div key={r} data-stat-row className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {items.slice(from, from + count).map((x, i) => (
              <div key={i} data-stat-tone={x.tone} className={cn("grid min-w-0 content-start gap-1.5", !bare && cn(panelClass, "px-3 py-3 sm:px-5 sm:py-4"))}>
                {/* 名前も短い1文なので、注記と同じく文節で揃えて折る(「推す案を全部やった着 / 地」のように語の途中で折れない) */}
                <span className={cn("text-sm font-medium text-muted-foreground", shortItem(x.label))}>
                  <Markdown text={x.label} inline />
                </span>
                <StatValue value={x.value} className={x.tone ? TONE[x.tone] : "text-ink"} />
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

/** 箇条書きの項目の行(字下げした続きの行は、直前の項目に含める) */
const ITEM = /^\s*([-*]|\d+[.)])\s+/

/**
 * 比較の片側を、行に並べる単位に分ける。箇条書きだけなら項目ごと、そうでなければ空行で区切った塊ごと。
 * 番号付きの箇条書きは、項目ごとに分けても番号が 1 に戻らないよう、元の番号のまま渡す
 */
function units(md: string): string[] {
  const lines = md.split("\n").filter((l) => l.trim())
  if (lines.length && ITEM.test(lines[0]) && lines.every((l) => ITEM.test(l) || /^\s+\S/.test(l))) {
    const out: string[] = []
    for (const l of lines) {
      if (ITEM.test(l)) out.push(l)
      else out[out.length - 1] += `\n${l}`
    }
    return out
  }
  return md
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
}

const sideBody = "text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
const sideHead = "border-b border-line bg-soft px-4 py-2 text-xs font-semibold text-muted-foreground"

/** 前後の比較の片側の、行に並べる単位。文は units で項目・塊に分け、trace・chart などの囲みは1つの部品で1単位(中の空行で切らない) */
type Unit = string | DocBlock
const sideUnits = (blocks: DocBlock[]): Unit[] => blocks.flatMap((b): Unit[] => (b.type === "md" ? units(b.text) : [b]))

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
  if (left.length > 1 && left.length === right.length) {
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

/**
 * 対応の状態の色。直したは済んだ色(緑)、別で対応はまだ残る仕事なので注意の色、答えたは墨、直さないは灰色。
 * 対策表の状態(済み・作業中・決定待ち・未着手)と同じ色の役割に合わせ、文書の中で同じ色が違う意味にならないようにする
 */
const REPLY_VARIANT = { 直した: "new", 直さない: "secondary", 別で対応: "modified", 答えた: "progress" } as const

/**
 * レビューの指摘への対応(```replies)。指摘ごとに1行で、状態のピル・指摘した場所と人・指摘の文・対応(文と差分)を上から並べる。
 * 指摘と対応を同じ行に組にするのは、指摘の一覧と変更の一覧を別々に見せると、どの変更がどの指摘への答えかを読み手が突き合わせることになるため。
 * 指摘(人の言葉)は、人の印(名前の頭文字)と名前の下に吹き出しで置く。対応(自分の言葉)は吹き出しの下に、返信の矢印を頭に付けて置く。
 * 指摘を控えめな文字の色にして名前を頭に並べるだけでは、名前が人の名前に見えず、指摘の文も対応の文と見分けにくかった。並びは書いた順(指摘された順)のまま
 */
export function Replies({ items, block }: { items: ReplyItem[]; block: (b: DocBlock) => ReactNode }) {
  const images = useSpecData().model.images
  return (
    <List>
      {items.map((x, i) => {
        // アイコンの画像があれば、名前は出さない(見慣れた顔で誰か分かり、名前の行のぶん指摘が上に詰まる)。名前は画像の代わりの文字と、指したときの札に残す
        const face = x.avatar ? images[x.avatar] : undefined
        const named = !!x.who && !face
        return (
          <div key={i} data-reply={x.status} className="grid gap-2 px-4.5 py-3.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              {(REPLY_STATUS as readonly string[]).includes(x.status) && (
                <Badge data-reply-status variant={REPLY_VARIANT[x.status as ReplyStatus]}>
                  {x.status}
                </Badge>
              )}
              {x.at && <code className="min-w-0 text-sm break-all">{x.at}</code>}
            </div>
            {/* 指摘は人のアイコンから出る吹き出しにする(誰かが言ったことだと、名前を読む前に形で分かる)。名前は吹き出しの頭に置く。
              名前の行がないときは、吹き出しをアイコンの隣に並べ、アイコンを吹き出しの口の高さ(上)に揃える */}
            {(x.quote.length > 0 || x.who) && (
              <div data-reply-quote className={cn("grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2.5 gap-y-1", named ? "items-center" : "items-start")}>
                {/* 人の印は、アイコンの画像(GitHub のアイコンなど。レビューの画面で見慣れた顔で誰の指摘か分かる)、なければ名前の頭文字
                  (同じ人の指摘が続くと、名前を読まなくても同じ人だと分かる)。名前もなければ人のアイコン */}
                <span aria-hidden={!face} className="flex size-7 items-center justify-center overflow-hidden rounded-full bg-hover text-sm font-semibold text-muted-foreground">
                  {face ? (
                    <img data-reply-avatar src={face.src} alt={x.who} title={x.who} className="size-full object-cover" />
                  ) : x.who ? (
                    [...x.who][0]?.toUpperCase()
                  ) : (
                    <UserRound className="size-4" />
                  )}
                </span>
                {named && (
                  <span data-reply-who className="min-w-0 text-sm font-semibold break-all">
                    {x.who}
                  </span>
                )}
                {/* 吹き出しは名前の下に、文の長さまでにする(行の幅いっぱいに伸ばすと、ただの囲みに見えて吹き出しに見えない)。
                  左上に、人の印のほうへなめらかに尖る口を付け、どこから出た言葉かを示す(口は吹き出しと同じ地の色の1つの形で描き、枠は付けない。
                  枠のある吹き出しに角を回した四角を重ねた口は、継ぎ目が目立った)。
                  地は soft より1段濃い hover にする(ダークの枠の地の上で、soft では吹き出しの形がほとんど見えなかった) */}
                <div data-reply-bubble className={cn("relative col-start-2 min-w-0 justify-self-start rounded-xl rounded-tl-none bg-hover px-4 py-2.5", !named && "row-start-1")}>
                  <svg aria-hidden viewBox="0 0 10 14" className="absolute top-0 -left-2.5 h-3.5 w-2.5 fill-hover">
                    <path d="M10 0H1.6C.5 0 0 1.1.7 1.9 3.4 5 6.6 9.3 10 14Z" />
                  </svg>
                  {/* 部品(差分・コード)の上下の余白は本文の中の大きさなので、吹き出しの中では詰める */}
                  <div className="min-w-0 [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_[data-block]]:my-2">
                    {x.quote.map((b, k) => (
                      <Fragment key={k}>{block(b)}</Fragment>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {x.parts.length > 0 && (
              // 返信の矢印をアイコンの列に置き、下の文と差分が上の吹き出しへの答えだと示す(吹き出しの外に並ぶ文が、次の指摘の前置きにも読めないように)
              <div data-reply-body className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2.5">
                <CornerDownRight aria-hidden className="mt-[0.3em] size-4 justify-self-center text-muted-foreground" />
                <div className="min-w-0 [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_[data-block]]:my-3">
                  {x.parts.map((b, k) => (
                    <Fragment key={k}>{block(b)}</Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </List>
  )
}
