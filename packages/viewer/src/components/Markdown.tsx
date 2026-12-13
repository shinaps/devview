import { ArrowUpRight, CircleAlert, FileText, Info, Lightbulb, TriangleAlert, type LucideIcon } from "lucide-react"
import {
  INLINE_MATH_SOURCE,
  isInlineMath,
  renderMath,
  cellImage,
  headingsOf,
  pageLink,
  IMAGE_LINE,
  isTotalRow,
  TABLE_ROW,
  TABLE_RULE,
  tableAligns,
  tableCells as cells,
  type TableAlign,
} from "@shinaps/devview-schema"
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { FONT, rem, textWidth, useFontsVersion } from "@/lib/measure"
import { naturalTableWidth, tableLayout } from "@/lib/tableWidths"
import { cn } from "@/lib/utils"
import { CellImage, DocImage } from "./DocImage"
import { MATH_CLASS } from "../doc/figures/MathBlock"
import { useSpecData, useUI } from "../lib/store"
import { focusHeading, jumpToHeading } from "../lib/doc"
import { partURL } from "../guide/links"
import { pageUrl } from "../lib/nav"
import { linkIcon } from "../lib/linkIcons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { samePageTarget } from "./LinkPeek"
import { PeekTrigger } from "./ViewModal"
import { inlineChipClass, inlineIdOnly, RefChip, RefHover, TASK_STATUS, TaskPill, type TaskStatus } from "./parts"

/**
 * 文書の地の文を描く、小さな Markdown。エージェントが書いた文をそのまま HTML にしないよう、要る書き方だけを React で組む。
 * 見出し(# 〜 ###)・段落・箇条書き(- と 1.)・チェックリスト(- [ ] / - [x])・引用(>)・注記(> [!NOTE] など)・表(| a | b |)・区切り線(---)と、
 * 行の中の `コード`・**強調**・[文](https://… か #要素ID)・[[要素ID]](その要素へのチップ)だけを扱う。ほかはそのまま文字で出す
 */
export function Markdown({ text, inline: only, doc, headIds }: { text: string; inline?: boolean; doc?: boolean; headIds?: string[] }) {
  // inline: 段落にせず行の中の書き方だけを使う(タイムラインの出来事など、1行の文に)
  // doc: 文書そのものの地の文。見出しに目次の送り先の印(data-heading)を付けるのはこのときだけ
  //(注記・前後の比較・部品の説明の中の見出しにまで付けると、目次の項目と本文の見出しの並びがずれ、目次を押すと別の見出しへ送られる)
  // [[ ]] のない ID も、実在すればチップにする(データの文も文書の地の文も同じ。Prose の説明を参照)
  // headIds: doc のときの見出しの id(文書全体で一意になるよう、目次と同じ outline で決めたもの)を、このブロックの見出しの順に
  const ids = useBareIds()
  const o = { doc, ids, heads: headIds }
  // 読んだ段落は文が変わるまで使い回す(描くたびに読み直すと、表の行も毎回新しい配列になり、表の列の幅の採寸(MdTable)がやり直しになる)
  const paras = useMemo(() => (only ? [] : parse(text.split("\n"))), [text, only])
  return <>{only ? inline(text, o) : blocks(paras, o)}</>
}

/** 注記の中の段落。注記の中身も、文が変わるまで読んだ段落を使い回す(Markdown と同じ理由) */
function Paras({ lines, o }: { lines: string[]; o: InlineOpts }) {
  const text = lines.join("\n")
  const paras = useMemo(() => parse(text.split("\n")), [text])
  return <>{blocks(paras, o)}</>
}

/** 文書の中の要素の ID のうち、データの文から自動でチップにするもの(D-1・I-4 のような「英大文字-数字」の形だけ。コンポーネントの ID の api・db などは普通の語と区別できない) */
const BARE_ID = /^[A-Z]+-\d+$/

/**
 * データ(json)に書いた文(判断の理由・案の長所と短所・説明など)。文書の地の文と同じ行の中の書き方に加え、
 * [[ ]] で囲まずに書いた要素の ID も、その文書に実在すればチップにする(エージェントは ID をそのまま書くことが多く、
 * [[I-4]] と書いた所だけがチップになると、同じ ID が所によって押せたり押せなかったりする)。
 * 文書の地の文(注記の中・表のセルも)も同じに扱う: 注記に「(Q-1)」と書いた ID が押せず、カードの説明の Q-1 は押せる、という食い違いをなくすため。
 * 対象は「英大文字-数字」の形で、その文書に実在する ID だけ(コンポーネントの ID の api・db などは普通の語と区別できないので、[[ ]] で書く)
 */
export function Prose({ text }: { text: string }) {
  return <>{inline(text, { ids: useBareIds() })}</>
}

function useBareIds() {
  const { model } = useSpecData()
  return useMemo(() => new Set([...model.refs.keys(), ...(model.spec.review?.focus.map((f) => f.id) ?? [])].filter((id) => BARE_ID.test(id))), [model])
}

// cell: 表のセルの中(識別子とコードを語の途中で折らない)
// tight: 表のセルで、列が最小の幅(識別子の幅)より狭く配られたとき。識別子を区切り(_ - . / とキャメルケース)でだけ折る
type InlineOpts = { doc?: boolean; ids?: Set<string>; heads?: string[]; cell?: boolean; tight?: boolean }

type Para =
  | { kind: "p" | "quote"; lines: string[] }
  | { kind: "h"; level: number; text: string }
  | { kind: "ul" | "ol"; items: string[]; start?: number }
  | { kind: "hr" }
  | { kind: "table"; rows: string[][]; align?: TableAlign[] }
  | { kind: "img"; alt: string; path: string }

