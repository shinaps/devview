import { execFileSync } from "node:child_process"

// リポジトリのコードもビルドスクリプトも実行しない。部分クローンの不足分も自動取得しない。
export function git(args: string[], input?: string) {
  return execFileSync("git", ["--no-pager", ...args], { input, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }, maxBuffer: 32 * 1024 * 1024 })
}

// パスや作業名を Markdown の表・リンク・囲みとして解釈させない。
export const label = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/[`|[\]<>*\\]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))
export const block = (type: string, lines: string[]) => ["```" + type, ...lines, "```"].join("\n")
export const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => "---"), ...rows].map((row) => "| " + row.join(" | ") + " |").join("\n")
export function add(values: Map<string, number>, key: string, n = 1) {
  values.set(key, (values.get(key) ?? 0) + n)
}
export const ranked = (counts: Map<string, number>) => [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
