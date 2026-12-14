import { StagedCtx } from "@/lib/overlay"
import { createContext, useContext, useState, type ReactNode } from "react"
import type { Question } from "@shinaps/devview-schema"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { copyText } from "@/lib/clipboard"
import { useSpecData } from "@/lib/store"

type Answer = { choice?: number; text?: string }
const Answers = createContext<{ answers: Map<string, Answer>; update: (id: string, patch: Answer) => void; example: boolean } | null>(null)

// 下書きは本文や書き出すデータに混ぜず、同じ文書内のページ移動をまたいで保持する。
export function AnswerSession({ children, example = false }: { children: ReactNode; example?: boolean }) {
  const [answers, setAnswers] = useState(new Map<string, Answer>())
  function update(id: string, patch: Answer) {
    setAnswers((prev) => new Map(prev).set(id, { ...prev.get(id), ...patch }))
  }
  return <Answers value={{ answers, update, example }}>{children}</Answers>
}

export function Choice({ group, q, index, children }: { group: string; q: Question; index: number; children: ReactNode }) {
  const session = useContext(Answers)
  if (useContext(StagedCtx) !== null || !session) return children
  const selected = session.answers.get(q.id)?.choice === index
  return (
    <label className="flex min-w-0 cursor-pointer items-baseline gap-2">
      <input
        data-capture-hide
        type="radio"
        name={group}
        aria-label={q.options[index].title}
        className="size-4 shrink-0 self-start mt-1 accent-primary print:hidden"
        checked={selected}
        onChange={() => session.update(q.id, { choice: index })}
      />
      {children}
    </label>
  )
}

export function AnswerBox({ q }: { q: Question }) {
  const { model } = useSpecData()
  const session = useContext(Answers)
  const [open, setOpen] = useState(false)
  if (useContext(StagedCtx) !== null || !session) return null
  const { answers, update, example } = session
  const answer = answers.get(q.id)
  const questions = example ? [q] : model.spec.questions
  const count = questions.filter((item) => {
    const a = answers.get(item.id)
    return a?.choice !== undefined || a?.text?.trim()
  }).length
  return (
    <div data-capture-hide className="grid gap-2 print:hidden">
      <textarea
        rows={2}
        aria-label={q.id + " の自由回答"}
        value={answer?.text ?? ""}
        onChange={(e) => update(q.id, { text: e.target.value })}
        className="w-full resize-y rounded-lg border border-line bg-bg px-3 py-2 text-base placeholder:text-muted-foreground"
        placeholder={answer?.choice === undefined ? "自由に回答する" : "補足があれば入力"}
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {answer?.choice !== undefined && (
          <Button variant="ghost" size="sm" onClick={() => update(q.id, { choice: undefined })}>
            選択を解除
          </Button>
        )}
        <span className="ml-auto text-muted-foreground" role="status">
          {count} / {questions.length} 件回答
        </span>
        <Button disabled={!count} onClick={() => setOpen(true)}>
          回答を確認
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <AnswerSummary title={model.spec.feature.title} questions={questions} answers={answers} count={count} />}
      </Dialog>
    </div>
  )
}

function AnswerSummary({ title, questions, answers, count }: { title: string; questions: Question[]; answers: Map<string, Answer>; count: number }) {
  const [copied, setCopied] = useState<boolean>()
  const result = [
    title + "（" + count + " / " + questions.length + " 件回答）",
    ...questions.map((q) => {
      const a = answers.get(q.id)
      const text = a?.text?.trim()
      const choice = a?.choice
      const body = choice !== undefined ? "案" + (choice + 1) + "　" + q.options[choice].title + (text ? "\n補足　" + text : "") : text
      return q.id + "　" + q.text + "\n" + (body ? "回答　" + body : "未回答")
    }),
  ].join("\n\n")
  return (
    <DialogContent className="max-h-[85dvh]">
      <DialogTitle>回答の確認</DialogTitle>
      <div className="min-h-0 overflow-y-auto rounded-lg bg-soft p-4 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">{result}</div>
      <DialogDescription>AIにこの画面の確認を頼むか、回答をコピーして渡してください。再読み込みで回答は消えます。</DialogDescription>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span role="status" className="text-sm">
          {copied === true ? "コピーしました" : copied === false ? "本文を選択してコピーしてください" : ""}
        </span>
        <Button onClick={async () => setCopied(await copyText(result))}>回答をコピー</Button>
      </div>
    </DialogContent>
  )
}
