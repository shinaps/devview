import type { Field } from "@specview/schema"
import { ArrowDownToLine, ArrowUpFromLine, Network, OctagonAlert, Timer } from "lucide-react"
import { useCallback, useMemo, type CSSProperties, type ReactNode } from "react"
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
  fieldTracks,
  type FieldCol,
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
  Tag,
} from "../components/parts"
import { Listbox, ListboxItem } from "@/components/ui/listbox"
import { TableCell, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { endpointSpec } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { ArchCanvas } from "./ArchCanvas"

/** 入出力とエラーの表が乗る列(リクエスト・レスポンス・エラーで同じにして、列の始まりをそろえる) */
const TRACKS: FieldCol[] = ["name", "type", "desc"]

function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="col-span-full flex items-center gap-1.5 px-4.5 pt-4 pb-1.5 text-xs font-medium text-muted-foreground [&>svg]:text-faint">{children}</h3>
}

function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  if (!fields.length) return <div className={cn(emptyClass, "col-span-full")}>なし</div>
  return (
    <FieldTable cols={["name", "type", "desc"]} shared>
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
  // API のないスペックではこのビューを出さない(viewsFor)
  if (!current) return null
  return (
    <Page title="API">
      {/*
        一覧は列を親のグリッドで1度だけ決め、行はそれに乗る(行ごとに列を決めると、右端の長さで説明の始まりがずれる)。
        行の左右の余白は、端の細い列と列の間隔で取る(サブグリッドの行に余白を付けると、端の列が余白の分だけ狭くなる)。
        列: ID・メソッド・パス・説明・キャッシュ・影響・照合・変更。印はそれぞれ自分の列に置き、縦にそろえる。
        狭い画面では説明とキャッシュを外す(全文は下のカードにある)
      */}
      <Listbox
        aria-label="エンドポイント"
        data-cols
        className={cn(
          listClass,
          "grid grid-cols-[6px_44px_max-content_fit-content(24rem)_minmax(0,1fr)_fit-content(14rem)_repeat(3,max-content)_6px] max-lg:grid-cols-[6px_44px_max-content_minmax(0,1fr)_repeat(3,max-content)_6px]",
        )}
        value={current.id}
        onValueChange={onSelect}
      >
        {eps.map((e) => (
          <ListboxItem
            key={e.id}
            value={e.id}
            label={`${e.method} ${e.path}`}
            className={cn(rowClass({ interactive: true }), "col-span-full grid-cols-subgrid items-center px-0 max-md:grid-cols-subgrid [&>:first-child]:col-start-2")}
            data-ref={e.id}
            data-row
          >
            <RowId>{e.id}</RowId>
            <Method method={e.method} />
            <code className={cn("min-w-0 truncate", e.change === "removed" && "text-muted-foreground line-through")} title={e.path}>
              {e.path}
            </code>
            <span className="min-w-0 truncate text-muted-foreground max-lg:hidden" title={e.summary}>
              {e.summary}
            </span>
            <span className="flex min-w-0 max-lg:hidden">{e.cache && <Cache text={e.cache} />}</span>
            <span className="flex">
              <ImpactOf id={e.id} />
            </span>
            <span className="flex w-3.5">
              <ReviewOf id={e.id} />
            </span>
            <span className="flex">
              <Change change={e.change} />
            </span>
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
        {/*
          リクエスト・レスポンス・エラーの表を1つのグリッドに乗せ、列(名前・型・説明)の始まりをそろえる。
          幅に余裕があればリクエストとレスポンスを左右に並べ、エラーは左の列に合わせる
        */}
        <div className="@container">
          <div
            data-cols
            style={{ "--one": fieldTracks(TRACKS), "--two": `${fieldTracks(TRACKS)} ${fieldTracks(TRACKS)}` } as CSSProperties}
            className="md:grid md:grid-cols-(--one) md:@min-[880px]:grid-cols-(--two) md:[&_[data-slot=table-container]]:contents"
          >
            <section className="col-span-full grid-cols-subgrid content-start md:grid md:@min-[880px]:col-span-3">
              <SubHead>
                <ArrowDownToLine size={13} />
                リクエスト
              </SubHead>
              <Fields fields={current.request} optional="任意" />
            </section>
            <section className="col-span-full grid-cols-subgrid content-start border-t border-line md:grid md:@min-[880px]:col-span-3 md:@min-[880px]:border-t-0 md:@min-[880px]:border-l">
              <SubHead>
                <ArrowUpFromLine size={13} />
                レスポンス <code className="text-ink">{current.response.status}</code>
              </SubHead>
              <Fields fields={current.response.fields} optional="省略あり" />
            </section>
            {current.errors.length > 0 && (
              <section className="col-span-full grid-cols-subgrid content-start border-t border-line md:grid">
                <SubHead>
                  <OctagonAlert size={13} />
                  エラー
                </SubHead>
                <FieldTable cols={["status", "name", "desc"]} shared>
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
          </div>
        </div>
        <CardFoot>
          <div className={chipsClass}>
            <RefChip id={current.component} />
            {[...(model.backlinks.get(current.id) ?? [])]
              .filter((id) => model.refs.get(id)?.kind === "story")
              .map((id) => (
                <RefChip key={id} id={id} />
              ))}
          </div>
        </CardFoot>
      </Card>
    </Page>
  )
}
