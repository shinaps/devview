import { useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { FigureOnlyCtx, StagedCtx, useOverlayHeight } from "@/lib/overlay"
import { onReveal } from "@/lib/select"

const frame = "overflow-x-auto rounded-xl border border-line bg-panel"
const pairedGrid = "grid items-start gap-5 @min-[62rem]:grid-cols-2"
const pairedPanel = frame + " flex min-w-0 flex-col"
function ViewSwitch({ label, choices, mode, change }: { label: string; choices: string[]; mode: string; change: (value: string) => void }) {
  return (
    <div role="group" aria-label={label} className="ml-auto flex rounded-lg border border-line bg-panel p-1">
      {choices.map((value) => (
        <Button key={value} size="sm" variant="ghost" aria-pressed={mode === value} onClick={() => change(value)}>
          {value}
        </Button>
      ))}
    </div>
  )
}
type DiagramTableProps<T> = {
  label: string
  rows: T[]
  columns: { label: string; cell: (row: T, index: number) => ReactNode }[]
  diagram: (selected: number | undefined) => ReactNode
  header?: (controls: ReactNode) => ReactNode
  preview?: boolean
}

export function DiagramTable<T>({ label, rows, columns, diagram, preview, header }: DiagramTableProps<T>) {
  const [mode, setMode] = useState("両方")
  const [current, select] = useState<number>()
  const [hover, setHover] = useState<number>()
  const overlay = useOverlayHeight()
  const staged = useContext(StagedCtx)
  const figureOnly = useContext(FigureOnlyCtx)
  const table = useRef<HTMLDivElement>(null)
  // 表に切り替えた後も、図の中にしかない参照先へ本文や再生注釈から移れるようにする。
  useEffect(() => {
    if (mode !== "表" || overlay !== null || staged !== null || figureOnly) return
    return onReveal((id) => {
      if (!table.current?.querySelector(`[data-diagram-ref="${CSS.escape(id)}"]`)) return false
      setMode("両方")
      return true
    })
  }, [mode, overlay, staged, figureOnly])
  // 拡大・単体画像では図を全幅で描く。再生用の操作を本文と重複させない。
  if (overlay !== null || figureOnly)
    return (
      <>
        {header?.(null)}
        {diagram(undefined)}
      </>
    )
  const active = preview && mode === "両方" ? (hover ?? current) : current
  const controls = (
    <div className="flex print:hidden" style={staged === null ? undefined : { visibility: "hidden" }}>
      <ViewSwitch
        label={label + "の表示"}
        choices={["表", "図", "両方"]}
        mode={mode}
        change={(v) => {
          setHover(undefined)
          setMode(v)
        }}
      />
    </div>
  )
  return (
    <div className="@container min-w-0">
      {header ? header(controls) : <div className="mb-2">{controls}</div>}
      <div className={mode === "両方" ? pairedGrid : "grid"}>
        {mode !== "図" && (
          <div ref={table} className={pairedPanel}>
            <Table aria-label={label} className="text-left leading-6">
              <TableHeader className="bg-soft">
                <TableRow>
                  {columns.map((c) => (
                    <TableHead key={c.label} scope="col" className="px-2 py-2 first:pl-5 last:pr-5 text-muted-foreground">
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, i) => (
                  <TableRow
                    key={i}
                    tabIndex={0}
                    aria-current={current === i}
                    className={
                      "cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-code-fn " +
                      (active === i ? "bg-code-fn/10" : "hover:bg-code-fn/5")
                    }
                    onClick={() => select(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        select(i)
                      }
                    }}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(undefined)}
                    onFocus={(e) => {
                      if (e.currentTarget.matches(":focus-visible")) setHover(i)
                    }}
                    onBlur={() => setHover(undefined)}
                  >
                    {columns.map((c) => (
                      <TableCell key={c.label} className="px-2 py-2 first:pl-5 last:pr-5 align-middle wrap-anywhere">
                        {c.cell(row, i)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {mode !== "表" && <div className="min-w-0">{diagram(active)}</div>}
      </div>
    </div>
  )
}
