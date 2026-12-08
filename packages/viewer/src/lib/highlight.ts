import type { ThemedToken } from "shiki/core"
import { createCssVariablesTheme, createHighlighterCoreSync, type HighlighterCore } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
import css from "@shikijs/langs/css"
import dockerfile from "@shikijs/langs/dockerfile"
import go from "@shikijs/langs/go"
import hcl from "@shikijs/langs/hcl"
import java from "@shikijs/langs/java"
import json from "@shikijs/langs/json"
import kotlin from "@shikijs/langs/kotlin"
import markdown from "@shikijs/langs/markdown"
import python from "@shikijs/langs/python"
import rust from "@shikijs/langs/rust"
import shellscript from "@shikijs/langs/shellscript"
import sql from "@shikijs/langs/sql"
import swift from "@shikijs/langs/swift"
import terraform from "@shikijs/langs/terraform"
import toml from "@shikijs/langs/toml"
import tsx from "@shikijs/langs/tsx"
import typescript from "@shikijs/langs/typescript"
import xml from "@shikijs/langs/xml"
import yaml from "@shikijs/langs/yaml"

/*
 * VS Code と同じ TextMate の文法で色付けする(shiki)。書き出す HTML は1ファイルなので、
 * WebAssembly を使わない JavaScript のエンジンにし、文法もよく見る言語だけを入れて大きさを抑える。
 * JavaScript は TypeScript の文法で、HTML は XML の文法で読む(どちらも別の文法が大きく、見た目はほぼ変わらない)。
 */
const LANGS = [css, dockerfile, go, hcl, java, json, kotlin, markdown, python, rust, shellscript, sql, swift, terraform, toml, tsx, typescript, xml, yaml]

const BY_EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", js: "typescript", mjs: "typescript", cjs: "typescript",
  tsx: "tsx", jsx: "tsx", json: "json", jsonc: "json", css: "css", scss: "css",
  html: "xml", xml: "xml", svg: "xml", vue: "xml", plist: "xml",
  md: "markdown", mdx: "markdown", yml: "yaml", yaml: "yaml", toml: "toml",
  sh: "shellscript", bash: "shellscript", zsh: "shellscript", py: "python", go: "go", rs: "rust",
  java: "java", kt: "kotlin", kts: "kotlin", swift: "swift", sql: "sql",
  tf: "terraform", tfvars: "terraform", hcl: "hcl",
}

export function langFor(path: string): string | undefined {
  const name = path.split("/").pop() ?? ""
  if (name === "Dockerfile") return "dockerfile"
  if (name.startsWith(".env")) return "shellscript"
  return BY_EXT[name.split(".").pop()?.toLowerCase() ?? ""]
}

/** 色は既存のトークンに割り当てる(テーマを持ち込まない。ライトとダークはトークン側で切り替わる) */
const THEME = createCssVariablesTheme({
  name: "specview",
  variableDefaults: {
    foreground: "var(--color-ink)",
    background: "transparent",
    "token-constant": "var(--color-mod)",
    "token-string": "var(--color-new)",
    "token-string-expression": "var(--color-new)",
    "token-comment": "var(--color-faint)",
    "token-keyword": "var(--color-primary)",
    "token-parameter": "var(--color-story-2)",
    "token-function": "var(--color-story-1)",
    "token-punctuation": "var(--color-muted-foreground)",
    "token-link": "var(--color-primary)",
  },
})

// 文法の読み込みは最初にコードを出すときまで遅らせる(コードを見ないスペックでは起動を重くしない)
let hl: HighlighterCore | undefined
const highlighter = () => (hl ??= createHighlighterCoreSync({ themes: [THEME], langs: LANGS, engine: createJavaScriptRegexEngine() }))

export type Token = Pick<ThemedToken, "content" | "color" | "fontStyle">

// 同じファイルを開き直すたびに色付けし直さない
const cache = new Map<string, Token[][]>()

/** コードを行ごとのトークンにする。複数行のコメントや文字列も正しく色が付くよう、まとめて色付けする */
export function highlightLines(text: string, path: string): Token[][] {
  const lang = langFor(path)
  const key = `${lang}\0${text}`
  const hit = cache.get(key)
  if (hit) return hit
  let lines: Token[][]
  try {
    lines = lang ? highlighter().codeToTokensBase(text, { lang, theme: "specview" }) : plain(text)
  } catch {
    // 文法が読めない書き方でも、コードは色なしで出す
    lines = plain(text)
  }
  cache.set(key, lines)
  return lines
}

const plain = (text: string): Token[][] => text.split("\n").map((content) => [{ content }])

/** unified 形式の差分から、新しいファイルで足された行の行番号を拾う(ファイル全体の表示で印を付ける) */
export function addedLines(diff: string | undefined): Set<number> {
  const out = new Set<number>()
  if (!diff) return out
  let n = 0
  for (const l of diff.split("\n")) {
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/)
    if (h) n = Number(h[1])
    else if (l.startsWith("+")) out.add(n++)
    else if (!l.startsWith("-") && n) n++
  }
  return out
}
