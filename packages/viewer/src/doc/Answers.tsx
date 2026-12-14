import { documentKey, type Loaded } from "@/lib/model"
import { StagedCtx } from "@/lib/overlay"
import { createContext, useContext, useState, type ReactNode } from "react"
import type { Question } from "@shinaps/devview-schema"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { copyText } from "@/lib/clipboard"
import { useSpecData } from "@/lib/store"

type Answer = { choice?: number; text?: string }
const Answers = createContext<{
  answers: Map<string, Answer>
  update: (id: string, patch: Answer) => void
  example: boolean
  visible: Question[]
  saved: boolean
  clear: () => void
} | null>(null)

function restore(key: string, questions: Question[]) {
  const answers = new Map<string, Answer>()
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return answers
    const draft = JSON.parse(raw)
    if (draft.signature !== JSON.stringify(questions)) return answers
    for (const q of questions) {
      const answer = draft.values[q.id]
      if (
        answer &&
        typeof answer === "object" &&
        (answer.text === undefined || typeof answer.text === "string") &&
        (answer.choice === undefined || (Number.isInteger(answer.choice) && q.options[answer.choice]))
      )
        answers.set(q.id, answer)
    }
  } catch {
    /* ストレージの使えない埋め込みでも回答は続けられる。 */
  }
  return answers
}

export function visibleQuestions(questions: Question[], answers: Map<string, Answer>) {
  const shown = new Set<string>()
  return questions.filter((q) => {
    if (q.when && (!shown.has(q.when.question) || answers.get(q.when.question)?.choice !== q.when.option - 1)) return false
    shown.add(q.id)
    return true
  })
}

export function answerKey(data: Loaded) {
  return "devview:answers:" + JSON.stringify([location.pathname, data.answerScope, documentKey(data), data.currentId])
}

export function useVisibleQuestions() {
  return useContext(Answers)?.visible
}

export function AnswerSession({ children, example = false }: { children: ReactNode; example?: boolean }) {
  const data = useSpecData()
  const { model } = data
  const questions = model.spec.questions
  const key = answerKey(data)
  const [answers, setAnswers] = useState<Map<string, Answer>>(() => (example || !questions.length ? new Map() : restore(key, questions)))
  const [saved, setSaved] = useState(answers.size > 0)
  const visible = visibleQuestions(questions, answers)
  function save(answers: Map<string, Answer>) {
    setAnswers(answers)
    if (example || !questions.length) return
    try {
      if (answers.size) sessionStorage.setItem(key, JSON.stringify({ signature: JSON.stringify(questions), values: Object.fromEntries(answers) }))
      else sessionStorage.removeItem(key)
      setSaved(answers.size > 0)
    } catch {
      try {
        sessionStorage.removeItem(key)
      } catch {
        /* 保存自体が無効な場合 */
      }
      setSaved(false)
    }
  }
  function update(id: string, patch: Answer) {
    const next = new Map(answers).set(id, { ...answers.get(id), ...patch })
    // 分岐を戻したときに以前の回答が意図せず送られないよう、隠れる回答は破棄する。
    const active = new Set(visibleQuestions(questions, next).map((q) => q.id))
    for (const id of next.keys()) if (!active.has(id)) next.delete(id)
    save(next)
  }
  return <Answers value={{ answers, update, example, visible, saved, clear: () => save(new Map()) }}>{children}</Answers>
}

export function useQuestionVisible(q: Question) {
  const session = useContext(Answers)
  return !q.when || !session || session.visible.some((x) => x.id === q.id)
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
  const questions = example ? [q] : session.visible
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
        {!example && answers.size > 0 && !session.saved && <span role="status">下書きを保存できませんでした</span>}
        {session.saved && <span className="text-xs text-muted-foreground">このタブに下書き保存済み</span>}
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
  const data = useSpecData()
  const { hear, currentId, revision, source } = data
  const session = useContext(Answers)
  const [sent, sendState] = useState<"pending" | "done" | "error">()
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
  const deliver = async () => {
    sendState("pending")
    try {
      const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: currentId, file: documentKey(data), revision, answer: result }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      })
      sendState(response.ok && (await response.json()).ok ? "done" : "error")
    } catch {
      sendState("error")
    }
  }
  const canSend = hear && source === "api" && !session?.example
  return (
    <DialogContent className="max-h-[85dvh]">
      <DialogTitle>回答の確認</DialogTitle>
      <div className="min-h-0 overflow-y-auto rounded-lg bg-soft p-4 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">{result}</div>
      <DialogDescription>
        {canSend ? "送信すると、起動したローカルCLIの出力にこの回答が記録されます。" : "AIにこの画面の確認を頼むか、回答をコピーして渡してください。"}
        {session?.saved ? "下書きはこのタブだけに保存されます。" : "再読み込みで回答は消えます。"}
      </DialogDescription>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span role="status" className="text-sm">
          {copied === true ? "コピーしました" : copied === false ? "本文を選択してコピーしてください" : ""}
        </span>
        {session?.saved && (
          <Button
            variant="ghost"
            onClick={() => {
              if (confirm("この文書の回答をすべて消しますか？")) {
                session.clear()
                sendState(undefined)
                setCopied(undefined)
              }
            }}
          >
            回答を消す
          </Button>
        )}
        <Button disabled={!count} onClick={async () => setCopied(await copyText(result))}>
          回答をコピー
        </Button>
        {canSend && (
          <Button disabled={!count || sent === "pending" || sent === "done"} onClick={deliver}>
            {sent === "done" ? "送信済み" : sent === "pending" ? "送信中" : "AIに回答を送る"}
          </Button>
        )}
        {sent === "error" && <span role="alert">送信を確認できません。回答をコピーして渡してください。</span>}
      </div>
    </DialogContent>
  )
}
