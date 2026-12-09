import { reveal } from "@/lib/utils"
import { columnKeys, columnRef, type Bucket, type Table } from "@shinaps/devview-schema"
import { FileJson } from "lucide-react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardFoot, CardHead, CardTitle, Change, Checks, chipsClass, FieldTable, FieldTree, FieldType, KindIcon, RefChip, ImpactOf, ReviewOf, Tag } from "../components/parts"
import { useSpecData, useUI } from "../lib/store"

const top = (cols: { name: string }[]) => new Set(cols.map((c) => c.name))

/**
 * key 列の記号。表の中では短い記号のまま、ホバーで意味を出す。
 * 「→ X」は参照で、X が同じ表の項目か別の表なら、押すとそこへ移る(押せそうに見えて何も起きない、をなくす)
 */
function KeyTag({ k, table, names }: { k: string; table: string; names: Set<string> }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = k.startsWith("→") ? k.slice(1).trim() : ""
  // 「テーブル名.列名」の参照は、そのテーブルへ移る
  const target = ref && !names.has(ref) && !model.refs.has(ref) && ref.includes(".") ? ref.slice(0, ref.lastIndexOf(".")) : ref
  const hint = ref ? `外部キー: ${ref} を指す` : { PK: "主キー", FK: "外部キー", IDX: "インデックス", UQ: "一意" }[k.toUpperCase()]
  const row = names.has(target)
  const other = !row && model.refs.has(target) && ["table", "bucket"].includes(model.refs.get(target)!.kind)
  if (!row && !other) {
    return (
      <span title={hint}>
        <Tag>{k}</Tag>
      </span>
    )
  }
  const jump = () => {
    if (other) return go(target)
    const card = document.querySelector(`[data-ref="${CSS.escape(table)}"]`)
    const el = card?.querySelector(`[data-field="${CSS.escape(target)}"]`)
    // 表は grid で組んでいて行(tr)は display: contents なので、位置も塗りもセルに対して行う
    const cells = [...(el?.children ?? [])]
    if (!cells.length) return
    reveal(cells[0], "center")
    // 移った先の行を一瞬だけ塗って、どこへ来たかを示す
    for (const td of cells) td.animate([{ backgroundColor: "var(--color-hover)" }, { backgroundColor: "transparent" }], { duration: 1600, easing: "ease-out" })
  }
  return (
    <button type="button" title={`${hint}(押すと ${target} へ移る)`} onClick={jump} className="cursor-pointer rounded-md hover:opacity-80">
      <Tag className="underline decoration-dotted underline-offset-2">{k}</Tag>
    </button>
  )
}

/** 置き場所の部品の種類アイコン。部品が見つからなければファイルのアイコン */
function StoreIcon({ store }: { store: string }) {
  const { model } = useSpecData()
  const c = model.components.get(store)
  return c ? (
    <KindIcon kind={c.kind} icon={c.icon} size="sm" />
  ) : (
    <span className="grid size-6 flex-none place-items-center rounded-md border border-line bg-soft text-faint">
      <FileJson aria-hidden="true" />
    </span>
  )
}

/** テーブル1つのカード(列の木と、使う部品)。データのビューと文書の埋め込みで使う */
export function TableCard({ t }: { t: Table }) {
  return (
    <Card data-ref={t.name}>
      <CardHead>
        <StoreIcon store={t.store} />
        <CardTitle removed={t.change === "removed"}>{t.name}</CardTitle>
        <Change change={t.change} />
        <ReviewOf id={t.name} label />
        <ImpactOf id={t.name} />
        {t.file && <code className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{t.file}</code>}
      </CardHead>
      <FieldTable cols={["name", "type", "key", "desc"]}>
        <FieldTree
          items={t.columns}
          row={(c, name, path) => (
            <TableRow data-change={c.change} data-field={path}>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {name}
                  {/* 名前を変えた列は、前の名前を打ち消し線で添える(カードだけ見ても、前の列と同じものだと分かるように) */}
                  {c.renamedFrom && (
                    <span data-renamed-from className="font-mono text-xs text-muted-foreground line-through decoration-err/70" title="変更前の列名">
                      {c.renamedFrom}
                    </span>
                  )}
                  {c.change && <Change change={c.change} />}
                  {path === c.name && <ImpactOf id={`${t.name}.${c.name}`} />}
                </span>
              </TableCell>
              <TableCell>
                <FieldType>{c.type}</FieldType>
                {c.null && <span className="ml-1.5 font-mono text-xs text-faint">NULL</span>}
              </TableCell>
              <TableCell>
                <span className="inline-flex flex-wrap gap-1">
                  {columnKeys(c).map((k) => (
                    <KeyTag key={k} k={k} table={t.name} names={top(t.columns)} />
                  ))}
                  {columnRef(c) && <KeyTag k={`→ ${columnRef(c)}`} table={t.name} names={top(t.columns)} />}
                </span>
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
}

/** バケット1つのカード(キーの形と決まり) */
export function BucketCard({ b }: { b: Bucket }) {
  return (
    <Card data-ref={b.name}>
      <CardHead>
        <StoreIcon store={b.store} />
        <CardTitle removed={b.change === "removed"}>{b.name}</CardTitle>
        <Change change={b.change} />
        <ReviewOf id={b.name} label />
        <ImpactOf id={b.name} />
        <code className="min-w-0 text-xs text-muted-foreground">{b.key}</code>
      </CardHead>
      <Checks items={b.rules} className="px-4.5 py-3.5" />
    </Card>
  )
}
