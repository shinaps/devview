import { Archive, FileJson } from "lucide-react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardFoot, CardHead, CardTitle, Change, Checks, chipsClass, FieldName, FieldTable, FieldType, KIND_ICON, Page, RefChip, Tag } from "../components/parts"
import { useSpec } from "../lib/store"

export function Data() {
  const { model, select, selected } = useSpec()
  const s = model.spec
  const comp = (id: string) => s.components.find((c) => c.id === id)
  return (
    <Page title="データ">
      {s.data.tables.map((t) => {
        const Icon = comp(t.store) ? KIND_ICON[comp(t.store)!.kind] : FileJson
        return (
          <Card key={t.name} data-ref={t.name} current={selected === t.name}>
            <CardHead onClick={() => select(t.name)}>
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
              <CardTitle>{t.name}</CardTitle>
              <Change change={t.change} />
              {t.file && <code className="truncate text-xs text-faint">{t.file}</code>}
            </CardHead>
            <FieldTable>
              {t.columns.map((c) => (
                <TableRow key={c.name} data-change={c.change}>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <FieldName>{c.name}</FieldName>
                      {c.change && <Change change={c.change} />}
                    </span>
                  </TableCell>
                  <TableCell>
                    <FieldType>{c.type}</FieldType>
                  </TableCell>
                  <TableCell>{c.key && <Tag>{c.key}</Tag>}</TableCell>
                  <TableCell className="text-muted-foreground">{c.desc}</TableCell>
                </TableRow>
              ))}
            </FieldTable>
            {t.accessedBy.length > 0 && (
              <CardFoot>
                <div className={chipsClass}>
                  {t.accessedBy.map((a) => (
                    <RefChip key={a} id={a} />
                  ))}
                </div>
              </CardFoot>
            )}
          </Card>
        )
      })}
      {s.data.buckets.map((b) => (
        <Card key={b.name} data-ref={b.name} current={selected === b.name}>
          <CardHead onClick={() => select(b.name)}>
            <Archive size={14} strokeWidth={1.75} aria-hidden="true" />
            <CardTitle>{b.name}</CardTitle>
            <Change change={b.change} />
            <code className="text-xs text-faint">{b.key}</code>
          </CardHead>
          <Checks items={b.rules} className="px-4 py-3" />
        </Card>
      ))}
    </Page>
  )
}
