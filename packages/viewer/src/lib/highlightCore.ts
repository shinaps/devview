import { createCssVariablesTheme, createHighlighterCoreSync, type HighlighterCore, type LanguageRegistration } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"

/*
 * 色付けの本体。画面(lib/highlight。Worker を使えないとき)と、色付けの Worker(highlight.worker)が同じものを使う。
 * VS Code と同じ TextMate の文法で色付けする(shiki)。書き出す HTML は1ファイルなので、WebAssembly を使わない JavaScript のエンジンにする。
 */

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
    // キーワードは墨(色相のある主色を持たない)。色は文字列・定数・関数・引数で付ける
    "token-keyword": "var(--color-ink)",
    "token-parameter": "var(--color-code-param)",
    "token-function": "var(--color-code-fn)",
    "token-punctuation": "var(--color-muted-foreground)",
    "token-link": "var(--color-ink)",
  },
})

// SQL は関数のない短い文でも、操作と列名を見分けられるようにする。
THEME.tokenColors?.push({ scope: "source.sql keyword", settings: { foreground: "var(--color-code-fn)" } })

/** 1行のトークン。色と字の形だけを持つ(Worker から受け取るときに、ほかの欄を写さない) */
export type Token = { content: string; color?: string; fontStyle?: number }

/**
 * 文法を読み込み、コードを行ごとのトークンにする色付け器を作る。文法は届いた分だけ足す。
 * forgiving: JS の正規表現にそのまま変換できない書き方を含む文法でも、読み込みで失敗させない
 */
export function tokenizer() {
  let hl: HighlighterCore | undefined
  const grammars = new Map<string, LanguageRegistration>()
  return {
    add(gs: LanguageRegistration[]) {
      for (const g of gs) grammars.set(g.name, g)
    },
    /** 届いた文法(名前で重複を除く。serve では保存のたびに同じ文法が届く) */
    grammars: () => [...grammars.values()],
    /** 文法が読めない書き方でも、コードは色なしで出す */
    tokens(text: string, lang: string): Token[][] {
      try {
        hl ??= createHighlighterCoreSync({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) })
        const loaded = new Set(hl.getLoadedLanguages())
        // 埋め込みの文法を先に並べてあるので、まとめて渡せば参照の順を気にしなくてよい
        const fresh = [...grammars.values()].filter((g) => !loaded.has(g.name))
        if (fresh.length) hl.loadLanguageSync(fresh)
        return hl.codeToTokensBase(text, { lang, theme: "devview" }).map((line) => line.map(({ content, color, fontStyle }) => ({ content, color, fontStyle })))
      } catch {
        return plain(text)
      }
    },
  }
}

export const plain = (text: string): Token[][] => text.split("\n").map((content) => [{ content }])
