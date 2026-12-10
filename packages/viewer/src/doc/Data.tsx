import { reveal } from "@/lib/utils"
import { columnKeys, columnRef, indexColumn, primaryKey, type Bucket, type Column, type IndexDef, type Table } from "@shinaps/devview-schema"
import { Clock, FileJson } from "lucide-react"
import { createContext, Fragment, useContext, useMemo } from "react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardFoot, CardHead, CardTitle, Change, Checks, chipsClass, FieldTable, FieldTree, FieldType, ImpactOf, KindIcon, RefChip, ReviewOf, StatesMark, STRUCK, Tag, Was } from "../components/parts"
import { cn } from "@/lib/utils"
import { BADGE_CHROME, FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Prose } from "../components/Markdown"

const top = (cols: { name: string }[]) => new Set(cols.map((c) => c.name))

/** 列の札。複合主キーの PK には「複合」を添える(1列だけで一意だと読み違えないように) */
const keyText = (k: string, composite: boolean) => (k === "PK" && composite ? "PK 複合" : k)
const KEY_HINT: Record<string, string> = { PK: "主キー", FK: "外部キー", IDX: "インデックス", UQ: "一意", PART: "パーティションのキー", CLUSTER: "クラスタのキー" }
/**
 * 分割(PART)とクラスタ(CLUSTER)の札の色。どちらも読み方(どの範囲を読むか・どの順に並ぶか)を決める大事な印なので、
 * ほかの灰色の札と分け、互いにも違う色にする(同じ灰色だと、どれが分割でどれがクラスタかを文字を読むまで見分けられない)
 */
const KEY_TONE: Record<string, string> = {
  PART: "border-primary/40 bg-primary-soft font-semibold text-primary",
  CLUSTER: "border-series-3/55 bg-series-3/15 font-semibold text-ink",
}
const MARK_TEXT = { added: "追加", removed: "削除" } as const
type KeyItem = { k: string; mark?: keyof typeof MARK_TEXT }

/* フィールド表の1つのセルの左右の余白(px-4.5 の両側)。列の幅はセルの余白を含めて決める */
const CELL_PAD = rem(2.25)
/** FieldTree の入れ子の1段の字下げ(parts の INDENT と同じ)と、子の行の「└」の後ろの間 */
const INDENT = 18
const TREE_MARK_GAP = rem(0.375)
/** 札(Tag)どうしの間、札と「追加」「削除」の印の間 */
const TAG_GAP = rem(0.25)
const MARK_GAP = rem(0.125)
/** 「前 → 今」の、前の値と矢印・矢印と今の値の間(Was の gap-x-1 と gap-1) */
const WAS_GAP = rem(0.25)
/** 測った幅と描いた幅の小さな差で、名前や型が1文字だけ次の行に落ちないための遊び */
const SLACK = 2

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
    let tag = 0
    const walk = (t: Table, cols: Column[], depth: number) =>
      cols.forEach((c) => {
        const head = depth ? depth * INDENT + textWidth("└", FONT.sm, 400) + TREE_MARK_GAP : 0
        // 名前の横に並ぶもの(前の名前・変更のピル・影響のチップ)も同じ行に入る幅にする(入らないとピルだけ次の行に落ちる)
        const beside = [
          oldNameOf(c) ? textWidth(oldNameOf(c)!, FONT.sm, 400, true) : 0,
          c.change ? textWidth(CHANGE_LABEL[c.change], FONT.fine, 600) + BADGE_CHROME : 0,
          ...(depth ? [] : model.impactsFor(`${t.name}.${c.name}`).map((x) => FONT.fine + TAG_GAP + textWidth(x.id, FONT.fine, 500, true) + BADGE_CHROME)),
        ].filter(Boolean)
        name = Math.max(name, head + textWidth(c.name, FONT.sm, 500, true) + beside.reduce((a, w) => a + rem(0.375) + w, 0))
        const b = beforeOf(c)
        const was = (now: string, old: string | undefined, size: number) => textWidth(now, size, 400, true) + (old === undefined || old === now ? 0 : textWidth(old, size, 400, true) + WAS_GAP * 2 + textWidth("→", size, 400))
        const nulls = b.null !== undefined && b.null !== !!c.null
        const nul = nulls ? was(nullText(c.null), nullText(b.null), FONT.fine) : c.null ? textWidth("NULL", FONT.fine, 400, true) : 0
        type = Math.max(type, was(c.type, b.type, FONT.sm) + (nul ? rem(0.375) + nul : 0))
        // 札の列は、いちばん広い札1枚(と印)の幅にする。札が2枚以上の行は縦に重ねる(札の合計の幅を取ると、ほとんどの行で空いたまま説明の列が細くなる)
        for (const x of keyItems(t, c)) tag = Math.max(tag, textWidth(x.k, FONT.fine, KEY_TONE[x.k] ? 600 : 400) + BADGE_CHROME + (x.mark ? MARK_GAP + textWidth(MARK_TEXT[x.mark], FONT.fine, 600) : 0))
        if (c.fields?.length) walk(t, c.fields, depth + 1)
      })
    for (const t of tables) walk(t, t.columns, 0)
    // 下限は中身の最小の幅にして、狭い画面では列を縮めて説明の列を残す(そのときだけ、カードどうしの位置のずれを許す)。
    // 幅に余裕があれば、どのカードの列も測った幅まで広がる(説明の列(fr)より先に広がる)のでそろう
    const track = (w: number, cap = Infinity) => `minmax(min-content,${Math.ceil(Math.min(w + SLACK, cap) + CELL_PAD)}px)`
    return `${track(name, rem(16))} ${track(type, rem(28))} ${track(tag)} minmax(12rem,1fr)`
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, fonts])
}

