import type { Field } from "@specview/schema"
import { ArrowDownToLine, ArrowUpFromLine, Network, OctagonAlert, Timer } from "lucide-react"
import { useCallback, useMemo, type ReactNode } from "react"
import {
  Card,
  CardFoot,
  CardHead,
  CardTitle,
  Change,
  chipsClass,
  emptyClass,
  FieldName,
  FieldTable,
  FieldTree,
  FieldType,
  listClass,
  Method,
  Page,
  RefChip,
  ReviewNote,
  ImpactOf,
  ReviewOf,
  rowClass,
  RowId,
  RowSide,
  Tag,
} from "../components/parts"
import { Listbox, ListboxItem } from "@/components/ui/listbox"
import { TableCell, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { endpointSpec } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="flex items-center gap-1.5 px-4.5 pt-4 pb-1.5 text-xs font-medium text-muted-foreground [&>svg]:text-faint">{children}</h3>
}

function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  if (!fields.length) return <div className={emptyClass}>なし</div>
  return (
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
  )
}

/** キャッシュのしかた。一覧でも見比べられるよう、行の右に短く出す(全文はホバー) */
function Cache({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground", className)} title={`キャッシュ: ${text}`}>
      <Timer size={13} className="flex-none text-faint" aria-label="キャッシュ" />
      <span className="truncate">{text}</span>
    </span>
  )
}

export function Api() {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  const eps = model.spec.endpoints
  const current = (selected && model.endpoints.get(selected)) || eps[0]
  // 詳細は下のカードに出るので、インスペクタは開かない
  const onSelect = useCallback((id: string) => select(id, { inspector: false }), [select])
  // 構成図は spec が変わるたびに配置し直すので、同じ API の間は同じものを渡す
  const calls = useMemo(() => (current?.calls.length ? endpointSpec(model.spec, current) : undefined), [model.spec, current])
  if (!current)
    return (
      <Page title="API">
        <div className={emptyClass}>この機能で新しく増えるエンドポイントはありません</div>
      </Page>
    )
  return (
    <Page title="API">
      <Listbox aria-label="エンドポイント" className={listClass} value={current.id} onValueChange={onSelect}>
        {eps.map((e) => (
          <ListboxItem
            key={e.id}
            value={e.id}
            label={`${e.method} ${e.path}`}
            className={cn(rowClass({ interactive: true }), "items-center grid-cols-[44px_minmax(0,1.1fr)_minmax(0,1.2fr)_auto] max-lg:grid-cols-[44px_minmax(0,1fr)_auto] max-md:grid-cols-[44px_minmax(0,1fr)_auto]")}
            data-ref={e.id}
          >
            <RowId>{e.id}</RowId>
            <span className="flex min-w-0 items-center gap-2.5">
              <Method method={e.method} />
              <code className={cn("min-w-0 truncate", e.change === "removed" && "text-muted-foreground line-through")} title={e.path}>
                {e.path}
              </code>
            </span>
            <span className="min-w-0 truncate text-muted-foreground max-lg:hidden" title={e.summary}>
              {e.summary}
            </span>
            <RowSide className="my-0 max-md:col-start-auto">
              {e.cache && <Cache text={e.cache} className="max-w-56 max-lg:hidden" />}
              <ImpactOf id={e.id} />
              <ReviewOf id={e.id} />
              <Change change={e.change} />
            </RowSide>
          </ListboxItem>
        ))}
      </Listbox>

      <Card className="mt-4" data-copy={current.id}>
        <CardHead>
          <Method method={current.method} />
          <CardTitle mono removed={current.change === "removed"}>{current.path}</CardTitle>
          <Change change={current.change} />
          <ReviewOf id={current.id} label />
          <ImpactOf id={current.id} />
          <span className="ml-auto flex min-w-0 items-center gap-4">
            {current.cache && <Cache text={current.cache} />}
            {current.auth && <span className="text-xs whitespace-nowrap text-muted-foreground">{current.auth}</span>}
          </span>
        </CardHead>
        <ReviewNote id={current.id} />
        {calls && (
          // この API がたどる部品の構成。概要の構成図と同じ描き方で、API ごとの設計を判断できるようにする
          <section className="border-b border-line">
            <SubHead>
              <Network size={13} />
              構成
            </SubHead>
            <div className="px-4.5 pb-4">
              <ArchCanvas key={current.id} spec={calls} compact />
            </div>
          </section>
        )}
        <div className="@container">
          <div className="grid @min-[880px]:grid-cols-2">
          <section>
            <SubHead>
              <ArrowDownToLine size={13} />
              リクエスト
            </SubHead>
            <Fields fields={current.request} optional="任意" />
          </section>
          <section className="border-t border-line @min-[880px]:border-t-0 @min-[880px]:border-l">
            <SubHead>
              <ArrowUpFromLine size={13} />
              レスポンス <code className="text-ink">{current.response.status}</code>
            </SubHead>
            <Fields fields={current.response.fields} optional="省略あり" />
          </section>
          </div>
        </div>
        {current.errors.length > 0 && (
          <section className="border-t border-line">
            <SubHead>
              <OctagonAlert size={13} />
              エラー
            </SubHead>
            <FieldTable cols={["status", "name", "desc"]}>
              {current.errors.map((x) => (
                <TableRow key={x.code}>
                  <TableCell>
                    <code className="font-medium text-mod">{x.status}</code>
                  </TableCell>
                  <TableCell>
                    <FieldName>{x.code}</FieldName>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{x.desc}</TableCell>
                </TableRow>
              ))}
            </FieldTable>
          </section>
        )}
        <CardFoot>
          <div className={chipsClass}>
            <RefChip id={current.component} />
            {model.spec.stories
              .filter((s) => s.refs.includes(current.id))
              .map((s) => (
                <RefChip key={s.id} id={s.id} />
              ))}
          </div>
        </CardFoot>
      </Card>
    </Page>
  )
}
