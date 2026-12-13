import { seriesColor } from "../lib/seriesColors"
import { WidthProbe } from "../components/WidthProbe"
import { ganttSchedule, ganttShown, type Gantt as GanttData, type GanttStatus } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { CircleAlert, UserRound } from "lucide-react"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Markdown } from "../components/Markdown"
import { HScroll, panelClass } from "../components/parts"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { cn } from "../lib/utils"
import { useRowCenters } from "./laneKit"
import { LaneAttach } from "./LaneAttach"

const DAY = 86400000
/**
 * 1日の幅の下限(px)。これより狭くなる長い計画は、縮めずに枠の中で横にスクロールさせる。
 * 週の目盛り(「12/14」)が隣と重ならない幅(7日で 3.5rem)にしている
 */
const MIN_DAY = rem(0.5)
/** 日ごとの目盛りを出す1日の幅(日の数字が1つ入る幅) */
const DAY_TICKS = rem(1.5)
/** 月の名前の右の余白。隣の月の名前とくっついて1つの語に読めない間 */
const MONTH_GAP = rem(0.75)
/** 名前の列の幅の上限。長い名前は折り返す(省略しない) */
const LABEL_MAX = rem(15)
const LABEL_MIN = rem(8)
/** マイルストーンの菱形の中心から左右の角まで(size-3.5 の四角を45度回した対角線の半分) */
const DIAMOND = (rem(0.875) * Math.SQRT2) / 2

/**
 * 状態の名前(読み上げとツールチップ)。済み(墨の塗り)・作業中(途中まで墨の塗り)・未着手(破線の枠)は棒の形で読めるので、アイコンを付けない。
 * 遅れ(赤の塗り)だけは済みと形が同じなので、名前の前に ! のアイコンを付ける(色だけに頼らない)。
 * 済みは墨にする(緑は「新規」の色。作業中の塗った所と同じ墨で、塗った所が済んだ所と一貫する)
 */
const STATUS: Record<GanttStatus, { label: string }> = {
  done: { label: "済み" },
  active: { label: "作業中" },
  todo: { label: "未着手" },
  late: { label: "遅れ" },
}

const ymd = (t: number) => {
  const d = new Date(t)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }
}
const fmtDay = (t: number) => {
  const x = ymd(t)
  return `${x.y}/${x.m}/${x.d}`
}

/**
 * ガントチャート(```gantt)。左に作業の名前と担当、右に日付の軸の上の棒。横軸は日付の間隔どおりで、
 * 短い計画は枠の幅いっぱいに、長い計画は1日の幅の下限で止めて横にスクロールさせる(縮小して読めなくしない)。
 * 名前の列はスクロールしても左に残す。依存(after)は前の作業の終わりから次の作業の始まりへの矢印で、今日の線は縦の線で描く。
 * 段階(section)は見出しの行と、その段階の作業全体の範囲を示す細い帯にする(移行や段階リリースの計画で、段階ごとの区切りを見せる)
 */
