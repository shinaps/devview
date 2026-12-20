import { calcCases, calcValue, evalCalc, parseCalcValue, type CalcFormula, type CalcInput, type CalcNode, type CalcSource, type Figure } from "@shinaps/devview-schema"
import { Fragment, useMemo, useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { panelClass } from "../../components/parts"
import { cn } from "@/lib/utils"

type P = Extract<Figure, { kind: "calc" }>

/**
 * 出どころの札の色。読み手がどの数を疑えばよいかを、文を読む前に見分けられるようにする:
 * 根拠のある数(実測・資料)は灰色、選んだ数(仮定)は変更の色、まだ測っていない数(未実測)はいちばん疑うべきなので誤りの色
 */
const SOURCE_VARIANT: Record<CalcSource, "secondary" | "modified" | "destructive"> = { 実測: "secondary", 資料: "secondary", 仮定: "modified", 未実測: "destructive" }

/** 計算に使う値が変わったか(浮動小数の誤差は変わったと見ない) */
const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

const PREC = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 3 } as const
const OP = { "+": "+", "-": "−", "*": "×", "/": "÷" } as const

/**
 * 式を本文と同じ字・同じ大きさの1行に組む。割り算は分数に積まず「÷」で書く(分数は行の高さを式ごとにばらつかせ、表の行が揃わない)。
 * value を渡すと、名前を値(単位付き)に置き換えた形にする(10万人 × 2倍 × 10%)。
 * 名前と値は途中で折らず、演算子の前後でだけ折り返す(列が細いときも、名前が2行に割れない)
 */
function Expr({ n, value }: { n: CalcNode; value?: (name: string) => string }): ReactNode {
  const go = (n: CalcNode): ReactNode => {
    switch (n.t) {
      case "num":
        return <span className="whitespace-nowrap tabular-nums">{n.text}</span>
      case "name":
        return <span className="whitespace-nowrap">{value ? value(n.name) : n.name}</span>
      case "neg":
        return <>−{go(n.a)}</>
      case "paren":
        return <>({go(n.a)})</>
      case "fn":
        return (
          <>
            {n.name}(
            {n.args.map((a, i) => (
              <Fragment key={i}>
                {i > 0 && ", "}
                {go(a)}
              </Fragment>
            ))}
            )
          </>
        )
      case "op": {
        if (n.op === "^")
          return (
            <>
              {side(n.a, n, false)}
              <sup className="text-sm">{go(n.b)}</sup>
            </>
          )
        // 演算子は右の項と離さない(行の頭に「÷」が来て、前の行の終わりに演算子だけが残らない)
        return (
          <>
            {side(n.a, n, false)} {OP[n.op]}
            {"\u00a0"}
            {side(n.b, n, true)}
          </>
        )
      }
    }
  }
  // 書き手の括弧(paren)はそのまま出す。木の形で要る括弧(a − (b − c)・a ÷ (b × c) を括弧なしで書くことはできない)は読むときに paren になっているが、念のため組むときも足す
  const side = (x: CalcNode, parent: Extract<CalcNode, { t: "op" }>, right: boolean) => {
    const need =
      x.t === "op" && (PREC[x.op] < PREC[parent.op] || (right && PREC[x.op] === PREC[parent.op] && (parent.op === "-" || parent.op === "/")) || (parent.op === "^" && !right))
    return need ? <>({go(x)})</> : go(x)
  }
  return go(n)
}

