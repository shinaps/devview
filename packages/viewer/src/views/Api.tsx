import type { Field } from "@specview/schema"
import { ArrowDownToLine, ArrowUpFromLine, OctagonAlert } from "lucide-react"
import type { ReactNode } from "react"
import {
  Card,
  CardFoot,
  CardHead,
  CardTitle,
  Change,
  chipsClass,
  cn,
  emptyClass,
  FieldName,
  FieldTable,
  FieldType,
  listClass,
  Method,
  Page,
  RefChip,
  rowClass,
  RowId,
  RowSide,
  Tag,
} from "../components/parts"
import { Listbox, ListboxItem } from "@/components/ui/listbox"
import { TableCell, TableRow } from "@/components/ui/table"
import { useSpec } from "../lib/store"

function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="flex items-center gap-1.5 px-4.5 pt-4 pb-1.5 text-xs font-medium text-faint">{children}</h3>
}

function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  if (!fields.length) return <div className={emptyClass}>なし</div>
  return (
    <FieldTable>
      {fields.map((f) => (
        <TableRow key={f.name} data-change={f.change}>
          <TableCell>
            <span className="inline-flex items-center gap-1.5">
              <FieldName>{f.name}</FieldName>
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
      ))}
    </FieldTable>
  )
}

export function Api() {
  const { model, selected, select } = useSpec()
  const eps = model.spec.endpoints
  const current = eps.find((e) => e.id === selected) ?? eps.find((e) => e.request.length > 1) ?? eps[0]
  if (!current)
    return (
      <Page title="API">
        <div className={emptyClass}>この機能で新しく増えるエンドポイントはありません</div>
      </Page>
    )
  return (
    <Page title="API">
      <Listbox aria-label="エンドポイント" className={listClass} value={current.id} onValueChange={select}>
        {eps.map((e) => (
          <ListboxItem
            key={e.id}
            value={e.id}
            label={`${e.method} ${e.path}`}
            className={cn(rowClass({ interactive: true }), "grid-cols-[44px_minmax(0,1.1fr)_minmax(0,1.2fr)_auto] max-md:grid-cols-[36px_minmax(0,1fr)_auto]")}
            data-ref={e.id}
          >
            <RowId>{e.id}</RowId>
            <span className="flex min-w-0 items-center gap-2.5">
              <Method method={e.method} />
              <code className="truncate">{e.path}</code>
            </span>
            <span className="truncate text-muted-foreground max-md:hidden">{e.summary}</span>
            <RowSide className="max-md:col-start-auto">
              <Change change={e.change} />
            </RowSide>
          </ListboxItem>
        ))}
      </Listbox>

      <Card className="mt-4">
        <CardHead>
          <Method method={current.method} />
          <CardTitle mono>{current.path}</CardTitle>
          <Change change={current.change} />
          <span className="ml-auto text-xs whitespace-nowrap text-faint">{current.auth}</span>
        </CardHead>
        <div className="grid grid-cols-2 max-md:grid-cols-1">
          <section>
            <SubHead>
              <ArrowDownToLine size={13} />
              リクエスト
            </SubHead>
            <Fields fields={current.request} optional="任意" />
          </section>
          <section className="border-l border-line max-md:border-t max-md:border-l-0">
            <SubHead>
              <ArrowUpFromLine size={13} />
              レスポンス <code className="text-ink">{current.response.status}</code>
            </SubHead>
            <Fields fields={current.response.fields} optional="省略あり" />
          </section>
        </div>
        {current.errors.length > 0 && (
          <section className="border-t border-line">
            <SubHead>
              <OctagonAlert size={13} />
              エラー
            </SubHead>
            <FieldTable>
              {current.errors.map((x) => (
                <TableRow key={x.code}>
                  <TableCell className="w-14 font-mono text-[0.89em] font-medium text-mod">{x.status}</TableCell>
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
                <RefChip key={s.id} id={s.id} full />
              ))}
          </div>
        </CardFoot>
      </Card>
    </Page>
  )
}
