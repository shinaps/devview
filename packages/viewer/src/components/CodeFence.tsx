import { fencePath } from "@shinaps/devview-schema"
import { Check, Copy } from "lucide-react"
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { copyText } from "../lib/clipboard"
import { useHighlight, type Token } from "../lib/highlight"
import { InCompare, InSlide } from "../lib/overlay"

/** 1行ずつ(行継続の \ を含めて1つのコマンド)コピーできる言語。console は行頭のプロンプト($ か %)の行だけをコマンドとみなす */
const SHELL = new Set(["sh", "bash", "shell", "zsh", "console", "shellsession"])
const CONSOLE = new Set(["console", "shellsession"])

/**
 * <1つ前の版> のような差し替える所を色で見せる言語。HTML・JSX・型引数(Array<string>)を書く言語では < > が普通の書き方なので入れない
 */
const PLACEHOLDER_LANGS = new Set(["", "text", "txt", "plaintext", ...SHELL, "yaml", "yml", "json", "jsonc", "toml", "ini", "env", "dotenv", "sql", "http", "conf"])
// < と > のすぐ内側が空白なら差し替える所ではない(シェルの「sort < a.txt > b.txt」のリダイレクト)
const PLACEHOLDER = /<[^\s<>](?:[^<>\n]*[^\s<>])?>/g

type Mark = Token & { ph?: boolean }

/** 行のトークンを、差し替える所の境目で切り、その中に印を付ける(文法によっては < と中身と > が別のトークンになるので、行の文字で探す) */
function markPlaceholders(tokens: Token[]): Mark[] {
  const line = tokens.map((t) => t.content).join("")
  const ranges = [...line.matchAll(PLACEHOLDER)].map((m) => [m.index, m.index + m[0].length] as const)
  if (!ranges.length) return tokens
  const out: Mark[] = []
  let pos = 0
  for (const t of tokens) {
    const end = pos + t.content.length
    const cuts = new Set([0, t.content.length])
    for (const [a, b] of ranges) for (const c of [a, b]) if (c > pos && c < end) cuts.add(c - pos)
    const cs = [...cuts].sort((x, y) => x - y)
    for (let k = 0; k < cs.length - 1; k++) {
      const at = pos + cs[k]
      const content = t.content.slice(cs[k], cs[k + 1])
      const ph = ranges.some(([a, b]) => at >= a && at < b)
      const prev = out.at(-1)
      // 差し替える所は1つの印にまとめる(トークンごとに切れていると、角の丸い地が途中で途切れる)。ただし隣り合う別の差し替える所とはつなげない
      if (ph && prev?.ph && !ranges.some(([a]) => a === at)) prev.content += content
      else out.push({ ...t, content, ph })
    }
    pos = end
  }
  return out
}

type Command = { from: number; to: number; text: string }

/**
 * シェルのコードを、コピーする単位のコマンドに分ける。空行とコメント(#)の行は飛ばし、行末が \ の行は次の行と1つのコマンドにする。
 * console では、プロンプト($ か %)で始まる行だけがコマンドで、ほかの行は出力なので飛ばす(プロンプトはコピーしない)。
 * ヒアドキュメント(<<EOF … EOF)は終わりの行までを1つのコマンドにする。for … do / if … then / 関数の { のように
 * 複数の行で1つになる書き方を含むコードは、行ごとに分けない(空を返す。1行目だけを貼ると、端末が続きを待って止まる)
 */
