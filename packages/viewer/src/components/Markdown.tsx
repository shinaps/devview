import { BadgeAlert, Check, CircleAlert, Info, Lightbulb, TriangleAlert, type LucideIcon } from "lucide-react"
import { Fragment, useMemo, type ReactNode } from "react"
import { FONT, rem, textWidth } from "@/lib/measure"
import { cn, reveal } from "@/lib/utils"
import { Expand } from "./Expand"
import { useSpecData } from "../lib/store"
import { inlineChipClass, RefChip, TASK_STATUS, TaskPill, type TaskStatus } from "./parts"

/**
 * 文書の地の文を描く、小さな Markdown。エージェントが書いた文をそのまま HTML にしないよう、要る書き方だけを React で組む。
 * 見出し(# 〜 ###)・段落・箇条書き(- と 1.)・チェックリスト(- [ ] / - [x])・引用(>)・囲み(> [!NOTE] など)・表(| a | b |)・区切り線(---)と、
 * 行の中の `コード`・**強調**・[文](https://… か #要素ID)・[[要素ID]](その要素へのチップ)だけを扱う。ほかはそのまま文字で出す
 */
export function Markdown({ text, inline: only, doc, data }: { text: string; inline?: boolean; doc?: boolean; data?: boolean }) {
  // inline: 段落にせず行の中の書き方だけを使う(時系列の出来事など、1行の文に)
  // doc: 文書そのものの地の文。見出しに目次の送り先の印(data-heading)を付けるのはこのときだけ
  //(囲み・比較・部品の説明の中の見出しにまで付けると、目次の項目と本文の見出しの並びがずれ、目次を押すと別の見出しへ送られる)
  // data: データの文を組み込んだ Markdown(手順の must の注意など)。[[ ]] のない ID もチップにする(Prose と同じ)
  const ids = useBareIds()
  const o = { doc, ids: data ? ids : undefined }
  return <>{only ? inline(text, o) : blocks(text.split("\n"), o)}</>
}

/** 文書の中の要素の ID のうち、データの文から自動でチップにするもの(D-1・I-4 のような「英大文字-数字」の形だけ。部品の ID の api・db などは普通の語と区別できない) */
const BARE_ID = /^[A-Z]+-\d+$/

/**
 * データ(json)に書いた文(判断の理由・案の長所と短所・説明など)。文書の地の文と同じ行の中の書き方に加え、
 * [[ ]] で囲まずに書いた要素の ID も、その文書に実在すればチップにする(エージェントはデータの文に ID をそのまま書くことが多く、
 * 文書の地の文の [[I-4]] だけがチップになると、同じ ID が所によって押せたり押せなかったりする)。
 * 文書の地の文には使わない(書き手が [[ ]] で選んだ所だけをチップにする)
 */
export function Prose({ text }: { text: string }) {
  return <>{inline(text, { ids: useBareIds() })}</>
}

function useBareIds() {
  const { model } = useSpecData()
  return useMemo(() => new Set([...model.refs.keys(), ...(model.spec.review?.focus.map((f) => f.id) ?? [])].filter((id) => BARE_ID.test(id))), [model])
}

type InlineOpts = { doc?: boolean; ids?: Set<string> }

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

/**
 * 見出しの大きさ・太さ・余白。## は本文(text-base)よりはっきり大きく(1.3倍以上)、上を広く空けて節の切れ目を見せる
 * (本文とほぼ同じ大きさだと、長い文書で区切りが目立たず、今どの話か見失う)。### はその下の段。
 * # は文書の題(h1)の下に置かれるので、題より大きくしない
 */
const H_CLASS = ["", "mt-16 mb-4 text-xl font-bold tracking-[-0.02em]", "mt-14 mb-4 text-h2 font-bold tracking-[-0.015em]", "mt-9 mb-2.5 text-lg font-semibold tracking-[-0.01em]"]

/**
 * 文書の見出し(# 〜 ###)。目次の項目に対応する見出しには data-heading を付ける(目次はその並びで送り先を決める)。
 * ビューアが自動で足す節(冒頭の未決事項・終わりの前提)の見出しもこれで描き、書き手の見出しと同じ見た目にする
 */
export function Heading({ level, toc, children, ...rest }: { level: number; toc?: boolean; children: ReactNode; [k: `data-${string}`]: string | undefined }) {
  const Tag = (["h2", "h3", "h4"] as const)[level - 1]
  return (
    <Tag data-heading={toc ? "" : undefined} data-level={level} className={cn(H_CLASS[level], "scroll-mt-6 first:mt-0")} {...rest}>
      {children}
    </Tag>
  )
}