export function Gantt({ gantt }: { gantt: GanttData }) {
  useFontsVersion()
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const arrowId = useId()
  const [W, setWidth] = useState(760)
  const { spans, today } = useMemo(() => ganttSchedule(gantt), [gantt])
  const rows = useMemo(() => {
    // 段階の見出しの行を、作業の前に挟む(書いた順のまま)
    const out: ({ kind: "section"; name: string } | { kind: "task"; i: number })[] = []
    let sec = ""
    gantt.tasks.forEach((t, i) => {
      if (t.section && t.section !== sec) out.push({ kind: "section", name: t.section })
      sec = t.section
      out.push({ kind: "task", i })
    })
    return out
  }, [gantt])
  const known = spans.filter((s) => s !== null)
  // 始まりも今日を含む所から(今日が最初の作業より前の計画で、今日の線が軸の外に出て消えないように)
  const from = known.length ? Math.min(...known.map((s) => s.from), ...(today !== null ? [today] : [])) : 0
  // 終わりは、最後の作業の終わりの日・マイルストーンの日・今日を含む所まで(マイルストーンの印が右端で切れないよう、1日足す)
  const to = known.length ? Math.max(...known.map((s) => (s.to === s.from ? s.to + DAY : s.to)), today !== null ? today + DAY : 0) : DAY
  const days = Math.max(1, Math.round((to - from) / DAY))
  const labelW = Math.min(
    LABEL_MAX,
    Math.max(LABEL_MIN, ...gantt.tasks.map((t) => textWidth(t.name, FONT.sm, 400) + rem(2.75)), ...gantt.tasks.map((t) => textWidth(t.section, FONT.sm, 600) + rem(1))),
  )
  // 横の余白(枠の px-4)と名前の列を除いた幅に、日付の範囲を広げる。下限より狭くなるなら下限で止める(横にスクロールする)
  // 右端に、マイルストーンの印(斜めにした四角の半分)が日の幅より出る分の余白を取る(最後の日のマイルストーンが枠で切れないように)
  const tail = rem(0.75)
  const dayW = Math.max(MIN_DAY, (W - labelW - tail - rem(1)) / days)
  const tlW = Math.round(dayW * days + tail)
  const x = (t: number) => ((t - from) / DAY) * dayW
  const ticks = useMemo(() => {
    const out: { t: number; label: string; month?: string; short?: string }[] = []
    let prevMonth = -1
    for (let t = from; t <= to; t += DAY) {
      const d = ymd(t)
      const monthStart = d.m !== prevMonth
      prevMonth = d.m
      const show = dayW >= DAY_TICKS ? true : dayW * 7 >= rem(3.5) ? d.w === 1 : d.d === 1
      if (show || monthStart)
        out.push({
          t,
          label: show ? (dayW >= DAY_TICKS ? String(d.d) : dayW * 7 >= rem(3.5) ? `${d.m}/${d.d}` : `${d.m}月`) : "",
          month: monthStart && dayW * 7 >= rem(3.5) ? `${d.y}年${d.m}月` : undefined,
          short: `${d.m}月`,
        })
    }
    // 週の目盛りが月の境目の2日以内にあると、境目の線と2本並んで見える。月の境目の線だけを残す
    const monthAt = out.filter((t) => t.month).map((t) => t.t)
    return out.filter((t) => t.month || !monthAt.some((m) => Math.abs(m - t.t) <= 2 * DAY) || dayW >= DAY_TICKS)
  }, [from, to, dayW])
  // 月の名前は、その月の範囲(次の月の頭か軸の終わりまで)に収まるものだけ出す(短い月の頭や、軸の終わりの日が月の頭のとき)。
  // 「2026年5月」が入らない狭い月は「5月」と年を省き、それも入らなければ出さない(途中で切れた名前や、隣の月の名前とくっついた名前を出さない)。
  // 範囲の中で左の端に留める(長い計画を横に送っても、今どの月かが見えるように)。範囲の右に MONTH_GAP の余白を取り、
  // 送って範囲の終わりまで押されても、次の月の名前との間をあける
  const fits = (text: string, w: number) => textWidth(text, FONT.fine, 500) + MONTH_GAP <= w
  const months = ticks
    .filter((t) => t.month)
    .map((t, i, a) => ({ ...t, w: (a[i + 1] ? x(a[i + 1].t) : tlW) - x(t.t) }))
    .flatMap((t) => (fits(t.month!, t.w) ? [t] : fits(t.short!, t.w) ? [{ ...t, month: t.short }] : []))
  // 日ごとの目盛りは日の真ん中、週・月の目盛りはその日の始まりに置く
  const tickX = (t: number) => x(t) + (dayW >= DAY_TICKS ? dayW / 2 : 0)
  const ys = useRowCenters(grid, "[data-gantt-row]", [rows, W, tlW])
  const rowY = (i: number) => ys[rows.findIndex((r) => r.kind === "task" && r.i === i)]
  const byName = new Map(gantt.tasks.map((t, i) => [t.name, i]))
  // 横に送るガントは、開いたときに今日の線(なければ作業中の棒の始まり)を、見える範囲の左から3分の1に置く。
  // 左端から始めると、長い計画では今がどこかが見えない。枠の幅か軸の長さが変わったときだけ合わせ直す(読み手が送った所を勝手に戻さない)
  const focus = today ?? spans.find((sp, i) => sp && ganttShown(gantt.tasks[i], sp, today) === "active")?.from ?? null
  useLayoutEffect(() => {
    const sc = box.current?.querySelector<HTMLElement>("[data-hscroll]")
    if (!sc || focus === null || sc.scrollWidth <= sc.clientWidth + 1) return
    sc.scrollLeft = Math.max(0, x(focus) - (sc.clientWidth - labelW) / 3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tlW, labelW, focus])
  // 横に送った量。留めた月の名前が範囲の終わりまで押され、名前の列の下へ潜りかけたら隠す(頭の欠けた「6年5月」を出さない)
  // view は見えている幅(名前の列を含む)。目盛りの文字のうち、名前の列の下に潜るものと枠の右の端で切れるものを隠す(「6」「1/」のような欠けた日付を出さない)
  const [scrolled, setScrolled] = useState(0)
  const [view, setView] = useState(Infinity)
  useEffect(() => {
    const sc = box.current?.querySelector<HTMLElement>("[data-hscroll]")
    if (!sc) return
    let raf = 0
    const read = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => (setScrolled(sc.scrollLeft), setView(sc.clientWidth)))
    }
    read()
    sc.addEventListener("scroll", read, { passive: true })
    const ro = new ResizeObserver(read)
    ro.observe(sc)
    return () => {
      cancelAnimationFrame(raf)
      sc.removeEventListener("scroll", read)
      ro.disconnect()
    }
  }, [])
  /**
   * いま見えている所での月の名前。名前は範囲の中で左の端に留まる(sticky)ので、その位置から、月の範囲の終わり(次の月の名前との間 MONTH_GAP を除く)と
   * 見えている枠の右の端の、近いほうまでに入る名前を選ぶ。入らなければ年を省き、それも入らなければ出さない
   * (送って押された名前の頭が名前の列の下で欠けたり、枠の右の端にかかる月が「20」と切れたりしないように)
   */
  const monthText = (t: { t: number; w: number; month?: string; short?: string }) => {
    const left = Math.max(x(t.t), scrolled)
    const room = Math.min(x(t.t) + t.w - MONTH_GAP, scrolled + view - labelW) - left
    return [t.month!, t.short!].find((s) => textWidth(s, FONT.fine, 500) <= room + 0.5)
  }
  /** 目盛りの文字が、見えている軸の範囲(名前の列の右から枠の右の端まで)に収まるか */
  const tickSeen = (t: { t: number; label?: string }) => {
    const half = textWidth(t.label ?? "", FONT.fine, 400) / 2
    return tickX(t.t) - half >= scrolled - 0.5 && tickX(t.t) + half <= scrolled + view - labelW + 0.5
  }
  // 依存の線の縦の部分を置く x。前の作業の終わりのすぐ右を間の行の棒が覆っていれば、その棒の始まりのすぐ左(前の作業の棒の終わりの下から出す)か、
  // それも塞がっていれば棒の右へずらす(ほかの棒を横切らないように)。null は前の作業の棒の右から出す
  const barSpan = (k: number) => {
    const sp = spans[k]
    if (!sp) return null
    return gantt.tasks[k].milestone ? { l: x(sp.from) - DIAMOND, r: x(sp.from) + DIAMOND } : { l: x(sp.from), r: x(sp.to) }
  }
  const laneX = (j: number, i: number, start: number): { vx: number; under: boolean } => {
    const between = gantt.tasks
      .map((_, k) => k)
      .filter((k) => k > Math.min(i, j) && k < Math.max(i, j))
      .flatMap((k) => barSpan(k) ?? [])
    const covered = (v: number) => between.some((b) => v > b.l - 4 && v < b.r + 4)
    if (!covered(start)) return { vx: start, under: false }
    // 同じ日に始まる作業が並ぶと、前の作業の終わりのすぐ右は塞がる。前の作業の棒の終わりの少し左の下から出せば、右へ大きく回らずに済む
    const src = barSpan(j)
    const left = Math.min(...between.filter((b) => start > b.l - 4 && start < b.r + 4).map((b) => b.l)) - 4
    if (src && !gantt.tasks[j].milestone && left >= start - 14 && left > src.l + 2 && !covered(left)) return { vx: left, under: true }
    let vx = start
    for (let moved = true; moved;) {
      moved = false
      for (const b of between)
        if (vx > b.l - 4 && vx < b.r + 4) {
          vx = b.r + 6
          moved = true
        }
    }
    return { vx, under: false }
  }
  // 目盛りの帯: 上から月の名前・今日の札・日の目盛り
  const head = rem(4.25)
  return (
    <figure ref={box} data-gantt className={cn(panelClass, "px-4 py-3")}>
      <WidthProbe onWidth={setWidth} />
      <FigureBar className={FIGURE_BAR} />
      {/* 長い計画は横に送る。送れることは HScroll の送るボタンで示す */}
      <HScroll>
        {/* グリッドは中身の幅(w-max)にする。枠の幅のままだと列が外へあふれ、名前の列を留める範囲(包みの幅)が送る途中で尽きて、名前の列が左の外へ出る */}
        <div
          ref={grid}
          className="relative grid w-max text-sm"
          style={{ gridTemplateColumns: `${labelW}px ${tlW}px`, gridTemplateRows: `${head}px repeat(${rows.length}, minmax(2.25rem, auto))` }}
        >
          <div className="sticky left-0 z-20 bg-panel" />
          {/* 目盛り: 上の段に月、下の段に日(か週の頭・月の頭) */}
          <div data-gantt-axis className="relative text-fine text-faint tabular-nums">
            {months.map((t) => {
              const text = monthText(t)
              return (
                <div key={`m${t.t}`} className="absolute top-0" style={{ left: x(t.t), width: t.w, paddingRight: MONTH_GAP }}>
                  <span
                    data-gantt-month
                    className="sticky z-[3] inline-block font-medium whitespace-nowrap text-muted-foreground"
                    style={{ left: labelW, visibility: text ? undefined : "hidden" }}
                  >
                    {text ?? t.month}
                  </span>
                </div>
              )
            })}
            {/* 目盛りの文字は線の真ん中に置くので、軸の両端からはみ出す目盛り(軸の終わりの日など)は文字を出さない */}
            {ticks
              .filter((t) => t.label && Math.abs(tickX(t.t) - tlW / 2) + textWidth(t.label, FONT.fine, 400) / 2 <= tlW / 2)
              .map((t) => (
                <span
                  key={t.t}
                  data-gantt-tick={t.t}
                  className="absolute bottom-1 -translate-x-1/2 whitespace-nowrap"
                  style={{ left: tickX(t.t), visibility: tickSeen(t) ? undefined : "hidden" }}
                >
                  {t.label}
                </span>
              ))}
          </div>
          {/* 目盛りの線・今日の線・依存の矢印は、行の後ろの1枚に描く(行をまたぐので) */}
          <div className="pointer-events-none relative" style={{ gridColumn: 2, gridRow: `2 / span ${rows.length}` }}>
            {ticks
              .filter((t) => t.label || t.month)
              .map((t) => (
                <span key={t.t} data-gantt-line aria-hidden="true" className={cn("absolute inset-y-0 w-px", t.month ? "bg-line-2" : "bg-grid")} style={{ left: x(t.t) }} />
              ))}
          </div>
          {rows.map((r, k) =>
            r.kind === "section" ? (
              <Section key={`s${k}`} name={r.name} row={k + 2} labelW={labelW} range={sectionRange(gantt, spans, r.name, k, rows)} x={x} />
            ) : (
              <Task key={r.i} k={k} gantt={gantt} i={r.i} span={spans[r.i]} today={today} x={x} dayW={dayW} />
            ),
          )}
          <svg aria-hidden="true" className="pointer-events-none absolute top-0 overflow-visible" style={{ left: labelW, width: tlW, height: "100%" }}>
            <defs>
              <marker id={arrowId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="var(--color-faint)" />
              </marker>
            </defs>
            {gantt.tasks.flatMap((t, i) =>
              t.after.map((n) => {
                const j = byName.get(n)
                const a = j === undefined ? null : spans[j]
                const b = spans[i]
                const y1 = j === undefined ? undefined : rowY(j)
                const y2 = rowY(i)
                if (!a || !b || y1 === undefined || y2 === undefined) return null
                // マイルストーンの菱形(size-3.5 を45度回した、中心から角まで約 10px)には、矢印の先も出る線も重ねない。菱形の手前で止め、菱形の右の角から出す
                const x1 = x(a.to) + (gantt.tasks[j!].milestone ? DIAMOND : 0)
                const x2 = x(b.from) - (gantt.tasks[i].milestone ? DIAMOND + 2 : 0)
                // 前の作業の終わりから少し右へ出て(間の行の棒を避けた所で)、次の行の上の縁まで下り、次の作業の始まりの左から入る
                const mid = y2 - (y2 > y1 ? rem(1.125) : -rem(1.125))
                const { vx, under } = laneX(j!, i, x1 + 6)
                // 棒の下から出すときは、棒の下の縁から始める(棒の上に線を重ねない)
                const head = under ? `M${vx},${y1 + (y2 > y1 ? rem(0.5) : -rem(0.5))}` : `M${x1},${y1} H${vx}`
                // 線の色は faint(edge はダークの背景に溶ける)
                return (
                  <path
                    key={`${i}-${n}`}
                    data-gantt-dep
                    data-from={n}
                    data-to={t.name}
                    d={`${head} V${mid} H${Math.min(x2, vx) - 6} V${y2} H${x2 - 1}`}
                    fill="none"
                    stroke="var(--color-faint)"
                    strokeWidth={1.25}
                    markerEnd={`url(#${arrowId})`}
                  />
                )
              }),
            )}
          </svg>
          {today !== null && today >= from && today <= to && (
            <div data-gantt-today={today} className="pointer-events-none absolute top-0 bottom-0 z-10" style={{ left: labelW + x(today) }}>
              {/* 今日は墨にする(赤は削除・障害の色で、遅れの赤い棒と重なると見分けられない) */}
              <span className="absolute -translate-x-1/2 rounded-sm bg-ink px-1 text-fine font-semibold whitespace-nowrap text-bg" style={{ top: rem(1.375) }}>
                今日
              </span>
              <span aria-hidden="true" className="absolute bottom-0 w-0.5 -translate-x-1/2 bg-ink" style={{ top: rem(2.625) }} />
            </div>
          )}
        </div>
      </HScroll>
    </figure>
  )
}