/** 列の札の元の印(PK / UQ / IDX / PART / CLUSTER と、参照の「→ 参照先」) */
function rawKeys(c: Pick<Column, "key" | "ref">) {
  const ref = columnRef(c)
  return [...columnKeys(c), ...(ref ? [`→ ${ref}`] : [])]
}

/** 変更(modified)の列の、変更前の値(before に書いた属性だけ)。ER 図の左右と同じく、変更でない列は前後が同じ */
const beforeOf = (c: Column): NonNullable<Column["before"]> => (c.change === "modified" && c.before) || {}
const nullText = (v: boolean | undefined) => (v ? "NULL" : "NOT NULL")
/** 変更前の列名(renamedFrom か before.name)。今の名前と同じなら出さない */
const oldNameOf = (c: Column) => {
  const n = c.renamedFrom ?? beforeOf(c).name
  return n && n !== c.name ? n : undefined
}

/** 変更前の主キーが複合か(変更前に主キーだった列が2つ以上)。ER 図の左右の箱と同じ数え方 */
const compositeBefore = (t: Table) => t.change !== "new" && t.columns.filter((c) => c.change !== "new" && columnKeys({ ...c, ...beforeOf(c) }).includes("PK")).length > 1

/**
 * 列の札。変更の列でキーを足した・外したときは、ER 図の左右の差分と同じく、足した札に「追加」、外した札に「削除」の印を付けて両方を並べる。
 * 「複合」の添え字は前後それぞれの主キーで決める。足したか外したかは添え字のない元の印で比べる(複合になっただけで PK が光らないように)
 */
function keyItems(t: Table, c: Column): KeyItem[] {
  const composite = primaryKey(t).length > 1
  const now = rawKeys(c)
  const b = beforeOf(c)
  if (b.key === undefined && b.ref === undefined) return now.map((k) => ({ k: keyText(k, composite) }))
  const was = rawKeys({ ...c, ...b })
  return [
    ...now.map((k): KeyItem => ({ k: keyText(k, composite), mark: was.includes(k) ? undefined : "added" })),
    ...was.filter((k) => !now.includes(k)).map((k): KeyItem => ({ k: keyText(k, compositeBefore(t)), mark: "removed" })),
  ]
}

