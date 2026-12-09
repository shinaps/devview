import { reveal } from "@/lib/utils"
import { columnKeys, columnRef, primaryKey, type Bucket, type Column, type Table } from "@shinaps/devview-schema"
import { Clock, FileJson } from "lucide-react"
import { useMemo } from "react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardFoot, CardHead, CardTitle, Change, Checks, chipsClass, FieldTable, FieldTree, FieldType, KindIcon, RefChip, ImpactOf, ReviewOf, Tag } from "../components/parts"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Prose } from "../components/Markdown"

const top = (cols: { name: string }[]) => new Set(cols.map((c) => c.name))

/** 列の札。複合主キーの PK には「複合」を添える(1列だけで一意だと読み違えないように) */
const keyText = (k: string, composite: boolean) => (k === "PK" && composite ? "PK 複合" : k)
const KEY_HINT: Record<string, string> = { PK: "主キー", FK: "外部キー", IDX: "インデックス", UQ: "一意", PART: "パーティションのキー", CLUSTER: "クラスタのキー" }

/* フィールド表の1つのセルの左右の余白(px-4.5 の両側)。列の幅はセルの余白を含めて決める */
const CELL_PAD = rem(2.25)
/** FieldTree の入れ子の1段の字下げ(parts の INDENT と同じ)と、子の行の「└」の後ろの間 */
const INDENT = 18
const TREE_MARK_GAP = rem(0.375)
/** 札(Tag)の左右の余白と枠、札どうしの間 */
const TAG_CHROME = rem(0.75) + 2
const TAG_GAP = rem(0.25)
/** 測った幅と描いた幅の小さな差で、名前や型が1文字だけ次の行に落ちないための遊び */
const SLACK = 2
/** 札の列の幅の上限。札が多い列は折り返して重ねる(札の列が広いと説明の列が狭くなるため)。1枚の札より狭くはしない(札の文字が切れないように) */
const KEY_MAX = rem(11)

/**
 * 文書の中のテーブルのカードの列の幅(名前・型・札・説明)。カードは別々の要素で1つのグリッドに乗せられないので、
 * すべてのテーブルの中身から幅を測って、どのカードにも同じ幅を渡す(カードごとに中身に合わせると、型や説明の列の始まりがカードごとにずれる)。
 * 上限は1枚のカードのときと同じ(名前 16rem・型 28rem)で、それを超える名前や型は折り返す
 */
function useTableTracks(): string {
  const { model } = useSpecData()
  const fonts = useFontsVersion()
  return useMemo(() => {
    const tables = [...model.tables.values()].filter((t): t is Table => "columns" in t)
    let name = 0
    let type = 0
    let key = 0
    let tag = 0
    const walk = (t: Table, cols: Column[], depth: number) =>
      cols.forEach((c) => {
        const head = depth ? depth * INDENT + textWidth("└", FONT.sm, 400) + TREE_MARK_GAP : 0
        // 名前の横に並ぶもの(前の名前・変更のピル・影響のチップ)も同じ行に入る幅にする(入らないとピルだけ次の行に落ちる)
        const beside = [
          c.renamedFrom ? textWidth(c.renamedFrom, FONT.sm, 400, true) : 0,
          c.change ? textWidth(CHANGE_LABEL[c.change], FONT.fine, 600) + TAG_CHROME : 0,
          ...(depth ? [] : model.impactsFor(`${t.name}.${c.name}`).map((x) => FONT.fine + TAG_GAP + textWidth(x.id, FONT.fine, 500, true) + TAG_CHROME)),
        ].filter(Boolean)
        name = Math.max(name, head + textWidth(c.name, FONT.sm, 500, true) + beside.reduce((a, w) => a + rem(0.375) + w, 0))
        type = Math.max(type, textWidth(c.type, FONT.sm, 400, true) + (c.null ? rem(0.375) + textWidth("NULL", FONT.sm, 400, true) : 0))
        const tags = keyTags(c, primaryKey(t).length > 1)
        const ws = tags.map((k) => textWidth(k, FONT.fine, 400) + TAG_CHROME)
        if (ws.length) key = Math.max(key, ws.reduce((a, w) => a + w, 0) + TAG_GAP * (ws.length - 1))
        tag = Math.max(tag, ...ws)
        if (c.fields?.length) walk(t, c.fields, depth + 1)
      })
    for (const t of tables) walk(t, t.columns, 0)
    // 下限は中身の最小の幅にして、狭い画面では列を縮めて説明の列を残す(そのときだけ、カードどうしの位置のずれを許す)。
    // 幅に余裕があれば、どのカードの列も測った幅まで広がる(説明の列(fr)より先に広がる)のでそろう
    const track = (w: number, cap = Infinity) => `minmax(min-content,${Math.ceil(Math.min(w + SLACK, cap) + CELL_PAD)}px)`
    return `${track(name, rem(16))} ${track(type, rem(28))} ${track(Math.max(tag, Math.min(key, KEY_MAX)))} minmax(12rem,1fr)`
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, fonts])
}

