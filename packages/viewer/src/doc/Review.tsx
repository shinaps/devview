import { ASPECT_LABEL, parseDoc, ReviewStatus, type Focus, type FocusAspectKind, type ReviewStatusKind } from "@shinaps/devview-schema"
import { CircleHelp, Database, Eraser, Gauge, LifeBuoy, MousePointerClick, Puzzle, Shapes, ShieldCheck, Zap, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { Card, chipsClass, CodeLocations, List, RefChip, RefTag, ReviewCounts, ReviewMark, Row, RowId } from "../components/parts"
import { useMemo } from "react"
import { docText, JUMP_EVENT } from "../lib/doc"
import { REVIEW_LABEL } from "../lib/model"
import { useSpecData } from "../lib/store"
import { land } from "../lib/land"
import { Prose } from "../components/Markdown"

const ASPECT_ICON: Record<FocusAspectKind, LucideIcon> = {
  ux: MousePointerClick,
  design: Shapes,
  extensibility: Puzzle,
  performance: Gauge,
  security: ShieldCheck,
  data: Database,
  reliability: LifeBuoy,
  cleanup: Eraser,
  impact: Zap,
}

const PROBLEMS: ReviewStatusKind[] = ["diff", "missing"]

/**
 * 実装レビューの結果の一覧(```devview review)。設計との違い・未実装を先に、理由とコードの場所つきで並べる。
 * 設計どおりのもので根拠(note)を書いたものは、その後ろに同じ形の行で並べる(測った値などの根拠が画面のどこにも出ないと、
 * 「設計どおり」の判断を確かめられない)。根拠のない設計どおりは名前だけまとめる(全部を同じ重さで並べると、違う所が埋もれる)
 */
export function ReviewList() {
  const { model } = useSpecData()
  const r = model.spec.review
  if (!r) return null
  // 根拠は note。コードの場所だけの設計どおりは、場所を並べても判断の材料にならないので名前だけにまとめる
  const evidence = (x: (typeof r.items)[number]) => !!x.note
  const problems = r.items.filter((x) => PROBLEMS.includes(x.status)).sort((a, b) => PROBLEMS.indexOf(a.status) - PROBLEMS.indexOf(b.status))
  const rows = [...problems, ...r.items.filter((x) => !PROBLEMS.includes(x.status) && evidence(x))]
  const ok = r.items.filter((x) => !PROBLEMS.includes(x.status) && !evidence(x))
  return (
    <div data-review-list className="grid gap-3">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <ReviewCounts items={r.items} />
        {r.source && <code className="text-xs">{r.source}</code>}
      </p>
      {rows.length > 0 && (
        <List>
          {rows.map((x) => (
            // 行を押せるボタンにしない(中のコードの場所もボタンなので入れ子になる)。要素へは RefTag で移る。
            // 右端の列は使わないので2列にする(空の列でも間隔の分だけ説明の文が狭まる)
            <Row key={x.target} lead="icon" data-copy={x.target} data-review-item={x.status} className="grid-cols-[16px_minmax(0,1fr)]">
              <ReviewMark status={x.status} className="h-5.5" />
              <span className="grid min-w-0 justify-items-start gap-1">
                <RefTag id={x.target} />
                {x.note && (
                  <span>
                    <Prose text={x.note} />
                  </span>
                )}
                <span className="w-full">
                  <CodeLocations code={x.code} />
                </span>
              </span>
            </Row>
          ))}
        </List>
      )}
      {ok.length > 0 && (
        <div data-review-item="ok" className={cn(chipsClass, "items-center")}>
          <ReviewMark status="ok" label />
          {ok.map((x) => (
            <RefChip key={x.target} id={x.target} />
          ))}
        </div>
      )}
      {r.omitted && <p className="text-sm text-muted-foreground">見なくてよい変更: {r.omitted}</p>}
    </div>
  )
}

/**
 * 照合の件数の要約。文書の題の直下に、書き手が何も書かなくても出す。
 * 件数が末尾の一覧にしかないと、冒頭の「設計どおり」という文と照合の結果が食い違っても気づけないため。
 * 件数ごとに状態の色(違う=赤・未実装=橙・設計どおり=緑)の地を敷く。枠ごと赤くすると「設計どおり」まで問題に見える。
 * 0 件の状態は地を敷かない(色が付いた所だけを見れば、何が起きているか分かるように)。件数を押すと結果の一覧(```devview review)のその状態の最初の行へ移る
 */
const COUNT_TONE: Record<ReviewStatusKind, string> = {
  diff: "border-err/40 bg-err/10",
  missing: "border-mod/45 bg-mod/10",
  ok: "border-new/35 bg-new/8",
}
const COUNT_TEXT: Record<ReviewStatusKind, string> = { diff: "font-semibold text-err", missing: "font-semibold text-mod", ok: "text-ink" }

export function ReviewSummary() {
  const { model } = useSpecData()
  const items = model.spec.review?.items ?? []
  const hasList = useMemo(() => parseDoc(docText(model.spec)).some((b) => b.type === "list" && b.what === "review"), [model.spec])
  if (!items.length) return null
  const count = (st: ReviewStatusKind) => items.filter((x) => x.status === st).length
  const bad = PROBLEMS.some((st) => count(st) > 0)
  return (
    <p
      data-review-summary={bad ? "problems" : "ok"}
      className="mt-2.5 flex w-fit flex-wrap items-center gap-x-1.5 gap-y-1.5 text-sm"
    >
      {ReviewStatus.options.map((st) => {
        const n = count(st)
        const body = (
          <>
            <ReviewMark status={st} />
            <span className="text-muted-foreground">{REVIEW_LABEL[st]}</span>
            <span data-n className={cn("tabular-nums", n > 0 ? COUNT_TEXT[st] : "text-ink")}>{n}</span>
          </>
        )
        const cls = cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5", n > 0 ? COUNT_TONE[st] : "border-line bg-soft")
        return hasList ? (
          <button key={st} type="button" data-count={st} className={cn(cls, "cursor-pointer hover:brightness-95")} onClick={() => showItem(st)}>
            {body}
          </button>
        ) : (
          <span key={st} data-count={st} className={cls}>
            {body}
          </span>
        )
      })}
    </p>
  )
}

/**
 * 件数を押したときの行き先: その状態の最初の行(なければ一覧)。見出しではなく行そのものへ送る
 * (一覧の頭へ送ると、違いのある行のカードが画面の下にはみ出す)。目次はその行の節に合わせる
 * (行を真ん中に送ると、節の見出しがまだ画面の上の方にあり、スクロールの位置からは1つ前の節が光るため)
 */
function showItem(st: ReviewStatusKind) {
  const list = document.querySelector("main article [data-review-list]")
  const el = list?.querySelector(`[data-review-item="${st}"]`) ?? list
  if (!el) return
  land(el)
  const heads = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  const head = heads.filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
  if (head) dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: head.id }))
}