/** 分割とクラスタのキーの列。クラスタは書いた列の順に並べる(スキーマに順番の欄はなく、列の並びがクラスタの順) */
const layoutKeys = (t: Table, k: "PART" | "CLUSTER") => t.columns.filter((c) => c.change !== "removed" && columnKeys(c).includes(k)).map((c) => c.name)

/**
 * key 列の記号。表の中では短い記号のまま、ホバーで意味を出す。
 * 「→ X」は参照で、X が同じ表の項目か別の表なら、押すとそこへ移る(押せそうに見えて何も起きない、をなくす)
 */
function KeyTag({ k, table, names, pk, struck }: { k: string; table: string; names: Set<string>; pk: string[]; struck?: boolean }) {
  const { model } = useSpecData()
  const { go } = useUI()
  const ref = k.startsWith("→") ? k.slice(1).trim() : ""
  // 「テーブル名.列名」の参照は、そのテーブルへ移る
  const target = ref && !names.has(ref) && !model.refs.has(ref) && ref.includes(".") ? ref.slice(0, ref.lastIndexOf(".")) : ref
  const composite = k === keyText("PK", true)
  const hint = ref ? `外部キー: ${ref} を指す` : composite ? `複合主キー: ${pk.join("・")} の組で一意` : KEY_HINT[k.toUpperCase()]
  const row = names.has(target)
  const other = !row && model.refs.has(target) && ["table", "bucket"].includes(model.refs.get(target)!.kind)
  // 外した札は取り消し線で(札は inline-flex なので、外の要素の取り消し線は中の文字に伝わらない。札の文字に直接引く)
  const tone = cn(KEY_TONE[k], struck && STRUCK)
  if (!row && !other) {
    return (
      <span title={hint} data-key={composite ? "PK" : k} data-composite={composite ? "" : undefined}>
        <Tag className={tone}>{k}</Tag>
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
      <Tag className={cn(!struck && "underline decoration-dotted underline-offset-2", tone)}>{k}</Tag>
    </button>
  )
}

/** 札と、足した・外した印(「追加」「削除」)。印は札の外に置く(札の文字は印のない PK・PART などのまま読めるように) */
function KeyMark({ item, table, names, pk }: { item: KeyItem; table: string; names: Set<string>; pk: string[] }) {
  const tag = <KeyTag k={item.k} table={table} names={names} pk={pk} struck={item.mark === "removed"} />
  if (!item.mark) return tag
  return (
    <span data-key-change={item.mark} className="inline-flex items-center gap-0.5">
      {tag}
      <span className={cn("text-fine font-semibold", item.mark === "added" ? "text-new" : "text-err")}>{MARK_TEXT[item.mark]}</span>
    </span>
  )
}

/**
 * 分割・クラスタの要約の1つ。札は表の列の札と同じ文字(PART・CLUSTER)と色にする
 * (要約だけ「分割」「クラスタ」と書くと、表の札と同じものだと結び付けて読めない)。意味は指を置くと出る
 */
function LayoutPart({ k, cols, sep }: { k: "PART" | "CLUSTER"; cols: string[]; sep: string }) {
  return (
    <span data-layout-key={k} className="inline-flex flex-wrap items-center gap-1.5">
      <span title={KEY_HINT[k]}>
        <Tag className={KEY_TONE[k]}>{k}</Tag>
      </span>
      {cols.map((c, i) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          {i > 0 && (
            <span aria-hidden="true" className="text-faint">
              {sep}
            </span>
          )}
          <code className="text-ink">{c}</code>
        </span>
      ))}
    </span>
  )
}

/** 索引の列の並び。順が索引の使われ方を決めるので書いた順のまま、降順は列名の後ろに小さく DESC と添える */
export function IndexColumns({ columns }: { columns: string[] }) {
  return columns.map((text, i) => {
    const c = indexColumn(text)
    return (
      <Fragment key={i}>
        {i > 0 && ", "}
        {c.name}
        {c.desc && <span className="text-fine text-muted-foreground"> DESC</span>}
      </Fragment>
    )
  })
}

