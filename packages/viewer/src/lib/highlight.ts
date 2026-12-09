import type { ThemedToken } from "shiki/core"
import { createCssVariablesTheme, createHighlighterCoreSync, type HighlighterCore, type LanguageRegistration } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"

/*
 * VS Code と同じ TextMate の文法で色付けする(shiki)。言語の決定と文法は CLI(publish/serve)が渡す:
 * そのスペックが参照するファイルの言語の文法だけがデータに入る(ビューアに文法を同梱すると HTML が重くなる)。
 * 書き出す HTML は1ファイルなので、WebAssembly を使わない JavaScript のエンジンにする。
 * 言語が決まらないファイルや文法のないデータ(開発中の同梱サンプルなど)は色なしで出す。
 */

/** パス → 言語 id(CLI が決める) */
const langs = new Map<string, string>()
/** まだハイライタに読み込んでいない文法(名前で重複を除く。serve では保存のたびに同じ文法が届く) */
const pending = new Map<string, LanguageRegistration>()

/** 読み込んだスペックの言語と文法を登録する。serve でスペックを切り替えると、ハイライタを作った後にも届く */
export function registerGrammars(paths: Record<string, string> | undefined, grammars: LanguageRegistration[] | undefined) {
  for (const [p, l] of Object.entries(paths ?? {})) langs.set(p, l)
  for (const g of grammars ?? []) pending.set(g.name, g)
}

/** 色は既存のトークンに割り当てる(テーマを持ち込まない。ライトとダークはトークン側で切り替わる) */
const THEME = createCssVariablesTheme({
  name: "devview",
  variableDefaults: {
    foreground: "var(--color-ink)",
    background: "transparent",
    "token-constant": "var(--color-mod)",
    "token-string": "var(--color-new)",
    "token-string-expression": "var(--color-new)",
    "token-comment": "var(--color-faint)",
    "token-keyword": "var(--color-primary)",
    "token-parameter": "var(--color-code-param)",
    "token-function": "var(--color-code-fn)",
    "token-punctuation": "var(--color-muted-foreground)",
    "token-link": "var(--color-primary)",
  },
})

// 文法の読み込みは最初にコードを出すときまで遅らせる(コードを見ないスペックでは起動を重くしない)。
// forgiving: JS の正規表現にそのまま変換できない書き方を含む文法でも、読み込みで失敗させない
let hl: HighlighterCore | undefined
function highlighter(): HighlighterCore {
  hl ??= createHighlighterCoreSync({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) })
  if (pending.size) {
    const loaded = new Set(hl.getLoadedLanguages())
    const fresh = [...pending.values()].filter((g) => !loaded.has(g.name))
    pending.clear()
    // 埋め込みの文法を先に並べてあるので、まとめて渡せば参照の順を気にしなくてよい
    if (fresh.length) hl.loadLanguageSync(fresh)
  }
  return hl
}

export type Token = Pick<ThemedToken, "content" | "color" | "fontStyle">

// 同じファイルを開き直すたびに色付けし直さない
const cache = new Map<string, Token[][]>()

/** コードを行ごとのトークンにする。複数行のコメントや文字列も正しく色が付くよう、まとめて色付けする */
export function highlightLines(text: string, path: string): Token[][] {
  const lang = langs.get(path)
  const key = `${lang}\0${text}`
  const hit = cache.get(key)
  if (hit) return hit
  let lines: Token[][]
  try {
    lines = lang ? highlighter().codeToTokensBase(text, { lang, theme: "devview" }) : plain(text)
  } catch {
    // 文法が読めない書き方でも、コードは色なしで出す
    lines = plain(text)
  }
  cache.set(key, lines)
  return lines
}

const plain = (text: string): Token[][] => text.split("\n").map((content) => [{ content }])

/** 差分の見出し(@@ -古い行,数 +新しい行,数 @@)の開始行。見出しでなければ undefined */
export function parseHunk(line: string): { old: number; new: number } | undefined {
  const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
  return m ? { old: Number(m[1]), new: Number(m[2]) } : undefined
}

/** unified 形式の差分から、新しいファイルで足された行の行番号を拾う(ファイル全体の表示で印を付ける) */
export function addedLines(diff: string | undefined): Set<number> {
  const out = new Set<number>()
  if (!diff) return out
  let n = 0
  for (const l of diff.split("\n")) {
    const h = parseHunk(l)
    if (h) n = h.new
    else if (l.startsWith("+")) out.add(n++)
    else if (!l.startsWith("-") && n) n++
  }
  return out
}