/** 見るべき所1件のカード(題・観点・理由・聞きたいこと・関係する要素・コード) */
export function FocusCard({ f }: { f: Focus }) {
  const Icon = ASPECT_ICON[f.aspect]
  return (
    <Card data-ref={f.id} className="p-0">
      <div className="grid gap-3 px-4.5 py-4">
        <div className="grid gap-3">
          {/* 題・説明・聞きたいこと・関係する要素は ID の列の右で頭をそろえる(観点の札の幅で題の位置が変わらないよう、札は右端に置く)。コードは幅を使うので左端から */}
          <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-x-3">
            <RowId>{f.id}</RowId>
            <h3 className="text-base font-semibold">{f.title}</h3>
            <Badge variant="secondary">
              <Icon aria-hidden="true" />
              {ASPECT_LABEL[f.aspect]}
            </Badge>
          </div>
          {f.why && (
            <p className="ml-14 text-sm text-muted-foreground max-md:ml-0">
              <Prose text={f.why} />
            </p>
          )}
          {f.ask && (
            <p className="ml-14 flex gap-2 rounded-lg bg-primary-soft px-3 py-2 text-sm max-md:ml-0">
              <CircleHelp aria-hidden="true" className="mt-0.5 flex-none text-primary" />
              {f.ask}
            </p>
          )}
          {f.targets.length > 0 && (
            <div className={cn(chipsClass, "ml-14 max-md:ml-0")}>
              {f.targets.map((t) => (
                <RefChip key={t} id={t} />
              ))}
            </div>
          )}
        </div>
        <CodeLocations code={f.code} />
      </div>
    </Card>
  )
}
