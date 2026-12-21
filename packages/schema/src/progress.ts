import { dayValue } from "./lanes.js"

const states = ["確認待ち", "問題発生", "作業中", "未着手", "完了"] as const
export type ProgressState = (typeof states)[number]
type Update = { line: number; at: string; state: ProgressState; step: number; detail: string }
type Issue = { id: string; title: string; owner: string; tag?: string; updates: Update[]; steps: string[]; line: number }

export function parseProgress(body: string[], words: string[], line: number) {
  const issues: { path: string; message: string }[] = []
  const items: Issue[] = []
  const error = (at: number, message: string) => issues.push({ path: `文書 ${at} 行目`, message })
  if (words.length) error(line, "progress の後は改行し、更新日時は各記録の先頭に書いてください")
  const ids = new Set<string>()
  let item: Issue | undefined
  body.forEach((row, i) => {
    if (!row.trim()) return
    const atLine = line + i + 1
    const parts = row.split("|").map((v) => v.trim())
    const [at, label, detail, text] = parts
    if (at === "Issue") {
      item = undefined
      const tag = parts[4]
      if (parts.length > 5 || !label || !detail || !text || tag === "")
        return error(atLine, "Issue | ID | 題 | 担当 の順に書き、分類するときだけ末尾に | ラベル を追加してください")
      if (ids.has(label)) return error(atLine, `${label} の履歴は同じ Issue にまとめてください`)
      ids.add(label)
      item = { id: label, title: detail, owner: text, tag, updates: [], steps: [], line: atLine }
      items.push(item)
      return
    }
    if (!item) return error(atLine, "先に Issue | ID | 題 | 担当 を書いてください")
    if (at === "作業") {
      const steps = parts.slice(1)
      if (item.steps.length || !steps.length || steps.some((step) => !step) || new Set(steps).size !== steps.length)
        return error(atLine, "作業は1行にまとめ、重複しない名前を実施順に | で区切ってください")
      item.steps = steps
      return
    }
    if (!item.steps.length) return error(atLine, "記録の前に「作業 | 調査 | 実装 | 検証」の形で作業を並べてください")
    const step = Number(detail) - 1
    if (!/^[1-9]\d*$/.test(detail) || !item.steps[step]) return error(atLine, "状態の後に、作業の順番を1から数えた番号で書いてください")
    const state = states.find((s) => s === label)
    if (parts.length !== 4 || !state || !text || !Number.isFinite(dayValue(at.slice(0, 10))) || !/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d$/.test(at))
      return error(atLine, `2026-12-09 14:30 | 状態（${states.join("・")}） | 作業番号 | 状況 の順に書いてください`)
    // 最後の記録を現在の状態として表示するため、逆順の追記は受け付けない。
    if (at < (item.updates.at(-1)?.at ?? "")) return error(atLine, "同じ Issue の記録は古い順に書いてください")
    if ((state === "完了" && step !== item.steps.length - 1) || (state === "未着手" && step !== 0)) return error(atLine, "未着手は先頭、Issue の完了は最後の作業を指定してください")
    item.updates.push({ line: atLine, at, state, step, detail: text })
  })
  if (!items.length && !issues.length) error(line, "progress に Issue を書いてください")
  for (const task of items) {
    const current = task.updates.at(-1)
    if (!current) error(task.line, `${task.id} に日時・状態・作業内容を書いてください`)
  }
  return { type: "progress" as const, line, items, issues }
}
