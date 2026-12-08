import hljs from "highlight.js/lib/core"
import bash from "highlight.js/lib/languages/bash"
import css from "highlight.js/lib/languages/css"
import go from "highlight.js/lib/languages/go"
import ini from "highlight.js/lib/languages/ini"
import java from "highlight.js/lib/languages/java"
import javascript from "highlight.js/lib/languages/javascript"
import json from "highlight.js/lib/languages/json"
import kotlin from "highlight.js/lib/languages/kotlin"
import markdown from "highlight.js/lib/languages/markdown"
import python from "highlight.js/lib/languages/python"
import ruby from "highlight.js/lib/languages/ruby"
import rust from "highlight.js/lib/languages/rust"
import sql from "highlight.js/lib/languages/sql"
import swift from "highlight.js/lib/languages/swift"
import typescript from "highlight.js/lib/languages/typescript"
import xml from "highlight.js/lib/languages/xml"
import yaml from "highlight.js/lib/languages/yaml"

// 書き出す HTML は1ファイルなので、全言語入りの highlight.js ではなく、よく見る言語だけを入れて大きさを抑える
const LANGS = { bash, css, go, ini, java, javascript, json, kotlin, markdown, python, ruby, rust, sql, swift, typescript, xml, yaml }
for (const [name, lang] of Object.entries(LANGS)) hljs.registerLanguage(name, lang)

const BY_EXT: Record<string, keyof typeof LANGS> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json", css: "css", scss: "css",
  html: "xml", xml: "xml", svg: "xml", vue: "xml",
  md: "markdown", mdx: "markdown", yml: "yaml", yaml: "yaml", toml: "ini", ini: "ini", tf: "ini",
  sh: "bash", bash: "bash", zsh: "bash", py: "python", go: "go", rs: "rust", rb: "ruby",
  java: "java", kt: "kotlin", swift: "swift", sql: "sql",
}

export function langFor(path: string): string | undefined {
  const name = path.split("/").pop() ?? ""
  if (name === "Dockerfile" || name.startsWith(".env")) return "bash"
  return BY_EXT[name.split(".").pop()?.toLowerCase() ?? ""]
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * 色付けした HTML を1行ずつ返す。複数行のコメントや文字列も正しく色が付くよう、まとめて色付けしてから行に分ける。
 * 行をまたぐ span は行末で閉じ、次の行の頭で開き直す。
 */
export function highlightLines(text: string, path: string): string[] {
  const lang = langFor(path)
  const html = lang ? hljs.highlight(text, { language: lang, ignoreIllegals: true }).value : escape(text)
  const lines: string[] = []
  const open: string[] = []
  let cur = ""
  for (const part of html.split(/(<span[^>]*>|<\/span>|\n)/)) {
    if (part === "\n") {
      lines.push(cur + "</span>".repeat(open.length))
      cur = open.join("")
    } else if (part.startsWith("<span")) {
      open.push(part)
      cur += part
    } else if (part === "</span>") {
      open.pop()
      cur += part
    } else cur += part
  }
  lines.push(cur)
  return lines
}

/**
 * 色付けの見た目。テーマの CSS を持ち込まず、既存のトークンに割り当てる(ライトとダークはトークン側で切り替わる)。
 * コードを包む要素に付ける。
 */
export const syntaxClass = [
  "[&_.hljs-keyword]:text-primary [&_.hljs-built_in]:text-primary [&_.hljs-meta]:text-primary [&_.hljs-selector-tag]:text-primary",
  "[&_.hljs-string]:text-new [&_.hljs-regexp]:text-new [&_.hljs-template-tag]:text-new [&_.hljs-addition]:text-new",
  "[&_.hljs-number]:text-mod [&_.hljs-literal]:text-mod [&_.hljs-symbol]:text-mod [&_.hljs-variable.language_]:text-mod",
  "[&_.hljs-title]:text-story-1 [&_.hljs-title.function_]:text-story-1 [&_.hljs-section]:text-story-1",
  "[&_.hljs-type]:text-story-3 [&_.hljs-title.class_]:text-story-3 [&_.hljs-attr]:text-story-3 [&_.hljs-attribute]:text-story-3 [&_.hljs-property]:text-story-3",
  "[&_.hljs-name]:text-story-4 [&_.hljs-tag]:text-story-4 [&_.hljs-selector-class]:text-story-4 [&_.hljs-deletion]:text-err",
  "[&_.hljs-comment]:text-faint [&_.hljs-comment]:italic [&_.hljs-quote]:text-faint",
].join(" ")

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