function parse(lines: string[]): Para[] {
  const out: Para[] = []
  for (const raw of lines) {
    const line = raw.trimEnd()
    const last = out.at(-1)
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    const ul = /^\s*[-*]\s+(.*)$/.exec(line)
    const ol = /^\s*(\d+)[.)]\s+(.*)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    const row = TABLE_ROW.test(line)
    const img = IMAGE_LINE.exec(line)
    if (!line.trim()) out.push({ kind: "p", lines: [] })
    // 画像は1行で1枚。前後の文とはつなげない(check と同じ規則で見分ける)
    else if (img) out.push({ kind: "img", alt: img[1].trim(), path: img[2].trim() })
    // 表。2行目の |---|---| は区切りなので行にしない。見出しのすぐ下の区切りの行からは、列の揃え(:--- / :---: / ---:)を読む
    else if (row) {
      if (TABLE_RULE.test(line)) {
        if (last?.kind === "table" && last.rows.length === 1 && !last.align) last.align = tableAligns(line)
        continue
      }
      if (last?.kind === "table") last.rows.push(cells(line))
      else out.push({ kind: "table", rows: [cells(line)] })
    } else if (h) out.push({ kind: "h", level: h[1].length, text: h[2] })
    else if (/^(-{3,}|\*{3,})$/.test(line.trim())) out.push({ kind: "hr" })
    else if (ul) {
      if (last?.kind === "ul") last.items.push(ul[1])
      else out.push({ kind: "ul", items: [ul[1]] })
    } else if (ol) {
      if (last?.kind === "ol") last.items.push(ol[2])
      else out.push({ kind: "ol", items: [ol[2]], start: Number(ol[1]) })
    } else if (quote) {
      if (last?.kind === "quote") last.lines.push(quote[1])
      else out.push({ kind: "quote", lines: [quote[1]] })
    }
    // 箇条書きの続きの行(字下げした行)は、直前の項目に足す
    else if ((last?.kind === "ul" || last?.kind === "ol") && /^\s+/.test(raw)) last.items[last.items.length - 1] += join(last.items.at(-1)!, line.trim())
    else if (last?.kind === "p" && last.lines.length) last.lines.push(line)
    else out.push({ kind: "p", lines: [line] })
  }
  return out.filter((p) => p.kind !== "p" || p.lines.length)
}

/** 改行で続く2行をつなぐ。日本語どうしは空白を入れない(Markdown の既定では空白が入り、「。 次」のようになる) */
const join = (a: string, b: string) => (/[　-鿿＀-￯]$/.test(a) && /^[　-鿿＀-￯]/.test(b) ? b : ` ${b}`)
const joinLines = (lines: string[]) => lines.reduce((acc, l, i) => (i ? acc + join(acc, l) : l), "")

// IMPORTANT はアイコンも色の地も持たない(描き方は blocks の quote)
const ALERTS: Record<string, { label: string; icon?: LucideIcon; className?: string }> = {
  NOTE: { label: "メモ", icon: Info, className: "border-line bg-soft" },
  TIP: { label: "ヒント", icon: Lightbulb, className: "border-new/35 bg-new/7 [&>svg]:text-new" },
  IMPORTANT: { label: "決めてほしいこと" },
  WARNING: { label: "注意", icon: TriangleAlert, className: "border-mod/40 bg-mod/8 [&>svg]:text-mod" },
  CAUTION: { label: "危険", icon: CircleAlert, className: "border-err/40 bg-err/7 [&>svg]:text-err" },
}

/**
 * 見出しの大きさ・太さ・余白。## は本文(text-base)よりはっきり大きく(1.3倍以上)、上を広く空けて節の切れ目を見せる
 * (本文とほぼ同じ大きさだと、長い文書で区切りが目立たず、今どの話か見失う)。### はその下の段。
 * # は文書の題(h1)の下に置かれるので、題より大きくしない。
 * #### 〜 ###### は細かい区切りなので本文と同じ大きさまでにとどめ、太さと余白で段を分ける(本文より小さくすると、見出しが注記に見える)
 */
const H_CLASS = [
  "",
  "mt-16 mb-4 text-xl font-bold tracking-[-0.02em]",
  "mt-14 mb-4 text-h2 font-bold tracking-[-0.015em]",
  "mt-9 mb-2.5 text-lg font-semibold tracking-[-0.01em]",
  "mt-7 mb-2 text-base font-semibold",
  "mt-6 mb-1.5 text-base font-medium",
  "mt-5 mb-1 text-base font-medium text-muted-foreground",
]

/**
 * 文書の見出し(# 〜 ######)。目次の項目に対応する見出しには data-heading を付ける(目次はその並びで送り先を決める)。
 * ビューアが自動で足す節(冒頭の未決事項・終わりの前提)の見出しもこれで描き、書き手の見出しと同じ見た目にする
 */
export function Heading({
  level,
  toc,
  wrapped,
  children,
  ...rest
}: {
  level: number
  toc?: boolean
  wrapped?: boolean
  id?: string
  children: ReactNode
  [k: `data-${string}`]: string | undefined
}) {
  const Tag = (["h2", "h3", "h4", "h5", "h6", "h6"] as const)[level - 1]
  return (
    // 文書の頭の見出しだけ上の余白をなくす(first:mt-0)。wrapped は、節の枠(section)の頭に置いた見出しで、枠の中では1つ目でも文書の頭ではないので余白を残す
    // 本文の h2〜h4 はフォーカスできるが Tab では止まらない(tabIndex -1。見出しの多い文書で Tab の数が増えすぎ、部品の操作へ届くのが遅くなる)。
    // 印刷では見出しの直後でページを切らない(ページの終わりに見出しだけが残ると、続きの中身と離れる)。
    // 目次・⌘K・# のリンクで着いた見出しにフォーカスが移るので、そこで Shift+F10・メニューキーを押すと、節を画像にするメニューが開く(components/SectionMenu)
    <Tag
      data-heading={toc ? "" : undefined}
      data-level={level}
      tabIndex={toc && level <= 3 ? -1 : undefined}
      className={cn(
        H_CLASS[level],
        "scroll-mt-6 rounded-sm print:break-after-avoid outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        !wrapped && "first:mt-0",
      )}
      {...rest}
    >
      {children}
    </Tag>
  )
}