/**
 * 索引1つの行。複合索引も1行にまとめる(列ごとの IDX の札だと、単独の索引がいくつもあるように見える)。
 * 足した・消した索引はピル、消した索引は取り消し線、変えた索引は前の列の並びを取り消し線で「前 → 今」と並べる
 */
function IndexLine({ x }: { x: IndexDef }) {
  const b = (x.change === "modified" && x.before) || {}
  const struck = x.change === "removed" && STRUCK
  const was = b.columns && b.columns.join() !== x.columns.join() ? b.columns : undefined
  const kind = (u?: boolean) => (u ? "UQ" : "IDX")
  return (
    <p data-index={x.name ?? x.columns.join(",")} data-change={x.change} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span title={x.unique ? "一意の索引" : "索引"}>
        {b.unique !== undefined && b.unique !== !!x.unique ? (
          <Was was={<span className="font-mono text-xs">{kind(b.unique)}</span>}>
            <Tag>{kind(x.unique)}</Tag>
          </Was>
        ) : (
          <Tag className={cn(struck)}>{kind(x.unique)}</Tag>
        )}
      </span>
      <code data-index-cols className={cn("text-ink", struck)}>
        <Was was={was && <IndexColumns columns={was} />}>
          <span>
            <IndexColumns columns={x.columns} />
          </span>
        </Was>
      </code>
      {x.name && <code className={cn("text-xs wrap-anywhere", struck)}>{x.name}</code>}
      {x.change && <Change change={x.change} />}
      {x.desc && (
        <span>
          <Prose text={x.desc} />
        </span>
      )}
    </p>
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

/**
 * 一覧(```devview data)で、どのテーブルも同じ部品から使われるときの、その部品の並び(「api,worker」)。
 * そのときは一覧の頭に1回だけ出し、カードごとには繰り返さない(15枚に同じ「API」のチップが並ぶと、違いのない情報で一覧が長くなる)
 */
export const SharedAccess = createContext<string | null>(null)

/** 並べるテーブルがどれも同じ部品から使われるなら、その部品の並び。違うか、1つだけなら null */
export function sharedAccess(tables: Table[]): string | null {
  const keys = new Set(tables.map((t) => t.accessedBy.join(",")))
  const [key] = keys
  return tables.length > 1 && keys.size === 1 && key ? key : null
}

/** テーブル1つのカード(列の木と、使う部品)。データのビューと文書の埋め込みで使う */
export function TableCard({ t }: { t: Table }) {
  const { model } = useSpecData()
  const shared = useContext(SharedAccess)
  const tracks = useTableTracks()
  const pk = primaryKey(t)
  const names = top(t.columns)
  const part = layoutKeys(t, "PART")
  const cluster = layoutKeys(t, "CLUSTER")
  return (
    <Card data-ref={t.name}>
      <CardHead>
        <StoreIcon store={t.store} />
        <CardTitle removed={t.change === "removed"}>{t.name}</CardTitle>
        {/* 置き場所(BigQuery のデータセットなど)。同じ名前のテーブルが層ごとにあっても、どこの表か分かるように */}
        <span data-store className="text-sm text-muted-foreground">
          {model.components.get(t.store)?.name ?? t.store}
        </span>
        {/* 変更のないテーブルは何も出さない(変わるものだけにピルが付くので、ピルがないことで分かる) */}
        <Change change={t.change} quiet />
        <ReviewOf id={t.name} label />
        <ImpactOf id={t.name} />
        {t.file && <code className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{t.file}</code>}
      </CardHead>
      {(t.desc || t.retention || part.length > 0 || cluster.length > 0 || t.indexes.length > 0) && (
        <div className="grid gap-1 border-b border-line px-4.5 py-3 text-sm text-muted-foreground">
          {t.desc && (
            <p data-table-desc>
              <Prose text={t.desc} />
            </p>
          )}
          {t.retention && (
            <p data-retention className="flex items-center gap-1.5">
              <Clock aria-hidden="true" className="flex-none text-faint" />
              <span>
                保持期限 <Prose text={t.retention} />
              </span>
            </p>
          )}
          {/* 分割とクラスタは表の札を拾い読みしないと分からないので、見出しの下に1行で要約する(クラスタは並びの順が意味を持つので矢印でつなぐ) */}
          {(part.length > 0 || cluster.length > 0) && (
            <p data-layout className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {part.length > 0 && <LayoutPart k="PART" cols={part} sep="・" />}
              {cluster.length > 0 && <LayoutPart k="CLUSTER" cols={cluster} sep="→" />}
            </p>
          )}
          {t.indexes.map((x, i) => (
            <IndexLine key={i} x={x} />
          ))}
        </div>
      )}
      <FieldTable cols={["name", "type", "key", "desc"]} tracks={tracks}>
        <FieldTree
          items={t.columns}
          row={(c, name, path) => {
            const b = beforeOf(c)
            const oldName = oldNameOf(c)
            return (
            <TableRow data-change={c.change} data-field={path}>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {name}
                  {/* 名前を変えた列は、前の名前を打ち消し線で添える(カードだけ見ても、前の列と同じものだと分かるように) */}
                  {oldName && (
                    <span data-renamed-from className={`font-mono text-xs text-muted-foreground ${STRUCK}`} title="変更前の列名">
                      {oldName}
                    </span>
                  )}
                  {c.change && <Change change={c.change} />}
                  {path === c.name && <ImpactOf id={`${t.name}.${c.name}`} />}
                  {path === c.name && model.stateColumns.has(`${t.name}.${c.name}`) && <StatesMark column={`${t.name}.${c.name}`} />}
                </span>
              </TableCell>
              <TableCell>
                {/* 型・NULL の変更は ER 図の左右・API の項目と同じく「前 → 今」で、前の値に取り消し線を引く */}
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  <Was was={b.type !== undefined && b.type !== c.type ? <FieldType>{b.type}</FieldType> : undefined}>
                    <FieldType>{c.type}</FieldType>
                  </Was>
                  {b.null !== undefined && b.null !== !!c.null ? (
                    <span className="font-mono text-xs text-faint">
                      <Was was={nullText(b.null)}>{nullText(c.null)}</Was>
                    </span>
                  ) : (
                    c.null && <span className="font-mono text-xs text-faint">NULL</span>
                  )}
                </span>
              </TableCell>
              <TableCell>
                <span className="inline-flex flex-wrap gap-1">
                  {keyItems(t, c).map((x) => (
                    <KeyMark key={`${x.mark ?? ""}${x.k}`} item={x} table={t.name} names={names} pk={pk} />
                  ))}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {c.desc && <Prose text={c.desc} />}
                {/* 取りうる値は説明の文と分けて並べる(状態遷移図の状態の名前と同じ綴りで照らせるように、識別子のまま出す) */}
                {c.values && c.values.length > 0 && (
                  <span data-col-values className={cn("flex flex-wrap gap-1", c.desc && "mt-1")}>
                    {c.values.map((v) => (
                      <code key={v} className="rounded-sm border border-line bg-soft px-1 font-mono text-fine text-ink">
                        {v}
                      </code>
                    ))}
                  </span>
                )}
              </TableCell>
            </TableRow>
            )
          }}
        />
      </FieldTable>
      {t.accessedBy.length > 0 && t.accessedBy.join(",") !== shared && (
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
        <Change change={b.change} quiet />
        <ReviewOf id={b.name} label />
        <ImpactOf id={b.name} />
        <code className="min-w-0 text-xs text-muted-foreground">{b.key}</code>
      </CardHead>
      <Checks items={b.rules} className="px-4.5 py-3.5" />
    </Card>
  )
}