function blocks(lines: string[], o: InlineOpts = {}): ReactNode[] {
  return parse(lines).map((p, i) => {
    switch (p.kind) {
      case "h":
        return (
          <Heading key={i} level={p.level} toc={o.doc}>
            {inline(p.text, o)}
          </Heading>
        )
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
                      {inline(c, o)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, j) => (
                  <tr key={j} className="border-b border-line last:border-0">
                    {head.map((_, k) => (
                      <td key={k} className={cn("px-3 py-2 align-top", cols[k].num && "text-right tabular-nums")}>
                        <Cell text={r[k] ?? ""} o={o} />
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
                  {inline(x, o)}
                </li>
              )
              const done = task[1] !== " "
              return (
                <li key={j} className="-ml-5 flex list-none items-start gap-2">
                  <span className={cn("mt-1 grid size-4 flex-none place-items-center rounded border", done ? "border-primary bg-primary text-white" : "border-line-2 bg-panel")} aria-label={done ? "済み" : "未"}>
                    {done && <Check strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <span className={cn(done && "text-muted-foreground")}>{inline(task[2], o)}</span>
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
                <span className="block text-xs font-semibold">{inline(label, o)}</span>
                {/* 囲みの中も箇条書き・段落を描く(1段落に詰めると、決めてほしい項目が読み分けられない) */}
                <div className="[&>:first-child]:mt-1 [&>:last-child]:mb-0">{blocks(body, { ids: o.ids })}</div>
              </div>
            </div>
          )
        }
        return (
          <blockquote key={i} className="my-4 border-l-2 border-primary/50 bg-primary-soft/50 py-1.5 pr-3 pl-3.5">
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
const INLINE = /(`+)(.+?)(?<!`)\1(?!`)|\*\*([^*]+)\*\*|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w-])([A-Z]+-\d+)(?![\w-])/g
const OPEN = /[(（[［「『【〔〈《]+$/
const CLOSE = /^[)）\]］」』】〕〉》、。，．,.!！?？:：;；]+/
// チップの前の1文字。閉じ括弧・句読点・空白の後ろはもともと改行してよい所なので取らない
const LEAD = /[^\s)）\]］」』】〕〉》、。，．,.!！?？:：;；]$/

function inline(text: string, opts: InlineOpts = {}): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const [all, , rawCode, strong, bracketed, label, href, bare] = m
    const ref = bracketed ?? (bare && opts.ids?.has(bare) ? bare : undefined)
    // 囲みの内側の空白1つずつは、バッククォートと中身を離すためのものなので外す
    const code = rawCode && /^ .* $/.test(rawCode) && rawCode.trim() ? rawCode.slice(1, -1) : rawCode
    const k = m.index
    if (code) out.push(<code key={k} className="rounded bg-soft px-1 py-0.5 font-mono wrap-anywhere">{code}</code>)
    else if (strong) out.push(<strong key={k} className="font-semibold">{inline(strong, opts)}</strong>)
    else if (ref) {
      // チップの直後の閉じ括弧・句読点と、直前の開き括弧とその前の1文字は、チップと一緒に改行する
      //(チップは1つの箱なので前後で行が切れ、「)」や「、」が次の行の頭に、「(」が前の行の終わりに残る。
      // 開き括弧の前でも切れると、表の狭いセルで「(Q-3)」だけが前の語から離れて次の行に落ちる)
      const tail = CLOSE.exec(text.slice(m.index + all.length))?.[0] ?? ""
      const before = out.at(-1)
      const open = (typeof before === "string" && OPEN.exec(before)?.[0]) || ""
      const lead = typeof before === "string" ? (LEAD.exec(before.slice(0, before.length - open.length))?.[0] ?? "") : ""
      const head = lead + open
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
 * 文の中のチップ。要素なら、部品と同じ行き先のチップ(ホバーで概要、押すと文書の中のその要素へ移る)を、行の高さに収まる細い札で出す。
 * 見るべき所(R-n)は要素ではなく文書の中のカードなので、押すとそのカードまで送る
 */
function InlineRef({ id }: { id: string }) {
  const { model } = useSpecData()
  const focus = model.spec.review?.focus.find((f) => f.id === id)
  if (!focus)
    return (
      <span data-inline-ref className="inline">
        <RefChip id={id} inline />
      </span>
    )
  return (
    <button type="button" data-inline-ref title={focus.title} className={inlineChipClass} onClick={() => reveal(document.querySelector(`[data-ref="${CSS.escape(id)}"]`), "center")}>
      {id}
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

function Cell({ text, o }: { text: string; o: InlineOpts }) {
  // 再発防止策・対応の表の状態は、色つきのピルにする(どれが残っているかを一目で拾えるように)
  if (Object.hasOwn(TASK_STATUS, text.trim())) return <TaskPill status={text.trim() as TaskStatus} />
  const m = MARKS[text.trim()]
  if (!m) return <>{inline(text, o)}</>
  return (
    <span aria-label={m[1]} className={`text-base leading-none font-semibold ${m[0]}`}>
      {text.trim()}
    </span>
  )
}
