import { calcCases, calcMathML, calcRelated, calcValue, evalCalc, parseCalcValue, type CalcFormula, type CalcInput, type CalcSource, type Figure } from "@shinaps/devview-schema"
import { RotateCcw } from "lucide-react"
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { panelClass } from "../../components/parts"
import { cn } from "@/lib/utils"

type P = Extract<Figure, { kind: "calc" }>

/**
 * 出どころの札の色。読み手がどの数を疑えばよいかを、文を読む前に見分けられるようにする:
 * 根拠のある数(実測・資料)は灰色、選んだ数(仮定)は変更の色、まだ測っていない数(未実測)はいちばん疑うべきなので誤りの色
 */
const SOURCE_VARIANT: Record<CalcSource, "secondary" | "modified" | "destructive"> = { 実測: "secondary", 資料: "secondary", 仮定: "modified", 未実測: "destructive" }

/**
 * 試算の式の字。名前は日本語の語で、数式のフォント(明朝に近い)で組むと前提の表の名前と別の字に見えるので、本文と同じゴシックで組む。
 * 分数・× の組み方は MathML のまま(数式の部品と同じ組版)
 */
const CALC_MATH = "[&_math]:font-sans [&_math]:not-italic"

/** 計算に使う値が変わったか(浮動小数の誤差は変わったと見ない) */
const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

/** MathML の中身を、本文の文字と同じ大きさの1行の式にする(displaystyle: 分数を小さくしない) */
function MathLine({ body, className }: { body: string; className?: string }) {
  return <span className={cn("inline-block align-middle", className)} dangerouslySetInnerHTML={{ __html: `<math displaystyle="true">${body}</math>` }} />
}

/**
 * 試算(```calc)。上に前提、下に式を並べ、式ごとに「名前 = 式」「= 値を入れた形」と結果を見せる。結果は devview が計算する(書き手は書かない)。
 * - 前提の値は押すと打ち込める。変えると全部の結果を計算し直し、変わった結果には元の値を添える。前提ごとに元の値へ戻せる
 * - 値を「・」で並べた前提があれば、結果を場合ごとの列に並べる。列の見出しを押すと、値を入れた形をその場合で見せる
 * - 行に指を置くと、その行と関わる行(使う前提・式と、それを使う式)だけを残してほかを薄くし、式の中のその名前に地の色を付ける
 * 読み手が変えた値は、この部品の中だけに持つ(画像に写すときは描き直すので、書いた値で写る)
 */