/** 段階の範囲(その段階の作業の始まりから終わりまで) */
function sectionRange(g: GanttData, spans: ReturnType<typeof ganttSchedule>["spans"], name: string, k: number, rows: { kind: string; i?: number }[]) {
  const next = rows.findIndex((r, j) => j > k && r.kind === "section")
  const mine = rows.slice(k + 1, next < 0 ? undefined : next).flatMap((r) => (r.kind === "task" && spans[r.i!] && g.tasks[r.i!].section === name ? [spans[r.i!]!] : []))
  return mine.length ? { from: Math.min(...mine.map((s) => s.from)), to: Math.max(...mine.map((s) => s.to)) } : null
}

function Section({ name, row, range, x }: { name: string; row: number; labelW: number; range: { from: number; to: number } | null; x: (t: number) => number }) {
  return (
    <>
      <div
        data-gantt-row
        data-gantt-section
        className="sticky left-0 z-20 flex items-end border-t border-line bg-panel pt-2 pb-1 font-semibold text-ink"
        style={{ gridRow: row, gridColumn: 1 }}
      >
        {name}
      </div>
      <div className="relative border-t border-line" style={{ gridRow: row, gridColumn: 2 }}>
        {range && (
          <span aria-hidden="true" className="absolute bottom-2 h-1.5 rounded-full bg-ink/70" style={{ left: x(range.from), width: Math.max(2, x(range.to) - x(range.from)) }} />
        )}
      </div>
    </>
  )
}

