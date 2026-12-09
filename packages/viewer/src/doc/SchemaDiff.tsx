import { columnKeys, columnRef, type Column, type Table } from "@shinaps/devview-schema"
import { Database } from "lucide-react"
import { Fragment } from "react"
import { Change, DIFF_BG, DIFF_NUM } from "../components/parts"
import { cn } from "../lib/utils"

/** 列の定義のうち、行に並べる属性。変わったかどうかもこの単位で比べる */
type Def = { keys: string; name: string; type: string; ref: string }
type Kind = "-" | "+" | " "

const def = (c: Pick<Column, "name" | "type" | "key" | "ref" | "null">): Def => ({
  keys: [...columnKeys(c), ...(columnRef(c) ? ["FK"] : [])].join(" "),
  name: c.name,
  type: c.type + (c.null ? " NULL" : ""),
  ref: columnRef(c) ? `→ ${columnRef(c)}` : "",
})
/** 変更前の定義。before に書いた属性だけ差し替える(書いていない属性は変わっていない) */
const beforeDef = (c: Column) => def({ ...c, ...c.before })
const ATTRS = ["keys", "name", "type", "ref"] as const
/** 変わった語を強調する色。行の地より濃くして、ファイルの差分の単語の強調と同じ見え方にする */
const WORD = { "-": "rounded-sm bg-err/25", "+": "rounded-sm bg-new/25", " ": "" }

/** 片側の1行。ない側は地の色を変えて、行がないことを示す(ファイルの差分の空き行と同じ) */
function Side({ row, d, other, kind, first }: { row: string; d?: Def; other?: Def; kind: Kind; first?: boolean }) {
  const side = first ? "before" : "after"
  if (!d) return <div data-empty={`${side}:${row}`} className={cn("col-span-5 bg-soft", !first && "border-l border-line")} />
  // 変更の行では、反対側の同じ属性にない語だけを強調する(「IDX FK」に索引を足したなら IDX だけ、型が変わったなら型だけ)
  const cell = (a: (typeof ATTRS)[number], className: string) => {
    const theirs = new Set(other?.[a].split(" "))
    return (
      <span data-cell={a === "name" ? `${side}:${row}` : undefined} className={cn("pr-3 whitespace-pre", DIFF_BG[kind], className)}>
        {d[a]
          ? d[a].split(" ").map((w, i) => {
              const hit = other && kind !== " " && !theirs.has(w)
              return (
                <Fragment key={i}>
                  {i > 0 && " "}
                  <span data-changed={hit ? a : undefined} className={cn(hit && WORD[kind], hit && "px-0.5")}>
                    {w}
                  </span>
                </Fragment>
              )
            })
          : " "}
      </span>
    )
  }
  return (
    <>
      <span aria-hidden="true" className={cn("pr-2 pl-3 text-right select-none", DIFF_BG[kind], DIFF_NUM[kind], !first && "border-l border-line")}>
        {kind === " " ? "" : kind}
      </span>
      {cell("keys", "text-fine font-semibold text-primary")}
      {cell("name", "font-medium text-ink")}
      {cell("type", "text-muted-foreground")}
      {cell("ref", "text-muted-foreground")}
    </>
  )
}

/** テーブルの列を、変更前(左)と変更後(右)の行に並べる。同じ列は同じ行に、片側にしかない列の反対側は空き行にする */
function rows(t: Table) {
  return t.columns.map((c) => {
    const gone = t.change === "removed" || c.change === "removed"
    const added = t.change === "new" || c.change === "new"
    const left = added ? undefined : c.change === "modified" ? beforeDef(c) : def(c)
    const right = gone ? undefined : def(c)
    const same = left && right && ATTRS.every((a) => left[a] === right[a])
    const kind: { left: Kind; right: Kind } = same ? { left: " ", right: " " } : { left: "-", right: "+" }
    return { name: c.name, left, right, kind }
  })
}

/**
 * テーブル定義の変更前後(```devview er diff)。変更のあったテーブルごとに、列の定義(キー・列名・型と NULL・参照先)を
 * ファイルの差分の左右表示と同じ形で並べる。追加は右だけ、削除は左だけ、変更は両側に出して変わった属性だけを濃く強調する。
 * 関係(線)の変化は、外部キーの列の参照先の変化として読む
 */
export function SchemaDiff({ tables }: { tables: Table[] }) {
  const changed = tables.filter((t) => t.change || t.columns.some((c) => c.change))
  return (
    <div className="grid gap-3">
      {changed.map((t) => (
        <figure key={t.name} data-copy={t.name} data-schema-diff={t.name} className="overflow-hidden rounded-lg border border-line bg-panel">
          <figcaption className="flex items-center gap-2 border-b border-line bg-soft px-3 py-1.5">
            <Database strokeWidth={1.75} aria-hidden="true" className="flex-none text-faint" />
            <span className={cn("font-mono text-sm font-semibold", t.change === "removed" && "line-through decoration-err/70")}>{t.name}</span>
            {t.change && <Change change={t.change} />}
          </figcaption>
          {/* 片側5列(印・キー・列名・型・参照先)を全行で揃える。入りきらないときは枠の中で横にスクロールする */}
          <div className="grid grid-cols-[auto_max-content_max-content_max-content_minmax(max-content,1fr)_auto_max-content_max-content_max-content_minmax(max-content,1fr)] overflow-x-auto py-1.5 font-mono text-xs leading-6">
            {rows(t).map((r) => (
              <Fragment key={r.name}>
                <Side row={r.name} d={r.left} other={r.right} kind={r.kind.left} first />
                <Side row={r.name} d={r.right} other={r.left} kind={r.kind.right} />
              </Fragment>
            ))}
          </div>
        </figure>
      ))}
    </div>
  )
}