/** 列の札の文字(PK / UQ / IDX / PART / CLUSTER と、参照の「→ 参照先」) */
function keyTags(c: Column, composite: boolean) {
  const ref = columnRef(c)
  return [...columnKeys(c).map((k) => keyText(k, composite)), ...(ref ? [`→ ${ref}`] : [])]
}

/**
 * key 列の記号。表の中では短い記号のまま、ホバーで意味を出す。
 * 「→ X」は参照で、X が同じ表の項目か別の表なら、押すとそこへ移る(押せそうに見えて何も起きない、をなくす)
 */
function KeyTag({ k, table, names, pk }: { k: string; table: string; names: Set<string>; pk: string[] }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = k.startsWith("→") ? k.slice(1).trim() : ""
  // 「テーブル名.列名」の参照は、そのテーブルへ移る
  const target = ref && !names.has(ref) && !model.refs.has(ref) && ref.includes(".") ? ref.slice(0, ref.lastIndexOf(".")) : ref
  const composite = k === keyText("PK", true)
  const hint = ref ? `外部キー: ${ref} を指す` : composite ? `複合主キー: ${pk.join("・")} の組で一意` : KEY_HINT[k.toUpperCase()]
  const row = names.has(target)
  const other = !row && model.refs.has(target) && ["table", "bucket"].includes(model.refs.get(target)!.kind)
  if (!row && !other) {
    return (
      <span title={hint} data-key={composite ? "PK" : k} data-composite={composite ? "" : undefined}>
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
  const { model } = useSpecData()
  const tracks = useTableTracks()
  const pk = primaryKey(t)
  const names = top(t.columns)
  return (
    <Card data-ref={t.name}>
      <CardHead>
        <StoreIcon store={t.store} />
        <CardTitle removed={t.change === "removed"}>{t.name}</CardTitle>
        {/* 置き場所(BigQuery のデータセットなど)。同じ名前のテーブルが層ごとにあっても、どこの表か分かるように */}
        <span data-store className="text-sm text-muted-foreground">
          {model.components.get(t.store)?.name ?? t.store}
        </span>
        <Change change={t.change} />
        <ReviewOf id={t.name} label />
        <ImpactOf id={t.name} />
        {t.file && <code className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{t.file}</code>}
      </CardHead>
      {(t.desc || t.retention) && (
        <div className="grid gap-1 border-b border-line px-4.5 py-3 text-sm text-muted-foreground">
          {t.desc && (
            <p data-table-desc>
              <Prose text={t.desc} />
            </p>
          )}
          {t.retention && (
            <p data-retention className="flex items-center gap-1.5">
              <Clock aria-hidden="true" className="flex-none text-faint" />
              保持期限 {t.retention}
            </p>
          )}
        </div>
      )}
      <FieldTable cols={["name", "type", "key", "desc"]} tracks={tracks}>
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
                  {keyTags(c, pk.length > 1).map((k) => (
                    <KeyTag key={k} k={k} table={t.name} names={names} pk={pk} />
                  ))}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">{c.desc && <Prose text={c.desc} />}</TableCell>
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