function Task({
  k,
  gantt,
  i,
  span,
  today,
  x,
  dayW,
}: {
  k: number
  gantt: GanttData
  i: number
  span: { from: number; to: number } | null
  today: number | null
  x: (t: number) => number
  dayW: number
}) {
  const t = gantt.tasks[i]
  const status = ganttShown(t, span, today)
  const s = STATUS[status]
  const color = t.color ? seriesColor[t.color] : undefined
  const when = span ? (t.milestone ? fmtDay(span.from) : `${fmtDay(span.from)}〜${fmtDay(span.to - DAY)}`) : "日付が読めません"
  // 作業中の塗りは、今日の線があれば今日まで、なければ半分まで(どこまで進んだかを棒の中で見せる)
  const done = span && status === "active" ? (today !== null && today > span.from && today < span.to ? (today - span.from) / (span.to - span.from) : 0.5) : 0
  return (
    <>
      <div
        data-gantt-row
        data-gantt-task={t.name}
        className="sticky left-0 z-20 flex items-center gap-1.5 bg-panel py-1 pr-3 leading-snug"
        style={{ gridRow: k + 2, gridColumn: 1 }}
      >
        {status === "late" ? <CircleAlert className="size-4 shrink-0 text-err" aria-label={s.label} /> : <span className="sr-only">{s.label}</span>}
        <span className="min-w-0">
          <span data-gantt-name className={cn("block", status === "late" && "font-medium text-err")}>
            <Markdown text={t.name} inline />
          </span>
          {/* 担当と添付はいつも名前の次の行に置く(名前の長さで同じ行・次の行と変わると、行の高さがそろわない) */}
          {(t.assignee || t.attach.length > 0) && (
            <span data-gantt-meta className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {t.assignee && (
                <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                  <UserRound className="size-3.5" aria-hidden="true" />
                  {t.assignee}
                </span>
              )}
              <LaneAttach ids={t.attach} className="" />
            </span>
          )}
        </span>
      </div>
      <div className="relative flex items-center" style={{ gridRow: k + 2, gridColumn: 2 }} title={`${t.name}: ${when}(${s.label})`}>
        {span &&
          (t.milestone ? (
            <span
              data-gantt-bar={t.name}
              data-gantt-status={status}
              data-from={span.from}
              data-to={span.to}
              className="absolute size-3.5 -translate-x-1/2 rotate-45 rounded-[2px] border-2 border-current text-ink"
              style={{ left: x(span.from), color, background: status === "late" ? "var(--color-err)" : status === "todo" ? "transparent" : "currentColor" }}
            />
          ) : (
            <span
              data-gantt-bar={t.name}
              data-gantt-status={status}
              data-from={span.from}
              data-to={span.to}
              className={cn(
                "absolute flex h-4 items-center overflow-hidden rounded-sm border-2",
                status === "done" && "border-current bg-current text-ink",
                status === "active" && "border-current bg-current/15 text-ink",
                // 破線の枠は faint で描く(line-2 はダークの背景に溶ける)
                status === "todo" && "border-current border-dashed bg-transparent text-faint",
                status === "late" && "border-current bg-current text-err",
              )}
              style={{ color, left: x(span.from) + 1, width: Math.max(dayW / 2, x(span.to) - x(span.from) - 2) }}
            >
              {status === "active" && <span aria-hidden="true" className="h-full bg-current" style={{ width: `${done * 100}%` }} />}
            </span>
          ))}
      </div>
    </>
  )
}
