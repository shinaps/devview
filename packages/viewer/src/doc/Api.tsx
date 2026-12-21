import { ChevronDown, Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { FieldDescription } from "./FieldDescription"
import { type Endpoint, type Field, type ResponseUnion, responseUnions, unionType } from "@shinaps/devview-schema"
import { Prose } from "../components/Markdown"
import { CodeFence } from "@/components/CodeFence"
import { createContext, Fragment, useContext, useMemo, type ReactNode } from "react"
import { BADGE_CHROME, FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { TableCell, TableRow } from "@/components/ui/table"
import {
  breakable,
  Card,
  CardHead,
  Change,
  FieldTable,
  FieldTree,
  fieldNameWidth,
  FieldType,
  Method,
  RefChip,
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
    <div className="col-span-full grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)] gap-x-3 max-md:grid-cols-1 max-md:gap-y-1">
      <div className="flex items-center gap-1.5 pt-px text-xs whitespace-nowrap text-muted-foreground">{head}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const requirement = (required: boolean) => (required ? "Required" : "Optional")
const nullText = (nullable?: boolean) => (nullable ? "or null" : "non-null")

function Requirement({ field }: { field: Field }) {
  const before = field.before?.required
  return (
    <span className="ml-auto text-fine text-muted-foreground">
      <Was was={before !== undefined && before !== field.required ? requirement(before) : undefined}>{requirement(field.required)}</Was>
    </span>
  )
}

/* 列の幅を測るときの、セルの左右の余白(px-4.5 の両側)・入れ子の1段・名前の横に並べるものどうしの間(gap-1.5)・「前 → 今」の間 */
const CELL_PAD = rem(2.25)
const INDENT = 18
const GAP = rem(0.375)
const WAS_GAP = rem(0.25)
/** 測った幅と描いた幅の小さな差で、名前や型が1文字だけ次の行に落ちないための遊び */
const SLACK = 2

/**
 * 1枚の API のカードの中の、すべての項目の表で共有する列の幅(名前・型・説明)。表ごとに中身に合わせると、
 * 受け取ると返すで型や説明の列の始まりがずれ、縦に追えない。名前の列は、名前の横に並ぶもの(前の名前・置き場所の札・任意・変更のピル)まで
 * 1行に入る幅にする(入らないとピルだけ次の行に落ち、行ごとにピルの位置が変わる)。名前と型は折らず、カードに入らなければ説明を下の行に回す
 */
function useFieldTracks(lists: Field[][], errors: Endpoint["errors"] = []): Tracks {
  const fonts = useFontsVersion()
  return useMemo(() => {
    let name = 0
    let type = 0
    const was = (now: string, old: string | undefined, size: number, mono = true) =>
      textWidth(now, size, 400, mono) + (old === undefined || old === now ? 0 : textWidth(old, size, 400, mono) + WAS_GAP * 2 + textWidth("→", size, 400))
    let rich = false
    const walk = (fs: Field[], depth: number) =>
      fs.forEach((f) => {
        const b = f.before ?? {}
        const inNow = f.in ?? "body"
        const beside = [
          b.in && b.in !== inNow
            ? textWidth(b.in, FONT.sm, 400, true) + WAS_GAP * 2 + textWidth("→", FONT.sm, 400) + textWidth(inNow, FONT.fine, 400) + BADGE_CHROME
            : inNow !== "body"
              ? textWidth(inNow, FONT.fine, 400) + BADGE_CHROME + rem(0.125)
              : 0,
          was(requirement(f.required), b.required !== undefined && b.required !== f.required ? requirement(b.required) : undefined, FONT.fine, false),
          f.change ? textWidth(CHANGE_LABEL[f.change], FONT.fine, 600) + BADGE_CHROME : 0,
        ].filter(Boolean)
        name = Math.max(name, fieldNameWidth(f.name, f.renamedFrom, depth) + beside.reduce((a, w) => a + GAP + w, 0))
        const nulls = b.null !== undefined && b.null !== !!f.null
        const nul = nulls ? was(nullText(f.null), nullText(b.null), FONT.sm) : f.null ? textWidth("or null", FONT.sm, 400, true) : 0
        type = Math.max(type, was(f.type, b.type, FONT.sm) + (nul ? GAP + nul : 0))
        if (f.details) rich = true
        if (f.fields?.length) walk(f.fields, depth + 1)
      })
    for (const fields of lists) walk(fields, 0)
    // エラーの行も同じ表の列に載せる: 名前の列に数字と名前(とピル)、エラーの返すヘッダは入れ子の項目と同じ1段下げた行
    for (const x of errors) {
      const label = x.status ?? x.code ?? ""
      const named = x.status && x.code ? GAP + textWidth(x.code, FONT.sm, 400, true) : 0
      name = Math.max(name, textWidth(label, FONT.sm, 400, true) + named + (x.change ? GAP + textWidth(CHANGE_LABEL[x.change], FONT.fine, 600) + BADGE_CHROME : 0))
      walk(
        x.headers.map((f) => ({ ...f, in: "header" as const })),
        1,
      )
    }
    const track = (w: number) => w + SLACK + CELL_PAD
    // 型定義を短い行に分断しないよう、補足のあるカードは早めに説明を下段に送る。
    return sharedTracks([track(name), track(type)], rich ? rem(18) : undefined)
    // fonts は中では使わないが、文字の形を読み終えたら測り直すために依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, errors, fonts])
}

// 表と例の高さは独立して変わるため、同じ通信の項目と例を一組ずつ並べる。
const sectionTitles = { request: "リクエスト", response: "レスポンス", error: "エラー", payload: "ペイロード" }
function ApiSection({
  variant,
  status,
  noBody,
  tracks,
  example,
  children,
}: {
  variant: keyof typeof sectionTitles
  status?: string
  noBody?: boolean
  tracks: Tracks
  example?: unknown
  children: ReactNode
}) {
  const title = sectionTitles[variant]
  return (
    <div data-api-section={variant} data-api-example={example !== undefined || undefined} className="col-span-full grid grid-cols-subgrid items-start gap-3">
      <div className="min-w-0 overflow-hidden rounded-lg border border-line text-sm [&_td]:border-x-0!">
        <div className="flex flex-wrap items-center min-h-9 gap-2 border-b border-line bg-soft px-4.5 py-1 text-xs font-semibold">
          {title}
          {status && variant !== "error" && <code className="text-new">{status}</code>}
          {noBody && <span className="ml-auto font-normal text-muted-foreground">本文なし</span>}
        </div>
        {children && <FieldTable tracks={tracks}>{children}</FieldTable>}
      </div>
      {example !== undefined && (
        <CodeFence
          lang="json"
          text={JSON.stringify(example, null, 2)}
          label={
            <>
              {title}例 {status && <code className={variant === "error" ? "text-err" : "text-new"}>{status}</code>}
            </>
          }
        />
      )}
    </div>
  )
}

function Fields({ fields }: { fields: Field[] }) {
  return (
    <>
      <FieldTree
        items={fields}
        previousName={(f) => f.renamedFrom}
        row={(f, name) => {
          const b = f.before ?? {}
          const inNow = f.in ?? "body"
          return (
            <TableRow data-fields data-change={f.change}>
              <TableCell>
                <span className="flex flex-wrap items-center gap-1.5">
                  {name}
                  {b.in && b.in !== inNow ? (
                    <Was was={<span className="font-mono text-xs">{b.in}</span>}>
                      <Tag>{inNow}</Tag>
                    </Was>
                  ) : (
                    inNow !== "body" && <Tag className="ml-0.5">{inNow}</Tag>
                  )}
                  {f.change && <Change change={f.change} />}
                  <Requirement field={f} />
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
                        or null
                      </span>
                    )
                  )}
                </span>
              </TableCell>
              <TableCell className="min-w-0 text-muted-foreground">
                <FieldDescription field={f} />
              </TableCell>
            </TableRow>
          )
        }}
      />
    </>
  )
}

/**
 * エラーの区切り。受け取る・返す項目と同じ列(名前・型・説明)に載せ、名前の列に数字(赤)と名前を出す(同じカードの中で、名前と説明の並びを2つの形にしない)。
 * そのエラーのときだけ返すヘッダ(429 の Retry-After など)は、入れ子の項目と同じく「└」で1段下げた行にする。
 * 足した・消したエラーは項目の行と同じ地の色とピル。消したエラーは数字を faint にする(数字の赤と削除の赤が見分けられないため。削除の印はピルと取り消し線)
 */
function Errors({ errors }: { errors: Endpoint["errors"] }) {
  return (
    <>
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
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex min-w-0 items-center" style={{ paddingLeft: INDENT }}>
                    <span aria-hidden="true" className="mr-1.5 text-faint">
                      └
                    </span>
                    <code className="font-medium">{f.name}</code>
                    <Tag className="ml-2">header</Tag>
                  </span>
                  {f.change && <Change change={f.change} />}
                  <Requirement field={f} />
                </span>
              </TableCell>
              <TableCell>
                <FieldType>{f.type}</FieldType>
              </TableCell>
              <TableCell className="min-w-0 text-muted-foreground">
                <FieldDescription field={f} />
              </TableCell>
            </TableRow>
          ))}
        </Fragment>
      ))}
    </>
  )
}

