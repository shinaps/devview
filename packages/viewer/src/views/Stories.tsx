import { Grid3x3 } from "lucide-react"
import { Checks, chipsClass, cn, List, Page, RefChip, Row, RowId, SectionHead } from "../components/ui"
import { useSpec } from "../lib/store"

const cellClass = "border-b border-line px-2.5 py-2 text-center whitespace-nowrap"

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
      <List className="overflow-x-auto">
        <table className="w-full text-md">
          <thead>
            <tr>
              <th className={cn(cellClass, "text-left")} />
              {cols.map((c) => (
                <th key={c} className={cellClass} title={model.refs.get(c)?.title}>
                  <button type="button" className={cn("cursor-pointer font-mono text-2xs font-medium hover:text-ink", orphan.includes(c) ? "text-mod" : "text-faint")} onClick={() => select(c)}>
                    {c}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_tr:last-child_td]:border-b-0">
            {s.stories.map((st) => (
              <tr key={st.id}>
                <td className={cn(cellClass, "text-left")}>
                  <span className="flex max-w-[340px] items-center gap-2 max-md:max-w-[160px]">
                    <RowId className="flex-none">{st.id}</RowId>
                    <span className="truncate">{st.want}</span>
                  </span>
                </td>
                {cols.map((c) => (
                  <td key={c} className={cellClass}>
                    {st.refs.includes(c) ? <span className="inline-block size-2 rounded-full bg-accent" aria-label="関連あり" /> : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </List>
    </Page>
  )
}
