import { BadgeAlert, Check, CircleAlert, Info, Lightbulb, TriangleAlert, type LucideIcon } from "lucide-react"
import { Fragment, type ReactNode } from "react"
import { FONT, rem, textWidth } from "@/lib/measure"
import { cn, reveal } from "@/lib/utils"
import { Expand } from "./Expand"
import { useSpecData } from "../lib/store"
import { RefChip, RowId } from "./parts"

/**
 * 文書の地の文を描く、小さな Markdown。エージェントが書いた文をそのまま HTML にしないよう、要る書き方だけを React で組む。
 * 見出し(# 〜 ###)・段落・箇条書き(- と 1.)・チェックリスト(- [ ] / - [x])・引用(>)・囲み(> [!NOTE] など)・表(| a | b |)・区切り線(---)と、
 * 行の中の `コード`・**強調**・[文](https://… か #要素ID)・[[要素ID]](その要素へのチップ)だけを扱う。ほかはそのまま文字で出す
 */
export function Markdown({ text, inline: only }: { text: string; inline?: boolean }) {
  // inline: 段落にせず行の中の書き方だけを使う(時系列の出来事など、1行の文に)
  return <>{only ? inline(text) : blocks(text.split("\n"))}</>
}

type Para = { kind: "p" | "quote"; lines: string[] } | { kind: "h"; level: number; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "hr" } | { kind: "table"; rows: string[][] }

// 表のセル。\| はセルの区切りではなく、文字の | として出す
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim())

