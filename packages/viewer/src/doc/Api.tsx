import { endpointLinks, type Endpoint, type Field, type Flow } from "@shinaps/devview-schema"
import { Prose } from "../components/Markdown"
import { MoveRight } from "lucide-react"
import { createContext, Fragment, useContext, useMemo, type ReactNode } from "react"
import { BADGE_CHROME, FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { TableCell, TableRow } from "@/components/ui/table"
import {
  breakable,
  Card,
  CardHead,
  Change,
  CompName,
  FieldTable,
  FieldTree,
  FieldType,
  ImpactOf,
  Method,
  Pill,
  RefChip,
  ReviewOf,
  sharedTracks,
  STRUCK,
  Tag,
  type Tracks,
  Was,
} from "../components/parts"
import { useSpecData } from "../lib/store"
import { drawnFlows, placedEndpoints } from "../lib/doc"
import { FlowSteps } from "../components/FlowSteps"
import { cn } from "@/lib/utils"

/** API の詳細の1項目。見出しは小さく、中身は見出しの右にそろえる */
function Part({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    // 見出しの列は折り返さない(「返す 201」が「返/す」「20/1」と縦に割れないように)。ふつうは 7rem に揃い、長い見出しのときだけ広がる
    <div className="grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)] gap-x-3 max-md:grid-cols-1 max-md:gap-y-1">
      <div className="flex items-center gap-1.5 pt-px text-xs whitespace-nowrap text-muted-foreground">{head}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** NULL の書き方。テーブルの列と同じ言葉にそろえる(API とテーブルで同じ性質を別の言葉で書かない) */
const nullText = (v: boolean | undefined) => (v ? "NULL" : "NOT NULL")
const need = (required: boolean | undefined, optional: string) => (required ? "必須" : optional)

/* 列の幅を測るときの、セルの左右の余白(px-4.5 の両側)・入れ子の1段・名前の横に並べるものどうしの間(gap-1.5)・「前 → 今」の間 */
const CELL_PAD = rem(2.25)
const INDENT = 18
const GAP = rem(0.375)
const WAS_GAP = rem(0.25)
/** 測った幅と描いた幅の小さな差で、名前や型が1文字だけ次の行に落ちないための遊び */
const SLACK = 2

/** 項目の表の1つ(受け取る・返す・ペイロード・エラーのヘッダ)と、必須でないときの言葉 */
type FieldList = { fields: Field[]; optional: string }

/**
 * 1枚の API のカードの中の、すべての項目の表で共有する列の幅(名前・型・説明)。表ごとに中身に合わせると、
 * 受け取ると返すで型や説明の列の始まりがずれ、縦に追えない。名前の列は、名前の横に並ぶもの(前の名前・置き場所の札・任意・変更のピル)まで
 * 1行に入る幅にする(入らないとピルだけ次の行に落ち、行ごとにピルの位置が変わる)。名前と型は折らず、カードに入らなければ説明を下の行に回す
 */
function useFieldTracks(lists: FieldList[], errors: Endpoint["errors"] = []): Tracks {
  const fonts = useFontsVersion()
  return useMemo(() => {
    let name = 0
    let type = 0
    const was = (now: string, old: string | undefined, size: number, mono = true) =>
      textWidth(now, size, 400, mono) + (old === undefined || old === now ? 0 : textWidth(old, size, 400, mono) + WAS_GAP * 2 + textWidth("→", size, 400))
    const walk = (fs: Field[], depth: number, optional: string) =>
      fs.forEach((f) => {
        const b = f.before ?? {}
        const inNow = f.in ?? "body"
        const head = depth ? depth * INDENT + textWidth("└", FONT.sm, 400) + GAP : 0
        const lead = f.renamedFrom && f.renamedFrom !== f.name ? textWidth(f.renamedFrom, FONT.sm, 400, true) + rem(0.25) * 2 + textWidth("→", FONT.sm, 400) : 0
        const beside = [
          b.in && b.in !== inNow
            ? textWidth(b.in, FONT.sm, 400, true) + WAS_GAP * 2 + textWidth("→", FONT.sm, 400) + textWidth(inNow, FONT.fine, 400) + BADGE_CHROME
            : inNow !== "body"
              ? textWidth(inNow, FONT.fine, 400) + BADGE_CHROME + rem(0.125)
              : 0,
          b.required !== undefined && b.required !== !!f.required
            ? was(need(f.required, optional), need(b.required, optional), FONT.sm, false)
            : !f.required
              ? textWidth(optional, FONT.sm, 400)
              : 0,
          f.change ? textWidth(CHANGE_LABEL[f.change], FONT.fine, 600) + BADGE_CHROME : 0,
        ].filter(Boolean)
        name = Math.max(name, head + lead + textWidth(f.name, FONT.sm, 500, true) + beside.reduce((a, w) => a + GAP + w, 0))
        const nulls = b.null !== undefined && b.null !== !!f.null
        const nul = nulls ? was(nullText(f.null), nullText(b.null), FONT.sm) : f.null ? textWidth("NULL", FONT.sm, 400, true) : 0
        type = Math.max(type, was(f.type, b.type, FONT.sm) + (nul ? GAP + nul : 0))
        if (f.fields?.length) walk(f.fields, depth + 1, optional)
      })
    for (const l of lists) walk(l.fields, 0, l.optional)
    // エラーの行も同じ表の列に載せる: 名前の列に数字と名前(とピル)、エラーの返すヘッダは入れ子の項目と同じ1段下げた行
    for (const x of errors) {
      const label = x.status ?? x.code ?? ""
      const named = x.status && x.code ? GAP + textWidth(x.code, FONT.sm, 400, true) : 0
      name = Math.max(name, textWidth(label, FONT.sm, 400, true) + named + (x.change ? GAP + textWidth(CHANGE_LABEL[x.change], FONT.fine, 600) + BADGE_CHROME : 0))
      walk(x.headers, 1, "省略あり")
    }
    const track = (w: number) => w + SLACK + CELL_PAD
    return sharedTracks([track(name), track(type)])
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, errors, fonts])
}

/** 表の区切りの帯の行。列をまたぐ1つのセルに、区切りの見出し(受け取る・返す 201 など)を出す */
function Section({ head }: { head: ReactNode }) {
  return (
    <TableRow data-section>
      <TableCell colSpan={3} className="text-xs font-medium whitespace-nowrap text-muted-foreground">
        {head}
      </TableCell>
    </TableRow>
  )
}

/**
 * 受け取る・返す項目の区切り(帯の行と、名前・型・説明の行)。入れ子の項目は木で出す。
 * 同じカードのほかの区切り(エラーなど)と1つの表に載せ、列の縦線が区切りをまたいで1本に通るようにする
 */
function Fields({ head, fields, optional }: { head: ReactNode; fields: Field[]; optional: string }) {
  // 必須かどうかは、ふだんは必須でないときだけ言葉を出す。前後で変わったときは、両方の言葉を並べないと何が変わったか読めない
  return (
    <tbody data-fields>
      <Section head={head} />
      <FieldTree
        items={fields}
        // 名前を変えた項目は、前の名前を取り消し線で今の名前の前に置き、1行で「source → payment_method」と読ませる(入れ子の字下げの内側に置く)
        lead={(f) =>
          f.renamedFrom && f.renamedFrom !== f.name ? (
            <span data-renamed-from className="mr-1 inline-flex max-w-full items-center gap-1 font-mono">
              <del className="min-w-0 text-muted-foreground line-through decoration-muted-foreground">{breakable(f.renamedFrom)}</del>
              <span aria-hidden="true" className="text-faint">
                →
              </span>
            </span>
          ) : null
        }
        row={(f, name) => {
          const b = f.before ?? {}
          const inNow = f.in ?? "body"
          return (
            <TableRow data-change={f.change}>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {name}
                  {b.in && b.in !== inNow ? (
                    <Was was={<span className="font-mono text-xs">{b.in}</span>}>
                      <Tag>{inNow}</Tag>
                    </Was>
                  ) : (
                    inNow !== "body" && <Tag className="ml-0.5">{inNow}</Tag>
                  )}
                  {b.required !== undefined && b.required !== !!f.required ? (
                    <span className="text-xs text-faint">
                      <Was was={need(b.required, optional)}>{need(f.required, optional)}</Was>
                    </span>
                  ) : (
                    !f.required && <span className="text-xs text-faint">{optional}</span>
                  )}
                  {f.change && <Change change={f.change} />}
                </span>
              </TableCell>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  <Was was={b.type !== undefined && b.type !== f.type ? <FieldType>{b.type}</FieldType> : undefined}>
                    <FieldType>{f.type}</FieldType>
                  </Was>
                  {b.null !== undefined && b.null !== !!f.null ? (
                    <span data-null className="font-mono text-xs text-faint">
                      <Was was={nullText(b.null)}>{nullText(f.null)}</Was>
                    </span>
                  ) : (
                    f.null && (
                      <span data-null className="font-mono text-xs text-faint">
                        NULL
                      </span>
                    )
                  )}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">{f.desc && <Prose text={f.desc} />}</TableCell>
            </TableRow>
          )
        }}
      />
    </tbody>
  )
}

/**
 * エラーの区切り。受け取る・返す項目と同じ列(名前・型・説明)に載せ、名前の列に数字(赤)と名前を出す(同じカードの中で、名前と説明の並びを2つの形にしない)。
 * そのエラーのときだけ返すヘッダ(429 の Retry-After など)は、入れ子の項目と同じく「└」で1段下げた行にする。
 * 足した・消したエラーは項目の行と同じ地の色とピル。消したエラーは数字を faint にする(数字の赤と削除の赤が見分けられないため。削除の印はピルと取り消し線)
 */
function Errors({ errors }: { errors: Endpoint["errors"] }) {
  return (
    <tbody data-errors>
      <Section head="エラー" />
      {errors.map((x, i) => (
        <Fragment key={i}>
          {/* HTTP の数字がないエラー(tRPC のエラーコードなど)は、数字の代わりにエラーの名前を赤い列に出す */}
          <TableRow data-error data-change={x.change}>
            <TableCell>
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <code className={x.change === "removed" ? "text-faint" : "text-err"}>{x.status ?? x.code}</code>
                {x.status && x.code && <code className="min-w-0">{breakable(x.code)}</code>}
                {x.change && <Change change={x.change} />}
              </span>
            </TableCell>
            <TableCell />
            <TableCell className="text-muted-foreground">{x.desc && <Prose text={x.desc} />}</TableCell>
          </TableRow>
          {x.headers.map((f) => (
            // 足した・消したエラーのヘッダは、エラーと同じ地にする(ピルはエラーの行の1つで足りる)
            <TableRow key={f.name} data-error-header={f.name} data-change={f.change ?? (x.change === "modified" ? undefined : x.change)}>
              <TableCell>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex min-w-0 items-center" style={{ paddingLeft: INDENT }}>
                    <span aria-hidden="true" className="mr-1.5 text-faint">
                      └
                    </span>
                    <code className="font-medium">{f.name}</code>
                  </span>
                  {!f.required && <span className="text-xs text-faint">省略あり</span>}
                  {f.change && <Change change={f.change} />}
                </span>
              </TableCell>
              <TableCell>
                <FieldType>{f.type}</FieldType>
              </TableCell>
              <TableCell className="text-muted-foreground">{f.desc && <Prose text={f.desc} />}</TableCell>
            </TableRow>
          ))}
        </Fragment>
      ))}
    </tbody>
  )
}

/**
 * 並べた API(1つの埋め込み・一覧)がどれも同じ認証の方式なら、その方式。並びの頭に1回だけ出し、カードごとには繰り返さない
 * (同じ「認証 セッション」が全カードの見出しに並ぶと、違いのない情報で見出しが長くなる。テーブルの読み書きのコンポーネントと同じ扱い)
 */
const SharedAuth = createContext<string | null>(null)

/** 並べる API がどれも同じ認証の方式なら、その方式。違うか、2つ未満なら null */
function sharedAuthOf(endpoints: (Endpoint | undefined)[]): string | null {
  const es = endpoints.filter((e): e is Endpoint => !!e)
  const keys = new Set(es.map((e) => e.auth ?? ""))
  const [key] = keys
  return es.length > 1 && keys.size === 1 && key ? key : null
}

/** 並べた API の包み。どれも同じ認証の方式なら、並びの頭に1回だけ出す */
export function EndpointGroup({ ids, children }: { ids: string[]; children: ReactNode }) {
  const { model } = useSpecData()
  const auth = sharedAuthOf(ids.map((id) => model.endpoints.get(id)))
  return (
    <SharedAuth.Provider value={auth}>
      {auth && (
        <p data-shared-auth className="mb-3 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
          どの API も認証<span className="text-sm text-foreground">{auth}</span>
        </p>
      )}
      {children}
    </SharedAuth.Provider>
  )
}

/**
 * API 1つのカード。詳しい中身(受け取るもの・返すもの・エラー・キャッシュ・たどるコンポーネントの手順図)を最初から全部出す。
 * 文書だけで全部わかるように、押して開く所は作らない
 */
export function EndpointCard({ e }: { e: Endpoint }) {
  // カードの中の項目の表(受け取る・ペイロード・返す)は、同じ列の幅を共有する
  const lists = useMemo(
    () => [
      { fields: e.request, optional: "任意" },
      { fields: e.method === "event" ? e.fields : [], optional: "省略あり" },
      { fields: e.response?.fields ?? [], optional: "省略あり" },
    ],
    [e],
  )
  const tracks = useFieldTracks(lists, e.errors)
  const sharedAuth = useContext(SharedAuth)
  return (
    <Card data-ref={e.id}>
      <CardHead>
        {/* 版を上げた API は、前のメソッドとパスを取り消し線で今の前に置き、「POST /v1/charges → POST /v2/payments」と1枚で読ませる */}
        {(e.before?.method || e.before?.path) && (
          <span data-was-endpoint className="inline-flex min-w-0 items-center gap-1.5">
            {/* 札(inline-block)には親の取り消し線が届かないので、前の方は札にせず1つの文字列で打ち消す */}
            <del className={`min-w-0 font-mono text-sm wrap-anywhere text-muted-foreground ${STRUCK}`}>
              {e.before.method ?? e.method} {e.before.path ?? e.path}
            </del>
            <span aria-hidden="true" className="text-faint">
              →
            </span>
          </span>
        )}
        <Method method={e.method} />
        <code className="min-w-0 text-base font-semibold wrap-anywhere">{e.path}</code>
        <Change change={e.change} />
        <ReviewOf id={e.id} label onlyIssues />
        <ImpactOf id={e.id} />
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {/* 認証の方式は見出しを付けて出す(「セッション」だけでは何の値か読めない) */}
          {e.auth && e.auth !== sharedAuth && <span data-auth>認証 {e.auth}</span>}
          {/* イベントの発行するコンポーネントは、下の経路の頭に出る(同じチップを1枚のカードに2回出さない) */}
          {e.method !== "event" && <RefChip id={e.component} />}
        </span>
      </CardHead>
      {/*
        説明・経路の段、項目の表、キャッシュの段を横線で区切って縦に積む。項目の表はテーブルのカードと同じくカードの端まで広げ、
        受け取る・返す・エラーを帯の行で区切った1つの表にする(区切りごとに左の列へ見出しを置くと、見出しが行の間に浮いて、どの行までがその区切りか読めない)
      */}
      <div className="divide-y divide-line text-sm">
        {(e.summary || e.method === "event") && (
          <div className="grid gap-3.5 px-4.5 py-3.5">
            {e.summary && <p className="text-base">{e.summary}</p>}
            {e.method === "event" && (
              <Part head="経路">
                <EventRoute e={e} />
              </Part>
            )}
            {e.method === "event" && e.key && (
              <Part head="順序のキー">
                <code data-event-key className="font-mono">
                  {e.key}
                </code>
              </Part>
            )}
          </div>
        )}
        {(e.request.length > 0 || (e.method === "event" && e.fields.length > 0) || e.response || e.errors.length > 0) && (
          <FieldTable tracks={tracks} sections>
            {e.request.length > 0 && <Fields head="受け取る" fields={e.request} optional="任意" />}
            {e.method === "event" && e.fields.length > 0 && <Fields head="ペイロード" fields={e.fields} optional="省略あり" />}
            {e.response &&
              (e.response.fields.length > 0 ? (
                <Fields
                  head={
                    <>
                      返す <code>{e.response.status}</code>
                    </>
                  }
                  fields={e.response.fields}
                  optional="省略あり"
                />
              ) : (
                <tbody data-fields>
                  <Section
                    head={
                      <>
                        返す <code>{e.response.status}</code>
                        <span className="ml-3 font-normal">本文なし</span>
                      </>
                    }
                  />
                </tbody>
              ))}
            {e.errors.length > 0 && <Errors errors={e.errors} />}
          </FieldTable>
        )}
        {e.cache && (
          <div className="px-4.5 py-3">
            <Part head="キャッシュ">{e.cache}</Part>
          </div>
        )}
      </div>
      {/*
        処理がたどるコンポーネントは、ストーリーと同じ手順図で見せる(名前を並べるより、構成図の上の線で経路がわかる)。
        ただし次の3つは1行の流れにする:
        - 文書に描いた手順図の手順に含まれる経路: 同じコンポーネント・同じ線の図が続けて並び、文書が長くなるだけなので、その手順図へのリンクを添える
        - 文書で前に出た API と同じ経路: 同じ図が API の数だけ並ぶだけなので、その API へのリンクを添える
        - 分岐のない一本道: 一直線の経路に高い図と再生バーを付けても図から得るものがなく、同じような図が API の数だけ並んで文書が長くなる
      */}
      {/* イベントの行き先は上の経路(発行するコンポーネント → トピック → 受けるコンポーネント)で読めるので、たどるコンポーネントの流れは重ねて出さない */}
      {e.calls.length > 0 && e.method !== "event" && <Calls e={e} />}
    </Card>
  )
}

/**
 * イベントの行き先。「注文サービス → order.created → 在庫・決済」と、発行するコンポーネントからトピックを通って受けるコンポーネントへ読ませる
 * (購読の API の形で書くと、発行するコンポーネントがトピックを購読しているように読めるため)。見出しは左の列の「経路」(API のほかの項目と同じ形)
 */
function EventRoute({ e }: { e: Endpoint }) {
  const { model } = useSpecData()
  const chip = (id: string) => (
    <span key={id} className="inline-flex items-center rounded-md border border-line bg-panel px-2 py-0.5 text-sm font-medium">
      <CompName model={model} id={id} />
    </span>
  )
  const arrow = <MoveRight aria-label="へ" className="flex-none text-faint" />
  return (
    <div data-event-route className="flex flex-wrap items-center gap-x-2 gap-y-2">
      <span data-publisher={e.component}>{chip(e.component)}</span>
      {/* 矢印は行き先と1つにまとめて折る(矢印だけが行末に残らないように) */}
      <span className="inline-flex min-w-0 items-center gap-2">
        {arrow}
        <code data-topic className="min-w-0 rounded-sm bg-soft px-1.5 py-0.5 font-mono text-sm font-semibold wrap-anywhere">
          {e.path}
        </code>
      </span>
      {arrow}
      {e.consumers.length ? (
        <span data-consumers={e.consumers.join(" ")} className="inline-flex flex-wrap items-center gap-1.5">
          {e.consumers.map(chip)}
        </span>
      ) : (
        <span className="text-xs text-mod">未記入</span>
      )}
    </div>
  )
}

/**
 * たどるコンポーネントが分岐のない一本道(前の行き先から次が出て、同じコンポーネントに戻らない)か。コンポーネントの数は問わない:
 * 1行の流れは折り返しても矢印でつながって読め、4段の一直線に高い図を出すより短い
 */
function isChain(e: Endpoint): boolean {
  const { links, components } = endpointLinks(e)
  return components.size === links.length + 1 && links.every((k, i) => k.from !== k.to && (i === 0 || k.from === links[i - 1].to))
}

/** 1行の流れ(区切りを入れて呼ぶ側から始め直す)で書いても読める経路か。一本道のあとに1度だけ始め直す経路(処理のあとに呼び出し元へ Webhook で知らせるなど)まで */
function chainable(e: Endpoint): boolean {
  const { links } = endpointLinks(e)
  return links.every((k) => k.from !== k.to) && links.filter((k, i) => i > 0 && k.from !== links[i - 1].to).length <= 1
}

/**
 * 並べた API(1つの埋め込み・一覧)のたどるコンポーネントを図で見せるか。並びの中で1行の流れと図が混ざると、同じ種類の情報が別の形に見えるので、そろえる:
 * 一本道とそうでない経路が混ざるとき、そうでない経路がどれも1行の流れで書けるなら全部を1行の流れに、書けない経路があれば全部を図にする。
 * 混ざらなければ API ごとに決める(null)。同じ経路の API は、どちらでもリンク付きの1行
 */
export const RouteGraph = createContext<boolean | null>(null)
export function routeGraph(endpoints: (Endpoint | undefined)[]): boolean | null {
  const routed = endpoints.filter((e): e is Endpoint => !!e && e.method !== "event" && e.calls.length > 0)
  const branched = routed.filter((e) => !isChain(e))
  if (!branched.length || branched.length === routed.length) return null
  return !branched.every(chainable)
}

/** 2つの経路が、同じ線(呼ぶ側 → 呼ばれる側)を同じ順にたどるか。ラベルは比べない(手順図と同じ経路の扱いとそろえる) */
const sameLinks = (a: { from: string; to: string }[], b: { from: string; to: string }[]) => a.length === b.length && a.every((k, i) => k.from === b[i].from && k.to === b[i].to)

/**
 * たどるコンポーネントの見せ方。文書に描いた手順図に同じ経路があればその手順図へのリンク付きの1行、
 * 文書で前に出た API と同じ経路ならその API へのリンク付きの1行、一本道なら1行、ほかは手順図
 */
function Calls({ e }: { e: Endpoint }) {
  const { model } = useSpecData()
  const drawn = useMemo(() => drawnFlows(model.spec, model.flowsOf), [model])
  const placed = useMemo(() => placedEndpoints(model.spec), [model])
  const { links } = endpointLinks(e)
  const flow = model.spec.flows.find((f) => drawn.has(f.id) && within(links, f, e, model.spec.stories))
  // 前の API は、同じ経路のうち文書でいちばん先に出たもの(E-3 が E-2 を、E-2 が E-1 を指すと、図まで2回たどることになる)
  const earlier = placed.slice(0, Math.max(0, placed.indexOf(e.id)))
  const prev = flow ? undefined : earlier.map((id) => model.endpoints.get(id)).find((x) => !!x?.calls.length && x.method !== "event" && sameLinks(endpointLinks(x).links, links))
  const same = flow ?? prev
  const graph = useContext(RouteGraph) ?? !isChain(e)
  if (!same && graph)
    return (
      <div className="border-t border-line">
        <FlowSteps flow={callsFlow(e)} />
      </div>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4.5 py-3">
      <CallsChain e={e} />
      {same && (
        <span data-same-route={flow ? "flow" : "api"} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <RefChip id={same.id} />
          と同じ経路
        </span>
      )}
    </div>
  )
}

/** 比べるための文字(英数字と日本語の文字だけを小文字で)。「order.created」と「OrderCreated」を同じに読む */
const loose = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/**
 * その手順図が、この API の経路を描いたものか。経路の線(呼ぶ側 → 呼ばれる側)がこの順に手順の中に出てくる(間にほかの手順を挟んでもよい)ことに加え、
 * 手順図がこの API を実際に指していること: 線に当たった手順のラベル・説明に API のパス・手続き名・ID が出てくるか、ストーリーが手順図と API の両方を参照しているか。
 * コンポーネントの並びだけで照らすと、同じコンポーネントを別の用事で行き来する手順図(キューを通る別のイベントなど)に当たり、その流れに出てこない API に「同じ経路」と出る
 */
function within(links: { from: string; to: string }[], f: Flow, e: Endpoint, stories: { refs: string[] }[]): boolean {
  const hit: Flow["steps"] = []
  for (const s of f.steps) if (hit.length < links.length && s.from === links[hit.length].from && s.to === links[hit.length].to) hit.push(s)
  if (hit.length !== links.length) return false
  // REST のパスは書いたまま(「/photos」を「photos テーブル」に当てない)、手続き名・トピックは綴りの違い(order.created と OrderCreated)を許して照らす
  const rest = /^[A-Z]+$/.test(e.method)
  const path = rest ? e.path.toLowerCase() : loose(e.path)
  const idRe = new RegExp(`(?<![\\w-])${e.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`)
  const names = (s: Flow["steps"][number]) => `${s.label} ${s.say ?? ""}`
  const named = hit.some((s) => (path.length > 2 && (rest ? names(s).toLowerCase() : loose(names(s))).includes(path)) || idRe.test(names(s)))
  return named || stories.some((st) => st.refs.includes(e.id) && st.refs.includes(f.id))
}

/**
 * たどるコンポーネントを、コンポーネントの名前のチップを矢印でつないだ1行で出し、矢印に手順のラベルを添える(例: Web → API → photos テーブル)。
 * 前の行き先から出ない手順(API から2つのコンポーネントを順に呼ぶなど)は、行を分けて呼ぶ側のチップから始め直す(つなげて書くと、呼んでいない線があるように読める)
 */
function CallsChain({ e }: { e: Endpoint }) {
  const { model } = useSpecData()
  const { links } = endpointLinks(e)
  const chip = (id: string) => (
    <span className="inline-flex items-center rounded-md border border-line bg-panel px-2 py-0.5 text-sm font-medium">
      <CompName model={model} id={id} />
    </span>
  )
  // 前の行き先から出ない手順で区切った経路ごとの行(API → PHOTOS と API → DB を、1行の折り返しと見分けられるように)
  const routes = links.reduce<(typeof links)[]>((rs, k, i) => (i > 0 && k.from === links[i - 1].to ? (rs[rs.length - 1].push(k), rs) : [...rs, [k]]), [])
  return (
    // 経路の間は、折り返した行の間(gap-y-2)より広く空ける(折り返しの続きと次の経路を見分けられるように)
    <div data-chain className="grid gap-3">
      {routes.map((route, r) => (
        <div key={r} data-chain-route className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
          {chip(route[0].from)}
          {route.map((k, i) => (
            // 手順のラベル・矢印・行き先は1つにまとめて折る(矢印で区切って折ると、次の行が「→」から始まるか、矢印だけが行末に残る)。
            // 1手順だけでも収まらないときは矢印と行き先を一緒に次の行へ送る
            <span key={i} data-chain-to className="inline-flex max-w-full flex-wrap items-center gap-2">
              {(k.label || k.async || k.change) && (
                <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground", k.change === "removed" && STRUCK)}>
                  {k.label && <span className="wrap-anywhere [word-break:auto-phrase]">{k.label}</span>}
                  {k.async && <span className="rounded-sm border border-line px-1 text-fine">待たない</span>}
                  {k.change && <Pill change={k.change} />}
                </span>
              )}
              <span className="inline-flex max-w-full items-center gap-2">
                <MoveRight aria-label="へ" className="flex-none text-faint" />
                {chip(k.to)}
              </span>
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

/** API の calls を、手順図で描くための手順図のデータにする(呼び出し元を省いた手順は API のコンポーネントから) */
function callsFlow(e: Endpoint): Flow {
  const steps = e.calls.map((k) => ({ from: k.from ?? e.component, to: k.to, label: k.label, type: k.async ? ("async" as const) : undefined, change: k.change }))
  return { id: `${e.id}:calls`, title: e.path, participants: [...new Set(steps.flatMap((s) => [s.from, s.to]))], steps } as Flow
}