function UnionResponse({ union, status, path }: { union: ResponseUnion; status: string; path: string }) {
  const { discriminator, variants } = union
  return (
    <div data-api-section="response" data-api-example className="col-span-full grid grid-cols-subgrid items-start gap-3">
      <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line pb-2 text-sm">
        <span className="font-semibold">
          {path ? (
            <code className="wrap-anywhere">{path}</code>
          ) : (
            <>
              レスポンス <code className="text-new">{status}</code>
            </>
          )}
        </span>
        <span className="ml-2 text-muted-foreground">判別キー</span>
        <code className="font-semibold wrap-anywhere">{discriminator}</code>
        <span className="text-faint">=</span>
        {variants.map((v, i) => (
          <Fragment key={v.value}>
            {i > 0 && <span className="text-faint">|</span>}
            <code className="wrap-anywhere text-code-fn">{JSON.stringify(v.value)}</code>
          </Fragment>
        ))}
      </div>
      <CodeFence lang="ts" label="TypeScript" text={unionType(union)} />
      <div className="min-w-0 space-y-3">
        {variants.map((v) => (
          <CodeFence
            key={v.value}
            lang="json"
            label={
              <>
                {path ? "分岐例" : "レスポンス例"}
                <code className="ml-3 wrap-anywhere">
                  {discriminator} = {JSON.stringify(v.value)}
                </code>
              </>
            }
            text={JSON.stringify(v.example, null, 2)}
          />
        ))}
      </div>
    </div>
  )
}