function parse(lines: string[]): Para[] {
  const out: Para[] = []
  for (const raw of lines) {
    const line = raw.trimEnd()
    const last = out.at(-1)
    const h = /^(#{1,3})\s+(.*)$/.exec(line)
    const ul = /^\s*[-*]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    const row = /^\s*\|.*\|\s*$/.test(line)
    if (!line.trim()) out.push({ kind: "p", lines: [] })
    // 表。2行目の |---|---| は区切りなので行にしない
    else if (row) {
      if (/^[\s|:-]+$/.test(line)) continue
      if (last?.kind === "table") last.rows.push(cells(line))
      else out.push({ kind: "table", rows: [cells(line)] })
    }
    else if (h) out.push({ kind: "h", level: h[1].length, text: h[2] })
    else if (/^(-{3,}|\*{3,})$/.test(line.trim())) out.push({ kind: "hr" })
    else if (ul) {
      if (last?.kind === "ul") last.items.push(ul[1])
      else out.push({ kind: "ul", items: [ul[1]] })
    } else if (ol) {
      if (last?.kind === "ol") last.items.push(ol[1])
      else out.push({ kind: "ol", items: [ol[1]] })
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

const ALERTS: Record<string, { label: string; icon: LucideIcon; className: string }> = {
  NOTE: { label: "メモ", icon: Info, className: "border-line bg-soft" },
  TIP: { label: "ヒント", icon: Lightbulb, className: "border-[color-mix(in_srgb,var(--color-new)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-new)_7%,transparent)] [&>svg]:text-new" },
  // 問いのアイコン・アクセント色(未決事項の部品の見た目)にしない。基準や決まりを目立たせるのにも使われ、問いの色だと判断を求められていると読み違える。
  // 感嘆符と、どの種類の色でもない濃い地の色の枠にする
  IMPORTANT: { label: "決めてほしいこと", icon: BadgeAlert, className: "border-[color-mix(in_srgb,var(--color-ink)_45%,transparent)] bg-soft [&>svg]:text-ink" },
  WARNING: { label: "注意", icon: TriangleAlert, className: "border-[color-mix(in_srgb,var(--color-mod)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-mod)_8%,transparent)] [&>svg]:text-mod" },
  CAUTION: { label: "危険", icon: CircleAlert, className: "border-[color-mix(in_srgb,var(--color-err)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-err)_7%,transparent)] [&>svg]:text-err" },
}

const H_CLASS = ["", "mt-10 mb-3 text-lg font-semibold tracking-[-0.01em] first:mt-0", "mt-8 mb-2.5 text-base font-semibold first:mt-0", "mt-6 mb-2 text-sm font-semibold first:mt-0"]

function blocks(lines: string[]): ReactNode[] {
  return parse(lines).map((p, i) => {
    switch (p.kind) {
      case "h": {
        const Tag = (["h2", "h3", "h4"] as const)[p.level - 1]
        return (
          <Tag key={i} data-heading className={cn(H_CLASS[p.level], "scroll-mt-6")}>
            {inline(p.text)}
          </Tag>
        )
      }
      case "hr":
        return <hr key={i} className="my-8 border-line" />
      case "table": {
        const [head, ...body] = p.rows
        const cols = head.map((_, k) => columnFit([head[k], ...body.map((r) => r[k] ?? "")], body.map((r) => r[k] ?? "")))
        const table = (
            <table className="w-full border-collapse text-sm">
              <thead className="bg-soft text-left">
                <tr>
                  {head.map((c, j) => (
                    <th key={j} className={cn("border-b border-line px-3 py-2 font-medium", cols[j].num && "text-right")} style={{ minWidth: cols[j].min }}>
                      {inline(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, j) => (
                  <tr key={j} className="border-b border-line last:border-0">
                    {head.map((_, k) => (
                      <td key={k} className={cn("px-3 py-2 align-top", cols[k].num && "text-right tabular-nums")}>
                        <Cell text={r[k] ?? ""} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
        )
        return (
          // 右上のボタンで、画面いっぱいのオーバーレイで大きく見る(横に長い表も全部見える)
          <div key={i} data-table className="group/part relative my-4 rounded-lg border border-line">
            <div className="overflow-x-auto rounded-lg">{table}</div>
            <Expand label="表">
              <div className="overflow-x-auto rounded-lg border border-line">{table}</div>
            </Expand>
          </div>
        )
      }
      case "ul":
      case "ol": {
        const Tag = p.kind
        return (
          <Tag key={i} className={`my-3 grid gap-1.5 pl-5 ${p.kind === "ul" ? "list-disc" : "list-decimal"} marker:text-faint`}>
            {p.items.map((x, j) => {
              // チェックリストの項目は、行頭の点の代わりに四角を出す(手順の確認などに使う)
              const task = /^\[([ xX])\]\s+(.*)$/.exec(x)
              if (!task) return (
                <li key={j} className="pl-1">
                  {inline(x)}
                </li>
              )
              const done = task[1] !== " "
              return (
                <li key={j} className="-ml-5 flex list-none items-start gap-2">
                  <span className={cn("mt-1 grid size-4 flex-none place-items-center rounded border", done ? "border-primary bg-primary text-white" : "border-line-2 bg-panel")} aria-label={done ? "済み" : "未"}>
                    {done && <Check strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <span className={cn(done && "text-muted-foreground")}>{inline(task[2])}</span>
                </li>
              )
            })}
          </Tag>
        )
      }
      case "quote": {
        // GitHub と同じ囲みの書き方(> [!NOTE] など)。種類で色とアイコンを変える
        // 「> [!IMPORTANT] 戻す基準」のように種類の後ろに見出しを書けば、既定の見出しの代わりにそのまま出す
        //(決まりや基準を目立たせたいだけの囲みに「決めてほしいこと」と出ると、判断を求められていると読み違える)
        const alert = /^\[!(\w+)\]\s*(.*)$/.exec(p.lines[0] ?? "")
        const A = alert && ALERTS[alert[1].toUpperCase()]
        if (A) {
          const label = alert[2].trim() || A.label
          // 1行目に囲みの見出しと同じ言葉(「決めてほしいこと」など)を書いた文書は多い。二重に出さないよう落とす
          const body = p.lines.slice(1)
          const same = (l: string) => l.replace(/[*:：。\s]/g, "") === label.replace(/[*:：。\s]/g, "")
          while (body.length && !body[0].trim()) body.shift()
          if (body.length && same(body[0])) body.shift()
          return (
            <div key={i} data-alert className={cn("my-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-lg border px-3.5 py-2.5", A.className)}>
              <A.icon aria-hidden="true" className="mt-1" />
              <div>
                <span className="block text-xs font-semibold">{inline(label)}</span>
                {/* 囲みの中も箇条書き・段落を描く(1段落に詰めると、決めてほしい項目が読み分けられない) */}
                <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">{blocks(body)}</div>
              </div>
            </div>
          )
        }
        return (
          <blockquote key={i} className="my-4 border-l-2 border-primary/50 bg-primary-soft/50 py-1.5 pr-3 pl-3.5">
            {inline(joinLines(p.lines))}
          </blockquote>
        )
      }
      default:
        return (
          <p key={i} className="my-3">
            {inline(joinLines(p.lines))}
          </p>
        )
    }
  })
}

/** 行の中の書き方。長い一致から順に試し、合わないところは文字のまま出す */
// コードは CommonMark と同じく、同じ数のバッククォートで囲む(`` ```diff `` のように、中にバッククォートを含められる)
const INLINE = /(`+)(.+?)(?<!`)\1(?!`)|\*\*([^*]+)\*\*|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)/g

function inline(text: string): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const [all, , rawCode, strong, ref, label, href] = m
    // 囲みの内側の空白1つずつは、バッククォートと中身を離すためのものなので外す
    const code = rawCode && /^ .* $/.test(rawCode) && rawCode.trim() ? rawCode.slice(1, -1) : rawCode
    const k = m.index
    if (code) out.push(<code key={k} className="rounded bg-soft px-1 py-0.5 font-mono wrap-anywhere">{code}</code>)
    else if (strong) out.push(<strong key={k} className="font-semibold">{inline(strong)}</strong>)
    else if (ref) {
      // チップの直後の閉じ括弧・句読点と直前の開き括弧は、チップと一緒に改行する
      //(チップは1つの箱なので前後で行が切れ、「)」や「、」が次の行の頭に、「(」が前の行の終わりに残る)
      const tail = /^[)）\]］」』】〕〉》、。，．,.!！?？:：;；]+/.exec(text.slice(m.index + all.length))?.[0] ?? ""
      const before = out.at(-1)
      const head = (typeof before === "string" && /[(（[［「『【〔〈《]+$/.exec(before)?.[0]) || ""
      if (head) out[out.length - 1] = (before as string).slice(0, -head.length)
      out.push(
        tail || head ? (
          <span key={k} className="whitespace-nowrap">
            {head}
            <InlineRef id={ref.trim()} />
            {tail}
          </span>
        ) : (
          <InlineRef key={k} id={ref.trim()} />
        ),
      )
      at = m.index + all.length + tail.length
      continue
    }
    // 外へのリンクは http(s) だけ、中は #要素ID だけ(書き手はエージェントなので、それ以外の形は文字のまま出す)
    else if (label && /^(https?:\/\/|#)/.test(href))
      out.push(
        <a key={k} href={href} className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary" {...(href.startsWith("#") ? {} : { target: "_blank", rel: "noreferrer" })}>
          {label}
        </a>,
      )
    else out.push(all)
    at = m.index + all.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out.map((x, i) => (typeof x === "string" ? <Fragment key={`t${i}`}>{x}</Fragment> : x))
}

/**
 * [[ID]] のチップ。要素なら、部品と同じチップ(ホバーで概要、押すと文書の中のその要素へ移る)。
 * 見るべき所(R-n)は要素ではなく文書の中のカードなので、押すとそのカードまで送る
 */
function InlineRef({ id }: { id: string }) {
  const { model } = useSpecData()
  const focus = model.spec.review?.focus.find((f) => f.id === id)
  // 文の中では、題が長い要素(問い・影響など)は ID だけにする(題を全部出すと、文の途中に大きな箱が挟まり文が読めない。題はホバーで出る)
  const long = (model.refs.get(id)?.title?.length ?? 0) > 16
  if (!focus)
    return (
      <span data-inline-ref className="inline-flex align-middle">
        <RefChip id={id} idOnly={long} />
      </span>
    )
  return (
    <button
      type="button"
      data-inline-ref
      title={focus.title}
      className="inline-flex h-6 cursor-pointer items-center rounded-md border border-line bg-panel px-1.5 align-middle hover:bg-hover"
      onClick={() => reveal(document.querySelector(`[data-ref="${CSS.escape(id)}"]`), "center")}
    >
      <RowId>{id}</RowId>
    </button>
  )
}

/** セルの Markdown から、画面に出る文字だけを取り出す(列の幅を測るため。チップは ID の幅で数える) */
const plain = (md: string) =>
  md
    .replace(/(`+)(.+?)\1/g, "$2")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")

/** 数・金額だけのセル(「約 2,100万円」「1.8s」「12%」など)。こうしたセルだけの列は右に揃え、桁を縦に読ませる */
const NUM = /^(約|〜|~|≈|±)?\s*[+\-−]?[¥$€£]?\s*\d[\d,]*(\.\d+)?\s*(万|億|千|百万)?\s*(円|ドル|%|％|ms|s|秒|分|時間|日|件|人|個|回|倍|[KMGT]i?B)?$/
const EMPTY = /^[-—–ー]?$/

/** 1つのまとまりとして折らないセルの幅の上限。これより長い語・文は、列が狭ければ途中で折る(表が本文の列より極端に広がらないように) */
const UNBREAKABLE = rem(10)

/**
 * 列の最小の幅と、右揃えにするか。最小の幅は、列の中のいちばん長い語(空白で区切り、句読点・括弧の後ろでも区切る)の幅。
 * 短いセル(「対応中」「12-23」「pg_bigm を足す」)はセル全体を1語とみなす。
 * 日本語は1文字ごとに折れるので、何もしないと長い説明の列に幅を取られ、短い列が「対応/中」のように1〜2文字ずつ折れる
 */
function columnFit(all: string[], body: string[]) {
  const words = all.flatMap((c, i) => {
    const t = plain(c).trim()
    const weight = i === 0 ? 500 : 400
    const whole = textWidth(t, FONT.sm, weight)
    if (whole <= UNBREAKABLE) return [whole]
    return t.split(/\s+/).flatMap((w) => w.split(/(?<=[、。,，．:：;；!！?？)）」』】・/])|(?=[(（「『【])/)).map((w) => Math.min(UNBREAKABLE, textWidth(w, FONT.sm, weight)))
  })
  const cells = body.map((c) => plain(c).trim()).filter((c) => !EMPTY.test(c))
  // セルの左右の余白(px-3)と、測った幅と描いた幅のわずかな差の分を足す
  return { min: Math.ceil(Math.max(0, ...words)) + rem(1.5) + 2, num: cells.length > 0 && cells.every((c) => NUM.test(c)) }
}

/** 表のセルが記号1つだけなら、色を付けて目立たせる(権限・設定・テストの網羅の表を、色で一目に読めるように。色だけに頼らず記号はそのまま) */
const MARKS: Record<string, [string, string]> = {
  "✓": ["text-new", "あり"],
  "✔": ["text-new", "あり"],
  "○": ["text-new", "あり"],
  "✗": ["text-err", "なし"],
  "×": ["text-err", "なし"],
  "△": ["text-mod", "一部"],
}

function Cell({ text }: { text: string }) {
  const m = MARKS[text.trim()]
  if (!m) return <>{inline(text)}</>
  return (
    <span aria-label={m[1]} className={`text-base leading-none font-semibold ${m[0]}`}>
      {text.trim()}
    </span>
  )
}
