import { calcCases, calcValue, evalCalc, parseCalcValue, type CalcFormula, type CalcInput, type CalcNode, type CalcSource, type Figure } from "@shinaps/devview-schema"
import { Fragment, useMemo, useState, type ReactNode } from "react"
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

/**
 * 試算(```calc)。前提と式を1つの表に並べ、名前の列を揃える(式の中の名前が、上の行のどの名前かを目で辿れる)。
 * 式の行は「名前 | = 式 = 値を入れた形 | 結果」。値を入れた形は式の後ろに続け、列が細いと式の下へ折り返す。結果は devview が計算する(書き手は書かない)。
 * - 前提の値は押すと打ち込める。変えると全部の結果を計算し直し、変わった結果には元の値を添える。前提ごとに元の値へ戻せる
 * - 値を「・」で並べた前提があれば、結果を場合ごとの列に並べる。列の見出しを押すと、値を入れた形をその場合で見せ、その列の結果を太字にする
 * 字はどれも本文と同じ大きさにし、名前と結果は太さで、値を入れた形・メモは色で分ける(大きさを変えると、行の高さと読む順がぶれる)。
 * 読み手が変えた値は、この部品の中だけに持つ(画像に写すときは描き直すので、書いた値で写る)
 */
export function CalcFigure({ f }: { f: P }) {
  const c = f.calc
  const cases = calcCases(c)
  const [over, setOver] = useState<ReadonlyMap<string, number[]>>(new Map())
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

  // 列: 名前 | 式 | 場合ごとの結果
  return (
    <div
      data-figure="calc"
      className={cn(panelClass, "@container grid overflow-x-auto items-baseline gap-x-1 px-2 py-3 sm:gap-x-4 sm:px-4 text-sm leading-normal")}
      style={{ gridTemplateColumns: `fit-content(32%) minmax(0,1fr) repeat(${cases}, max-content)` }}
    >
      {/*
        前提: 名前 | 値 | 出どころ | メモ。名前は式と同じ1列目に置き(式の中の名前を上の行で探せる)、値・札・メモは前提の中だけの列にする
        (前提の列を外の表と共有すると、値・札の幅が場合の列と足し合わさり、本文の列が細いときに試算がはみ出す)。行は前提の中の格子と外の行を合わせる
      */}
      {inputs.length > 0 && (
        <div className="col-span-full grid grid-cols-subgrid items-baseline" style={{ gridTemplateRows: `repeat(${inputs.length}, auto)` }}>
          {inputs.map((x, i) => (
            <span key={x.name} className="min-w-[4em] py-0.5 font-semibold" style={{ gridColumn: 1, gridRow: i + 1 }}>
              {x.name}
            </span>
          ))}
          <div
            className="grid grid-cols-[max-content_max-content_minmax(0,1fr)] items-baseline gap-x-4 @max-[32rem]:grid-cols-1"
            style={{ gridColumn: "2 / -1", gridRow: "1 / -1", gridTemplateRows: "subgrid" }}
          >
            {inputs.map((x) => {
              const vs = over.get(x.name) ?? x.values
              const orig = x.values.map((v) => calcValue(v, x.unit)).join("・")
              return (
                <div key={x.name} data-calc-row={x.name} className="contents @max-[32rem]:grid @max-[32rem]:grid-cols-[1fr_auto] @max-[32rem]:items-baseline @max-[32rem]:gap-x-1">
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
                  <span className="text-muted-foreground @max-[32rem]:col-span-full">{x.note}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {axis && (
        <div className="col-span-full mt-2 grid grid-cols-subgrid border-t border-line pt-2">
          <span className="col-span-2" />
          {axis.values.map((_, i) => (
            // 場合の列の見出し。押すと、値を入れた形をこの場合の値で見せる(どの列の数がどう出たかを辿れるように)
            <button
              key={i}
              type="button"
              data-calc-case={i}
              aria-pressed={pick === i}
              onClick={() => setPick(i)}
              className={cn("rounded-sm px-0.5 text-right sm:px-1.5 text-muted-foreground hover:bg-hover", pick === i && "bg-soft font-semibold text-ink")}
            >
              {axis.name} {calcValue((over.get(axis.name) ?? axis.values)[i], axis.unit)}
            </button>
          ))}
        </div>
      )}
      {formulas.map((x, k) => (
        // 行の間の線: 結果の列は式から離れているので、名前と結果を同じ行だと目で辿れるようにする
        <div key={x.name} data-calc-row={x.name} className={cn("col-span-full grid grid-cols-subgrid items-baseline border-t border-line py-1.5", k === 0 && !axis && "mt-2")}>
          <span className="min-w-[4em] font-semibold">{x.name}</span>
          {/* 列が細いとき(48rem 未満)は、式を名前と結果の下の行へ回し、幅いっぱいに使う(名前と結果の間に挟むと、式が数文字ずつに折れる) */}
          <div className="min-w-0 @max-[48rem]:col-span-full @max-[48rem]:row-start-2">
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
            {x.note && (
              <div data-calc-note className="text-muted-foreground">
                {x.note}
              </div>
            )}
          </div>
          {now.get(x.name)!.map((v, i) => {
            const was = base.get(x.name)![i]
            return (
              <div key={i} className="row-start-1 grid justify-items-end px-0.5 text-right sm:px-1.5" style={{ gridColumn: 3 + i }}>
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
