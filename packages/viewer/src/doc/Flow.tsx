import { endpointLinks, type Endpoint, type Field, type Flow } from "@shinaps/devview-schema"
import { NoTools, PartTools } from "@/components/PartTools"
import { Prose } from "../components/Markdown"
import { ArrowDownToLine, ArrowUpFromLine, Braces, KeyRound, MoveRight, Workflow } from "lucide-react"
import { createContext, useContext, useMemo, type ReactNode } from "react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Card, CardHead, Change, CompName, FieldTable, FieldTree, FieldType, ImpactOf, Method, Pill, RefChip, ReviewOf, RowId, STRUCK, Tag, Was } from "../components/parts"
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

/**
 * 説明の列が1行で収まるのに要る幅の見込み(rem)。全角は 1 字、半角は 0.55 字として text-sm(0.875rem)で数え、セルの左右の余白を足す。
 * 名前の列は中身(名前の横の「任意」などの札まで含めた1行の幅)まで広がろうとするので、説明に最低の幅を渡さないと、
 * 名前の列に余白が残ったまま説明が折り返す。最低の幅は 20rem か表の幅の半分まで(長い説明は折り返してよい。狭い列で名前と型を1字ずつに潰さない)
 */
function descRoom(fields: Field[]): number {
  const all: Field[] = []
  const walk = (fs: Field[]) => fs.forEach((f) => (all.push(f), f.fields && walk(f.fields)))
  walk(fields)
  const em = Math.max(0, ...all.map((f) => [...(f.desc ?? "")].reduce((n, c) => n + (c.charCodeAt(0) < 0x2e80 ? 0.55 : 1), 0)))
  return Math.min(20, em * 0.875 + 2)
}

/** 受け取る・返す項目の表(名前・型・説明)。入れ子の項目は木で出す */
function Fields({ fields, optional }: { fields: Field[]; optional: string }) {
  // 必須かどうかは、ふだんは必須でないときだけ札を出す。前後で変わったときは、両方の言葉を並べないと何が変わったか読めない
  const need = (required: boolean | undefined) => (required ? "必須" : optional)
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <FieldTable cols={["name", "type", "desc"]} tracks={`fit-content(16rem) fit-content(28rem) minmax(min(${descRoom(fields).toFixed(2)}rem,50%),1fr)`}>
        <FieldTree
          items={fields}
          // 名前を変えた項目は、前の名前を取り消し線で今の名前の前に置き、1行で「source → payment_method」と読ませる(入れ子の字下げの内側に置く)
          lead={(f) =>
            f.renamedFrom && f.renamedFrom !== f.name ? (
              <span data-renamed-from className="mr-1 inline-flex items-center gap-1 font-mono">
                <del className={`text-muted-foreground ${STRUCK}`}>{f.renamedFrom}</del>
                <span aria-hidden="true" className="text-faint">
                  →
                </span>
              </span>
            ) : null
          }
          row={(f, name) => {
            const b = f.before ?? {}
            const inNow = f.in ?? "body"
            const nullable = (v: boolean | undefined) => (v ? "null 可" : "null 不可")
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
                        <Was was={need(b.required)}>{need(f.required)}</Was>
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
                      <span className="font-mono text-xs text-faint">
                        <Was was={nullable(b.null)}>{nullable(f.null)}</Was>
                      </span>
                    ) : (
                      f.null && <span className="font-mono text-xs text-faint">null</span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">{f.desc && <Prose text={f.desc} />}</TableCell>
              </TableRow>
            )
          }}
        />
      </FieldTable>
    </div>
  )
}

/**
 * API 1つのカード。詳しい中身(受け取るもの・返すもの・エラー・キャッシュ・たどる部品の手順図)を最初から全部出す。
 * 文書だけで全部わかるように、押して開く所は作らない
 */
