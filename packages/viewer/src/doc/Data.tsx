import { FieldDescription } from "./FieldDescription"
import { reveal } from "@/lib/utils"
import { columnKeys, columnRef, indexColumn, primaryKey, type Bucket, type Column, type IndexDef, type Table } from "@shinaps/devview-schema"
import { FileJson } from "lucide-react"
import { createContext, Fragment, useContext, useMemo, type ReactNode } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { TableCell, TableRow } from "@/components/ui/table"
import {
  Card,
  CardFoot,
  CardHead,
  CardTitle,
  Change,
  Checks,
  chipsClass,
  FieldTable,
  FieldTree,
  fieldNameWidth,
  nullText,
  FieldType,
  IMPACT_WORD,
  ImpactOf,
  KindIcon,
  Pill,
  RefChip,
  ReviewOf,
  sharedTracks,
  StatesMark,
  STRUCK,
  Tag,
  type Tracks,
  Was,
} from "../components/parts"
import { cn } from "@/lib/utils"
import { BADGE_CHROME, FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { Prose } from "../components/Markdown"

const top = (cols: { name: string }[]) => new Set(cols.map((c) => c.name))

/** 列の札。複合主キーの PK には「複合」を添える(1列だけで一意だと読み違えないように) */
export const keyText = (k: string, composite: boolean) => (k === "PK" && composite ? "PK 複合" : k)
const KEY_HINT: Record<string, string> = { PK: "主キー", FK: "外部キー", IDX: "インデックス", UQ: "一意", PART: "パーティションのキー", CLUSTER: "クラスタのキー" }
/**
 * 札に出す文字。PK・IDX・UQ は DB の慣用の略号なのでそのまま、分割とクラスタは日本語で書く
 * (大文字の英字の札が並ぶと読み分けにくく、PART・CLUSTER は略号として通じない)。札はすべて同じ灰色(色に意味を持たせない)
 */
const KEY_LABEL: Record<string, string> = { PART: "パーティション", CLUSTER: "クラスタ" }
/**
 * 参照(外部キー)は「FK 参照先」と、ほかの札と同じ略号を頭に置いて1行で出す
 *(「→」だけでは何の矢印か読み取れず、札の列の幅で矢印と参照先が2行に割れていた)
 */
const keyLabel = (k: string) => (k.startsWith("→") ? `FK ${k.slice(1).trim()}` : (KEY_LABEL[k] ?? k))
/** 変更の列で足した・外した札の印。ほかの所と同じ新規・削除のピルで出す */
const MARK_CHANGE = { added: "new", removed: "removed" } as const
type KeyItem = { k: string; mark?: keyof typeof MARK_CHANGE }

/* フィールド表の1つのセルの左右の余白(px-4.5 の両側)。列の幅はセルの余白を含めて決める */
const CELL_PAD = rem(2.25)
const storageCard = "mb-3 [&>[data-slot=card-header]]:py-2 [&>[data-slot=card-footer]]:py-2"
/** 札(Tag)どうしの間、札と「追加」「削除」の印の間 */
const TAG_GAP = rem(0.25)
const MARK_GAP = rem(0.125)
/** 「前 → 今」の、前の値と矢印・矢印と今の値の間(Was の gap-x-1 と gap-1) */
const WAS_GAP = rem(0.25)
/** 測った幅と描いた幅の小さな差で、名前や型が1文字だけ次の行に落ちないための遊び */
const SLACK = 2

/**
 * 1つの埋め込み(同じ ```devview の囲み・一覧)に並べた要素の ID。並べたテーブルのカードどうしで列の幅をそろえるために使う。
 * 囲みの外(ほかの埋め込み)のテーブルには合わせない(文書のどこかの長い型に合わせると、短い型だけのカードで型の列が空き、説明が折れる)
 */
const CardGroup = createContext<string[] | null>(null)
export function CardGroupProvider({ ids, children }: { ids: string[]; children: ReactNode }) {
  return <CardGroup.Provider value={ids}>{children}</CardGroup.Provider>
}

/**
 * テーブルのカードの列の幅(名前・型・札・説明)。カードは別々の要素で1つのグリッドに乗せられないので、
 * 同じ埋め込みに並べたテーブルの中身から幅を測って、そのどのカードにも同じ幅を渡す(カードごとに中身に合わせると、型や説明の列の始まりがカードごとにずれる)。
 * 名前と型は折らない。並べると説明の列が残らない幅なら、説明を名前の下の行に回す(FieldTable)
 */
function useTableTracks(t0: Table): Tracks {
  const { model } = useSpecData()
  const group = useContext(CardGroup)
  const fonts = useFontsVersion()
  return useMemo(() => {
    const listed = (group ?? []).map((id) => model.tables.get(id)).filter((t): t is Table => !!t && "columns" in t)
    const tables = listed.includes(t0) ? listed : [t0]
    let name = 0
    let type = 0
    let tag = 0
    const walk = (t: Table, cols: Column[], depth: number) =>
      cols.forEach((c) => {
        // 名前の横に並ぶもの(前の名前・変更のピル・影響のチップ)も同じ行に入る幅にする(入らないとピルだけ次の行に落ちる)
        const beside = [
          c.change ? textWidth(CHANGE_LABEL[c.change], FONT.fine, 600) + BADGE_CHROME : 0,
          ...(depth
            ? []
            : model.impactsFor(`${t.name}.${c.name}`).map((x) => textWidth(IMPACT_WORD, FONT.fine, 500) + TAG_GAP + textWidth(x.id, FONT.fine, 500, true) + BADGE_CHROME)),
        ].filter(Boolean)
        name = Math.max(name, fieldNameWidth(c.name, oldNameOf(c), depth) + beside.reduce((a, w) => a + rem(0.375) + w, 0))
        const b = beforeOf(c)
        const was = (now: string, old: string | undefined, size: number) =>
          textWidth(now, size, 400, true) + (old === undefined || old === now ? 0 : textWidth(old, size, 400, true) + WAS_GAP * 2 + textWidth("→", size, 400))
        const nulls = b.null !== undefined && b.null !== !!c.null
        const nul = nulls ? was(nullText(c.null), nullText(b.null), FONT.sm) : c.null ? textWidth("NULL", FONT.sm, 400, true) : 0
        type = Math.max(type, was(c.type, b.type, FONT.sm) + (nul ? rem(0.375) + nul : 0))
        // キーは同じ行の組み合わせで読む。説明が入らないときだけ FieldTable が説明を下段に送る。
        const keys = keyItems(t, c)
        const width = keys.reduce(
          (sum, x, i) =>
            sum +
            (i ? TAG_GAP : 0) +
            textWidth(keyLabel(x.k), FONT.fine, 400) +
            BADGE_CHROME +
            (x.mark ? MARK_GAP + textWidth(CHANGE_LABEL[MARK_CHANGE[x.mark]], FONT.fine, 600) + BADGE_CHROME : 0),
          0,
        )
        tag = Math.max(tag, width)
        if (c.fields?.length) walk(t, c.fields, depth + 1)
      })
    for (const t of tables) walk(t, t.columns, 0)
    // どのカードの列も測った幅になる(名前・型は折らない)。説明の列が残らない幅のカードは、どれも説明を下の行に回す
    const track = (w: number) => w + SLACK + CELL_PAD
    return sharedTracks([track(name), track(type), track(tag)])
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, fonts, group, t0])
}

/** 列の札の元の印(PK / UQ / IDX / PART / CLUSTER と、参照の「→ 参照先」) */
function rawKeys(c: Pick<Column, "key" | "ref">) {
  const ref = columnRef(c)
  return [...columnKeys(c), ...(ref ? [`→ ${ref}`] : [])]
}

/** 変更(modified)の列の、変更前の値(before に書いた属性だけ)。ER図の左右と同じく、変更でない列は前後が同じ */
const beforeOf = (c: Column): NonNullable<Column["before"]> => (c.change === "modified" && c.before) || {}
/** 変更前の列名(renamedFrom か before.name)。今の名前と同じなら出さない */
const oldNameOf = (c: Column) => {
  const n = c.renamedFrom ?? beforeOf(c).name
  return n && n !== c.name ? n : undefined
}

/** 変更前の主キーが複合か(変更前に主キーだった列が2つ以上)。ER図の左右の箱と同じ数え方 */
export const compositeBefore = (t: Table) => t.change !== "new" && t.columns.filter((c) => c.change !== "new" && columnKeys({ ...c, ...beforeOf(c) }).includes("PK")).length > 1

/**
 * 列の札。変更の列でキーを足した・外したときは、ER図の左右の差分と同じく、足した札に「追加」、外した札に「削除」の印を付けて両方を並べる。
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
 * 札の意味をすぐに出すツールチップ。ほかの部品の吹き出しと同じく、指を置くかキーボードで札に移るとすぐ出す
 * (ブラウザの title は出るまで1秒ほど待たされ、キーボードでは出ない)
 */
function Hint({ hint, children, render }: { hint: string; children: ReactNode; render?: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={0} render={render ?? <span tabIndex={0} className="inline-flex rounded-md" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

/**
 * key 列の記号。表の中では短い記号のまま、指を置くと意味を出す。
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
  const tone = cn(struck && STRUCK)
  if (!row && !other) {
    return (
      <span data-key={composite ? "PK" : k} data-composite={composite ? "" : undefined} className="inline-flex">
        <Hint hint={hint}>
          <Tag className={tone}>{keyLabel(k)}</Tag>
        </Hint>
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
    reveal(cells[0])
    // 移った先の行を一瞬だけ塗って、どこへ来たかを示す
    for (const td of cells) td.animate([{ backgroundColor: "var(--color-hover)" }, { backgroundColor: "transparent" }], { duration: 1600, easing: "ease-out" })
  }
  return (
    // 押すと移る札は、ほかの押せるチップ(コンポーネント・F-1)と同じく枠と、指を置いたときの地で示す
    // (点線の下線は「指を置くと説明が出る」だけの物の印。押せる物と説明だけの物を同じ印にしない)
    <Hint
      hint={`${hint}(押すと ${target} へ移る)`}
      render={
        <button
          type="button"
          data-key-link
          onClick={jump}
          className="inline-flex cursor-pointer items-center rounded-md border border-line bg-panel px-1.5 text-fine leading-5 whitespace-nowrap text-foreground hover:bg-hover"
        />
      }
    >
      {/* 札の略号は灰色、押すと移る先の名前は本文の色(押して行く先がどれかを読ませる) */}
      <span className={tone}>
        {ref ? (
          <>
            <span className="text-muted-foreground">FK</span> {ref}
          </>
        ) : (
          k
        )}
      </span>
    </Hint>
  )
}

/** 札と、足した・外した印(新規・削除のピル)。印は札の外に置く(札の文字は印のない PK などのまま読めるように) */
function KeyMark({ item, table, names, pk }: { item: KeyItem; table: string; names: Set<string>; pk: string[] }) {
  const tag = <KeyTag k={item.k} table={table} names={names} pk={pk} struck={item.mark === "removed"} />
  if (!item.mark) return tag
  return (
    <span data-key-change={item.mark} className="inline-flex items-center gap-0.5">
      {tag}
      <Pill change={MARK_CHANGE[item.mark]} />
    </span>
  )
}

/**
 * 分割・クラスタの要約の1つ。見出しは表の列の札と同じ文字(パーティション・クラスタ)にする
 * (要約だけ別の言葉で書くと、表の札と同じものだと結び付けて読めない)。意味は指を置くと出る
 */
function LayoutPart({ k, cols, sep }: { k: "PART" | "CLUSTER"; cols: string[]; sep: string }) {
  return (
    <span data-layout-key={k} className="inline-flex flex-wrap items-center gap-1.5">
      {/* 見出しは「保持期限」と同じ灰の文字にする(札の形は列のキーにだけ使う。見出しまで札にすると列の札と同じ物に見える) */}
      <Hint hint={KEY_HINT[k]}>
        <span className="text-muted-foreground">{keyLabel(k)}</span>
      </Hint>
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

/** 索引の列の並び。順が索引の使われ方を決めるので書いた順のまま、降順は列名の後ろに同じ字で DESC と添える */
export function IndexColumns({ columns }: { columns: string[] }) {
  return columns.map((text, i) => {
    const c = indexColumn(text)
    return (
      <Fragment key={i}>
        {i > 0 && ", "}
        {c.name}
        {c.desc && "\u00a0DESC"}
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
  // 消した索引は、テーブルの消した列と同じく取り消し線を列の並びにだけ引く(削除の印はピル)。札と名前はそのまま灰で読めるようにする
  const removed = x.change === "removed"
  const was = b.columns && b.columns.join() !== x.columns.join() ? b.columns : undefined
  const kind = (u?: boolean) => (u ? "UQ" : "IDX")
  return (
    <div
      data-index={x.name ?? x.columns.join(",")}
      data-change={x.change}
      className="col-span-full grid grid-cols-subgrid items-baseline gap-y-1.5 border-t border-line px-4.5 py-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 @max-[52rem]/index:empty:hidden">
        {x.name && (
          <code data-index-name className="font-medium wrap-anywhere">
            {x.name}
          </code>
        )}
        {x.change && <Change change={x.change} />}
      </div>
      <div className="flex min-w-0 items-baseline gap-2">
        <Hint hint={x.unique ? "一意の索引" : "索引"}>
          {b.unique !== undefined && b.unique !== !!x.unique ? (
            <Was was={<span className="font-mono text-xs">{kind(b.unique)}</span>}>
              <Tag>{kind(x.unique)}</Tag>
            </Was>
          ) : (
            <Tag>{kind(x.unique)}</Tag>
          )}
        </Hint>
        <code data-index-cols className={cn("min-w-0 wrap-anywhere", removed ? `text-muted-foreground ${STRUCK}` : "text-ink")}>
          <Was was={was && <IndexColumns columns={was} />}>
            <span>
              <IndexColumns columns={x.columns} />
            </span>
          </Was>
        </code>
      </div>
      {x.desc && (
        <div data-index-desc className="min-w-0 wrap-anywhere text-muted-foreground">
          <Prose text={x.desc} />
        </div>
      )}
    </div>
  )
}

function IndexList({ indexes }: { indexes: IndexDef[] }) {
  const descriptions = indexes.some((x) => x.desc)
  return (
    <div className="@container/index text-sm">
      <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-5", descriptions ? "@min-[52rem]/index:grid-cols-[1fr_1.27fr_1.08fr]" : "@min-[52rem]/index:grid-cols-[1fr_2fr]")}>
        <div className="col-span-full grid grid-cols-subgrid border-t border-line bg-soft px-4.5 py-2 text-xs font-medium text-muted-foreground">
          <span className="font-semibold text-ink">索引</span>
          <span className="@max-[52rem]/index:hidden">対象列</span>
          {descriptions && <span className="@max-[52rem]/index:hidden">説明</span>}
        </div>
        {indexes.map((x, i) => (
          <IndexLine key={i} x={x} />
        ))}
      </div>
    </div>
  )
}

/** 置き場所の名前。テーブルとバケットで同じに出す(片方だけにあると、同じ一覧の中で別の種類の情報に見える) */
function StoreName({ store }: { store: string }) {
  const { model } = useSpecData()
  return (
    <span data-store className="text-sm text-muted-foreground">
      {model.components.get(store)?.name ?? store}
    </span>
  )
}

/** 置き場所のコンポーネントの種類アイコン。コンポーネントが見つからなければファイルのアイコン */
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
 * 一覧(```devview data)で、どのテーブルも同じコンポーネントから使われるときの、そのコンポーネントの並び(["api", "worker"])。
 * そのときは一覧の頭に1回だけ出し、カードごとには繰り返さない(15枚に同じ「API」のチップが並ぶと、違いのない情報で一覧が長くなる)
 */
export const SharedAccess = createContext<readonly string[] | null>(null)

/** 並べるテーブルがどれも同じコンポーネントから(同じ順で)使われるなら、そのコンポーネントの並び。違うか、1つだけなら null */
export function sharedAccess(tables: Table[]): readonly string[] | null {
  const [first, ...rest] = tables
  if (!first?.accessedBy.length || !rest.length) return null
  return rest.every((t) => sameList(t.accessedBy, first.accessedBy)) ? first.accessedBy : null
}
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

// 一覧と ER 図で、列や索引だけの変更も同じテーブルの変更として扱う。
export const tableChange = (t: Table) => t.change ?? (t.columns.some((c) => c.change) || t.indexes.some((x) => x.change) ? "modified" : undefined)

/** テーブル1つのカード(列の木と、使うコンポーネント)。データのビューと文書の埋め込みで使う */
export function TableCard({ t }: { t: Table }) {
  const { model } = useSpecData()
  const shared = useContext(SharedAccess)
  const tracks = useTableTracks(t)
  const pk = primaryKey(t)
  const names = top(t.columns)
  const part = layoutKeys(t, "PART")
  const cluster = layoutKeys(t, "CLUSTER")
  return (
    <Card data-ref={t.name} className={storageCard}>
      <CardHead>
        <StoreIcon store={t.store} />
        <CardTitle removed={t.change === "removed"}>{t.name}</CardTitle>
        {/* 置き場所(BigQuery のデータセットなど)。同じ名前のテーブルが層ごとにあっても、どこの表か分かるように */}
        <StoreName store={t.store} />
        <Change change={tableChange(t)} />
        <ReviewOf id={t.name} label onlyIssues />
        <ImpactOf id={t.name} />
        {t.file && <code className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{t.file}</code>}
      </CardHead>
      {(t.desc || t.retention || part.length > 0 || cluster.length > 0) && (
        <div className="grid gap-1 border-b border-line px-4.5 py-2 text-sm text-muted-foreground">
          {t.desc && (
            <p data-table-desc>
              <Prose text={t.desc} />
            </p>
          )}
          {t.retention && (
            <p data-retention>
              保持期限 <Prose text={t.retention} />
            </p>
          )}
          {/* 分割とクラスタは表の札を拾い読みしないと分からないので、見出しの下に1行で要約する(クラスタは並びの順が意味を持つので矢印でつなぐ) */}
          {(part.length > 0 || cluster.length > 0) && (
            <p data-layout className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {part.length > 0 && <LayoutPart k="PART" cols={part} sep="・" />}
              {cluster.length > 0 && <LayoutPart k="CLUSTER" cols={cluster} sep="→" />}
            </p>
          )}
        </div>
      )}
      <FieldTable tracks={tracks}>
        <FieldTree
          items={t.columns}
          previousName={oldNameOf}
          row={(c, name, path) => {
            const b = beforeOf(c)
            return (
              <TableRow data-change={c.change} data-field={path}>
                <TableCell>
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {name}
                    {c.change && <Change change={c.change} />}
                    {path === c.name && <ImpactOf id={`${t.name}.${c.name}`} />}
                    {path === c.name && model.stateColumns.has(`${t.name}.${c.name}`) && <StatesMark column={`${t.name}.${c.name}`} />}
                  </span>
                </TableCell>
                <TableCell>
                  {/* 型・NULL の変更は ER図の左右・API の項目と同じく「前 → 今」で、前の値に取り消し線を引く */}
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
                <TableCell className="min-w-0 text-muted-foreground">
                  <FieldDescription field={c} />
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
      {t.indexes.length > 0 && <IndexList indexes={t.indexes} />}
      {t.accessedBy.length > 0 && !(shared && sameList(t.accessedBy, shared)) && (
        <CardFoot>
          {/* 帯の頭に何のチップかを書く(コンポーネントの名前だけ並ぶと、何のコンポーネントか読めない) */}
          <div data-accessed-by className={cn(chipsClass, "items-center")}>
            <span className="text-xs text-muted-foreground">読み書き</span>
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
    <Card data-ref={b.name} className={storageCard}>
      <CardHead>
        <StoreIcon store={b.store} />
        <CardTitle removed={b.change === "removed"}>{b.name}</CardTitle>
        <StoreName store={b.store} />
        <Change change={b.change} />
        <ReviewOf id={b.name} label onlyIssues />
        <ImpactOf id={b.name} />
      </CardHead>
      {/* キーの形は見出しの下に名前を付けて出す(見出しの行の照合・影響のチップの後ろに並べると、何の文字列か分からない) */}
      <div className="grid gap-1 px-4.5 py-2">
        <p data-bucket-key className="flex flex-wrap items-baseline gap-2 text-sm">
          <span className="text-xs text-muted-foreground">キー</span>
          <code className="min-w-0 wrap-anywhere text-ink">{b.key}</code>
        </p>
        <Checks items={b.rules} />
      </div>
    </Card>
  )
}