function shellCommands(lines: string[], prompt: boolean): Command[] {
  if (lines.some((l) => /\b(do|then|else)\s*$|[{(]\s*$|^\s*(done|fi|esac)\b/.test(l))) return []
  const out: Command[] = []
  for (let i = 0; i < lines.length; i++) {
    const first = lines[i]
    if (prompt ? !/^\s*[$%]\s?/.test(first) : !first.trim() || /^\s*#/.test(first)) continue
    const from = i
    const strip = (l: string) => (prompt ? l.replace(/^>\s?/, "") : l)
    const parts = [prompt ? first.replace(/^\s*[$%]\s?/, "") : first]
    while (/\\$/.test(lines[i]) && i + 1 < lines.length) parts.push(strip(lines[++i]))
    const tag = /<<-?\s*(['"]?)(\w+)\1/.exec(parts.join("\n"))?.[2]
    if (tag) while (i + 1 < lines.length && strip(lines[i]).trim() !== tag) parts.push(strip(lines[++i]))
    out.push({ from, to: i, text: parts.join("\n") })
  }
  return out
}

/** 折り返した続きの行を、その行の字下げより深く下げる字数(差分の折り返す表示と同じ) */
const WRAP_INDENT = 2

type Result = "ok" | "selected" | "ng"

/**
 * コピーする。クリップボードが使えない枠(サンドボックスの iframe など)では、コピーする所を選択して、キーで写せるようにする
 *(何も起きないと、写せたのか分からないまま貼り付けて間違える)
 */
async function copyOrSelect(text: string, select: () => void): Promise<Result> {
  if (await copyText(text)) return "ok"
  try {
    select()
    return "selected"
  } catch {
    return "ng"
  }
}

const isMac = () => /mac|iphone|ipad/i.test(navigator.userAgent)
const MESSAGE: Record<Result, () => string> = {
  ok: () => "コピーしました",
  selected: () => `選択しました。${isMac() ? "⌘" : "Ctrl+"}C でコピーできます`,
  ng: () => "コピーできませんでした",
}

/**
 * 文書の中のコード(```sh など)。右上に、いつも見えるコピーのボタンを置く(運用の手順では、コマンドを打ち写すと間違える)。
 * シェルのコードは、コマンドごとに左の印からも1つずつコピーできる。<…> の差し替える所は色で見せる
 */
export function CodeFence({ lang, text, label, highlight, compact }: { compact?: boolean; highlight?: [number, number]; lang: string; text: string; label?: ReactNode }) {
  const l = lang.toLowerCase()
  const { lines, busy } = useHighlight(text, fencePath(l))
  const raw = useMemo(() => text.split("\n"), [text])
  const shell = SHELL.has(l)
  const cmds = useMemo(() => (shell ? shellCommands(raw, CONSOLE.has(l)) : []), [shell, raw, l])
  const marks = PLACEHOLDER_LANGS.has(l)
  const code = useRef<HTMLElement>(null)
  // line: 1行(1コマンド)だけコピーしたときの、そのコマンドの最初の行。知らせはそのコマンドの最後の行の後ろに出す
  // (上の欄に出すと、全部をコピーしたと読み違える)。上の欄の知らせは、全部をコピーしたときだけ
  const [notice, setNotice] = useState<{ result: Result; line?: number }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  // 選ぶのは指定した行の範囲(行の印のボタンと、行番号の余白は選ばない)
  const selectRows = (from: number, to: number) => {
    const rows = code.current?.querySelectorAll<HTMLElement>("[data-code-line]")
    if (!rows?.[from] || !rows[to]) throw new Error("no rows")
    const range = document.createRange()
    range.setStart(rows[from], 0)
    range.setEnd(rows[to], rows[to].childNodes.length)
    const sel = getSelection()
    if (!sel) throw new Error("no selection")
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const copy = async (value: string, from: number, to: number, line?: number) => {
    const result = await copyOrSelect(value, () => selectRows(from, to))
    clearTimeout(timer.current)
    setNotice({ result, line })
    // 選択に倒したときは、キーを押すまで読めるよう長めに出す
    timer.current = setTimeout(() => setNotice(undefined), result === "ok" ? 1600 : 4000)
  }
  const whole = CONSOLE.has(l) ? cmds.map((c) => c.text).join("\n") : text
  const starts = new Map(cmds.map((c) => [c.from, c]))
  const lineNotice = notice?.line === undefined ? undefined : { at: starts.get(notice.line)?.to ?? notice.line, result: notice.result }
  // 前後の比較(compare)の中のコードは、単独のコードや差分(既定は折り返さない)と違い、いつも折り返し、続きの行を元の字下げより深く下げる。
  // 片側は本文の半分の幅しかなく、横に送る表示では1画面に入る字が少なすぎて読めず、行末が切れても気づけない。
  // 折り返しを切り替えるボタンも置かない(半分の幅の見出しに置く場所がなく、置いても横に送る表示は読めないため)。枠の中の枠にならないよう、外枠と「コピー」の行を付けず、
  // コピーのボタンはコードの右上に、指を載せたとき(とキーボードで選んだとき)だけ出す
  const inCompare = useContext(InCompare)
  const inSlide = useContext(InSlide)
  const wrap = compact || inSlide || inCompare || label !== undefined || !!highlight

  return (
    // 色が届くまでは配置中の印を付ける(表示の完了と画像は、色の付いた状態を待つ)
    <div
      data-code
      data-code-wrap={wrap || undefined}
      data-capture-busy={busy || undefined}
      className={cn("group/code relative overflow-hidden rounded-lg bg-soft", !inCompare && !compact && "border border-line", compact && "rounded-md")}
    >
      {/* 比べる表の中ではコードの右上に重ね、指を載せたときだけ出す */}
      <div
        className={cn(
          "flex items-center justify-end gap-2",
          compact
            ? "absolute top-0.5 right-0.5"
            : inCompare
              ? "absolute top-1 right-1 z-[1] rounded-md bg-soft opacity-0 group-hover/code:opacity-100 focus-within:opacity-100 has-[[data-copy-status]:not(:empty)]:opacity-100"
              : "min-h-9 border-b border-line py-1 pr-1 pl-3",
        )}
      >
        {label && <span className="mr-auto text-xs font-medium">{label}</span>}
        <span
          role="status"
          data-copy-status
          className={cn("text-sm", compact && (notice?.result === "ok" ? "sr-only" : "rounded bg-soft text-xs"), notice?.result === "ng" ? "text-err" : "text-muted-foreground")}
        >
          {notice?.line === undefined && notice && MESSAGE[notice.result]()}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="コピー"
          title={compact && lang ? `コピー（${lang}）` : "コピー"}
          data-copy-code
          className="size-7 text-muted-foreground hover:text-ink print:hidden"
          onClick={() => void copy(whole, 0, raw.length - 1)}
        >
          {notice?.result === "ok" && notice.line === undefined ? <Check aria-hidden="true" className="text-new" /> : <Copy aria-hidden="true" />}
        </Button>
      </div>
      <pre className={cn("py-3 pr-4 font-mono text-xs leading-5 [font-variant-ligatures:none]", !wrap && "overflow-x-auto", compact && "py-1.5 pr-9 leading-[1.125rem]")}>
        <code
          ref={code}
          className={cn("grid", shell ? (wrap ? "grid-cols-[2rem_minmax(0,1fr)]" : "grid-cols-[2rem_minmax(max-content,1fr)]") : "grid-cols-1 pl-4", compact && !shell && "pl-2.5")}
        >
          {lines.map((tokens, k) => {
            const cmd = starts.get(k)
            const done = notice?.result === "ok" && notice.line === k
            return (
              <FenceRow
                key={k}
                emphasized={highlight && k + 1 >= highlight[0] && k + 1 <= highlight[1]}
                wrap={wrap}
                tokens={marks ? markPlaceholders(tokens) : tokens}
                after={
                  lineNotice?.at === k ? (
                    <span role="status" data-copy-line-status className={cn("font-sans text-xs select-none", lineNotice.result === "ng" ? "text-err" : "text-muted-foreground")}>
                      {MESSAGE[lineNotice.result]()}
                    </span>
                  ) : undefined
                }
              >
                {shell && (
                  <span className="flex justify-center select-none">
                    {cmd && (
                      <button
                        type="button"
                        data-copy-line={k}
                        aria-label={`${k + 1}行目のコマンドをコピー`}
                        title="このコマンドをコピー"
                        className="grid size-5 cursor-pointer place-items-center rounded-sm text-faint print:invisible hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-primary [&_svg]:size-3.5"
                        onClick={() => void copy(cmd.text, cmd.from, cmd.to, k)}
                      >
                        {done ? <Check aria-hidden="true" className="text-new" /> : <Copy aria-hidden="true" />}
                      </button>
                    )}
                  </span>
                )}
              </FenceRow>
            )
          })}
        </code>
      </pre>
    </div>
  )
}

/**
 * コードの1行。children は左の印(シェルのとき)。after は行の後ろに添える知らせ(行のコピー)。
 * after は data-code-line の外に置く(コピーできない枠では行の範囲を選択して写させるので、中に置くと知らせの文まで写る)。
 * fontStyle は shiki のビット(1: 斜体, 2: 太字)
 */
/** 行の頭の n 字を除いたトークン */
function dropLead(tokens: Mark[], n: number): Mark[] {
  const out: Mark[] = []
  for (const t of tokens) {
    const cut = Math.min(n, t.content.length)
    n -= cut
    if (cut < t.content.length || cut === 0) out.push({ ...t, content: t.content.slice(cut) })
  }
  return out
}

function FenceRow({ tokens, after, wrap, children, emphasized }: { emphasized?: boolean; tokens: Mark[]; after?: ReactNode; wrap?: boolean; children?: ReactNode }) {
  // 折り返すときは、行の頭の字下げを字ではなく左の余白で付ける(字のまま置くと、続きの行が字下げの位置にそろわない)
  const lead = wrap ? (/^[ \t]*/.exec(tokens.map((t) => t.content).join(""))?.[0].length ?? 0) : 0
  const shown = dropLead(tokens, lead)
  const line = (
    <span
      data-code-line
      data-emphasis={emphasized || undefined}
      className={cn(wrap ? "block min-w-0 whitespace-pre-wrap wrap-anywhere" : "whitespace-pre", emphasized && "w-full bg-code-fn/10 font-semibold")}
      style={wrap ? { paddingLeft: `${Math.min(lead, 24) + WRAP_INDENT}ch`, textIndent: `-${WRAP_INDENT}ch` } : undefined}
    >
      {shown.map((t, i) => (
        <span
          key={i}
          data-placeholder={t.ph || undefined}
          // 差し替える所は、地の色と太さでも分ける(色だけに頼らない)
          className={t.ph ? "rounded-sm bg-mod/16 font-semibold text-mod" : undefined}
          style={
            t.ph ? undefined : { color: t.color, fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : undefined, fontWeight: t.fontStyle && t.fontStyle & 2 ? 600 : undefined }
          }
        >
          {t.content}
        </span>
      ))}
      {!shown.some((t) => t.content) && " "}
    </span>
  )
  return (
    <>
      {children}
      {/* 知らせのあるなしで入れ物を変えない(変えると行の要素が作り直され、コピーできない枠で選んだ範囲が消える) */}
      <span className={cn("flex items-center gap-3", wrap ? "min-h-5 min-w-0" : "h-5")}>
        {line}
        {after}
      </span>
    </>
  )
}