function blocks(paras: Para[], o: InlineOpts = {}): ReactNode[] {
  let head = 0
  return paras.map((p, i) => {
    switch (p.kind) {
      case "h":
        return (
          // data-heading-text は書いた見出しの文字(# のリンクの照らし合わせ用。画面の文字ではチップが要素の名前になる)
          <Heading key={i} level={p.level} toc={o.doc} id={o.doc ? o.heads?.[head++] : undefined} data-heading-text={o.doc ? headingsOf(`# ${p.text}`)[0]?.text : undefined}>
            {inline(p.text, o)}
          </Heading>
        )
      case "hr":
        return <hr key={i} className="my-8 border-line" />
      case "img":
        return <DocImage key={i} alt={p.alt} path={p.path} />
      case "table": {
        return (
          // 表は図ではないので、操作のボタン(画像・大きく見る)を付けない(doc/Doc の FIGURES)
          <div key={i} data-table className="relative mt-7 mb-4">
            <MdTable rows={p.rows} align={p.align} o={o} />
          </div>
        )
      }
      case "ul":
      case "ol": {
        const Tag = p.kind
        return (
          <Tag
            key={i}
            start={p.kind === "ol" && p.start !== 1 ? p.start : undefined}
            className={`my-3 grid gap-1.5 pl-5 ${p.kind === "ul" ? "list-disc" : "list-decimal"} marker:text-faint`}
          >
            {p.items.map((x, j) => {
              // チェックリストの項目は、行頭の点の代わりに四角を出す(手順の確認などに使う)
              const task = /^\[([ xX])\]\s+(.*)$/.exec(x)
              if (!task)
                return (
                  <li key={j} className={cn("pl-1", shortItem(x))}>
                    {inline(x, o)}
                  </li>
                )
              return <TaskItem key={j} text={task[2]} initial={task[1] !== " "} o={o} />
            })}
          </Tag>
        )
      }
      case "quote": {
        // GitHub と同じ注記の書き方(> [!NOTE] など)。種類で色とアイコンを変える(IMPORTANT は字と枠だけ)
        // 「> [!IMPORTANT] 戻す基準」のように種類の後ろに見出しを書けば、既定の見出しの代わりにそのまま出す
        //(決まりや基準を目立たせたいだけの注記に「決めてほしいこと」と出ると、判断を求められていると読み違える)
        const alert = /^\[!(\w+)\]\s*(.*)$/.exec(p.lines[0] ?? "")
        const A = alert && ALERTS[alert[1].toUpperCase()]
        if (A) {
          const label = alert[2].trim() || A.label
          // 1行目に注記の見出しと同じ言葉(「決めてほしいこと」など)を書いた文書は多い。二重に出さないよう落とす
          const body = p.lines.slice(1)
          const same = (l: string) => l.replace(/[*:：。\s]/g, "") === label.replace(/[*:：。\s]/g, "")
          while (body.length && !body[0].trim()) body.shift()
          if (body.length && same(body[0])) body.shift()
          if (alert[1].toUpperCase() === "IMPORTANT") {
            // 見出しなしの IMPORTANT は「決めてほしいこと」。未決事項の ID・レビューの注目点と同じく、オレンジの字だけで示す(塗り・枠・アイコンを重ねない)。
            // 中身が1段落なら字に続けて書き、箇条書きなどがあれば字の下に並べる
            if (!alert[2].trim()) {
              const parts = parse(body)
              const mark = (
                <span data-alert-label className="mr-2 font-semibold text-mod">
                  {label}
                </span>
              )
              return parts.length === 1 && parts[0].kind === "p" ? (
                <p key={i} data-alert className="my-4">
                  {mark}
                  {inline(joinLines(parts[0].lines), { ids: o.ids })}
                </p>
              ) : (
                <div key={i} data-alert className="my-4">
                  {mark}
                  <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">
                    <Paras lines={body} o={{ ids: o.ids }} />
                  </div>
                </div>
              )
            }
            // 見出しを書いた IMPORTANT は決まり・基準(戻す基準など)。決めてほしいことと取り違えないよう、オレンジにせず、全周の枠と太字の題だけにする(題で分かるのでアイコンは付けない)
            return (
              <div key={i} data-alert className="my-4 rounded-lg border border-line-2 px-3.5 py-2.5">
                <span data-alert-label className="block text-sm font-semibold">
                  {inline(label, o)}
                </span>
                <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">
                  <Paras lines={body} o={{ ids: o.ids }} />
                </div>
              </div>
            )
          }
          const Icon = A.icon
          return (
            <div key={i} data-alert className={cn("my-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-lg border px-3.5 py-2.5", A.className)}>
              {Icon && <Icon aria-hidden="true" className="mt-1" />}
              <div>
                <span data-alert-label className="block text-xs font-semibold">
                  {inline(label, o)}
                </span>
                {/* 注記の中も箇条書き・段落を描く(1段落に詰めると、決めてほしい項目が読み分けられない) */}
                <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">
                  <Paras lines={body} o={{ ids: o.ids }} />
                </div>
              </div>
            </div>
          )
        }
        return (
          // 引用は字下げと控えめな文字の色で本文と分ける(片側の色の縦線で目印にしない)
          <blockquote key={i} className="my-4 pl-6 text-muted-foreground">
            {inline(joinLines(p.lines), o)}
          </blockquote>
        )
      }
      default:
        return (
          <p key={i} className="my-3">
            {inline(joinLines(p.lines), o)}
          </p>
        )
    }
  })
}

/** 行の中の書き方。長い一致から順に試し、合わないところは文字のまま出す */
// コードは CommonMark と同じく、同じ数のバッククォートで囲む(`` ```diff `` のように、中にバッククォートを含められる)
// 最後の選択肢は [[ ]] で囲まない要素の ID(データの文だけでチップにする)。前後が英数字・-・_ なら語の一部(「COVID-19」など)なので取らない
// 最後の組は文の中の数式 $…$(値段の $ と取り違えない決まりは schema の INLINE_MATH_SOURCE)。コードの組が先に当たるので、`$x$` はコードのまま
const INLINE = new RegExp(
  String.raw`(\`+)(.+?)(?<!\`)\1(?!\`)|\*\*([^*]+)\*\*|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w-])([A-Z]+-\d+)(?![\w-])|` + INLINE_MATH_SOURCE,
  "g",
)
const OPEN = /[(（[［「『【〔〈《]+$/
const CLOSE = /^[)）\]］」』】〕〉》、。，．,.!！?？:：;；]+/
// チップの前の1文字。閉じ括弧・句読点・空白の後ろはもともと改行してよい所なので取らない
const LEAD = /[^\s)）\]］」』】〕〉》、。，．,.!！?？:：;；]$/