type Conditions = { auth?: string; cache?: string }
function ApiConditions({ auth, cache, shared = false }: Conditions & { shared?: boolean }) {
  if (!auth && !cache) return null
  const label = shared ? "共通の通信条件" : "通信条件"
  const details = (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm text-ink wrap-anywhere">
      {auth && (
        <>
          <dt className="text-muted-foreground">認証</dt>
          <dd>{auth}</dd>
        </>
      )}
      {cache && (
        <>
          <dt className="text-muted-foreground">キャッシュ</dt>
          <dd>{cache === "しない" ? "保存しない" : cache}</dd>
        </>
      )}
    </dl>
  )
  return (
    <>
      <Popover>
        <PopoverTrigger
          data-api-conditions=""
          data-auth={auth && !shared ? true : undefined}
          data-shared-auth={auth && shared ? true : undefined}
          render={<Button variant="ghost" size="sm" className="print:hidden" />}
        >
          <Settings2 className="size-4" />
          {label}
          <ChevronDown className="size-3.5" />
        </PopoverTrigger>
        <PopoverContent align={shared ? "start" : "end"} aria-label={label} className="w-max max-w-[min(32rem,var(--available-width))] p-4">
          {details}
        </PopoverContent>
      </Popover>
      <span className="hidden print:block">{details}</span>
    </>
  )
}

