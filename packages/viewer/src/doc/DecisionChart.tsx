import type { DecisionCheck, DecisionOutcome } from "@shinaps/devview-schema"
import { ZoomPane } from "@/components/ZoomPane"
import { useOverlayHeight } from "@/lib/overlay"
import { rem, textWidth, FONT, useFontsVersion } from "@/lib/measure"
import { DiagramTable } from "./DiagramTable"
type Rules = { checks: DecisionCheck[]; otherwise: DecisionOutcome }
export function Decisions({ checks, otherwise }: Rules) {
  const rules = [...checks, otherwise].map(({ decision, next }, i) => [...checks.map((check, j) => (j < i ? check.yes : j === i ? check.no : "問わない")), decision, next])
  return (
    <DiagramTable
      label="条件分岐表"
      rows={rules}
      preview
      columns={[
        ...checks.map(({ label }, i) => ({ label, cell: (row: string[]) => <span className={row[i] === "問わない" ? "text-faint" : undefined}>{row[i]}</span> })),
        { label: "判定", cell: (row) => <strong>{row[checks.length]}</strong> },
        { label: "次の操作", cell: (row) => <span className="text-muted-foreground">{row[checks.length + 1]}</span> },
      ]}
      diagram={(active) => <DecisionChart active={active} checks={checks} otherwise={otherwise} />}
    />
  )
}

function DecisionChart({ active, checks, otherwise }: Rules & { active?: number }) {
  // 本文では表と並べ、拡大画面では開いた時点から経路を読みやすくする。
  const scale = useOverlayHeight() === null ? 1 : 1.5
  useFontsVersion()
  const result = ({ decision, next }: DecisionOutcome) => decision + " → " + next
  const labels = [...checks.flatMap((c) => [c.question, result(c)]), result(otherwise)]
  const width = 2 * labels.reduce((w, label) => Math.max(w, textWidth(label, FONT.sm, 500) + rem(2)), rem(17)) + rem(7)
  const height = rem(2 * (checks.length + 1) + 1.5 * checks.length)
  const node = (lit: boolean) =>
    "flex items-center justify-center rounded-lg border h-8 whitespace-nowrap px-2 font-medium " + (lit ? "border-code-fn/50 bg-code-fn/8 text-code-fn" : "border-line-2 bg-soft")
  const branch = (lit: boolean) => (lit ? "text-code-fn" : "text-muted-foreground")
  return (
    <ZoomPane label="フローチャート" width={width * scale} height={height * scale} whole>
      <div className="grid origin-top-left grid-cols-[1fr_7rem_1fr] items-center text-sm leading-normal" style={{ width, height, transform: `scale(${scale})` }}>
        {checks.map(({ question, next, decision }, i) => {
          const right = active === i
          const down = active !== undefined && active > i
          return (
            <div key={question} className="contents">
              <div className={node(active !== undefined && active >= i)}>{question}</div>
              <div className={"relative flex items-center " + branch(right)}>
                <span className="h-px flex-1 bg-current" />
                <span className="px-1 text-xs">いいえ</span>
                <span className="h-px flex-1 bg-current" />
                <span className="absolute right-0 size-1.5 rotate-45 border-t border-r" />
              </div>
              <div className={node(right)}>{result({ decision, next })}</div>
              <div className={"relative col-start-1 flex h-6 justify-center " + branch(down)}>
                <span className="w-px bg-current" />
                <span className="absolute bottom-0 size-1.5 rotate-45 border-r border-b" />
                <span className="absolute left-1/2 ml-2 self-center text-xs">はい</span>
              </div>
              <div className="col-span-2" />
            </div>
          )
        })}
        <div className={node(active === checks.length)}>{result(otherwise)}</div>
      </div>
    </ZoomPane>
  )
}
