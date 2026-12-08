import { Grid3x3 } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { Checks, chipsClass, List, Page, RefChip, RowId, rowClass, Section } from "../components/parts"
import { refTitle } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"

const cellClass = "px-2.5 py-2 text-center align-middle whitespace-nowrap"

export function Stories() {
  const { model } = useSpecData()
  const { select, selected } = useUI()
  const s = model.spec
  const cols = [...s.flows.map((f) => f.id), ...s.endpoints.map((e) => e.id)]
  const orphan = cols.filter((c) => !s.stories.some((st) => st.refs.includes(c)))
  return (
    <Page title="ストーリー">
      <List>
        {s.stories.map((st) => (
          // 行全体を押せるとチップ(別のボタン)を入れ子にできないので、選択は見出しのボタンが受け持つ
          <div key={st.id} data-ref={st.id} className={cn(rowClass(), "items-start", selected === st.id && "bg-primary-soft")}>
            <RowId className="h-6">{st.id}</RowId>
            <div className="grid min-w-0 gap-3">
              <button type="button" className="-mx-1.5 -my-0.5 cursor-pointer rounded-md px-1.5 py-0.5 text-left font-medium hover:bg-hover" aria-current={selected === st.id || undefined} onClick={() => select(st.id)}>
                {st.want}
              </button>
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

      <Section icon={Grid3x3} title="トレーサビリティ" actions={orphan.length > 0 && <span className="text-xs text-mod">紐づかない {orphan.length}</span>}>
        <List>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={cn(cellClass, "text-left")}>
                  <span className="sr-only">ストーリー</span>
                </TableHead>
                {cols.map((c) => (
                  <TableHead key={c} className={cellClass}>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            className={cn("cursor-pointer rounded-sm px-1 font-mono text-2xs font-medium hover:text-ink", orphan.includes(c) ? "text-mod" : "text-muted-foreground")}
                            onClick={() => select(c)}
                          />
                        }
                      >
                        {c}
                      </TooltipTrigger>
                      <TooltipContent side="top">{refTitle(model, c)}</TooltipContent>
                    </Tooltip>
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
                      <span className="min-w-0 truncate" title={st.want}>
                        {st.want}
                      </span>
                    </span>
                  </TableCell>
                  {cols.map((c) => (
                    <TableCell key={c} className={cellClass}>
                      {st.refs.includes(c) ? <span className="inline-block size-2 rounded-full bg-primary" role="img" aria-label={`${st.id} は ${c} に関連`} /> : null}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </List>
      </Section>
    </Page>
  )
}