export function CalcFigure({ f }: { f: P }) {
  const c = f.calc
  const cases = calcCases(c)
  const [over, setOver] = useState<ReadonlyMap<string, number[]>>(new Map())
  const [pick, setPick] = useState(0)
  const [active, setActive] = useState<string | null>(null)
  const base = useMemo(() => evalCalc(c).values, [c])
  const now = useMemo(() => evalCalc(c, over).values, [c, over])
  const related = active ? calcRelated(c, active) : null
  const inputs = c.lines.filter((x): x is CalcInput => x.kind === "input")
  const formulas = c.lines.filter((x): x is CalcFormula => x.kind === "formula" && c.order.includes(x.name))
  const unitOf = new Map(c.lines.map((x) => [x.name, x.unit]))
  const axis = c.axis ? (c.lines.find((x) => x.name === c.axis) as CalcInput) : undefined
  const root = useRef<HTMLDivElement>(null)

  // 式の中の、指を置いた名前に地の色を付ける(名前の要素は MathML の中にあるので、React の外で印を付ける)
  useLayoutEffect(() => {
    for (const el of root.current?.querySelectorAll<Element>("[data-ref]") ?? []) el.toggleAttribute("data-hot", !!active && el.getAttribute("data-ref") === active)
  }, [active, over, pick])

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
  // 行に指を置く・フォーカスする。関わらない行は薄くする(どの前提がどの結果に効くかを辿らせる)
  const row = (name: string) => ({
    "data-calc-row": name,
    "data-related": related ? related.has(name) : undefined,
    onPointerEnter: () => setActive(name),
    onPointerLeave: () => setActive(null),
    onFocus: () => setActive(name),
    onBlur: () => setActive(null),
  })
  const dim = (name: string) => related && !related.has(name) && "opacity-35"
  const valueAt = (name: string) => calcValue(now.get(name)![pick] ?? now.get(name)![0], unitOf.get(name)!)

  return (
    <div ref={root} data-figure="calc" className={cn(panelClass, "grid gap-4 px-4 py-3 text-sm leading-normal", CALC_MATH, "[&_[data-hot]]:rounded-sm [&_[data-hot]]:bg-series-1/20")}>
      {/* 前提: 名前・値(押すと打ち込める)・出どころ・メモ */}
      <div data-calc-inputs className="grid grid-cols-[max-content_max-content_max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
        {inputs.map((x) => {
          const vs = over.get(x.name) ?? x.values
          const changed = over.has(x.name)
          return (
            <div key={x.name} {...row(x.name)} className={cn("col-span-4 grid grid-cols-subgrid items-center transition-opacity motion-reduce:transition-none", dim(x.name))}>
              <span className="font-medium">{x.name}</span>
              <span className="flex flex-wrap items-center gap-1">
                {vs.map((v, i) => (
                  <Fragment key={i}>
                    {i > 0 && <span className="text-faint">・</span>}
                    <ValueField text={calcValue(v, x.unit)} label={`${x.name}${vs.length > 1 ? ` ${i + 1}つ目` : ""}の値`} onCommit={(t) => {
                      const nv = parseCalcValue(t, x.unit)
                      if (nv === null) return false
                      set(x, i, nv)
                      return true
                    }} />
                  </Fragment>
                ))}
                {changed && (
                  // 元の値を見せたまま戻せるようにする(どこまで動かしたかを、戻す前に読める)
                  <button type="button" data-calc-reset onClick={() => reset(x)} className="inline-flex items-center gap-1 rounded-sm px-1 text-fine text-muted-foreground hover:bg-hover hover:text-ink" aria-label={`${x.name}を元の値 ${x.values.map((v) => calcValue(v, x.unit)).join("・")} に戻す`}>
                    <RotateCcw className="size-3" aria-hidden="true" />元 {x.values.map((v) => calcValue(v, x.unit)).join("・")}
                  </button>
                )}
              </span>
              <span>{x.source && <Badge variant={SOURCE_VARIANT[x.source]} data-calc-source={x.source}>{x.source}</Badge>}</span>
              <span className="text-muted-foreground">{x.note}</span>
            </div>
          )
        })}
      </div>
      {/* 式: 名前 = 式、= 値を入れた形、結果(場合ごとの列) */}
      <div data-calc-formulas className="grid items-start gap-x-4 gap-y-3 border-t border-line pt-3" style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${cases}, max-content)` }}>
        {axis && (
          <div className="col-span-full grid grid-cols-subgrid">
            <span />
            {axis.values.map((_, i) => (
              // 場合の列の見出し。押すと、値を入れた形をこの場合の値で見せる(どの列の数がどう出たかを辿れるように)
              <button key={i} type="button" data-calc-case={i} aria-pressed={pick === i} onClick={() => setPick(i)} className={cn("rounded-sm px-2 py-0.5 text-right text-fine text-muted-foreground hover:bg-hover", pick === i && "bg-soft font-semibold text-ink")}>
                {axis.name} {calcValue((over.get(axis.name) ?? axis.values)[i], axis.unit)}
              </button>
            ))}
          </div>
        )}
        {formulas.map((x) => (
          <div key={x.name} {...row(x.name)} className={cn("col-span-full grid grid-cols-subgrid items-start transition-opacity motion-reduce:transition-none", dim(x.name))}>
            <div className="min-w-0 overflow-x-auto">
              <div className="w-max">
                <span className="font-semibold">{x.name}</span> <MathLine body={`<mo>=</mo>${calcMathML(x.expr)}`} />
              </div>
              <div data-calc-filled className="w-max text-muted-foreground">
                <MathLine body={`<mo>=</mo>${calcMathML(x.expr, valueAt)}`} />
              </div>
              {x.note && <div className="text-fine text-faint">{x.note}</div>}
            </div>
            {now.get(x.name)!.map((v, i) => {
              const was = base.get(x.name)![i]
              return (
                <Result key={i} picked={!!axis && pick === i}>
                  <span data-calc-result={x.name} className="text-base font-semibold text-ink tabular-nums">{calcValue(v, x.unit)}</span>
                  {/* 前提を変えた結果には、書いた前提での値を添える(どれだけ動いたかを、戻さずに比べられる) */}
                  {differs(v, was) && <span data-calc-was className="text-fine text-faint tabular-nums">元 {calcValue(was, x.unit)}</span>}
                </Result>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/** 結果の1つ。場合の列で選んだ列は地の色で、値を入れた形がその列の値だと分かるようにする */
function Result({ picked, children }: { picked: boolean; children: ReactNode }) {
  return <div className={cn("grid justify-items-end rounded-sm px-2 py-0.5", picked && "bg-soft")}>{children}</div>
}

/**
 * 前提の値。ふだんは全周の枠の付いた値で、押すと打ち込める(枠は「ここは変えられる」の印。片側の線にしない)。
 * Enter かフォーカスを外すと確定し、読めない値は確定せずに誤りの色の枠のまま残す。Esc で打つのをやめる
 */
function ValueField({ text, label, onCommit }: { text: string; label: string; onCommit: (t: string) => boolean }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const box = "rounded-sm border px-1.5 py-0.5 tabular-nums"
  if (edit === null)
    return (
      <button type="button" data-calc-value aria-label={`${label} ${text}(押して変える)`} onClick={() => setEdit(text)} className={cn(box, "border-line bg-soft hover:border-line-2")}>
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
