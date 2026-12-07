import { Grid3x3 } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Checks, chipsClass, cn, List, Page, RefChip, Row, RowId, SectionHead } from "../components/parts"
import { useSpec } from "../lib/store"

const cellClass = "px-2.5 py-2 text-center align-middle whitespace-nowrap"

export function Stories() {
  const { model, select, selected } = useSpec()
  const s = model.spec
  const cols = [...s.flows.map((f) => f.id), ...s.endpoints.map((e) => e.id)]
  const orphan = cols.filter((c) => !s.stories.some((st) => st.refs.includes(c)))
  return (
    <Page title="ストーリー">
      <List>
        {s.stories.map((st) => (
          <div key={st.id} data-ref={st.id} aria-current={selected === st.id || undefined}>
            <Row selected={selected === st.id} onClick={() => select(st.id)}>
              <RowId>{st.id}</RowId>
              <span>{st.want}</span>
            </Row>
            <div className="-mt-1 grid gap-3 pr-4.5 pb-4 pl-21.5 max-md:pl-16.5">
              <Checks items={st.acceptance} />
              <div className={chipsClass}>
                {st.refs.map((r) => (
                  <RefChip key={r} id={r} />
                ))}
              </div>
            </div>
          </div>
        ))}
      </List>

      <SectionHead icon={Grid3x3} title="トレーサビリティ">
        {orphan.length > 0 && <span className="text-xs text-mod">紐づかない {orphan.length}</span>}
      </SectionHead>
      <List>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={cn(cellClass, "text-left")} />
              {cols.map((c) => (
                <TableHead key={c} className={cellClass} title={model.refs.get(c)?.title}>
                  <button type="button" className={cn("cursor-pointer font-mono text-2xs font-medium hover:text-ink", orphan.includes(c) ? "text-mod" : "text-faint")} onClick={() => select(c)}>
                    {c}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.stories.map((st) => (
              <TableRow key={st.id}>
                <TableCell className={cn(cellClass, "text-left")}>
                  <span className="flex max-w-[340px] items-center gap-2 max-md:max-w-[160px]">
                    <RowId className="flex-none">{st.id}</RowId>
                    <span className="truncate">{st.want}</span>
                  </span>
                </TableCell>
                {cols.map((c) => (
                  <TableCell key={c} className={cellClass}>
                    {st.refs.includes(c) ? <span className="inline-block size-2 rounded-full bg-primary" aria-label="関連あり" /> : null}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </List>
    </Page>
  )
}