export function EndpointCard({ e }: { e: Endpoint }) {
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
        <ReviewOf id={e.id} label />
        <ImpactOf id={e.id} />
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {e.auth && <span>{e.auth}</span>}
          <RefChip id={e.component} />
        </span>
      </CardHead>
      <div className="grid gap-3.5 px-4.5 pt-3.5 pb-4.5 text-sm">
        {e.summary && <p className="text-base">{e.summary}</p>}
        {e.request.length > 0 && (
          <Part
            head={
              <>
                <ArrowDownToLine aria-hidden="true" />
                受け取る
              </>
            }
          >
            <Fields fields={e.request} optional="任意" />
          </Part>
        )}
        {e.method === "event" && <EventRoute e={e} />}
        {e.method === "event" && e.key && (
          <Part head={<><KeyRound aria-hidden="true" />キー</>}>
            <code data-event-key className="font-mono">{e.key}</code>
          </Part>
        )}
        {e.method === "event" && e.fields.length > 0 && (
          <Part head={<><Braces aria-hidden="true" />ペイロード</>}>
            <Fields fields={e.fields} optional="省略あり" />
          </Part>
        )}
        {e.response && (
          <Part
            head={
              <>
                <ArrowUpFromLine aria-hidden="true" />
                返す <code>{e.response.status}</code>
              </>
            }
          >
            {e.response.fields.length > 0 ? <Fields fields={e.response.fields} optional="省略あり" /> : <span className="text-muted-foreground">本文なし</span>}
          </Part>
        )}
        {e.errors.length > 0 && (
          <Part head="エラー">
            <ul className="grid gap-1">
              {e.errors.map((x, i) => {
                // 削除するエラーは、項目の表と同じく、数字と名前に取り消し線を引く(説明は理由を読めるよう線を引かない)
                const struck = x.change === "removed" && STRUCK
                return (
                  // HTTP の数字がないエラー(tRPC のエラーコードなど)は、数字の代わりにエラーの名前を赤い列に出す
                  <li key={i} data-error data-change={x.change} className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-2.5 gap-y-1.5">
                    <code className={cn("text-err", struck)}>{x.status ?? x.code}</code>
                    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {x.status && x.code && <code className={cn("text-xs", struck)}>{x.code}</code>}
                      {x.desc && (
                        <span className="text-muted-foreground">
                          <Prose text={x.desc} />
                        </span>
                      )}
                      {x.change && <Change change={x.change} className="self-center" />}
                    </span>
                    {/* そのエラーのときだけ返すヘッダ(429 の Retry-After など)。返す項目と同じ表で、型と必須かを読めるように */}
                    {x.headers.length > 0 && (
                      <div data-error-headers className="col-start-2 max-md:col-span-2 max-md:col-start-1">
                        <Fields fields={x.headers} optional="省略あり" />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </Part>
        )}
        {e.cache && <Part head="キャッシュ">{e.cache}</Part>}
      </div>
      {/*
        処理がたどる部品は、ストーリーのフローと同じ手順図で見せる(名前を並べるより、構成図の上の線で経路がわかる)。
        ただし次の3つは1行の流れにする:
        - 文書に描いた手順図の手順に含まれる経路: 同じ部品・同じ線の図が続けて並び、文書が長くなるだけなので、その手順図へのリンクを添える
        - 文書で前に出た API と同じ経路: 同じ図が API の数だけ並ぶだけなので、その API へのリンクを添える
        - 分岐のない一本道: 一直線の経路に高い図と再生バーを付けても図から得るものがなく、同じような図が API の数だけ並んで文書が長くなる
      */}
      {/* イベントの行き先は上の「発行 → トピック → 受ける」で読めるので、たどる部品の流れは重ねて出さない */}
      {e.calls.length > 0 && e.method !== "event" && <Calls e={e} />}
    </Card>
  )
}

/**
 * イベントの行き先。「発行 注文サービス → order.created → 受ける 在庫・決済」と、発行する部品からトピックを通って受ける部品へ読ませる
 * (購読の API の形で書くと、発行する部品がトピックを購読しているように読めるため)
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
      <span className="text-xs text-muted-foreground">発行</span>
      <span data-publisher={e.component}>{chip(e.component)}</span>
      {/* 矢印は行き先と1つにまとめて折る(矢印だけが行末に残らないように) */}
      <span className="inline-flex min-w-0 items-center gap-2">
        {arrow}
        <code data-topic className="min-w-0 rounded-sm bg-soft px-1.5 py-0.5 font-mono text-sm font-semibold wrap-anywhere">{e.path}</code>
      </span>
      <span className="inline-flex items-center gap-2">
        {arrow}
        <span className="text-xs text-muted-foreground">受ける</span>
      </span>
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
 * たどる部品が分岐のない一本道(前の行き先から次が出て、同じ部品に戻らない)か。部品の数は問わない:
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
 * 並べた API(1つの埋め込み・一覧)のたどる部品を図で見せるか。並びの中で1行の流れと図が混ざると、同じ種類の情報が別の形に見えるので、そろえる:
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
 * たどる部品の見せ方。文書に描いた手順図に同じ経路があればその手順図へのリンク付きの1行、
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
 * 部品の並びだけで照らすと、同じ部品を別の用事で行き来する手順図(キューを通る別のイベントなど)に当たり、その流れに出てこない API に「同じ経路」と出る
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
 * たどる部品を、部品の名前のチップを矢印でつないだ1行で出し、矢印に手順のラベルを添える(例: Web → API → photos テーブル)。
 * 前の行き先から出ない手順(API から2つの部品を順に呼ぶなど)は、区切りを入れて呼ぶ側のチップから始め直す(つなげて書くと、呼んでいない線があるように読める)
 */
function CallsChain({ e }: { e: Endpoint }) {
  const { model } = useSpecData()
  const { links } = endpointLinks(e)
  const chip = (id: string) => (
    <span className="inline-flex items-center rounded-md border border-line bg-panel px-2 py-0.5 text-sm font-medium">
      <CompName model={model} id={id} />
    </span>
  )
  return (
    <div data-chain className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {links.map((k, i) => (
        <span key={i} className="contents">
          {i > 0 && k.from !== links[i - 1].to && <span aria-hidden="true" className="mx-1 h-4 w-px bg-line-2" />}
          {(i === 0 || k.from !== links[i - 1].to) && chip(k.from)}
          {/* 手順のラベル・矢印・行き先は1つにまとめて折る(矢印で区切って折ると、次の行が「→」から始まるか、矢印だけが行末に残る)。
              折り返した行は手順のラベルから始まり、「〜する → 行き先」と読める */}
          <span data-chain-to className="inline-flex items-center gap-2">
            {(k.label || k.async || k.change) && (
              <span className={cn("inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground", k.change === "removed" && STRUCK)}>
                {k.label && <span>{k.label}</span>}
                {k.async && <span className="rounded-sm border border-line px-1 text-fine">待たない</span>}
                {k.change && <Pill change={k.change} />}
              </span>
            )}
            <MoveRight aria-label="へ" className="flex-none text-faint" />
            {chip(k.to)}
          </span>
        </span>
      ))}
    </div>
  )
}

/** API の calls を、手順図で描くためのフローにする(呼び出し元を省いた手順は API の部品から) */
function callsFlow(e: Endpoint): Flow {
  const steps = e.calls.map((k) => ({ from: k.from ?? e.component, to: k.to, label: k.label, type: k.async ? ("async" as const) : undefined, change: k.change }))
  return { id: `${e.id}:calls`, title: e.path, participants: [...new Set(steps.flatMap((s) => [s.from, s.to]))], steps } as Flow
}

/** フローの見出しと手順図 */
export function FlowBlock({ flow }: { flow: Flow }) {
  return (
    <section data-ref={flow.id}>
      <div className="flex items-center gap-2.5 px-4.5 pt-3.5 pb-1 text-sm">
        <Workflow strokeWidth={1.75} aria-hidden="true" className="flex-none text-faint" />
        <RowId className="flex-none whitespace-nowrap">{flow.id}</RowId>
        <span className="min-w-0 font-medium">{flow.title}</span>
        {/* 長い題が折り返しても、右の札と図の操作のボタンは見出しの1行目にそろえる */}
        <span className="ml-auto flex items-center gap-2 self-start">
          <ImpactOf id={flow.id} />
          <ReviewOf id={flow.id} label />
          {/* 図の操作のボタンは見出しの行の右端に置く。中の構成図には置かない(NoTools) */}
          <PartTools />
        </span>
      </div>
      {/* 見落とすと困る手順(must)は、図の線のラベルに印と要点の文で出る(図の下に注意の箱を並べると、吹き出しの文の繰り返しになる) */}
      <NoTools>
        <FlowSteps flow={flow} />
      </NoTools>
    </section>
  )
}
