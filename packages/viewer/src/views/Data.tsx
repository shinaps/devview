import { FileJson } from "lucide-react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardFoot, CardHead, CardTitle, Change, Checks, chipsClass, FieldTable, FieldTree, FieldType, KindIcon, Page, RefChip, ReviewOf, Tag } from "../components/parts"
import { useSpecData, useUI } from "../lib/store"

export function Data() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  /** 置き場所の部品の種類アイコン。部品が見つからなければファイルのアイコン */
  const storeIcon = (store: string) => {
    const c = model.components.get(store)
    return c ? (
      <KindIcon kind={c.kind} size="sm" />
    ) : (
      <span className="grid size-6 flex-none place-items-center rounded-md border border-line bg-soft text-faint">
        <FileJson size={14} aria-hidden="true" />
      </span>
    )
  }
  return (
    <Page title="データ">
      {s.data.tables.map((t) => {
        return (
          <Card key={t.name} data-ref={t.name} current={selected === t.name}>
            <CardHead onClick={() => select(t.name)} selected={selected === t.name}>
              {storeIcon(t.store)}
              <CardTitle removed={t.change === "removed"}>{t.name}</CardTitle>
              <Change change={t.change} />
              <ReviewOf id={t.name} label />
              {t.file && <code className="min-w-0 truncate text-xs text-muted-foreground">{t.file}</code>}
            </CardHead>
            <FieldTable cols={["name", "type", "key", "desc"]}>
              <FieldTree
                items={t.columns}
                row={(c, name) => (
                  <TableRow data-change={c.change}>
                    <TableCell>
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {name}
                        {c.change && <Change change={c.change} />}
                      </span>
                    </TableCell>
                    <TableCell>
                      <FieldType>{c.type}</FieldType>
                    </TableCell>
                    <TableCell>
                      {c.key && (
                        <span title={keyHint(c.key)}>
                          <Tag>{c.key}</Tag>
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{c.desc}</TableCell>
                  </TableRow>
                )}
              />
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
          <CardHead onClick={() => select(b.name)} selected={selected === b.name}>
            {storeIcon(b.store)}
            <CardTitle removed={b.change === "removed"}>{b.name}</CardTitle>
            <Change change={b.change} />
            <ReviewOf id={b.name} label />
            <code className="min-w-0 text-xs text-muted-foreground">{b.key}</code>
          </CardHead>
          <Checks items={b.rules} className="px-4.5 py-3.5" />
        </Card>
      ))}
    </Page>
  )
}

/** key 列の記号の意味。表の中では短い記号のまま、ホバーで読めるようにする */
function keyHint(key: string): string | undefined {
  if (key.startsWith("→")) return `参照: ${key.slice(1).trim()} の ID を入れる`
  return { PK: "主キー", FK: "外部キー", IDX: "インデックス", UQ: "一意" }[key.toUpperCase()]
}
