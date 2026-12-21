export type DecisionOutcome = { decision: string; next: string }
export type DecisionCheck = DecisionOutcome & { label: string; question: string; yes: string; no: string }

// 上から順に判定し、最初の「いいえ」で止める。全条件を通過した場合も明示する。
export function parseFlowchart(body: string[], words: string[], line: number) {
  const checks: DecisionCheck[] = []
  const issues: { path: string; message: string }[] = []
  let otherwise: DecisionOutcome | undefined
  const error = (at: number, message: string) => issues.push({ path: `文書 ${at} 行目`, message })
  if (words.length) error(line, "flowchart の開始行には追加の指定を書けません")
  body.forEach((s, i) => {
    if (!s.trim()) return
    const parts = s.split("|").map((v) => v.trim())
    const at = line + i + 1
    if (otherwise) return error(at, "「すべてはい」は最後に1行だけ書いてください")
    if (parts[0] === "すべてはい") {
      if (parts.length !== 3 || parts.some((v) => !v)) return error(at, "すべてはい | 判定 | 次の操作 の3欄を書いてください")
      otherwise = { decision: parts[1], next: parts[2] }
      return
    }
    if (parts.length !== 6 || parts.some((v) => !v)) return error(at, "条件名 | 質問 | はいの値 | いいえの値 | いいえの判定 | 次の操作 の6欄を書いてください")
    const [label, question, yes, no, decision, next] = parts
    if (yes === no || [yes, no].includes("問わない")) error(at, "はいといいえは異なる値にし、「問わない」は指定しないでください")
    if (checks.some((c) => c.label === label || c.question === question) || ["判定", "次の操作"].includes(label)) error(at, "条件名・質問はほかの列と重ならないようにしてください")
    checks.push({ label, question, yes, no, decision, next })
  })
  if (!checks.length || !otherwise) error(line, "flowchart には条件行と、末尾に「すべてはい | 判定 | 次の操作」が必要です")
  return { type: "flowchart" as const, line, checks, otherwise, issues }
}