// 認証が同じでもキャッシュ期間は違うことがあるため、項目ごとにまとめる。
const SharedEndpoint = createContext<Conditions & { component?: string }>({})
export function EndpointGroup({ ids, children }: { ids: string[]; children: ReactNode }) {
  const { model } = useSpecData()
  const endpoints = ids.map((id) => model.endpoints.get(id)).filter((e): e is Endpoint => !!e)
  const first = endpoints[0]
  const auth = endpoints.length > 1 && endpoints.every((e) => e.auth === first.auth) ? first.auth : undefined
  const cache = endpoints.length > 1 && endpoints.every((e) => e.cache === first.cache) ? first.cache : undefined
  const component = endpoints.length > 1 && endpoints.every((e) => e.method !== "event" && e.component === first.component) ? first.component : undefined
  return (
    <SharedEndpoint.Provider value={{ auth, cache, component }}>
      {(auth || cache || component) && (
        <div className="my-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          {component && <RefChip id={component} />}
          <ApiConditions shared auth={auth} cache={cache} />
        </div>
      )}
      {children}
    </SharedEndpoint.Provider>
  )
}

export function EndpointCard({ e }: { e: Endpoint }) {
  // カードの中の項目の表(受け取る・ペイロード・返す)は、同じ列の幅を共有する
  const lists = useMemo(() => [e.request, e.method === "event" ? e.fields : [], e.response?.fields ?? []], [e])
  const tracks = useFieldTracks(lists, e.errors)
  const shared = useContext(SharedEndpoint)
  // 例があるエラーから次の例までをまとめると、各例の先頭が必ず対応する行にそろう。
  const errorGroups: Endpoint["errors"][] = []
  for (const error of e.errors) {
    const last = errorGroups.at(-1)
    if (last && error.example === undefined) last.push(error)
    else errorGroups.push([error])
  }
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
        <span className="ml-auto flex min-w-0 flex-wrap items-center gap-2 text-xs wrap-anywhere text-muted-foreground">
          <ApiConditions auth={e.auth === shared.auth ? undefined : e.auth} cache={e.cache === shared.cache ? undefined : e.cache} />
          {e.method !== "event" && e.component !== shared.component && <RefChip id={e.component} />}
        </span>
      </CardHead>
      {e.summary && <p className="mb-4 text-base wrap-anywhere">{e.summary}</p>}
      {/* 例の列に20remを残し、仕様の列が収まる範囲では説明を同じ行に保つ。 */}
      <div
        style={{ "--field-fit": `${tracks.fit + 2}px` } as React.CSSProperties}
        className="grid grid-cols-[minmax(0,1fr)] gap-3 @min-[56rem]/api:has-[[data-api-example]]:grid-cols-[minmax(min(var(--field-fit),calc(100%_-_21rem)),1.5fr)_minmax(0,1fr)]"
      >
        {e.method === "event" ? (
          <>
            {e.key && (
              <div className="col-span-full text-sm">
                <Part head="順序のキー">
                  <code data-event-key>{e.key}</code>
                </Part>
              </div>
            )}
            <ApiSection variant="payload" tracks={tracks} example={e.payloadExample}>
              {e.fields.length > 0 && <Fields fields={e.fields} />}
            </ApiSection>
          </>
        ) : (
          <>
            <ApiSection variant="request" tracks={tracks} noBody={e.requestNoBody} example={e.requestExample}>
              {e.request.length > 0 && <Fields fields={e.request} />}
            </ApiSection>
            {e.response && !e.response.union && (
              <ApiSection variant="response" status={e.response.status} tracks={tracks} noBody={e.response.noBody} example={e.response.example}>
                {e.response.fields.length > 0 && <Fields fields={e.response.fields} />}
              </ApiSection>
            )}
            {responseUnions(e.response).map(({ path, union }) => (
              <UnionResponse key={path} union={union} path={path} status={e.response!.status} />
            ))}
          </>
        )}
        {errorGroups.map((errors, i) => (
          <ApiSection key={i} variant="error" tracks={tracks} example={errors[0].example} status={errors[0].status ?? errors[0].code}>
            <Errors errors={errors} />
          </ApiSection>
        ))}
      </div>
    </Card>
  )
}
