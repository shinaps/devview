import { ASPECT_LABEL, parseDoc, ReviewStatus, type Focus, type ReviewStatusKind } from "@shinaps/devview-schema"
import { cn } from "@/lib/utils"
import { Card, chipsClass, CodeLocations, ItemHead, itemBody, List, RefChip, RefTag, ReviewMark, Row } from "../components/parts"
import { useMemo } from "react"
import { docText, JUMP_EVENT } from "../lib/doc"
import { REVIEW_LABEL } from "../lib/model"
import { useSpecData } from "../lib/store"
import { land } from "../lib/land"
import { Prose } from "../components/Markdown"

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
      {/* 頭には照合したコード(source)だけを出す。状態ごとの件数は文書の頭の要約(ReviewSummary)の1か所で言う
          (ここにも出すと、押せる件数と押せない件数が同じ見た目で2か所に並ぶ) */}
      {r.source && (
        <p data-review-source className="text-sm text-muted-foreground">
          <code className="text-xs">{r.source}</code>
        </p>
      )}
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
 * 照合の件数の要約。文書の頭(題と要約の後)に、書き手が何も書かなくても出す。
 * 件数が末尾の一覧にしかないと、冒頭の「設計どおり」という文と照合の結果が食い違っても気づけないため。
 * 一覧の頭の件数と同じく、枠と地の色を付けずに状態の印・名前・件数を並べる(色の札を3つ並べると、文書の頭でいちばん強い飾りになる)。
 * 違う・未実装が1件以上あるときだけ、件数を状態の色の太字にする。件数を押すと結果の一覧(```devview review)のその状態の最初の行へ移る
 */
const COUNT_TEXT: Record<ReviewStatusKind, string> = { diff: "font-semibold text-err", missing: "font-semibold text-mod", ok: "text-ink" }

export function ReviewSummary() {
  const { model } = useSpecData()
  const items = model.spec.review?.items ?? []
  const hasList = useMemo(() => parseDoc(docText(model.spec)).some((b) => b.type === "list" && b.what === "review"), [model.spec])
  if (!items.length) return null
  const count = (st: ReviewStatusKind) => items.filter((x) => x.status === st).length
  const bad = PROBLEMS.some((st) => count(st) > 0)
  return (
    <p data-review-summary={bad ? "problems" : "ok"} className="mt-2.5 flex w-fit flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {ReviewStatus.options.map((st) => {
        const n = count(st)
        const body = (
          <>
            <ReviewMark status={st} />
            <span className="text-muted-foreground">{REVIEW_LABEL[st]}</span>
            <span data-n className={cn("tabular-nums", n > 0 ? COUNT_TEXT[st] : "text-ink")}>
              {n}
            </span>
          </>
        )
        const cls = "inline-flex items-center gap-1.5"
        return hasList ? (
          <button key={st} type="button" data-count={st} className={cn(cls, "-mx-1 cursor-pointer rounded-md px-1 hover:bg-hover")} onClick={() => showItem(st)}>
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

/**
 * レビューの注目点1件のカード(題・決めてほしいこと・理由・関係する要素・コード)。見出しは判断・影響のカードと同じ形。
 * 観点は右端の字だけにする(枠とアイコンの札にすると、題より先に目に入る)。
 * 決めてほしいこと(ask)があるカードは、未決事項と同じく ID をオレンジにし(系全体で「読み手が決める番」の印)、ask の文を題のすぐ下に本文の色で置く
 * (題=何の話、ask=何を決めるか、why=根拠、の順)。カードの中に「決めてほしいこと」の字は置かない
 * (節の見出し・オレンジの ID と同じことを、カードごとに繰り返すことになる)
 */
export function FocusCard({ f }: { f: Focus }) {
  return (
    <Card data-ref={f.id} className="@container">
      <ItemHead
        id={f.id}
        tone={f.ask ? "warn" : undefined}
        aside={
          <span data-aspect className="ml-auto flex h-6 flex-none items-center text-sm text-muted-foreground">
            {ASPECT_LABEL[f.aspect]}
          </span>
        }
      >
        {f.title}
      </ItemHead>
      <div className={cn(itemBody, "grid gap-3 text-sm")}>
        {f.ask && (
          <p data-ask className="text-base leading-relaxed">
            {f.ask}
          </p>
        )}
        {f.why && (
          <p data-why className="text-muted-foreground">
            <Prose text={f.why} />
          </p>
        )}
        {f.targets.length > 0 && (
          <div className={chipsClass}>
            {f.targets.map((t) => (
              <RefChip key={t} id={t} />
            ))}
          </div>
        )}
      </div>
      {/* コードは幅を使うので、ID の列を空けずにカードの左右の端まで広げ、カードの下の端で終える(枠の中に枠を重ねない) */}
      <CodeLocations code={f.code} bare />
    </Card>
  )
}
