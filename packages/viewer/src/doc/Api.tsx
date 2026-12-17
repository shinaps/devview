import { type Endpoint, type Field } from "@shinaps/devview-schema"
import { Prose } from "../components/Markdown"
import { CodeFence } from "@/components/CodeFence"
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
  RefChip,
  ReviewOf,
  sharedTracks,
  STRUCK,
  Tag,
  type Tracks,
  Was,
} from "../components/parts"
import { useSpecData } from "../lib/store"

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

// 同じサービスと認証をすべての見出しに繰り返さず、一覧の前に一度だけ示す。
const SharedEndpoint = createContext<{ auth?: string; component?: string }>({})

export function EndpointGroup({ ids, children }: { ids: string[]; children: ReactNode }) {
  const { model } = useSpecData()
  const endpoints = ids.map((id) => model.endpoints.get(id)).filter((e): e is Endpoint => !!e)
  const first = endpoints[0]
  const auth = endpoints.length > 1 && endpoints.every((e) => e.auth === first.auth) ? first.auth : undefined
  const component = endpoints.length > 1 && endpoints.every((e) => e.method !== "event" && e.component === first.component) ? first.component : undefined
  return (
    <SharedEndpoint.Provider value={{ auth, component }}>
      {(auth || component) && (
        <div className="my-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          {component && <RefChip id={component} />}
          {auth && <span data-shared-auth>認証　{auth}</span>}
        </div>
      )}
      {children}
    </SharedEndpoint.Provider>
  )
}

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
  const shared = useContext(SharedEndpoint)
  const examples = [
    { label: "リクエスト例", body: e.requestExample },
    { label: "レスポンス例", status: e.response?.status, body: e.response?.example },
    ...e.errors.map((x) => ({ label: "エラー例", status: x.status ?? x.code, body: x.example, error: true })),
  ].filter((x) => x.body !== undefined)
  const tone = e.method === "GET" ? "text-code-fn" : e.method === "POST" ? "text-new" : e.method === "DELETE" ? "text-err" : "text-mod"
  return (
    <Card data-ref={e.id} className="@container/api mb-8 rounded-none border-0 border-t bg-transparent">
      <CardHead className="px-0 border-none pt-5 pb-3">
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
        <span className={tone}>
          <Method method={e.method} />
        </span>
        <code className="min-w-0 text-base font-semibold wrap-anywhere">{e.path}</code>

        <Change change={e.change} />
        <ReviewOf id={e.id} label onlyIssues />
        <ImpactOf id={e.id} />
        <span className="ml-auto flex min-w-0 flex-wrap items-center gap-2 text-xs wrap-anywhere text-muted-foreground">
          {/* 認証の方式は見出しを付けて出す(「セッション」だけでは何の値か読めない) */}
          {e.auth && e.auth !== shared.auth && <span data-auth>認証 {e.auth}</span>}
          {/* イベントの発行するコンポーネントは、下の経路の頭に出る(同じチップを1枚のカードに2回出さない) */}
          {e.method !== "event" && e.component !== shared.component && <RefChip id={e.component} />}
        </span>
      </CardHead>
      {e.summary && <p className="mb-4 text-base wrap-anywhere">{e.summary}</p>}
      <div className={examples.length ? "grid gap-5 @min-[48rem]/api:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" : "min-w-0"}>
        <div className="min-w-0 text-sm [&_td]:border-x-0! [&_tr[data-section]>td]:bg-transparent [&_tr[data-section]>td]:font-semibold [&_tr[data-section]>td]:text-ink">
          {e.method === "event" && (
            <div className="grid gap-3.5 px-4.5 py-3.5">
              <Part head="経路">
                <EventRoute e={e} />
              </Part>
              {e.key && (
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
              {e.request.length > 0 && <Fields head="リクエスト" fields={e.request} optional="任意" />}
              {e.method === "event" && e.fields.length > 0 && <Fields head="ペイロード" fields={e.fields} optional="省略あり" />}
              {e.response &&
                (e.response.fields.length > 0 ? (
                  <Fields
                    head={
                      <>
                        レスポンス <code className="text-new">{e.response.status}</code>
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
                          レスポンス <code className="text-new">{e.response.status}</code>
                          {e.response.example === undefined && <span className="ml-3 font-normal">本文なし</span>}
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
        {examples.length > 0 && (
          <div className="grid min-w-0 content-start gap-3">
            {examples.map((x, i) => (
              <CodeFence
                key={i}
                lang="json"
                text={JSON.stringify(x.body, null, 2)}
                label={
                  <>
                    {x.label} {x.status && <code className={"error" in x ? "text-err" : "text-new"}>{x.status}</code>}
                  </>
                }
              />
            ))}
          </div>
        )}
      </div>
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