function inline(text: string, opts: InlineOpts = {}): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const [all, , rawCode, strong, bracketed, label, href, bare, tex] = m
    const ref = bracketed ?? (bare && opts.ids?.has(bare) ? bare : undefined)
    // 囲みの内側の空白1つずつは、バッククォートと中身を離すためのものなので外す
    const code = rawCode && /^ .* $/.test(rawCode) && rawCode.trim() ? rawCode.slice(1, -1) : rawCode
    const k = m.index
    if (tex !== undefined) {
      const r = isInlineMath(tex) ? renderMath(tex, false) : undefined
      // 読めない式(check が知らせる)と、数字で始まる値段のような中身は、書いたままの文字で出す
      out.push(r?.html ? <span key={k} data-inline-math className={cn("inline-block", MATH_CLASS)} dangerouslySetInnerHTML={{ __html: r.html }} /> : all)
    } else if (code)
      out.push(
        opts.cell ? (
          <CellCode key={k} code={code} tight={opts.tight} />
        ) : (
          <code key={k} className="rounded-sm bg-soft px-1 py-0.5 font-mono wrap-anywhere">
            {code}
          </code>
        ),
      )
    else if (strong)
      out.push(
        <strong key={k} className="font-semibold">
          {inline(strong, opts)}
        </strong>,
      )
    else if (ref) {
      // チップの直後の閉じ括弧・句読点と、直前の開き括弧とその前の1文字は、チップと一緒に改行する
      //(チップは1つの箱なので前後で行が切れ、「)」や「、」が次の行の頭に、「(」が前の行の終わりに残る。
      // 開き括弧の前でも切れると、表の狭いセルで「(Q-3)」だけが前の語から離れて次の行に落ちる)
      const tail = CLOSE.exec(text.slice(m.index + all.length))?.[0] ?? ""
      const before = out.at(-1)
      const open = (typeof before === "string" && OPEN.exec(before)?.[0]) || ""
      // 前の1文字を連れて行くのは開き括弧があるときだけ。括弧がないのに連れて行くと、その1文字の分だけ前の行の右に空きが残り、チップが早く折れたように見える
      const lead = open && typeof before === "string" ? (LEAD.exec(before.slice(0, before.length - open.length))?.[0] ?? "") : ""
      const head = lead + open
      if (head) out[out.length - 1] = (before as string).slice(0, -head.length)
      out.push(
        tail || head ? (
          <span key={k} className="whitespace-nowrap">
            {head}
            <InlineRef id={ref.trim()} cell={opts.cell} />
            {tail}
          </span>
        ) : (
          <InlineRef key={k} id={ref.trim()} cell={opts.cell} />
        ),
      )
      at = m.index + all.length + tail.length
      continue
    }
    // この文書のほかのページへのリンク([文](<id>.api.md#E-2))。この文書のページでなければ、今までどおり文字のまま出す
    else if (label && /\.md(#|$)/.test(href))
      out.push(
        <PageLink key={k} href={href} raw={all} cell={opts.cell}>
          {label}
        </PageLink>,
      )
    // 外へのリンクは http(s) だけ、中は #要素ID だけ(書き手はエージェントなので、それ以外の形は文字のまま出す)
    else if (label && /^(https?:\/\/|#)/.test(href))
      out.push(
        href.startsWith("#") ? (
          <DocLink key={k} href={href} cell={opts.cell}>
            {label}
          </DocLink>
        ) : (
          <ExternalLink key={k} href={href} label={label} />
        ),
      )
    else out.push(all)
    at = m.index + all.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out.map((x, i) => (typeof x === "string" ? <Fragment key={`t${i}`}>{opts.cell ? keepIdentifiers(x, opts.tight) : x}</Fragment> : x))
}

// 表のリンクは名前ごと次の行に送り、セルより長いときは空白を優先して折る。
const CELL_LINK = "inline-block max-w-full align-top wrap-anywhere [word-break:keep-all]"
const LINK = "text-ink underline decoration-faint underline-offset-2 hover:decoration-ink"

/**
 * 文書の中へのリンク([文](#E-1)・[文](#手順-a)・見出しの文字のままの [文](#手順A))。要素の ID ならその部品へ、そうでなければ見出しへ送る。
 * 要素を先に見る(前から書かれている [API の E-1](#E-1) の行き先を変えない)。
 * 押したときにこちらで送る(同じリンクを2度押すと hashchange が起きず、ブラウザ任せでは2度目に飛ばない。見出しの文字のままの # はブラウザでは見つからない)
 */
function DocLink({ href, children, cell }: { href: string; children: ReactNode; cell?: boolean }) {
  const { go, reader } = useUI()
  const data = useSpecData()
  const { model } = data
  let target = href.slice(1)
  try {
    target = decodeURIComponent(target)
  } catch {
    /* 手で書いた不正なエンコードはそのまま使う */
  }
  // 別タブやリンクのコピーでも、見本の外にある参照先へ直接着けるようにする。
  const section = reader && data.guide?.items.find((item) => item.name === target)
  const url = section ? partURL(section.key) : reader ? pageUrl(model.placements.get(target) ?? "", target, data) : href
  // 行き先は吹き出し(LinkPeek)と同じ samePageTarget で決める(吹き出しに出た所と押して着く所を食い違わせない)。
  // ほかのページに置いた要素も、そのページへ移ってから着く(go が置いたページを引く)。行き先がなければブラウザに任せる
  const follow = (e?: MouseEvent) => {
    if (reader && e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return
    const t = samePageTarget(model, target)
    if (!t) {
      if (reader && !e) location.assign(url)
      return
    }
    e?.preventDefault()
    if ("element" in t) go(t.element)
    else {
      jumpToHeading(t.heading)
      // Enter で押したとき(detail が 0)は、着いた見出しへフォーカスを移す
      if (e?.detail === 0) focusHeading(t.heading)
    }
  }
  return (
    // 指を置いて待つと、行き先の見出しと段落の頭か、要素の概要を吹き出しで出す(PeekTrigger)。
    <PeekTrigger
      payload={{ kind: "link", page: model.page, hash: target, open: () => follow() }}
      click={follow}
      render={<a href={url} data-guide={section ? true : undefined} className={cn(LINK, PEEK_OPEN, cell && CELL_LINK)} />}
    >
      {children}
    </PeekTrigger>
  )
}

/** 吹き出しを出している間のリンクの地。どのリンクの吹き出しかを示す(段階の図の印と同じく、地の色を輪郭線で文字の周りへ広げる) */
const PEEK_OPEN = "rounded-sm data-popup-open:bg-accent data-popup-open:decoration-ink data-popup-open:outline-2 data-popup-open:outline-accent"

/**
 * 外へのリンク。新しいタブで開くので、文書の中のリンクと見分けられるよう外への印を付ける。
 * 印は、CLI が書き出す時にリンク先のサイトから取ったアイコン(favicon)があれば文字の前に、なければ後ろに外への矢印(ArrowUpRight)。
 * アイコンはどのサイトへ行くかと外へ出ることの両方を示すので、矢印は重ねない(印は1つのリンクに1つ)。
 * アイコンを前に置くのは、ほかのページへのリンクの印(FileText)と同じく、行き先の種類を読む前に示すため。
 * 指を置くと(ほかのツールチップと同じ待ちで)行き先のホストを太字で、パスを省かずに出す。文の言葉からはどこへ行くか分からないため。
 * ビューアは行き先の中身もアイコンも取りに行かない(文書は外に通信しない。アイコンは HTML に埋め込んだ data URL)
 */
function ExternalLink({ href, label }: { href: string; label: string }) {
  const url = URL.parse(href)
  if (!url)
    return (
      <a href={href} className={LINK} target="_blank" rel="noreferrer">
        {label}
      </a>
    )
  let rest = url.pathname + url.search + url.hash
  try {
    rest = decodeURI(rest)
  } catch {
    /* 手で書いた不正なエンコードはそのまま出す */
  }
  const icon = linkIcon(url)
  // アイコンと最初の1字は同じ行に置く(日本語はどこでも折れるので、アイコンだけが行末に残って文字が次の行に落ちないように)
  const [first = "", ...more] = Array.from(label)
  return (
    <Tooltip>
      <TooltipTrigger render={<a href={href} data-external-link className={LINK} target="_blank" rel="noreferrer" />}>
        {icon ? (
          <>
            <span className="whitespace-nowrap">
              {/* 文字の高さ(1em)に合わせ、見出しの中では大きくなる。ダークでは黒いアイコン(多い)が地に沈まないよう、明るい地の小さな札に載せる */}
              <img src={icon} alt="" aria-hidden="true" data-link-icon className="mr-[0.3em] inline-block size-[1em] rounded-[3px] align-[-0.125em] dark:bg-ink dark:p-px" />
              {first}
            </span>
            {more.join("")}
          </>
        ) : (
          <>
            {label}
            <ArrowUpRight aria-hidden="true" className="ml-px inline size-[0.85em] -translate-y-px align-middle text-muted-foreground" />
          </>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" data-link-tip className="block max-w-sm">
        <span className="font-semibold">{url.host}</span>
        {rest !== "/" && <span className="wrap-anywhere">{rest}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * ほかのページへのリンク。押すとそのページへ移り(履歴を積む)、# の後ろがあればその要素か見出しへ着く。
 * 同じページの中のリンクと見分けられるよう、頭にページの印(FileText)を付ける。href は移った先の URL(新しいタブで開いても同じ所が出る)
 */
function PageLink({ href, raw, cell, children }: { href: string; raw: string; cell?: boolean; children: ReactNode }) {
  const data = useSpecData()
  const { model } = data
  const { openPage } = useUI()
  const to = pageLink(model.spec.feature.id, href)
  if (!to || !model.pages.some((p) => p.id === to.page)) return <>{raw}</>
  const open = () => openPage(to.page, to.hash)
  return (
    // 指を置いて待つと、行き先のページの題と、# の見出しと段落の頭(# がなければそのページの見出しの並び)を吹き出しで出す(PeekTrigger)
    <PeekTrigger
      payload={{ kind: "link", page: to.page, hash: to.hash, open }}
      click={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        open()
      }}
      render={<a href={pageUrl(to.page, to.hash, data)} data-page-link={to.page} className={cn(LINK, PEEK_OPEN, cell && CELL_LINK)} />}
    >
      <FileText aria-hidden="true" className="mr-0.5 inline size-[0.9em] -translate-y-px align-middle" />
      {children}
    </PeekTrigger>
  )
}

/**
 * 1文の短い項目(一覧・チェックリストの1項目、表のセル、数字のカードの注記)の折り返し。
 * 段落は行末まで流し込む(文節で折ると行の右端が揃わず読みにくい)が、1文の短い項目は見出しと同じく1つの句のまとまりなので、
 * 折れるときは文節の切れ目で、2行の長さを揃えて折る(「〜を超えないか / 見る」のように、最後の行に1語だけ落ちて意味の切れ目でない所で切れるのを避ける)。
 * 長い項目(SHORT_ITEM 字を越えるか、文が2つ以上)は段落と同じく流し込む。auto-phrase の効かないブラウザでは今までの折り方に戻る
 */
const SHORT_ITEM = 48
export const shortItem = (text: string) => {
  const t = text.replace(/`|\*\*|\[\[|\]\]/g, "").trim()
  return t.length <= SHORT_ITEM && !/[。！？!?]./.test(t) ? "text-balance [word-break:auto-phrase]" : undefined
}

/**
 * チェックリストの1項目。押してチェックできるが、印はこのページを開いている間だけで、保存しない。
 * 保存すると、前に訓練で付けた印が開き直しても残り、本番でその手順を済んだものと読んで飛ばす恐れがある
 * (文書は見せるたびの使い捨てで、続きから再開する用途もない)。開くたびに、文書に書いた [ ] / [x] から始める
 */
function TaskItem({ text, initial, o }: { text: string; initial: boolean; o: InlineOpts }) {
  const [done, setDone] = useState(initial)
  return (
    <li className="-ml-5 list-none">
      <label className="flex cursor-pointer items-start gap-2">
        <input type="checkbox" checked={done} onChange={(e) => setDone(e.currentTarget.checked)} className="mt-1.5 size-4 flex-none cursor-pointer accent-primary" />
        <span className={cn(shortItem(text), done && "text-muted-foreground")}>{inline(text, o)}</span>
      </label>
    </li>
  )
}

/**
 * 表のセルの文の中の、識別子らしい英数字の並び(空白のない ASCII の並びのうち、英字か _ を含む2文字以上)。
 * `PaymentFailed(timeout)`・`orders_past_deadline` のような名前は途中で折らず、列の最小の幅として確保する(columnFit)。
 * 日本語の文は1文字ごとに折れるので、こちらは流し込みのまま
 */
const IDENT = /[\x21-\x7E]*[A-Za-z_][\x21-\x7E]*/g
/** 途中で折らない識別子の幅の上限。これより長いもの(ハッシュや長い URL)だけは、表が本文の列から大きくはみ出さないよう、どこででも折る */
const IDENT_MAX = rem(18)

/** 識別子の折ってよい所: _ - . / の後と、キャメルケースの切れ目(小文字の後の大文字の前) */
const BREAK_AT = /(?<=[_\-./])(?=[^_\-./])|(?<=[a-z])(?=[A-Z])/

/**
 * 識別子の中身。ふつうは途中で折らない。列が識別子より狭くしか配れなかったとき(tight)だけ、区切りの所に <wbr> を入れる
 * (文字は足さないので、コピーした文字は変わらない)。長すぎるもの(ハッシュなど)はどこででも折る
 */
function Ident({ text, mono, tight }: { text: string; mono?: boolean; tight?: boolean }) {
  if (textWidth(text, FONT.sm, 400, mono) > IDENT_MAX) return <span className="wrap-anywhere">{text}</span>
  if (!tight) return <span className="whitespace-nowrap">{text}</span>
  // 区切りのない長い語(Architecture など)は、それでも入らないときだけ語の中で折る(break-word は区切りの所を先に使う)
  return <span className="wrap-break-word">{text.split(BREAK_AT).flatMap((p, i) => (i ? [<wbr key={i} />, p] : [p]))}</span>
}

/** 数とその単位(「0件」「1%」「30日」)。日本語の行は数と漢字の間でも折れるので、表のセルでは1つの塊にする(「0 / 件」と分かれると数が読めない) */
const NUM_UNIT = /\d[\d,.]*(?:%|[\u4E00-\u9FFF々]{1,2})/g

function keepNumbers(text: string, key: number): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(NUM_UNIT)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    out.push(
      <span key={`${key}n${m.index}`} data-num-unit className="whitespace-nowrap">
        {m[0]}
      </span>,
    )
    at = m.index + m[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

function keepIdentifiers(text: string, tight?: boolean): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(IDENT)) {
    if (m[0].length < 2) continue
    if (m.index > at) out.push(...keepNumbers(text.slice(at, m.index), at))
    out.push(
      <span key={m.index} data-ident>
        <Ident text={m[0]} tight={tight} />
      </span>,
    )
    at = m.index + m[0].length
  }
  if (at < text.length) out.push(...keepNumbers(text.slice(at), at))
  return out.length === 1 && typeof out[0] === "string" ? out[0] : out
}

/**
 * 表のセルの中のコード。途中で折らない(`ApproximateAgeOfOldestMessage` が「Approxim/ateAge…」と折れると、コピーして使う名前を読み違える)。
 * 列の幅は、このコードが1行に入るように配る(columnFit)。長すぎるものだけ、どこででも折る
 */
function CellCode({ code, tight }: { code: string; tight?: boolean }) {
  return (
    <code data-cell-code className="rounded-sm bg-soft px-1 py-0.5 font-mono wrap-normal">
      {/* 空白を含むコード(`devview icons` など)は、空白の所では折ってよい。空白の間の1語ずつを折らない */}
      {code.split(/(\s+)/).map((w, i) => (/^\s*$/.test(w) ? w : <Ident key={i} text={w} mono tight={tight} />))}
    </code>
  )
}

/**
 * 文の中のチップ。要素なら、部品と同じ行き先のチップ(ホバーで概要、押すと文書の中のその要素へ移る)を、行の高さに収まる細い札で出す。
 * レビューの注目点(R-n)は要素ではなく文書の中のカードだが、ほかのチップと同じく go でそのカードへ移る(上端の近くに置いて光らせ、履歴を積む)
 */
function InlineRef({ id, cell }: { id: string; cell?: boolean }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const focus = model.spec.review?.focus.find((f) => f.id === id)
  if (!focus)
    return (
      <span data-inline-ref className="inline">
        <RefChip id={id} inline wrap={cell} />
      </span>
    )
  return (
    // 注目点のチップも、ほかのチップと同じくホバーで題と理由を出す(ブラウザの title の小札は待ちが長く、題しか出せない)
    <RefHover id={id} render={<button type="button" data-inline-ref className={inlineChipClass} aria-label={`${id} ${focus.title}`} onClick={() => go(id)} />}>
      {id}
    </RefHover>
  )
}

/** セルの Markdown から、画面に出る文字だけを取り出す(列の幅を測るため。チップは label で、画面に出る名前に置き換えて数える) */
const plain = (md: string, label: (id: string) => string) =>
  md
    .replace(/(`+)(.+?)\1/g, "$2")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => label(id))
    // [[ ]] のない ID も、実在すればチップで出る(label は実在しなければ ID のまま返す)
    .replace(/(?<![\w-])([A-Z]+-\d+)(?![\w-])/g, (_, id: string) => label(id))
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")

/** 数・金額だけのセル(「約 2,100万円」「1.8s」「12%」など)。こうしたセルだけの列は右に揃え、桁を縦に読ませる */
const NUM = /^(約|〜|~|≈|±)?\s*[+\-−]?[¥$€£]?\s*\d[\d,]*(\.\d+)?\s*(万|億|千|百万)?\s*(円|ドル|%|％|ms|s|秒|分|時間|日|件|人|個|回|倍|[KMGT]i?B)?$/
const EMPTY = /^[-—–ー]?$/

/**
 * 画像の列の最小の幅。これより狭く配るときだけ画像をさらに縮める(縮めすぎると画面の中身が読めず、並べる意味がなくなる)。
 * 文の列の最小の幅(折らない語)より先に画像が譲るよう小さめにする(狭い画面で画像の列が幅を取ると、行の頭の「iPhone」が「i / Phone」と折れる。画像は縮めても形は読める)
 */
const IMAGE_MIN = rem(6)

/** 1つのまとまりとして折らないセルの幅の上限。これより長い語・文は、列が狭ければ途中で折る(表が本文の列より極端に広がらないように) */
const UNBREAKABLE = rem(10)

/**
 * 列の最小の幅と、右揃えにするか。最小の幅は、列の中のいちばん長い語(空白で区切り、句読点・括弧の後ろでも区切る)の幅。
 * 短いセル(「対応中」「12-23」「pg_bigm を足す」)はセル全体を1語とみなす。
 * 日本語は1文字ごとに折れるので、何もしないと長い説明の列に幅を取られ、短い列が「対応/中」のように1〜2文字ずつ折れる
 */
function columnFit(all: string[], body: string[], label: (id: string) => string, imageWidth: (path: string) => number) {
  let max = 0
  const words = all.flatMap((c, i) => {
    // 画像のセルは画像の幅で測る(説明の文字では測らない)。列が狭ければ画像を縮めるので、最小の幅は小さく取る
    const image = cellImage(c)
    if (image) {
      const w = imageWidth(image.path)
      max = Math.max(max, w)
      return [Math.min(w, IMAGE_MIN)]
    }
    const t = plain(c, label).trim()
    const weight = i === 0 ? 500 : 400
    const whole = textWidth(t, FONT.sm, weight)
    max = Math.max(max, whole)
    // コードと識別子は途中で折らないので、その幅は列の最小の幅になる(上限は IDENT_MAX。それより長いものはどこででも折る)
    const codes = [...c.matchAll(/(`+)(.+?)\1/g)].flatMap((m) => m[2].trim().split(/\s+/)).map((w) => Math.min(IDENT_MAX, textWidth(w, FONT.sm, 400, true) + rem(0.5)))
    const idents = [...t.matchAll(IDENT)].filter((m) => m[0].length >= 2).map((m) => Math.min(IDENT_MAX, textWidth(m[0], FONT.sm, weight)))
    if (whole <= UNBREAKABLE) return [whole, ...codes]
    const rest = t
      .split(/\s+/)
      .flatMap((w) => w.split(/(?<=[、。,，．:：;；!！?？)）」』】・/])|(?=[(（「『【])/))
      .map((w) => Math.min(UNBREAKABLE, textWidth(w, FONT.sm, weight)))
    return [...rest, ...codes, ...idents]
  })
  const cells = body.map((c) => plain(c, label).trim()).filter((c) => !EMPTY.test(c))
  // セルの左右の余白(px-3)と、測った幅と描いた幅のわずかな差の分を足す
  const pad = rem(1.5) + 2
  const num = cells.length > 0 && cells.every((c) => NUM.test(c))
  // 1行に収める幅には遊びを足す。数の列は桁をそろえる字形(tabular-nums)で測った幅より広がり、遊びがないと「円」だけが次の行に落ちる
  const min = Math.ceil(Math.max(0, ...words)) + pad
  // 1行に収める幅は、等幅で測ったコードの幅(最小の幅)を下回らない(地の文の字形で測るとコードの分だけ狭く、セルからはみ出す)
  // 記号だけの列(○×表)は中央にそろえる(列の見出しの下に記号が縦に並び、列ごとに読める)
  const mark = body.length > 0 && body.every((c) => Object.hasOwn(MARKS, c.trim()))
  // 画像だけの列(空のセルは数えない)。画像は列の中央に置き、同じ行の画像どうしは縦の中央で揃える
  const image = cells.length > 0 && body.every((c) => EMPTY.test(plain(c, label).trim()) || !!cellImage(c))
  return { min, max: Math.max(min, Math.ceil(max) + pad + (num ? rem(1) : rem(0.375))), num, mark, image }
}

/**
 * Markdown の表。置かれた枠の幅を測って列の幅を配り(columnWidths)、table-layout: fixed で組む。
 * 本文の中と、大きく見るオーバーレイでは枠の幅が違うので、置かれた所ごとに測る
 */
function MdTable({ rows, align = [], o }: { rows: string[][]; align?: TableAlign[]; o: InlineOpts }) {
  const { model } = useSpecData()
  const fonts = useFontsVersion()
  const [head, ...body] = rows
  const cols = useMemo(() => {
    // チップは ID ではなく、出る名前(とアイコンの分の空白)で測る。題を出さないチップは ID のまま
    const label = (id: string) => {
      const r = model.refs.get(id.trim())
      // 図(V-n)のチップは ID ではなく図の題を出すので、題で測る(ID で測ると列が細く配られ、チップが隣の列にはみ出す)
      if (r?.kind === "view") return `__${r.title ?? id}`
      return r && !inlineIdOnly(r) ? `__${r.label}` : id
    }
    const imageWidth = (path: string) => model.images[path]?.w ?? 0
    const fit = head.map((_, k) =>
      columnFit(
        [head[k], ...body.map((r) => r[k] ?? "")],
        body.map((r) => r[k] ?? ""),
        label,
        imageWidth,
      ),
    )
    // 画像の列どうしは同じ幅にする(画面のスクリーンショットを並べる表で、列ごとに画像の大きさが違うと比べにくい)。
    // 配り方(columnWidths)は中身の幅の比で配るので、取り分の目安を揃えれば同じ幅になる
    const widest = Math.max(0, ...fit.filter((c) => c.image).map((c) => c.max))
    return fit.map((c) => (c.image ? { ...c, max: widest } : c))
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, model, fonts])
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // 全列が1行に収まれば列の比率は変わらない。以降の伸縮は CSS に任せる。
    const natural = naturalTableWidth(cols)
    const measure = () => setWidth(Math.max(0, Math.min(natural, el.clientWidth - 2)))
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [cols])
  // 合計の行は太字にし、上に濃い線を引いて内訳の行と区切る(和が合うかは check が照らす)。
  // 区切りは合計の行の上の線で引く(border-collapse で前の行の下の細い線より太い方が勝つ)。合計の行には、最後の行の線を消す last:border-0 を付けない(上の線まで消える)
  const total = body.length > 1 && isTotalRow(body[body.length - 1])
  // 内訳表(合計の行のある表)は、本文の列いっぱいに広げず中身の幅にする(費目と数が離れると、どの行の数かを目で追いにくい)。入らなければほかの表と同じく配る
  const layout = width ? tableLayout(cols, width, total) : undefined
  const snug = !!layout?.snug
  const natural = layout?.natural ?? 0
  const widths = layout?.widths
  const tight = cols.map((c, k) => !!widths && widths[k] < c.min - 1)
  // 列の揃え。区切りの行に書いた揃え(:--- / :---: / ---:)を先に使い、なければ中身から決める(数は右、記号と画像は中央、ほかは左)
  const aligns = cols.map((c, k) => align[k] ?? (c.num ? "right" : c.mark || c.image ? "center" : "left"))
  // 左は既定の揃え(見出しは thead の text-left、本文は start)のままにする
  const ALIGN = { left: undefined, center: "text-center", right: "text-right" } as const
  return (
    // 枠は表を包む。内訳表を中身の幅にしたときは、枠も表の幅に縮める(枠だけ本文の列いっぱいに残ると、右に空いた箱に見える)
    <div ref={box}>
      <div className={cn("overflow-x-auto rounded-lg border border-line", snug && "w-fit")}>
        {/* data-cols: 画像の写しで、画像の幅に合わせて列を配り直すための目安(lib/capture の fitWide) */}
        <table
          data-snug={snug || undefined}
          data-cols={JSON.stringify({ total, cols: cols.map((c) => [c.min, c.max]) })}
          className={cn("border-collapse text-sm", snug ? "w-auto" : "w-full", widths && "table-fixed")}
          style={snug ? { width: Math.ceil(natural), maxWidth: "100%" } : undefined}
        >
          {/* 枠が縮むフレームでも、再計測前の列幅が横スクロールを生まないよう比率で渡す。 */}
          {widths && (
            <colgroup>
              {widths.map((w, k) => (
                <col key={k} style={{ width: `${(100 * w) / width}%` }} />
              ))}
            </colgroup>
          )}
          {/* 見出しの行は塗らず、medium の字と下の線1本で中身と分ける(塗りの面を増やさない) */}
          <thead className="text-left">
            <tr>
              {head.map((c, j) => (
                <th
                  key={j}
                  className={cn("border-b border-line px-3 py-2 font-medium", tight[j] && "px-1.5", ALIGN[aligns[j]])}
                  style={widths ? undefined : { minWidth: cols[j].min }}
                >
                  <Cell text={c} o={{ ...o, cell: true, tight: tight[j] }} head />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, j) => {
              // 画像のある行は、どのセルも縦の中央に揃える(高さの違う画像の中心が並び、行の頭の名前も画像の真ん中の高さに来る)。
              // 文だけの行は上に揃える(折り返した長い文と短い文の頭を揃えて読む)
              const middle = r.some((c) => !!cellImage(c))
              return (
                <tr
                  key={j}
                  data-total-row={(total && j === body.length - 1) || undefined}
                  className={total && j === body.length - 1 ? "border-t-2 border-t-ink font-semibold" : "border-b border-line last:border-0"}
                >
                  {head.map((_, k) => (
                    <td
                      key={k}
                      data-tight={tight[k] || undefined}
                      className={cn(
                        "px-3 py-2",
                        tight[k] && "px-1.5",
                        middle ? "align-middle" : "align-top",
                        ALIGN[aligns[k]],
                        cols[k].num && "tabular-nums",
                        shortItem(r[k] ?? ""),
                      )}
                    >
                      <Cell text={r[k] ?? ""} o={{ ...o, cell: true, tight: tight[k] }} />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/**
 * 表のセルが記号1つだけなら、色で読ませる(権限・設定・テストの網羅の表)。色だけに頼らず記号はそのまま。
 * ✓ はほとんどのセルにあるので目立たせない(緑は文書全体で「新規」の意味でもある)。色を付けるのは、読み落とせない例外の ✗ だけ。
 * △ は形で見分けられるので墨にする(琥珀は文書全体で「変更」の色で、△ に使うと「変更」と読める)
 */
const MARKS: Record<string, [string, string]> = {
  "✓": ["text-muted-foreground", "あり"],
  "✔": ["text-muted-foreground", "あり"],
  "○": ["text-muted-foreground", "あり"],
  "✗": ["text-err", "なし"],
  "×": ["text-err", "なし"],
  "△": ["text-ink", "一部"],
  // 当てはまらない所は灰色にする。✗ を「なし」と「拒否されて安全」の両方に使うと、安全な所まで赤く読めるため
  "—": ["text-faint", "当てはまらない"],
  "―": ["text-faint", "当てはまらない"],
  "–": ["text-faint", "当てはまらない"],
  "-": ["text-faint", "当てはまらない"],
}

// head: 見出しのセル。画像は描くが、状態のピルと記号の色は本文のセルだけ(見出しは列の名前なので文字のまま)
function Cell({ text, o, head }: { text: string; o: InlineOpts; head?: boolean }) {
  const image = cellImage(text)
  if (image) return <CellImage alt={image.alt} path={image.path} />
  if (head) return <>{inline(text, o)}</>
  // 再発防止策・対応の表の状態は、色つきのピルにする(どれが残っているかを一目で拾えるように)
  if (Object.hasOwn(TASK_STATUS, text.trim())) return <TaskPill status={text.trim() as TaskStatus} />
  const m = MARKS[text.trim()]
  if (!m) return <>{inline(text, o)}</>
  // 記号は読み上げで読み方が揺れるので、記号は読ませず、意味の言葉(「あり」など)を見えない文字で添える(role のない span の aria-label は読まれない)
  return (
    <>
      <span aria-hidden="true" data-cell-mark={m[1]} className={`text-base leading-none font-semibold ${m[0]}`}>
        {text.trim()}
      </span>
      <span className="sr-only">{m[1]}</span>
    </>
  )
}
