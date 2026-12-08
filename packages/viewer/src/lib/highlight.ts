import type { ThemedToken } from "shiki/core"
import { createCssVariablesTheme, createHighlighterCoreSync, type HighlighterCore, type LanguageRegistration } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
import css from "@shikijs/langs/css"
import bat from "@shikijs/langs/bat"
import c from "@shikijs/langs/c"
import csharp from "@shikijs/langs/csharp"
import dart from "@shikijs/langs/dart"
import diff from "@shikijs/langs/diff"
import dotenv from "@shikijs/langs/dotenv"
import groovy from "@shikijs/langs/groovy"
import haskell from "@shikijs/langs/haskell"
import ini from "@shikijs/langs/ini"
import lua from "@shikijs/langs/lua"
import make from "@shikijs/langs/make"
import nginx from "@shikijs/langs/nginx"
import objectivec from "@shikijs/langs/objective-c"
import powershell from "@shikijs/langs/powershell"
import prisma from "@shikijs/langs/prisma"
import proto from "@shikijs/langs/proto"
import r from "@shikijs/langs/r"
import scala from "@shikijs/langs/scala"
import scss from "@shikijs/langs/scss"
import dockerfile from "@shikijs/langs/dockerfile"
import go from "@shikijs/langs/go"
import hcl from "@shikijs/langs/hcl"
import java from "@shikijs/langs/java"
import json from "@shikijs/langs/json"
import kotlin from "@shikijs/langs/kotlin"
import markdown from "@shikijs/langs/markdown"
import php from "@shikijs/langs/php?core"
import python from "@shikijs/langs/python"
import ruby from "@shikijs/langs/ruby?core"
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
 * WebAssembly を使わない JavaScript のエンジンにし、文法もよく使われる言語だけを入れて大きさを抑える
 * (shiki の全言語を入れると文法だけで約 9MB になり、アーティファクトの読み込みが重くなる)。
 * 入っていない言語は色なしで出す。
 * JavaScript は TypeScript の文法で、HTML は XML の文法で、C++ は C の文法で読む(どれも別の文法が大きく、見た目はほぼ変わらない)。
 */

/** Ruby・PHP はヒアドキュメントや HTML の中身のために C++ や HTML などを引き込み、それだけで 1MB を超える。
 *  本体の文法だけを読み込み(vite.config の shikiCore)、埋め込みの指定も外す。埋め込まれた部分は色なしになる */
const own = (lang: LanguageRegistration[]) => lang.map((g) => ({ ...g, embeddedLangs: [], embeddedLangsLazy: [] }))

const LANGS = [
  ...[bat, c, csharp, css, dart, diff, dockerfile, dotenv, go, groovy, haskell, hcl, ini, java, json, kotlin, lua, make, markdown, nginx, objectivec],
  ...[powershell, prisma, proto, python, r, rust, scala, scss, shellscript, sql, swift, terraform, toml, tsx, typescript, xml, yaml],
  own(php),
  own(ruby),
]

const BY_EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", js: "typescript", mjs: "typescript", cjs: "typescript",
  tsx: "tsx", jsx: "tsx", json: "json", jsonc: "json", json5: "json", css: "css", scss: "scss", sass: "scss", less: "scss",
  html: "xml", htm: "xml", xml: "xml", svg: "xml", vue: "xml", svelte: "xml", astro: "xml", plist: "xml", xib: "xml", storyboard: "xml",
  md: "markdown", mdx: "markdown", yml: "yaml", yaml: "yaml", toml: "toml", ini: "ini", cfg: "ini", properties: "ini",
  sh: "shellscript", bash: "shellscript", zsh: "shellscript", fish: "shellscript", env: "dotenv",
  py: "python", go: "go", rs: "rust", rb: "ruby", rake: "ruby", gemspec: "ruby", php: "php",
  java: "java", kt: "kotlin", kts: "kotlin", swift: "swift", m: "objective-c", mm: "objective-c", h: "c", c: "c",
  cpp: "c", cc: "c", cxx: "c", hpp: "c", hh: "c", cs: "csharp", dart: "dart", scala: "scala", sc: "scala",
  groovy: "groovy", gradle: "groovy", hs: "haskell", lua: "lua", r: "r", ps1: "powershell", psm1: "powershell",
  bat: "bat", cmd: "bat", sql: "sql", prisma: "prisma", proto: "proto", diff: "diff", patch: "diff", mk: "make",
  tf: "terraform", tfvars: "terraform", hcl: "hcl",
}

/** 拡張子で決まらないファイル名 */
const BY_NAME: Record<string, string> = {
  Dockerfile: "dockerfile", Makefile: "make", GNUmakefile: "make", Gemfile: "ruby", Rakefile: "ruby", Podfile: "ruby", Fastfile: "ruby",
  Brewfile: "ruby", "nginx.conf": "nginx",
}

export function langFor(path: string): string | undefined {
  const name = path.split("/").pop() ?? ""
  if (BY_NAME[name]) return BY_NAME[name]
  if (name.startsWith("Dockerfile")) return "dockerfile"
  if (name.startsWith(".env")) return "dotenv"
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