// 結果の比較と計算の検算を分ける。前提の変更中も同じ位置で値の差を読めるようにする。
export function CalcFigure({ f }: { f: P }) {
  const c = f.calc
  const cases = calcCases(c)
  const [over, setOver] = useState<ReadonlyMap<string, number[]>>(new Map())
  const [expanded, setExpanded] = useState(false)
  const [pick, setPick] = useState(0)
  const base = useMemo(() => evalCalc(c).values, [c])
  const now = useMemo(() => evalCalc(c, over).values, [c, over])
  const inputs = c.lines.filter((x): x is CalcInput => x.kind === "input")
  const formulas = c.lines.filter((x): x is CalcFormula => x.kind === "formula" && c.order.includes(x.name))
  const unitOf = new Map(c.lines.map((x) => [x.name, x.unit]))
  const axis = c.axis ? (c.lines.find((x) => x.name === c.axis) as CalcInput) : undefined

  const set = (x: CalcInput, i: number, v: number) =>
    setOver((m) => {
      const vs = [...(m.get(x.name) ?? x.values)]
      vs[i] = v
      const next = new Map(m)
      if (vs.every((y, k) => !differs(y, x.values[k]))) next.delete(x.name)
      else next.set(x.name, vs)
      return next
    })
  const reset = (x: CalcInput) =>
    setOver((m) => {
      const next = new Map(m)
      next.delete(x.name)
      return next
    })
  const valueAt = (name: string) => calcValue(now.get(name)![pick] ?? now.get(name)![0], unitOf.get(name)!)

  return (
    <div data-figure="calc" className={cn(panelClass, "@container overflow-x-auto text-sm leading-normal")}>
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <strong>試算結果</strong>
        <button
          type="button"
          data-calc-toggle
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 hover:bg-hover print:hidden"
        >
          {expanded ? "計算式を隠す" : "計算式を表示"}
          <ChevronDown aria-hidden className={cn("size-4", expanded && "rotate-180")} />
        </button>
      </div>
      <div className="grid gap-x-2 px-3 @sm:gap-x-5 @sm:px-4" style={{ gridTemplateColumns: `minmax(4em,1fr) repeat(${cases}, minmax(max-content, 24%))` }}>
        {axis && (
          <div className="col-span-full grid grid-cols-subgrid items-center pb-2">
            <span className="text-muted-foreground">項目</span>
            {axis.values.map((_, i) => (
              // 場合の列の見出し。押すと、値を入れた形をこの場合の値で見せる(どの列の数がどう出たかを辿れるように)
              <button
                key={i}
                type="button"
                data-calc-case={i}
                aria-pressed={pick === i}
                onClick={() => {
                  setPick(i)
                  setExpanded(true)
                }}
                className={cn("rounded-sm px-0.5 py-1 text-right @sm:px-1.5 text-muted-foreground hover:bg-hover", pick === i && "bg-soft font-semibold text-ink")}
              >
                {axis.name} {calcValue((over.get(axis.name) ?? axis.values)[i], axis.unit)}
              </button>
            ))}
          </div>
        )}
        {formulas.map((x) => (
          <div key={x.name} data-calc-row={x.name} className="col-span-full grid grid-cols-subgrid items-baseline border-t border-line py-2.5">
            <span className="min-w-0 wrap-anywhere font-medium">{x.name}</span>
            <div className={cn("col-span-full row-start-2 min-w-0 pt-1.5 print:block", !expanded && "hidden")}>
              <div className="flex flex-wrap gap-x-3">
                <span>
                  ={"\u00a0"}
                  <Expr n={x.expr} />
                </span>
                <span data-calc-filled className="text-muted-foreground">
                  ={"\u00a0"}
                  <Expr n={x.expr} value={valueAt} />
                </span>
              </div>
            </div>
            {x.note && (
              <div data-calc-note className="col-span-full row-start-3 text-muted-foreground">
                {x.note}
              </div>
            )}
            {now.get(x.name)!.map((v, i) => {
              const was = base.get(x.name)![i]
              return (
                <div key={i} className="row-start-1 grid justify-items-end px-0.5 text-right @sm:px-1.5" style={{ gridColumn: 2 + i }}>
                  {/* 選んだ場合の列だけ太字にする(値を入れた形がどの列の数かを、地の色の箱を足さずに示す) */}
                  <span data-calc-result={x.name} className={cn("tabular-nums", (!axis || pick === i) && "font-semibold")}>
                    {calcValue(v, x.unit)}
                  </span>
                  {/* 前提を変えた結果には、書いた前提での値を添える(どれだけ動いたかを、戻さずに比べられる) */}
                  {differs(v, was) && (
                    <span data-calc-was className="text-muted-foreground tabular-nums">
                      元 {calcValue(was, x.unit)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {inputs.length > 0 && (
        <div className="grid grid-cols-[minmax(4em,1fr)_minmax(0,1fr)_auto] items-baseline gap-x-2 border-t border-line px-3 pb-1 @sm:px-4 @min-[36rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_minmax(0,2fr)] @min-[36rem]:gap-x-5">
          <div className="col-span-full grid grid-cols-subgrid bg-soft -mx-3 px-3 py-2 @sm:-mx-4 @sm:px-4">
            <strong>前提</strong>
            <span className="text-muted-foreground">設定値</span>
            <span className="text-muted-foreground">根拠</span>
            <span className="text-muted-foreground @max-[36rem]:hidden">説明</span>
          </div>
          {inputs.map((x) => {
            const vs = over.get(x.name) ?? x.values
            const orig = x.values.map((v) => calcValue(v, x.unit)).join("・")
            return (
              <div key={x.name} data-calc-row={x.name} className="col-span-full grid grid-cols-subgrid items-baseline gap-y-1 border-t border-line py-2">
                <span className="min-w-0 wrap-anywhere font-medium">{x.name}</span>
                <span className="flex flex-wrap items-baseline gap-x-1 gap-y-1 py-0.5">
                  {vs.map((v, i) => (
                    <Fragment key={i}>
                      {i > 0 && <span className="text-faint">・</span>}
                      <ValueField
                        text={calcValue(v, x.unit)}
                        label={`${x.name}${vs.length > 1 ? ` ${i + 1}つ目` : ""}の値`}
                        onCommit={(t) => {
                          const nv = parseCalcValue(t, x.unit)
                          if (nv === null) return false
                          set(x, i, nv)
                          return true
                        }}
                      />
                    </Fragment>
                  ))}
                  {over.has(x.name) && (
                    // 元の値を見せたまま戻せるようにする(どこまで動かしたかを、戻す前に読める)
                    <button
                      type="button"
                      data-calc-reset
                      onClick={() => reset(x)}
                      className="rounded-sm px-1 text-muted-foreground hover:bg-hover hover:text-ink"
                      aria-label={`${x.name}を元の値 ${orig} に戻す`}
                    >
                      元 {orig} に戻す
                    </button>
                  )}
                </span>
                <span>
                  {x.source && (
                    <Badge variant={SOURCE_VARIANT[x.source]} data-calc-source={x.source}>
                      {x.source}
                    </Badge>
                  )}
                </span>
                <span className="text-muted-foreground @max-[36rem]:col-span-full empty:hidden">{x.note}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * 前提の値。ふだんは全周の枠の付いた値で、押すと打ち込める(枠は「ここは変えられる」の印。片側の線にしない)。
 * Enter かフォーカスを外すと確定し、読めない値は確定せずに誤りの色の枠のまま残す。Esc で打つのをやめる
 */
function ValueField({ text, label, onCommit }: { text: string; label: string; onCommit: (t: string) => boolean }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const box = "rounded-sm border px-1.5 tabular-nums"
  if (edit === null)
    return (
      <button
        type="button"
        data-calc-value
        aria-label={`${label} ${text}(押して変える)`}
        onClick={() => setEdit(text)}
        className={cn(box, "border-line bg-soft hover:border-line-2")}
      >
        {text}
      </button>
    )
  const commit = () => {
    if (onCommit(edit)) {
      setEdit(null)
      setBad(false)
    } else setBad(true)
  }
  return (
    <input
      autoFocus
      data-calc-input
      aria-label={label}
      aria-invalid={bad || undefined}
      value={edit}
      size={Math.max(4, edit.length + 1)}
      onChange={(e) => setEdit(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit()
        if (e.key === "Escape") {
          setEdit(null)
          setBad(false)
        }
      }}
      className={cn(box, "bg-panel outline-none", bad ? "border-err" : "border-line-2")}
    />
  )
}
