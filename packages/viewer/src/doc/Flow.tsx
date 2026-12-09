import type { Endpoint, Field, Flow } from "@shinaps/devview-schema"
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Workflow } from "lucide-react"
import type { ReactNode } from "react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardHead, Change, CompName, FieldTable, FieldTree, FieldType, ImpactOf, Method, RefChip, ReviewOf, RowId, Tag } from "../components/parts"
import { FlowSteps } from "../components/FlowSteps"
import { useSpecData } from "../lib/store"

/** API の詳細の1項目。見出しは小さく、中身は見出しの右にそろえる */
function Part({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 max-md:grid-cols-1 max-md:gap-y-1">
      <div className="flex items-center gap-1.5 pt-px text-xs text-muted-foreground">{head}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** 受け取る・返す項目の表(名前・型・説明)。入れ子の項目は木で出す */
function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <FieldTable cols={["name", "type", "desc"]}>
        <FieldTree
          items={fields}
          row={(f, name) => (
            <TableRow data-change={f.change}>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {name}
                  {f.in && f.in !== "body" && <Tag className="ml-0.5">{f.in}</Tag>}
                  {!f.required && <span className="text-xs text-faint">{optional}</span>}
                  {f.change && <Change change={f.change} />}
                </span>
              </TableCell>
              <TableCell>
                <FieldType>{f.type}</FieldType>
              </TableCell>
              <TableCell className="text-muted-foreground">{f.desc}</TableCell>
            </TableRow>
          )}
        />
      </FieldTable>
    </div>
  )
}

/**
 * API 1つのカード。詳しい中身(受け取るもの・返すもの・エラー・キャッシュ・たどる部品)を最初から全部出す。
 * 文書だけで全部わかるように、押して開く所は作らない
 */
export function EndpointCard({ e }: { e: Endpoint }) {
  const { model } = useSpecData()
  return (
    <Card data-ref={e.id}>
      <CardHead>
        <Method method={e.method} />
        <code className="min-w-0 text-[15px] font-semibold wrap-anywhere">{e.path}</code>
        <Change change={e.change} />
        <ReviewOf id={e.id} label />
        <ImpactOf id={e.id} />
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {e.auth && <span>{e.auth}</span>}
          <RefChip id={e.component} />
        </span>
      </CardHead>
      <div className="grid gap-3.5 px-4.5 pt-3.5 pb-4.5 text-sm">
        {e.summary && <p className="text-[15px]">{e.summary}</p>}
        {e.request.length > 0 && (
          <Part
            head={
              <>
                <ArrowDownToLine size={12} aria-hidden="true" />
                受け取る
              </>
            }
          >
            <Fields fields={e.request} optional="任意" />
          </Part>
        )}
        <Part
          head={
            <>
              <ArrowUpFromLine size={12} aria-hidden="true" />
              返す <code>{e.response.status}</code>
            </>
          }
        >
          {e.response.fields.length > 0 ? <Fields fields={e.response.fields} optional="省略あり" /> : <span className="text-muted-foreground">本文なし</span>}
        </Part>
        {e.errors.length > 0 && (
          <Part head="エラー">
            <ul className="grid gap-1">
              {e.errors.map((x) => (
                <li key={`${x.status}${x.code}`} className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-2.5">
                  <code className="text-err">{x.status}</code>
                  <span>
                    <code className="text-xs">{x.code}</code>
                    {x.desc && <span className="ml-2 text-muted-foreground">{x.desc}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Part>
        )}
        {e.cache && <Part head="キャッシュ">{e.cache}</Part>}
        {/* 処理がたどる部品の順 */}
        {e.calls.length > 0 && (
          <Part head="たどる部品">
            <ol className="grid gap-1">
              {e.calls.map((k, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-1.5">
                  <CompName model={model} id={k.from ?? e.component} />
                  <ArrowRight size={12} className="text-faint" aria-label="へ" />
                  <CompName model={model} id={k.to} />
                  <span className="text-muted-foreground">{k.label}</span>
                </li>
              ))}
            </ol>
          </Part>
        )}
      </div>
    </Card>
  )
}

/** フローの見出しと手順図 */
export function FlowBlock({ flow, first, anchor }: { flow: Flow; first?: boolean; anchor: boolean }) {
  return (
    <section {...(anchor ? { "data-ref": flow.id } : { "data-copy": flow.id })} className={first ? undefined : "border-t border-line"}>
      <div className="flex items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-sm">
        <Workflow size={14} strokeWidth={1.75} aria-hidden="true" className="text-faint" />
        <RowId>{flow.id}</RowId>
        <span className="min-w-0 font-medium">{flow.title}</span>
        <span className="ml-auto flex items-center gap-2">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
        </span>
      </div>
      <FlowSteps flow={flow} />
    </section>
  )
}
