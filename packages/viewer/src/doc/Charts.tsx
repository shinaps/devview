import { panelClass } from "../components/parts"
import {
  CHART_COLORS,
  chartAxisKind,
  chartPos,
  chartTimes,
  limitSeries,
  SERIES_FORECAST,
  SERIES_UNIT,
  seriesPlain,
  waterfallBars,
  type Chart,
  type Span,
} from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { Fragment, useLayoutEffect, useRef, useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { FONT, rem, cssWidth, textWidth, useFontsVersion } from "../lib/measure"
import { cn } from "../lib/utils"
import { labelWords, Tip, TipRow, useTip, ValueTable } from "./figures/common"

/**
 * 系列の色の順。色が尽きたら最初の色に戻り、2巡目からは点線にして見分ける(check が知らせる。破線は見込みの印なので使わない)。
 * 系列は必ず全部描く(色が足りないからと黙って描かないと、凡例にも吹き出しにも出ず、なくなったことに気づけない)
 */
// 名前は組み立てずにそのまま書く(Tailwind はソースに出てくる変数だけを CSS に残すので、組み立てると使われない色として消える)
const SERIES = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)", "var(--color-series-5)", "var(--color-series-6)"].slice(
  0,
  CHART_COLORS,
)
/** 幅は枠に合わせて測る(viewBox で拡大すると、広い画面で文字まで大きくなる)。高さは決めておく(出来事・範囲の名前が2段以上になれば、その分だけ高くする) */
const H = rem(18)
/** 桁ごとに分けたときの、1つのグラフの線を描く所の高さ。縦に並べるので1枚のときより低くする(4枚で画面を埋めないように) */
const SPLIT_PLOT = rem(9)
const BASE = { top: rem(1.75), right: rem(1.5), bottom: rem(2), left: rem(3.5) }
/** 時刻の目盛りを出さない(下に別のグラフが続く)グラフの下の余白 */
const BOTTOM_BARE = rem(0.75)
/** しきい値のラベルの背景の、文字の左右と線からの間(px) */
const LIMIT_PAD = 4
/** 積み上げの合計の、線の右端の札(系列の番号と並べて持つ) */
const TOTAL_END = "total" as const
type EndKey = number | typeof TOTAL_END
const LIMIT_GAP = 3
/**
 * 一番大きい系列の最大値が、ほかの系列の最大値のこの倍以上(桁が1つ違う)なら、別のグラフに分ける。
 * 分けると上下で縦軸の目盛りが別々になり、同じ +40万円の増え方が上と下で違う傾きに見える。同じ単位の数は1つの軸で
 * 増え方を比べられることを優先し、分けるのは、小さい系列が縦軸の下の1割に収まって、その動きが線の太さほどにしか見えなくなるときだけにする
 * (3倍では、380万円と70万円の費用のように同じ軸で読める系列まで分かれた)。
 * 2本の縦軸(二軸)にはしない(どちらの線がどちらの軸か読み違えやすく、軸の取り方しだいで交差や傾きを作れてしまう)
 */
const SPLIT = 10

/** 目盛りを 1・2・5 の切りのよい間隔で4〜6本にする */
function ticks(lo: number, hi: number) {
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10
  const out: number[] = []
  // 最大値を必ず含むところまで目盛りを伸ばす(上の目盛りが最大値より下だと、線の頂点が枠の外で切れる)
  for (let v = Math.floor(lo / step) * step; ; v += step) {
    out.push(+v.toFixed(10))
    if (v >= hi - step * 1e-9) break
  }
  return out
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("ja-JP") : String(+v.toFixed(3)))
/**
 * 横軸の目盛りと吹き出しに出す時刻の文字。月ごとの「2026-07」は「7月」と書き、年をまたぐときだけ「2026年7月」とする
 * (ISO の形のままだと、月の並びを数字の組として読ませることになる)。ほかの書き方は書いたまま
 */
const MONTH = /^(\d{4})-(\d{1,2})$/
function atLabels(rows: { at: string }[]) {
  const ms = rows.map((r) => MONTH.exec(r.at.trim()))
  if (!ms.length || ms.some((m) => !m)) return rows.map((r) => r.at)
  const years = new Set(ms.map((m) => m![1]))
  return ms.map((m) => (years.size > 1 ? `${m![1]}年${+m![2]}月` : `${+m![2]}月`))
}
/** 小数の桁(差を書いた桁で丸めるため。98.7 − 98.5 を 0.20000000000000284 と出さない) */
const places = (v: number) => String(v).split(".")[1]?.length ?? 0
/**
 * 縦軸の範囲。値としきい値の全部に、幅の 8% の余白を上下に足してから目盛りを切る
 * (余白がないと、しきい値や最大値がちょうど切りのよい値のとき、それが枠の端になり、線が枠に貼り付いて超えたか読めない)。
 * 値がすべて 0 以上なら、下の余白で 0 より下に伸ばさない(件数・率に負の目盛りを出さない)
 */
function padTicks(lo: number, hi: number) {
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.08
  return ticks(lo >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad)
}
/** しきい値の線の種類。破線は見込み、点線は色が2巡目の系列の印なので、しきい値は一点鎖線にして系列の線と取り違えないようにする */
const LIMIT_DASH = "9 3 2 3"
/** 点の印を出す、隣の点との最小の間(px)。これより詰まった時系列では印が数珠のように並んで線が読みにくくなるので出さない */
const MARK_GAP = rem(1.5)
/** 全部の点に印を付ける、系列の点の数の上限 */
const MARK_MAX = 8
/** しきい値に「近い」とみなす、縦軸の幅に対する割合。超えた点に加えて、この近さの点の値もラベルで出す */
const NEAR = 0.04

/**
 * 全系列の名前の末尾に同じ括弧書きがあれば、それを単位として名前から外す(凡例に同じ単位を系列の数だけ並べないため)。
 * 見込みの印「(見込み)」は単位として読まない(「売上(万円)」と「売上(見込み)(万円)」の単位は どちらも万円)
 */
function splitUnit(series: string[]) {
  const plain = series.map(seriesPlain)
  const units = plain.map((s) => SERIES_UNIT.exec(s)?.[1].trim())
  const unit = series.length > 1 && units[0] && units.every((u) => u === units[0]) ? units[0] : ""
  return { unit, names: unit ? plain.map((s, i) => s.replace(SERIES_UNIT, "") + (SERIES_FORECAST.test(series[i]) ? "(見込み)" : "")) : series }
}

/**
 * 系列ごとの色と、見込み(破線)か。見込みの系列は、印を外すと同じ名前になる実績の系列と同じ色にする
 * (実績から見込みへ1本の線が続いて見え、どこからが見込みかを破線で読ませる)。実績の系列がなければ自分の順の色
 */
function seriesLooks(series: string[]) {
  const forecast = series.map((s) => SERIES_FORECAST.test(s))
  return series.map((s, i) => {
    const actual = forecast[i] ? series.findIndex((t, j) => !forecast[j] && t.trim() === seriesPlain(s)) : -1
    const own = actual >= 0 ? actual : i
    // 見込みは破線、色が2巡目の系列は点線(見込みの破線と取り違えないよう、間の詰まった丸い点にする)
    const dash = forecast[i] ? "6 5" : own >= SERIES.length ? "0.5 4.5" : undefined
    return { color: SERIES[own % SERIES.length], forecast: forecast[i], dash, own }
  })
}

/**
 * 系列を、最大値の近い組に分ける(大きい組から順に)。組の中の一番大きい系列と比べて SPLIT 倍以上離れたら次の組にする
 * (直前の系列と比べると、少しずつ小さくなる系列が全部同じ組につながってしまう)。
 * 値がない・0 以下だけの系列は、桁が決まらないので最後の組に入れる(1本だけのグラフを作らない)
 */
function groupSeries(chart: Chart, count: number) {
  const peak = (s: number) => Math.max(0, ...chart.rows.map((r) => Math.abs(r.values[s] ?? 0)))
  const groups: number[][] = []
  for (const s of [...Array(count).keys()].sort((a, b) => peak(b) - peak(a))) {
    const g = groups[groups.length - 1]
    if (!g || (peak(s) > 0 && peak(g[0]) >= peak(s) * SPLIT)) groups.push([s])
    else g.push(s)
  }
  return { peak, groups: groups.map((g) => g.sort((a, b) => a - b)) }
}

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2

/** ```chart の囲みの部品の名前(大きく見るボタンの読み上げ・画像の名前)。カタログの表現の名前と同じ */
export const chartLabel = (chart: Chart) => (chart.waterfall ? "増減グラフ" : chart.stacked ? "積み上げグラフ" : "折れ線グラフ")

/** ```chart の囲み。waterfall と書けば増減グラフ、ほかは折れ線グラフ(stacked なら積み上げグラフ) */
export function ChartBlock({ chart }: { chart: Chart }) {
  return chart.waterfall ? <Waterfall chart={chart} /> : <SeriesChart chart={chart} />
}

/**
 * 折れ線グラフ・積み上げグラフ(```chart・```chart stacked)。縦軸は1本(単位の違う数は別のグラフに。二軸にはしない)。しきい値は横の破線、出来事は縦の点線、時間の範囲は網で、線の動きと出来事の前後を読ませる。
 * 桁の離れた系列(合計と内訳など)は、自動で小さなグラフに分けて縦に並べる(横軸の範囲と位置はそろえる)。
 * 系列の色と名前は、凡例か線の右端の札のどちらか1つで全系列を結ぶ(両方を出すと同じ名前を2回読ませ、片方が系列を落とすとどちらを信じるか迷う)。
 * 3本以上の折れ線と積み上げの面は、線を描く所の右の外の列に全系列(積み上げは合計も)の札が重ならずに入るなら札だけにする(色だけでは近くを通る線を見分けられない。
 * 列の中で名前どうし・しきい値のラベルと重ならないよう縦に押して並べ、描く所の外なので時刻の目盛りとも重ならない)。入らなければ、各グラフの上の凡例だけにする。
 * 分けたグラフは、各グラフの見出し(系列名と単位)が凡例を兼ねる。
 * 全系列に共通の単位は、系列名から外して凡例(分けたグラフでは各グラフの見出し)の最後に1回だけ出す。縦軸の上には出さない(単位の場所を1つに決める)。
 * マウスを乗せると、その時刻の値を出す
 */
function SeriesChart({ chart }: { chart: Chart }) {
  useFontsVersion()
  const [hover, setHover] = useState<{ i: number; p: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [tipSize, setTipSize] = useState({ w: 0, h: 0 })
  const [W, setW] = useState(760)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // 吹き出しの置き場所は、実際の大きさで決める(文字の幅から見積もると、フォントや倍率でずれてしきい値のラベルにかぶる)
  useLayoutEffect(() => {
    const el = tip.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    setTipSize((s) => (s.w === w && s.h === h ? s : { w, h }))
  }, [hover])
  const overlay = useOverlayHeight()
  const [chrome, setChrome] = useState<number | null>(null)
  // 描いたあとで、グラフの枠のうち線を描く図(svg)の外の高さを測る。変わったときだけ描き直す(同じ値なら止まる)
  useLayoutEffect(() => {
    const el = box.current
    if (overlay === null || !el) return
    const svgs = [...el.querySelectorAll<SVGSVGElement>("[data-chart-panel] svg")].reduce((a, v) => a + v.getBoundingClientRect().height, 0)
    const c = el.getBoundingClientRect().height - svgs
    setChrome((old) => (old !== null && Math.abs(old - c) < 1 ? old : c))
  }, [overlay, W, chart])
  const series = chart.series
  const { unit, names } = splitUnit(series)
  const looks = seriesLooks(series)
  const n = chart.rows.length
  // 積み上げ(```chart stacked)は、内訳と合計を1つの軸で見せるためのものなので、桁で分けない
  const stacked = !!chart.stacked && series.length > 1
  const grouped = groupSeries(chart, series.length)
  const peak = grouped.peak
  const groups = stacked ? [[...series.keys()]] : grouped.groups
  const split = groups.length > 1
  // 積み上げでは、各系列の線(面の上の縁)は、その系列までの値の和。値のない所は 0 として積む(積み上げの途中で面を切ると、上の系列が宙に浮く)
  const cum = series.map((_, s) => chart.rows.map((r) => r.values.slice(0, s + 1).reduce<number>((a, v) => a + (v ?? 0), 0)))
  /** 描く所の値。積み上げなら下の系列からの和 */
  const top = (s: number, i: number) => (stacked ? cum[s][i] : chart.rows[i].values[s])
  const total = series.length - 1
  // しきい値は、系列の最大値がその値に届くグラフのうち一番小さいものにだけ出す(届かなければ一番上のグラフ)。
  // 合計の目標の線を内訳のグラフに引くと、内訳の縦軸が目標まで伸びて線が潰れる。しきい値のために縦軸を系列の最大値より伸ばさないための決め方。
  // どの系列のしきい値かを書いたときは、その系列のグラフに引く(値の桁だけで決めると、5xx のアラートの線が失敗率のグラフに付き、意味が逆に読める)
  const limitsOf = groups.map(() => [] as Chart["limits"])
  for (const l of chart.limits) {
    const own = l.series ? limitSeries(chart, l.series) : -1
    const k = own >= 0 ? groups.findIndex((g) => g.includes(own)) : groups.findLastIndex((g) => peak(g[0]) >= Math.abs(l.value))
    limitsOf[Math.max(0, k)].push(l)
  }
  // 縦軸は値(と信頼区間・しきい値)の範囲に合わせ、0 から始めない。折れ線は傾きで差を読ませるので、0 からだと +6% の差が細い隙間にしか見えない
  //(棒グラフと違い、線の高さそのものを長さとして比べさせないので、0 を含めなくても読み違えない)。目盛りは切りのよい値まで広げる
  const yTicks = groups.map((g, k) => {
    // 積み上げは 0 から。面の高さそのものを内訳の大きさとして比べさせるので、0 を外すと下の系列が実際より小さく見える
    if (stacked) {
      const top = Math.max(...cum[total], ...limitsOf[k].map((l) => l.value))
      return ticks(0, top * 1.08)
    }
    const vals = [...chart.rows.flatMap((r) => g.flatMap((s) => [r.values[s], ...(r.bands?.[s] ?? [])])), ...limitsOf[k].map((l) => l.value)].filter((v): v is number => v !== null)
    return vals.length ? padTicks(Math.min(...vals), Math.max(...vals)) : [0, 1]
  })
  // 左の余白は、縦軸の数字と単位のうち一番長いものが入る幅。分けたグラフどうしで同じにする(違うと横の位置がずれて、同じ時刻が縦にそろわない)
  const left = Math.max(BASE.left, ...yTicks.flat().map((v) => cssWidth(fmt(v), FONT.fine, 400, true) + rem(0.5) + 4))
  // しきい値のラベルの文。値を必ず頭に入れる(「下回ったら戻す」だけでは、目盛りの間にある基準の値が読めない)。書いた名前に値があればそのまま
  const unitOf = (members: number[]) => unit || (members.length === 1 ? (SERIES_UNIT.exec(seriesPlain(series[members[0]]))?.[1].trim() ?? "") : "")
  const limitText = (l: Chart["limits"][number], k: number) => {
    const v = `${fmt(l.value)}${unitOf(groups[k])}`
    return !l.label ? v : l.label.includes(fmt(l.value)) ? l.label : `${v} ${l.label}`
  }
  // 線の右端に札を出したい系列: 3本以上の折れ線(凡例の色だけでは、近くを通る線を見分けられない)と、積み上げの面と合計(TOTAL_END)。分けたグラフは見出しが凡例を兼ねるので出さない
  const wantEnds = (members: number[]): EndKey[] => (split ? [] : stacked ? [...members, TOTAL_END] : members.length >= 3 ? members : [])
  const endName = (s: EndKey) => (s === TOTAL_END ? "合計" : names[s])
  // 右の列: しきい値のラベルと線の右端の系列名を、描く所の右の外の、線の高さに並べる(置き場所が図ごとに右端・左端と変わらず、点や網の上に載らない)。
  // 列が図の幅の 3 割を超えるほど長い名前なら、列を作らず、しきい値のラベルは描く所の中の空いた所に置く(線を描く所を狭めすぎない)
  const COL_GAP = rem(0.5)
  const SWATCH = rem(0.75)
  const COL_ROW = rem(1.5)
  const limitW = (k: number) => limitsOf[k].map((l) => cssWidth(limitText(l, k), FONT.sm, 500) + LIMIT_PAD * 2)
  const endW = (s: EndKey) => SWATCH + rem(0.25) + cssWidth(endName(s), FONT.fine, 500) + LIMIT_PAD * 2
  // 札だけにするのは、全系列の札(としきい値のラベル)が、列の幅の上限に収まり、縦に押して並べても枠の高さに重ならずに入るとき。
  // 高さは文書の中のグラフの高さ(H)で見る(大きく見る画面で伸ばした高さで決めると、文書と大きく見る画面で凡例の出し方が変わる)
  const direct = groups.map((g, k) => {
    const es = wantEnds(g)
    return es.length > 0 && Math.max(...limitW(k), ...es.map(endW)) + COL_GAP <= W * 0.3 && (es.length + limitsOf[k].length) * COL_ROW <= H - 4
  })
  const ends = (k: number): EndKey[] => (direct[k] ? wantEnds(groups[k]) : [])
  const colW = Math.max(0, ...groups.flatMap((_, k) => [...limitW(k), ...ends(k).map(endW)]))
  const column = colW > 0 && colW + COL_GAP <= W * 0.3
  const right = column ? colW + COL_GAP : BASE.right
  // 横軸は、時刻が読めれば時間に比例させる(2分と10分の間隔が同じ幅に見えると、急な立ち上がりが緩やかに見える)。読めなければ行を等間隔に
  const times = chartTimes(chart)
  const frac = (i: number) => {
    if (n === 1) return 0
    if (!times) return i / (n - 1)
    const a = Math.floor(i)
    const v = a >= n - 1 ? times[n - 1] : times[a] + (i - a) * (times[a + 1] - times[a])
    return (v - times[0]) / (times[n - 1] - times[0])
  }
  const x = (i: number) => left + frac(i) * (W - left - right)
  // 点の印は、点どうしが MARK_GAP 以上離れているときだけ全部の点に付ける(しきい値に近い点・超えた点には、詰まっていても付ける)
  // 点が MARK_MAX を超える系列も、印を出さず線だけにする(5系列×12点のように多いと、細い線より丸の並びが目立つ。マウスを乗せた時刻の点は丸で出る)
  const marks = !stacked && n <= MARK_MAX && chart.rows.every((_, i) => i === 0 || x(i) - x(i - 1) >= MARK_GAP)
  // マウスの当たり判定の帯は、隣の点との中点から中点まで(数の軸では点の間隔がまちまちなので、一律の幅にすると隣の点の帯と重なる)
  const hitL = (i: number) => (i > 0 ? (x(i - 1) + x(i)) / 2 : x(0) - (n > 1 ? (x(1) - x(0)) / 2 : 0))
  const hitR = (i: number) => (i < n - 1 ? (x(i) + x(i + 1)) / 2 : x(n - 1) + (n > 1 ? (x(n - 1) - x(n - 2)) / 2 : 0))
  // 横軸の名前(見出しの1列目)。時刻・日付の軸は目盛りを見れば分かるので出さない。数(「1台・2台」)と段階の名前(「社内・1%」)の軸は、
  // 何が並んでいるかを軸の下に出す(段階の「10%」と縦軸の「%」を取り違えないように)
  const axisName = chartAxisKind(chart) === "time" ? "" : chart.x
  const at = (label: string) => chartPos(chart, label)
  // 出来事と範囲の名前(注記)は、一番上のグラフの上に出す(分けたグラフのすべてに同じ名前を並べると読む量が増えるだけ。縦の点線と網は全部に引く)。
  // 名前は線(範囲なら左端)の右に置き、枠の右端を越えるなら線(範囲なら右端)の左へ寄せる。それでも入らなければ枠の端にそろえる
  //(右端近くの出来事の名前が枠の外で切れないように。文字は「…」で切らない)。
  // 横に重なる名前は段を分ける(くっついて1つの言葉に読めないように)。段は要るだけ作り、その分だけ上の余白を足す
  const NOTE_PAD = rem(0.25)
  /** 名前と、ほかの出来事の縦線との間 */
  const NOTE_LINE_GAP = rem(0.375)
  const notes = (() => {
    const raw = [
      ...chart.events.map((e, j) => ({ key: `e${j}`, label: e.label, a: at(e.at), b: at(e.at) })),
      ...chart.ranges.map((r, j) => {
        const p = [at(r.from), at(r.to)]
        return { key: `r${j}`, label: r.label, a: Math.min(...p), b: Math.max(...p) }
      }),
    ].filter((n) => n.a >= 0 && n.label)
    const placed = raw.map((n) => {
      const w = cssWidth(n.label, FONT.sm, 500)
      const xa = x(n.a)
      const xb = x(n.b)
      // 文字の実際の幅が測った幅とずれても、はみ出すのは揃えた側の反対(グラフの内側)だけになるように、寄せた側を text-anchor にする
      if (xa + NOTE_PAD + w <= W - 1) return { ...n, w, l: xa + NOTE_PAD, tx: xa + NOTE_PAD, anchor: "start" as const }
      const r = n.a === n.b ? xa - NOTE_PAD : xb - NOTE_PAD
      if (r - w >= 1) return { ...n, w, l: r - w, tx: r, anchor: "end" as const }
      return w <= W - 2 ? { ...n, w, l: W - 1 - w, tx: W - 1, anchor: "end" as const } : { ...n, w, l: 1, tx: 1, anchor: "start" as const }
    })
    // 出来事の縦線は、その名前の段から下へ引く。ほかの名前がその線の上を横切らないよう、線の x にかかる名前は線の持ち主より上の段に置く
    //(「夜間停止・S3」の名前が右隣の「NAT」の線に重なって、どの名前の線か読めなくなるため)。同じ段で横に近い名前は下の段へずらす。
    // 段を1つずつ下げるだけなので必ず止まる。段は名前の数までにする(互いの線にかかり合う並びでも止まるように)
    const sorted = [...placed].sort((p, q) => p.l - q.l)
    const lane = sorted.map(() => 0)
    const lineX = sorted.map((m) => (m.key.startsWith("e") ? x(m.a) : null))
    const covers = (m: (typeof sorted)[number], px: number) => px >= m.l - NOTE_LINE_GAP && px <= m.l + m.w + NOTE_LINE_GAP
    const near = (p: (typeof sorted)[number], q: (typeof sorted)[number]) => p.l < q.l + q.w + rem(0.75) && q.l < p.l + p.w + rem(0.75)
    const cap = sorted.length - 1
    for (let changed = true; changed;) {
      changed = false
      sorted.forEach((m, i) =>
        sorted.forEach((o, j) => {
          if (i === j) return
          const lx = lineX[j]
          if (lx !== null && covers(m, lx) && lane[j] <= lane[i] && lane[i] < cap) {
            lane[j] = lane[i] + 1
            changed = true
          } else if (i < j && lane[i] === lane[j] && near(m, o) && lane[j] < cap) {
            lane[j]++
            changed = true
          }
        }),
      )
    }
    const laneOf = new Map(sorted.map((m, i) => [m.key, lane[i]]))
    return { list: placed.map((n) => ({ ...n, lane: laneOf.get(n.key) ?? 0 })), lanes: Math.max(1, ...lane.map((k) => k + 1)) }
  })()
  const NOTE_ROW = rem(1.375)
  const extra = (notes.lanes - 1) * NOTE_ROW
  // 時刻の目盛りは枠の中に必ず収める。最後の時刻は右寄せにし、右端を枠の内側に置く(真ん中に置くと、長い時刻の右半分が枠の外で切れる)。
  // 右寄せなら、測った幅が実際のフォントとずれても、はみ出すのは左(グラフの内側)だけになる
  const atText = atLabels(chart.rows)
  const tickW = atText.map((t) => cssWidth(t, FONT.fine, 400, true))
  const tickAt = (i: number) => {
    const cx = x(i)
    const w = tickW[i]
    if (i === n - 1) {
      const r = Math.min(cx + w / 2, W - 1)
      return { x: r, anchor: "end" as const, l: r - w, r }
    }
    if (cx - w / 2 < 1) return { x: 1, anchor: "start" as const, l: 1, r: 1 + w }
    return { x: cx, anchor: "middle" as const, l: cx - w / 2, r: cx + w / 2 }
  }
  // 時刻の目盛りは、測った幅で重ならないものだけ残す。最後の時刻は必ず出し、そこから左へ間を空けて拾う
  //(行の数で一律に間引くと、最後の時刻を足したときに直前の目盛りとくっつく)
  const shown = new Set<number>()
  for (let i = n - 1, edge = Infinity; i >= 0; i--) {
    const t = tickAt(i)
    if (t.r + rem(0.75) > edge) continue
    shown.add(i)
    edge = t.l
  }

  const margins = groups.map((_, k) => ({ top: BASE.top + (k === 0 ? extra : 0), bottom: k === groups.length - 1 ? BASE.bottom : BOTTOM_BARE }))
  // 大きく見るオーバーレイでは、線を描く所をダイアログの高さに合わせて伸ばす(文書の中の高さのままだと、下が大きく空く)。
  // 枠の上下の余白と枠線(1.5rem ほど)と、グラフのほかの行(凡例・グラフの間・軸の名前)を引いた残りを、グラフの数で分ける。文書の中の高さより低くはしない。
  // ほかの行の高さは描いたものを測る(長い凡例は折り返して2行になり、1行と見積もると下の目盛りと軸の名前がダイアログの外で切れる)。測るまでは1行と見積もる
  const LEGEND = rem(1.75)
  const plotH = (() => {
    // 名前の段が増えても、線を描く所は縮めない(段の分だけグラフを高くする)
    const normal = split ? SPLIT_PLOT : H - BASE.top - BASE.bottom
    if (overlay === null) return normal
    const rest = chrome ?? groups.length * LEGEND + (groups.length - 1) * rem(1.75) + (axisName ? LEGEND : 0)
    const room = overlay - rem(1.5) - rest - margins.reduce((a, m) => a + m.top + m.bottom, 0)
    return Math.max(normal, Math.floor(room / groups.length))
  })()
  const panels = groups.map((members, k) => {
    const labels = k === 0
    const ticksBelow = k === groups.length - 1
    const M = margins[k]
    const h = M.top + plotH + M.bottom
    const ys = yTicks[k]
    const lo = ys[0]
    const hi = ys[ys.length - 1]
    const y = (v: number) => M.top + (1 - (v - lo) / (hi - lo || 1)) * (h - M.top - M.bottom)
    // しきい値のラベルは、線のすぐ上か下の、折れ線が通らない所に背景つきで置く(線の上に重ねると、折れ線が文字を横切って取り消し線のように見える)。
    // 右端・左端から順に横へずらして探し、線のすぐ上下に空きがなければ少しずつ線から離す。
    // どこも折れ線が通るときは、折れ線より先に描いて線が上に来るようにする(背景で系列の線を隠さない。線が読めることを文字より優先する)
    // 折れ線と信頼区間の帯の縁の上の点を2pxおきに拾う(頂点だけで見ると、頂点の間を通る線がラベルの背景に隠れる)。値のない所では線が切れるので拾わない
    const along = (val: (i: number) => number | null | undefined) =>
      chart.rows.flatMap((_, i) => {
        const v = val(i)
        if (v === null || v === undefined) return []
        const p = [x(i), y(v)] as const
        const nv = i + 1 < n ? val(i + 1) : undefined
        if (nv === null || nv === undefined) return [p]
        const q = [x(i + 1), y(nv)] as const
        const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2))
        return [...Array(steps).keys()].map((t) => [p[0] + ((q[0] - p[0]) * t) / steps, p[1] + ((q[1] - p[1]) * t) / steps] as const)
      })
    const pts = members.flatMap((s) => [
      ...along((i) => top(s, i)),
      ...(stacked ? [] : [...along((i) => chart.rows[i].bands?.[s]?.[0]), ...along((i) => chart.rows[i].bands?.[s]?.[1])]),
    ])
    const inBox =
      (b: Box) =>
      ([px, py]: readonly [number, number]) =>
        px >= b.x - 2 && px <= b.x + b.w + 2 && py >= b.y - 2 && py <= b.y + b.h + 2
    const noteY = (lane: number) => M.top - rem(0.625) - (notes.lanes - 1 - lane) * NOTE_ROW
    const noteBoxes = labels ? notes.list.map((n) => ({ x: n.l, y: noteY(n.lane) - FONT.sm, w: n.w, h: FONT.sm * 1.25 })) : []
    // 出来事の名前も避ける(しきい値が縦軸の上の端に近いと、ラベルは線を描く所の上の余白にはみ出して置かれる)
    const taken: Box[] = [...noteBoxes]
    const limitBox = (label: string, v: number): { b: Box; under: boolean } => {
      const w = cssWidth(label, FONT.sm, 500) + LIMIT_PAD * 2
      const bh = rem(1.5)
      const yl = y(v)
      // 上は枠の上の端まで使う(しきい値が一番上の目盛りの近くにあると、線を描く所の中だけでは線の上に入らず、線から離れた下に置かれる)
      const ceil = 2
      const bottom = h - M.bottom
      // 縦は線のすぐ上・すぐ下から 6px ずつ離す。横は右端・左端を先に、そのあと 12px おきに
      const ys = [...Array(Math.ceil((bottom - ceil) / 6) + 1).keys()]
        .flatMap((j) => [yl - LIMIT_GAP - bh - j * 6, yl + LIMIT_GAP + j * 6])
        .filter((by) => by >= ceil && by + bh <= bottom)
      const span = W - right - w - (left + LIMIT_PAD)
      const xs = [W - right - w, left + LIMIT_PAD, ...[...Array(Math.max(0, Math.floor(span / 12))).keys()].map((j) => W - right - w - (j + 1) * 12)]
      let best: { b: Box; n: number } | undefined
      // 置き場所は、右端の線の上を先に、ふさがっていれば左端の線の上、次に線の下の右端・左端の順に試す(図ごとに位置が変わらないように)。
      // どれもふさがるときだけ、横にずらしたり線から離したりして探す
      const first = [yl - LIMIT_GAP - bh, yl + LIMIT_GAP].filter((by) => by >= ceil && by + bh <= bottom).flatMap((by) => xs.slice(0, 2).map((bx) => ({ x: bx, y: by, w, h: bh })))
      const hit = first.find((b) => !taken.some((o) => overlaps(b, o)) && !pts.some(inBox(b)))
      if (hit) return { b: hit, under: false }
      for (const [row, by] of ys.entries())
        for (const bx of xs) {
          const b = { x: bx, y: by, w, h: bh }
          if (taken.some((o) => overlaps(b, o)) || pts.some(inBox(b))) {
            // どこも空いていなければ、線のすぐ上下のうち隠す点の一番少ない所に置く(線から離れたラベルは、どの線のものか読みにくい)
            if (row < 2) {
              const n = pts.filter(inBox(b)).length
              if (!best || n < best.n) best = { b, n }
            }
            continue
          }
          return { b, under: false }
        }
      return { b: best?.b ?? { x: W - right - w, y: Math.max(ceil, yl - LIMIT_GAP - bh), w, h: bh }, under: true }
    }
    // 右の列の札(しきい値と系列名)。線の高さを先に、重なれば下へ、枠の下にはみ出せば上へ押して並べる
    const bh = COL_ROW
    const col = column
      ? [
          ...limitsOf[k].map((l) => ({ key: `l${l.value}${l.label}`, at: y(l.value), w: cssWidth(limitText(l, k), FONT.sm, 500) + LIMIT_PAD * 2 })),
          ...ends(k).map((s) => {
            // 積み上げの合計は一番上の縁の右端に、面は面の右端の真ん中に(薄い面も札は出す。重なれば押して並べ、色の見本で面と結ぶ)。
            // 値のない系列(積み上げでは 0 として積む)は、最後の行に置く
            const i = s === TOTAL_END || stacked ? n - 1 : chart.rows.findLastIndex((r) => r.values[s] !== null)
            if (s === TOTAL_END) return { key: "t", at: y(cum[total][i]), w: endW(s) }
            if (i < 0) return { key: `s${s}`, at: M.top, w: endW(s) }
            const lo = stacked && s ? y(cum[s - 1][i]) : stacked ? y(0) : y(top(s, i)!)
            const hi = y(top(s, i)!)
            return { key: `s${s}`, at: (lo + hi) / 2, w: endW(s) }
          }),
        ].sort((a, b) => a.at - b.at)
      : []
    const colY = new Map<string, number>()
    {
      let prev = -Infinity
      const ys = col.map((c) => (prev = Math.max(c.at - bh / 2, prev + bh)))
      for (let j = ys.length - 1, floor = h - 2; j >= 0; j--) floor = ys[j] = Math.max(2, Math.min(ys[j], floor - bh))
      col.forEach((c, j) => colY.set(c.key, ys[j]))
    }
    const colBox = (key: string, w: number): Box => ({ x: W - right + COL_GAP, y: colY.get(key)!, w, h: bh })
    const limits = limitsOf[k].map((l) => {
      const text = limitText(l, k)
      const key = `l${l.value}${l.label}`
      const p = column ? { b: colBox(key, cssWidth(text, FONT.sm, 500) + LIMIT_PAD * 2), under: false } : limitBox(text, l.value)
      taken.push(p.b)
      return { ...l, text, ...p }
    })
    const seriesEnds = col
      .filter((c) => c.key === "t" || c.key.startsWith("s"))
      .map((c) => ({ s: (c.key === "t" ? TOTAL_END : Number(c.key.slice(1))) as EndKey, b: colBox(c.key, c.w) }))
    // しきい値に近い点と超えた点の値は、点の横にラベルで出す(すべての点に数字を出すと線が読めなくなるので、しきい値と比べたい点だけ)。
    // しきい値ごとに、その系列(書かなければこのグラフの全系列。積み上げなら合計)の点のうち、縦軸の幅の NEAR 以内の点と、
    // 危険な側が書いてあれば、危険な側にある点と一番危ない点(どれも超えていなければ、一番しきい値に近い点)を拾う。
    // 向きがなければ、離れた点はしきい値の上下どちらにあっても危ないとは言えないので、近い点だけにする
    // 危険な側を書いていないしきい値(目標・予算)では、点の値を拾わない(どちら側が悪いか決まらないのに、近い点だけを強調すると大事でない点が目立つ)。
    // 実績と見込みの継ぎ目のように、同じ名前の系列(見込みは実績と同じ色)が同じ時刻に同じ値を持つ点は1つと数える(値のラベルが2つ並ばないように)
    const flagged = new Map<string, { s: number; i: number; v: number; over: boolean; ly: number }>()
    for (const l of limits.filter((l) => l.side)) {
      const own = l.series ? limitSeries(chart, l.series) : -1
      const targets = stacked ? [total] : own >= 0 ? members.filter((m) => m === own) : members
      const margin = (v: number) => (l.side === "below" ? v - l.value : l.side === "above" ? l.value - v : Math.abs(v - l.value))
      for (const s of targets) {
        const vs = chart.rows.flatMap((_, i) => {
          const v = top(s, i)
          return v === null ? [] : [{ i, v, m: margin(v) }]
        })
        const worst = Math.min(...vs.map((p) => p.m))
        for (const p of vs)
          if (p.m === worst || p.m < 0 || p.m <= (hi - lo) * NEAR) {
            const key = `${looks[s].own}:${p.i}:${p.v}`
            const prev = flagged.get(key)
            flagged.set(key, { s: prev?.s ?? s, i: p.i, v: p.v, over: p.m < 0 || !!prev?.over, ly: prev?.ly ?? y(l.value) })
          }
      }
    }
    // 置き場所は、点からしきい値の線と反対の側(線の上の点なら上)を先に、次に左右へずらして探す。文字・ほかのラベルには重ねない。
    // 折れ線の上を避けられる所があればそこに、なければ文字だけを避ける(背景の縁取りで、線の上でも読める)
    const valueLabels = [...flagged.values()].flatMap((f) => {
      const text = fmt(f.v)
      const w = cssWidth(text, FONT.sm, 500, true)
      const bh = FONT.sm * 1.25
      const px = x(f.i)
      const py = y(f.v)
      const away = py <= f.ly ? -1 : 1
      const dys = [away, -away].map((d) => (d < 0 ? py - 7 - bh : py + 7))
      const dxs = [px - w / 2, px + 7, px - 7 - w]
      const cands = dys.flatMap((by) => dxs.map((bx) => ({ x: bx, y: by, w, h: bh }))).filter((b) => b.x >= left && b.x + b.w <= W - 1 && b.y >= 2 && b.y + b.h <= h - M.bottom)
      const b = cands.find((c) => !taken.some((o) => overlaps(c, o)) && !pts.some(inBox(c))) ?? cands.find((c) => !taken.some((o) => overlaps(c, o)))
      if (!b) return []
      taken.push(b)
      return [{ ...f, text, b }]
    })
    const events = chart.events.flatMap((e) => {
      const i = at(e.at)
      return i < 0 ? [] : [{ ...e, i }]
    })
    const ranges = chart.ranges.flatMap((r) => {
      const p = [at(r.from), at(r.to)]
      return p.some((v) => v < 0) ? [] : [{ ...r, x0: x(Math.min(...p)), x1: x(Math.max(...p)) }]
    })
    const line = (s: number) => {
      let d = ""
      chart.rows.forEach((_, i) => {
        const v = top(s, i)
        if (v === null) return void (d += " ")
        d += `${d && !d.endsWith(" ") ? "L" : "M"}${x(i)},${y(v)}`
      })
      return d.replace(/ M/g, "M").trim()
    }
    // 積み上げの面。その系列の線(上の縁)を左から右へ、1つ下の系列の線(なければ 0)を右から左へたどって閉じる
    const area = (s: number) => {
      const up = chart.rows.map((_, i) => `${x(i)},${y(cum[s][i])}`)
      const down = chart.rows.map((_, i) => `${x(i)},${y(s ? cum[s - 1][i] : 0)}`).reverse()
      return `M${up.join("L")}L${down.join("L")}Z`
    }
    // 信頼区間の帯。上限を左から右へ、下限を右から左へたどって閉じる。帯のない行で切る(ない所をつないで帯を作らない)
    const band = (s: number) => {
      const runs: number[][] = [[]]
      chart.rows.forEach((r, i) => (r.bands?.[s] ? runs[runs.length - 1].push(i) : runs[runs.length - 1].length && runs.push([])))
      return runs
        .filter((run) => run.length > 0)
        .map((run) => {
          const b = (i: number) => chart.rows[i].bands![s]!
          const up = run.map((i) => `${x(i)},${y(b(i)[1])}`)
          const down = [...run].reverse().map((i) => `${x(i)},${y(b(i)[0])}`)
          // 1行だけの帯は幅がないので、縦の線にして見せる
          return run.length === 1 ? `M${up[0]}L${down[0]}` : `M${up.join("L")}L${down.join("L")}Z`
        })
        .join("")
    }
    // 吹き出しは、指を置いた時刻の縦線より後ろ(右)の、線を描く所の上か下に置き、右に入らないときだけ左に置く
    //(読み手は指を置いた時刻を前の時刻と見比べるので、左を覆うと比べたい前の値が隠れる)。しきい値のラベルと出来事の名前にかぶる所は避ける。
    // グラフの枠(凡例より下、次のグラフの凡例より上)の中に収めるので、凡例も隠さない
    const tipBox = (i: number): Box => {
      const { w, h: th } = tipSize
      const cx = x(i)
      const gap = rem(0.75)
      // 上下は、その時刻の点から遠い側を先に試す(点と線の頂点を吹き出しで隠さないように)
      const vs = members.map((s) => top(s, i)).filter((v): v is number => v !== null)
      const high = vs.length > 0 && vs.reduce((a, v) => a + y(v), 0) / vs.length < (M.top + h - M.bottom) / 2
      // 上か下の端がふさがっていれば、そこから少しずつ反対の端へずらして空いた所を探す(系列が多く吹き出しが高いと、上下の端だけでは入らない)
      // 積み上げも同じ置き方にする(面は隠れるが、値は吹き出しに全部ある。描画域の上の外に出すと凡例と1行目を隠す)
      const want = high ? h - M.bottom - th : M.top
      const tops = [...Array(Math.max(1, Math.floor((h - th) / 4) + 1)).keys()].map((j) => j * 4).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))
      // 横はグラフの枠(figure)の左右の余白(px-4)を全部使ってよい(枠の線の内側なので、どのグラフの吹き出しかは変わらない。
      // 右端の1つ手前の時刻で、吹き出しが数 px 足りずに左へ回り、前の時刻を隠すことが多いため)。
      // 1px でも余白より狭く見ると、吹き出しの幅(offsetWidth は整数に丸める)の端数で、右に入るのに左へ回る
      const pad = rem(1)
      const at = (tx: number) => tops.map((ty) => ({ x: tx, y: ty, w, h: th })).filter((b) => b.x >= -pad && b.x + b.w <= W + pad && b.y >= 0 && b.y + b.h <= h)
      // 折れ線の頂点(値の変わり目)も隠さない。マウスを乗せた時刻の点もここに入る
      const vertices = members.flatMap((s) =>
        chart.rows.flatMap((_, j) => {
          const v = top(s, j)
          return v === null ? [] : [{ x: x(j) - 6, y: y(v) - 6, w: 12, h: 12 }]
        }),
      )
      // 線の右端の系列名は避けない(吹き出しにも全系列の名前があり、避けると右端の近くで右に置けなくなる)
      const keep = [...limits.map((l) => l.b), ...valueLabels.map((v) => v.b), ...noteBoxes]
      // 頂点まで全部は避けられないときは、しきい値のラベル・名前を避けたうえで、隠す頂点が一番少ない所に置く
      //(文字は隠すと読めない。頂点は線の続きから読めるが、隠すほど吹き出しが説明している点の近くが読めなくなる)
      const hidden = (b: Box) => vertices.filter((o) => overlaps(b, o)).length
      const best = (cs: Box[]) =>
        cs.filter((b) => !keep.some((o) => overlaps(b, o))).reduce<Box | undefined>((a, b) => (a === undefined || hidden(b) < hidden(a) ? b : a), undefined)
      // 右に置ける所(文字を隠さない所)があれば右、なければ左、どちらもなければ枠に入る右か左
      const r = at(cx + gap)
      const l = at(cx - gap - w)
      return best(r) ?? best(l) ?? r[0] ?? l[0] ?? { x: Math.max(0, Math.min(cx + gap, W - w)), y: 0, w, h: th }
    }
    return { members, k, labels, ticksBelow, h, M, ys, y, limits, seriesEnds, valueLabels, events, ranges, noteY, line, area, band, tipBox }
  })

  // しきい値のラベル。折れ線の通らない所に置けたものは折れ線の後に、置けなかったものは折れ線の前に描く(背景で系列の線を隠さない)
  // 地の札は付けない(置き場所は線を避けて決めるので、札が見えるのは網の上だけになり、図ごとに札の有無が違って見える)。
  // 線を避けられずに重なるときは、文字の縁を背景の色で縁取って読めるようにする。赤は危険な側を書いたしきい値だけ(ほかは濃い字)
  const limitLabel = (l: { value: number; label: string; text: string; b: Box; side?: "above" | "below" }) => (
    <g key={l.value + l.label} data-limit-label={l.side ?? ""}>
      <rect x={l.b.x} y={l.b.y} width={l.b.w} height={l.b.h} fill="none" />
      <text
        x={l.b.x + LIMIT_PAD}
        y={l.b.y + l.b.h / 2}
        dominantBaseline="central"
        paintOrder="stroke"
        strokeWidth={4}
        strokeLinejoin="round"
        className={cn("stroke-panel text-sm font-medium", l.side ? "fill-err" : "fill-ink")}
      >
        {l.text}
      </text>
    </g>
  )
  // 見込みは破線、色が尽きた7本目からは点線の見本にする(線と同じ描き分け)
  const swatch = (s: number) =>
    looks[s].dash ? (
      <span className={cn("w-4 border-t-2", looks[s].forecast ? "border-dashed" : "border-dotted")} style={{ borderColor: looks[s].color }} aria-hidden="true" />
    ) : (
      <span className="h-0.5 w-4 rounded-full" style={{ background: looks[s].color }} aria-hidden="true" />
    )
  // しきい値との差を吹き出しに出す系列: 系列を書いたしきい値はその系列、書いていなければ、グラフの中で値の範囲がしきい値に一番近い系列
  //(合計の目標の線を、桁の小さい内訳の系列と比べた差は意味がなく、目標まで遠いように読める)
  const limitOwners = (l: { value: number; series?: string }, members: number[]) => {
    if (l.series) return [limitSeries(chart, l.series)]
    const dist = (s: number) => {
      const vs = chart.rows.map((r) => r.values[s]).filter((v): v is number => v !== null)
      if (!vs.length) return Infinity
      const lo = Math.min(...vs)
      const hi = Math.max(...vs)
      return l.value < lo ? lo - l.value : l.value > hi ? l.value - hi : 0
    }
    const d = members.map(dist)
    const best = Math.min(...d)
    return members.filter((_, j) => d[j] === best)
  }
  // 積み上げの凡例と吹き出しは、面の重なりと同じ上から下の順(一番上に合計)にする
  const order = (members: number[]) => (stacked ? [...members].reverse() : members)
  // 共通の単位は凡例の頭に1回、系列名と離して「単位 %」と書く(最後の系列名に続けると、その系列だけの単位に読める。
  // 凡例が折り返すと2行目の最後の系列にだけ付いて見える)。1系列だけなら、単位を含む系列名がそのまま凡例に出る
  // グラフの頭はどれも「単位 X」と凡例(系列名)の形にそろえる。1系列のグラフ・分けたグラフで単位が系列名の括弧にしかなくても、単位を頭に出して系列名から外す
  const ownUnit = (s: number) => SERIES_UNIT.exec(seriesPlain(series[s]))?.[1].trim() ?? ""
  const headUnit = (members: number[]) => unit || (members.every((s) => ownUnit(s) && ownUnit(s) === ownUnit(members[0])) ? ownUnit(members[0]) : "")
  const headName = (s: number, members: number[]) =>
    unit || !headUnit(members) ? names[s] : seriesPlain(series[s]).replace(SERIES_UNIT, "") + (SERIES_FORECAST.test(series[s]) ? "(見込み)" : "")
  const unitTag = (members: number[]) =>
    headUnit(members) && (
      <span data-chart-unit className="font-normal text-faint">
        単位 {headUnit(members)}
      </span>
    )
  return (
    // 注記と目盛りが読める幅を確保し、収まらないときはグラフの中だけを横に送る。
    <figure data-chart-series={series.length} className={cn(panelClass, "overflow-x-auto px-2 pt-3 pb-2 sm:px-4")}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={box} className="flex flex-col gap-3" onMouseLeave={() => setHover(null)}>
        {panels.map(({ members, k, labels, ticksBelow, h, M, ys, y, limits, seriesEnds, valueLabels, events, ranges, noteY, line, area, band, tipBox }) => (
          // 分けたグラフどうしは間を広くとる(下のグラフの凡例が上のグラフの縦軸の目盛りに接して、上のグラフの続きに読めないように)
          <div key={k} data-chart-panel className={cn("flex flex-col gap-1", k > 0 && "mt-4")}>
            {/* 1系列だけでも、何の数か(単位と系列名)を出す(数字だけでは、% なのか件数なのか読めない)。
                分けたグラフには、それぞれの見出しとして系列名と単位を濃い字で出す(どのグラフが何の数かを、凡例の細い字や軸の小さな単位から探させない)。
                共通の単位は見出しの最後に1回だけ書き、縦軸の上には出さない(同じグラフに単位を2回並べない) */}
            {split ? (
              <div data-chart-legend data-chart-title className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-ink">
                {unitTag(members)}
                {members.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    {swatch(s)}
                    {headName(s, members)}
                  </span>
                ))}
              </div>
            ) : direct[k] ? (
              // 系列名は線の右端の札で読むので、頭には単位だけを出す
              headUnit(members) && (
                <div data-chart-legend className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {unitTag(members)}
                </div>
              )
            ) : stacked ? (
              <div data-chart-legend className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {unitTag(members)}
                {/* 合計の見本はほかの系列と同じ字の太さにする(凡例の中で合計だけが重く見えないように。線の見本で面の見本と見分けられる) */}
                <span data-chart-total-legend className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded-full bg-ink" aria-hidden="true" />
                  合計
                </span>
                {order(members).map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[2px]" style={{ background: looks[s].color, opacity: 0.85 }} aria-hidden="true" />
                    {names[s]}
                  </span>
                ))}
              </div>
            ) : (
              <div data-chart-legend className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {unitTag(members)}
                {members.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    {swatch(s)}
                    {headName(s, members)}
                  </span>
                ))}
              </div>
            )}
            <div className="relative">
              <svg width={W} height={h} role="img" aria-label={`${members.map((s) => series[s]).join("・")} の推移`} className="block">
                {/* 危険な側の網は、しきい値の線から枠の端まで。目盛りの線と折れ線より先に、ごく薄く描く(網の中でも線と目盛りが読めるように) */}
                {limits.map((l) =>
                  l.side ? (
                    <rect
                      key={`d${l.value}${l.label}`}
                      data-limit-danger={l.side}
                      x={left}
                      y={l.side === "above" ? M.top : y(l.value)}
                      width={W - left - right}
                      height={Math.max(0, l.side === "above" ? y(l.value) - M.top : h - M.bottom - y(l.value))}
                      className="fill-err"
                      fillOpacity={0.035}
                    />
                  ) : null,
                )}
                {/* 範囲の網は、目盛りの線と折れ線より先に描く(網の中でも線と目盛りが読めるように) */}
                {ranges.map((r, j) => (
                  <rect
                    key={j}
                    data-chart-range={`${r.from}..${r.to}`}
                    x={r.x0}
                    y={M.top}
                    width={Math.max(1, r.x1 - r.x0)}
                    height={h - M.top - M.bottom}
                    className="fill-faint"
                    fillOpacity={0.08}
                  />
                ))}
                {ys.map((v) => (
                  <g key={v}>
                    <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} className="stroke-grid" strokeWidth={1} />
                    <text x={left - rem(0.5)} y={y(v)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine tabular-nums">
                      {fmt(v)}
                    </text>
                  </g>
                ))}
                {/* 積み上げの面は、出来事の縦線より先に描く(面で縦線を隠さない)。面どうしの境は背景の色の細い線で区切る(隣の系列の色が混ざって見えないように) */}
                {stacked &&
                  members.map((s) => (
                    <path key={s} data-chart-area={s} d={area(s)} fill={looks[s].color} fillOpacity={0.85} className="stroke-panel" strokeWidth={1} strokeLinejoin="round" />
                  ))}
                {ticksBelow &&
                  chart.rows.map((r, i) => {
                    if (!shown.has(i)) return null
                    const t = tickAt(i)
                    return (
                      <text key={i} data-chart-tick={r.at} x={t.x} y={h - M.bottom + rem(1.375)} textAnchor={t.anchor} className="fill-faint text-fine tabular-nums">
                        {atText[i]}
                      </text>
                    )
                  })}
                {events.map((e, j) => {
                  // 縦の点線は、名前があれば名前の段のすぐ下から引く(どの名前の線かを読ませる)
                  const n = labels ? notes.list.find((m) => m.key === `e${j}`) : undefined
                  return (
                    <line
                      key={j}
                      data-chart-event={e.label}
                      x1={x(e.i)}
                      x2={x(e.i)}
                      y1={n ? noteY(n.lane) + 4 : M.top}
                      y2={h - M.bottom}
                      className="stroke-muted-foreground"
                      strokeWidth={1}
                      strokeDasharray="2 3"
                    />
                  )
                })}
                {labels &&
                  notes.list.map((n) => (
                    <text key={n.key} data-chart-note x={n.tx} y={noteY(n.lane)} textAnchor={n.anchor} className="fill-ink text-sm font-medium">
                      {n.label}
                    </text>
                  ))}
                {!stacked &&
                  members.map((s) => {
                    const d = band(s)
                    return d ? <path key={s} data-chart-band d={d} fill={looks[s].color} fillOpacity={0.1} stroke={looks[s].color} strokeOpacity={0.5} strokeWidth={0.75} /> : null
                  })}
                {limits.filter((l) => l.under).map(limitLabel)}
                {/* 積み上げでは、一番上の縁(合計)だけを濃い線で引く(内訳の境は面の色で読める) */}
                {stacked ? (
                  <path data-chart-total d={line(total)} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                ) : (
                  members.map((s) => (
                    <path
                      key={s}
                      data-chart-line={series[s]}
                      data-chart-forecast={looks[s].forecast || undefined}
                      d={line(s)}
                      fill="none"
                      stroke={looks[s].color}
                      strokeWidth={2}
                      strokeDasharray={looks[s].dash}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))
                )}
                {/* しきい値の線は折れ線の後に描く(系列がしきい値と同じ値のとき、先に描くと線に隠れて見分けられない。一点鎖線なので、間から系列の線も見える) */}
                {limits.map((l) => (
                  <line
                    key={l.value + l.label}
                    data-limit-line={l.side ?? ""}
                    x1={left}
                    x2={W - right}
                    y1={y(l.value)}
                    y2={y(l.value)}
                    className={l.side ? "stroke-err" : "stroke-muted-foreground"}
                    strokeWidth={1.5}
                    strokeDasharray={LIMIT_DASH}
                  />
                ))}
                {limits.filter((l) => !l.under).map(limitLabel)}
                {/* 線の右端の系列名(このときは凡例を出さない)。系列の色の短い線を添えて、どの線の名前かを色でも結ぶ。積み上げの合計は合計の線と同じ墨の細い線 */}
                {seriesEnds.map(({ s, b }) => {
                  const area = stacked && s !== TOTAL_END
                  return (
                    <g key={s} data-chart-end={endName(s)}>
                      <line
                        x1={b.x + LIMIT_PAD}
                        x2={b.x + LIMIT_PAD + SWATCH}
                        y1={b.y + b.h / 2}
                        y2={b.y + b.h / 2}
                        stroke={s === TOTAL_END ? "var(--color-ink)" : looks[s].color}
                        strokeWidth={area ? 6 : 2}
                        strokeDasharray={stacked || s === TOTAL_END ? undefined : looks[s].dash}
                        strokeOpacity={area ? 0.85 : 1}
                      />
                      <text x={b.x + LIMIT_PAD + SWATCH + rem(0.25)} y={b.y + b.h / 2} dominantBaseline="central" className="fill-ink text-fine font-medium">
                        {endName(s)}
                      </text>
                    </g>
                  )
                })}
                {/* 点の印。しきい値に近い点・超えた点には、点が詰まっていても付ける(ラベルの数字がどの点のものかを示す) */}
                {!stacked &&
                  members.flatMap((s) =>
                    chart.rows.map((r, i) => {
                      const v = r.values[s]
                      // 継ぎ目の点(見込みと実績で同じ点)は、ラベルを持つ系列の印だけを描く
                      const f = valueLabels.find((l) => l.s === s && l.i === i)
                      const twin = !f && valueLabels.some((l) => l.i === i && l.v === v && looks[l.s].own === looks[s].own)
                      if (v === null || twin || (!marks && !f)) return null
                      // 超えた点は、系列の色の上でも見分けられるよう、大きな丸を赤い縁で描く(赤い塗りの丸と赤い数字は橙の系列の上で見分けにくい)
                      return (
                        <circle
                          key={`${s}:${i}`}
                          data-chart-mark={f ? (f.over ? "over" : "near") : ""}
                          cx={x(i)}
                          cy={y(v)}
                          r={f?.over ? 5 : f ? 3.5 : 2.75}
                          className={f?.over ? "fill-panel stroke-err" : "fill-panel"}
                          stroke={f?.over ? undefined : looks[s].color}
                          strokeWidth={f?.over ? 2.5 : 2}
                        />
                      )
                    }),
                  )}
                {/* 近い点・超えた点の値。背景の色で縁取り、折れ線の上でも読めるようにする。超えた点は赤 */}
                {valueLabels.map((l) => (
                  <text
                    key={`${l.s}:${l.i}`}
                    data-chart-value={l.over ? "over" : "near"}
                    x={l.b.x + l.b.w / 2}
                    y={l.b.y + l.b.h / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    paintOrder="stroke"
                    strokeWidth={4}
                    strokeLinejoin="round"
                    className="fill-ink stroke-panel text-sm font-medium tabular-nums"
                  >
                    {l.text}
                  </text>
                ))}
                {/* マウスを乗せた時刻は、分けたグラフのすべてに縦線と点を出す(合計と内訳の同じ時刻を見比べられるように) */}
                {hover !== null && (
                  <g>
                    <line x1={x(hover.i)} x2={x(hover.i)} y1={M.top} y2={h - M.bottom} className="stroke-line-2" strokeWidth={1} />
                    {members.map((s) => {
                      const v = top(s, hover.i)
                      return v === null ? null : (
                        <circle
                          key={s}
                          cx={x(hover.i)}
                          cy={y(v)}
                          r={4.5}
                          fill={stacked && s === total ? "var(--color-ink)" : looks[s].color}
                          className="stroke-panel"
                          strokeWidth={2}
                        />
                      )
                    })}
                  </g>
                )}
                {/* マウスの当たり判定は、時刻ごとの縦の帯(線より太く) */}
                {chart.rows.map((_, i) => (
                  <rect
                    key={i}
                    data-chart-hit={i}
                    data-x={x(i)}
                    x={hitL(i)}
                    y={M.top}
                    width={Math.max(1, hitR(i) - hitL(i))}
                    height={h - M.top - M.bottom}
                    fill="transparent"
                    onMouseEnter={() => setHover({ i, p: k })}
                  />
                ))}
              </svg>
              {hover?.p === k &&
                (() => {
                  const b = tipBox(hover.i)
                  return (
                    <div
                      ref={tip}
                      role="tooltip"
                      className="pointer-events-none absolute z-10 rounded-md bg-tip px-2.5 py-1.5 text-xs whitespace-nowrap text-tip-ink"
                      style={{ left: b.x, top: b.y }}
                    >
                      <div className="mb-0.5 font-medium tabular-nums">{atText[hover.i]}</div>
                      {stacked && (
                        <div data-chart-total-tip className="flex items-center gap-1.5 font-medium tabular-nums">
                          <span className="size-2 rounded-full bg-tip-ink" aria-hidden="true" />
                          合計: {`${+cum[total][hover.i].toFixed(6)}${unit}`}
                          {/* 積み上げのしきい値は合計の目標なので、差は合計にだけ出す(内訳の1系列と比べると、目標まで遠いように読める) */}
                          {limits.map((l) => (
                            <span
                              key={l.value + l.label}
                              data-chart-margin
                              className={cn(marginText(cum[total][hover.i], l, unit).over ? "font-medium text-err" : "text-tip-ink/70")}
                            >
                              {limits.length > 1 && `${l.text} `}
                              {marginText(cum[total][hover.i], l, unit).text}
                            </span>
                          ))}
                        </div>
                      )}
                      {order(members).map((s) => {
                        const v = chart.rows[hover.i].values[s]
                        // 値のない系列は出さない(「売上: –」と並べても読むことがない)
                        if (v === null) return null
                        // この系列に掛かるしきい値との差。向きがあれば危険な側までの余裕(超えていれば超えた量)、なければ符号付きの差
                        const own = (l: (typeof limits)[number]) => !stacked && limitOwners(l, members).includes(s)
                        const gaps = limits.filter(own)
                        // 差には単位を付ける(1系列のグラフは単位を系列名に残すので、そこから取る)
                        const gu = unit || (SERIES_UNIT.exec(seriesPlain(series[s]))?.[1].trim() ?? "")
                        return (
                          <div key={s} className="flex items-center gap-1.5 tabular-nums">
                            <span className="size-2 rounded-full" style={{ background: looks[s].color }} aria-hidden="true" />
                            {names[s]}: {`${v}${unit}`}
                            {chart.rows[hover.i].bands?.[s] && <span className="text-tip-ink/70">[{chart.rows[hover.i].bands![s]!.join("..")}]</span>}
                            {gaps.map((l) => (
                              <span key={l.value + l.label} data-chart-margin className={cn(marginText(v, l, gu).over ? "font-medium text-err" : "text-tip-ink/70")}>
                                {gaps.length > 1 && `${l.text} `}
                                {marginText(v, l, gu).text}
                              </span>
                            ))}
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}
            </div>
          </div>
        ))}
        {axisName && (
          <div data-chart-axis-name className="-mt-2 text-center text-xs text-muted-foreground" style={{ paddingLeft: left, paddingRight: right }}>
            {axisName}
          </div>
        )}
      </div>
      <ValueTable
        caption={`${series.join("・")} の値`}
        head={[chart.x || "時刻", ...series]}
        rows={chart.rows.map((r, i) => [atText[i], ...r.values.map((v) => (v === null ? "なし" : String(v)))])}
      />
    </figure>
  )
}

/**
 * しきい値との差を吹き出しに出す文。向きを言葉で書く(符号付きの「しきい値と +2.1%」では、超えたのか届かないのかを読み取らせることになる)。
 * below(下回ったら危ない)・above(上回ったら危ない)なら、危険な側まで「余裕 X」、超えていれば「X 下回る/上回る」。
 * 向きがなければ「しきい値まで X」(届いていない)か「しきい値を X 上回る」。% どうしの差は「ポイント」と書く(2.1% の差と読み違えないように)。
 * 差は値としきい値の書いた桁で丸める
 */
function marginText(v: number, l: { value: number; side?: "above" | "below" }, unit: string) {
  const p = Math.max(places(v), places(l.value))
  const r = (d: number) => (unit === "%" ? `${fmt(+d.toFixed(p))} ポイント` : `${fmt(+d.toFixed(p))}${unit}`)
  if (!l.side) {
    const d = +(v - l.value).toFixed(p)
    return { text: d === 0 ? "しきい値と同じ" : d < 0 ? `しきい値まで ${r(-d)}` : `しきい値を ${r(d)}上回る`, over: false }
  }
  const m = +(l.side === "below" ? v - l.value : l.value - v).toFixed(p)
  return m >= 0 ? { text: `余裕 ${r(m)}`, over: false } : { text: `${r(-m)}${l.side === "below" ? "下回る" : "上回る"}`, over: true }
}

/**
 * 増減の色。良し悪しの色(新規の緑・しきい値の赤)ではなく、色相の離れた橙(増える)と青緑(減る)にする
 * (費用なら減るのが良く、売上なら増えるのが良いので、色に良し悪しを込めると題材によって逆に読める)。
 * 減る側は1つ目の系列の青にしない(同じ文書の折れ線グラフで、青が「系列1」と「減少」の2つの意味になる)。
 * 開始・途中の合計・最後の合計の棒は、増減と取り違えない灰色
 */
const WF = { up: "var(--color-series-2)", down: "var(--color-series-3)", level: "var(--color-faint)" }
/**
 * 棒1本の取り分の最小の幅。これより狭い枠では横に送る(項目の名前と値のラベルが隣と重ならないように)。
 * 本文の列(1280px の画面で約 690px)に8本ほどの内訳が横に送らずに入る幅にする。名前は語の切れ目で折るので、5文字ほどの語が1行に入れば足りる
 */
const WF_SLOT = rem(4.5)
const signed = (v: number) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(-v)}` : "±0")

/**
 * 増減グラフ(```chart waterfall)。開始から増減を経て合計に至る内訳を、棒の並びで見せる。
 * 開始・途中の合計・最後の合計は地(0)から立て、増減は前の棒の頂から増減の分だけ宙に浮かせ、前の棒の頂から次の棒へ細い線でつなぐ
 * (線をたどると、どの増減でどこまで動いたかが読める)。縦軸は 0 から(棒の長さそのものを大きさとして比べさせるので、0 を外すと開始と合計の差が誇張される)。
 * 値は棒の上に出す(増減は符号付き)。項目の名前は棒の下に、棒の取り分の幅の中で折り返す(「…」で切らない)
 */
function Waterfall({ chart }: { chart: Chart }) {
  useFontsVersion()
  const box = useRef<HTMLDivElement>(null)
  // 吹き出しはほかのグラフと同じ部品で、指を置いた棒の値と前後を出す
  const { box: tipBox, tip, show, hide } = useTip()
  const unit = SERIES_UNIT.exec(chart.series[0] ?? "")?.[1].trim() ?? ""
  const [W, setW] = useState(760)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const overlay = useOverlayHeight()
  const bars = waterfallBars(chart)
  const n = Math.max(1, bars.length)
  const ys = ticks(Math.min(0, ...bars.flatMap((b) => [b.from, b.to])), Math.max(0, ...bars.flatMap((b) => [b.from, b.to])))
  const lo = ys[0]
  const hi = ys[ys.length - 1]
  // 左右の余白は目盛りの数の幅と、端の棒の値のラベルが枠に掛からない分だけにする(折れ線グラフの余白のままだと、本文の列で棒の取り分が狭まり、項目の名前が語の途中で折れる)
  const left = Math.max(rem(2), ...ys.map((v) => cssWidth(fmt(v), FONT.fine, 400, true) + rem(0.5) + 4))
  const right = rem(0.25)
  const M = { top: BASE.top, bottom: rem(0.75) }
  // 大きく見るオーバーレイでは、ダイアログの高さに合わせて伸ばす(凡例・項目の名前の行と枠の余白の分を引く)。文書の中の高さより低くはしない
  const plotH = Math.max(H - BASE.top - BASE.bottom, overlay === null ? 0 : overlay - rem(1.5) - rem(1.75) - rem(3.5) - M.top - M.bottom)
  const h = M.top + plotH + M.bottom
  const y = (v: number) => M.top + (1 - (v - lo) / (hi - lo || 1)) * plotH
  // 値のラベル(「+1,234」など)が隣と重ならない幅は、取り分の最小の幅より狭くしない
  const slotMin = Math.max(WF_SLOT, ...bars.map((b) => cssWidth(b.kind === "delta" ? signed(b.value) : fmt(b.value), FONT.sm, 500, true) + rem(0.75)))
  const slot = (W - left - right) / n
  const bw = Math.min(slot * 0.62, rem(4.5))
  const cx = (i: number) => left + slot * (i + 0.5)
  const ups = bars.some((b) => b.kind === "delta" && b.value > 0)
  const downs = bars.some((b) => b.kind === "delta" && b.value < 0)
  const fill = (b: (typeof bars)[number]) => (b.kind === "level" ? WF.level : b.value >= 0 ? WF.up : WF.down)
  return (
    <figure data-waterfall className={cn(panelClass, "overflow-x-auto px-4 pt-3 pb-2")}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={box} className="flex flex-col gap-1" style={{ minWidth: left + right + n * slotMin }}>
        <div data-chart-legend className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {/* 頭は折れ線と同じ「単位 X」と、何の数か(単位を外した系列名)の形 */}
          {unit && (
            <span data-chart-unit className="text-faint">
              単位 {unit}
            </span>
          )}
          <span className="font-medium">{seriesPlain(chart.series[0] ?? "").replace(SERIES_UNIT, "")}</span>
          {ups && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[2px]" style={{ background: WF.up }} aria-hidden="true" />
              増加
            </span>
          )}
          {downs && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[2px]" style={{ background: WF.down }} aria-hidden="true" />
              減少
            </span>
          )}
        </div>
        <div ref={tipBox} className="relative" onPointerLeave={hide}>
          <svg width={W} height={h} role="img" aria-label={`${chart.series[0]} の増減の内訳`} className="block">
            {ys.map((v) => (
              <g key={v}>
                <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-faint" : "stroke-grid"} strokeWidth={1} />
                <text x={left - rem(0.5)} y={y(v)} textAnchor="end" dominantBaseline="central" className="fill-faint text-fine tabular-nums">
                  {fmt(v)}
                </text>
              </g>
            ))}
            {/* つなぐ線は、前の棒の頂(増減の後の値)の高さで、前の棒の右の端から次の棒の左の端まで */}
            {bars.slice(1).map((_, j) => (
              <line
                key={j}
                data-wf-connector
                x1={cx(j) + bw / 2}
                x2={cx(j + 1) - bw / 2}
                y1={y(bars[j].to)}
                y2={y(bars[j].to)}
                className="stroke-muted-foreground"
                strokeWidth={1}
              />
            ))}
            {bars.map((b, i) => {
              const top = y(Math.max(b.from, b.to))
              const bottom = y(Math.min(b.from, b.to))
              // 値のラベルは棒の上に。地から下へ伸びる負の合計の棒だけは、棒の下に出す
              const under = b.kind === "level" && b.value < 0
              return (
                <g key={i}>
                  <rect
                    data-wf-bar={b.kind}
                    data-wf-dir={b.kind === "delta" ? (b.value >= 0 ? "up" : "down") : undefined}
                    x={cx(i) - bw / 2}
                    y={top}
                    width={bw}
                    height={Math.max(1, bottom - top)}
                    rx={2}
                    fill={fill(b)}
                    onPointerEnter={(e) =>
                      show(
                        e,
                        <>
                          <TipRow c={fill(b)} strong>
                            {b.label}
                          </TipRow>
                          <div>{b.kind === "delta" ? `${signed(b.value)}${unit}(${fmt(b.from)} → ${fmt(b.to)})` : `${fmt(b.value)}${unit}`}</div>
                        </>,
                      )
                    }
                  />
                  <text data-wf-value x={cx(i)} y={under ? bottom + rem(1) : top - rem(0.375)} textAnchor="middle" className="fill-ink text-sm font-medium tabular-nums">
                    {b.kind === "delta" ? signed(b.value) : fmt(b.value)}
                  </text>
                </g>
              )
            })}
          </svg>
          <Tip tip={tip} width={W} />
        </div>
        {/* 項目の名前は、棒と同じ取り分で並べて棒の真下に置く。長い名前は取り分の中で、図のラベルと同じ語の切れ目(labelWords)でだけ折る
            (keep-all と語の間の <wbr>。ブラウザの auto-phrase は「予約インスタンス」を1つの句とみて、入らないと字で折る)。1語が取り分より長いときだけ語の中で折る。
            文字はほかのグラフの横軸の目盛りと同じ大きさ(本文の大きさでは、8本の内訳の「インスタンス」のような語が取り分に入らない) */}
        <div className="flex pb-1 text-fine text-ink [word-break:keep-all]" style={{ paddingLeft: left, paddingRight: right }}>
          {bars.map((b, i) => (
            <div key={i} data-wf-label className={cn("min-w-0 flex-1 basis-0 text-center leading-snug wrap-break-word", b.kind === "level" && "font-medium")}>
              {labelWords(b.label).map((w, j) => (
                <Fragment key={j}>
                  {j > 0 && <wbr />}
                  {w}
                </Fragment>
              ))}
            </div>
          ))}
        </div>
        <ValueTable
          caption={`${chart.series[0]} の増減の内訳`}
          head={["項目", chart.series[0] ?? "値"]}
          rows={bars.map((b) => [b.label, b.kind === "delta" ? signed(b.value) : fmt(b.value)])}
        />
      </div>
    </figure>
  )
}

/** 長さに合う単位。2倍を超えてから上の単位にする(1.2s より 1200ms、90s より 1.5min の方が読み違えにくい境目) */
const durUnit = (ms: number) => (ms >= 120000 ? { unit: "min", ms: 60000 } : ms >= 2000 ? { unit: "s", ms: 1000 } : { unit: "ms", ms: 1 })
/** 区間の長さ。区間ごとに合う単位で出す(短い区間まで分で書くと 0.003min のように読めなくなる) */
const fmtDur = (ms: number) => {
  const u = durUnit(ms)
  return `${fmt(+(ms / u.ms).toFixed(u.ms === 1 ? 3 : 1))}${u.unit}`
}

/**
 * トレース(```trace)。1つのリクエストの区間を、時間の軸の上の横棒で並べる(入れ子は字下げ)。
 * slow の区間は赤くし、どこで時間を使っているかを一目で見せる。長さの数字は棒の右に出す
 */
export function Trace({ spans }: { spans: Span[] }) {
  const end = Math.max(...spans.map((s) => s.start + s.ms), 1)
  // 時間の軸は、全体の長さに合う1つの単位で切りのよい目盛りにする(分単位の遅延を 420000ms と並べると桁を読み違える)
  const axis = durUnit(end)
  const ts = ticks(0, end / axis.ms)
    .map((t) => t * axis.ms)
    .filter((t) => t <= end * 1.0001)
  // 時間の軸の右に、いちばん長い長さの数字の幅だけ余白を取る(割合で余白を取ると、狭い枠では右端の棒の数字が枠の外で切れる)。
  // 数字は棒の右に ml-2 で離して置くので、その分も足す。数字は桁をそろえる字形(tabular-nums)で描くので、測った幅より少し広がる分(rem(0.25))も足す
  const room = Math.max(...spans.map((s) => textWidth(fmtDur(s.ms), FONT.sm, 500))) + rem(0.75) + 2
  const pct = (v: number) => `calc((100% - ${room}px) * ${v / end})`
  // 目盛りの数字は、隣どうしが重ならない間隔のものだけ出す(比較の左右のような狭い枠では、全部出すと数字が重なって読めない)。線は全部引く
  const axisBox = useRef<HTMLDivElement>(null)
  const [axisW, setAxisW] = useState(0)
  useLayoutEffect(() => {
    const el = axisBox.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setAxisW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const label = (t: number) => `${fmt(+(t / axis.ms).toFixed(3))}${axis.unit}`
  const stepPx = ts.length > 1 ? ((axisW - room) * (ts[1] - ts[0])) / end : Infinity
  const every = axisW ? Math.max(1, Math.ceil((Math.max(...ts.map((t) => textWidth(label(t), FONT.fine, 400))) + rem(0.5)) / stepPx)) : 1
  // 枠が狭いとき(比較の左右・狭い画面)は、区間の名前を棒の上の行に置き、棒に枠の幅を全部使う
  // (名前と棒を横に並べたままだと、横にスクロールしないと棒が見えない)。
  // 名前の列は枠の 45% までにし、それより長い名前(76 字のパスなど)は列の中で折る。名前に合わせて列を広げると、棒の場所が
  // 押しつぶされて子の棒が点になり、どこが遅いかが読めなくなる
  return (
    <figure className={cn(panelClass, "@container/trace overflow-x-auto px-4 py-3")}>
      <FigureBar className={FIGURE_BAR} />
      <div className="grid min-w-[560px] grid-cols-[fit-content(45%)_minmax(0,1fr)] gap-x-4 text-sm @max-[35rem]/trace:min-w-0 @max-[35rem]/trace:grid-cols-[minmax(0,1fr)]">
        <div className="@max-[35rem]/trace:hidden" />
        <div ref={axisBox} className="relative mb-1 h-5 text-fine text-faint tabular-nums">
          {ts.map((t, k) =>
            k % every ? null : (
              <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pct(t) }}>
                {label(t)}
              </span>
            ),
          )}
        </div>
        {spans.map((s, i) => (
          <div key={i} data-span className="contents">
            <div
              data-span-name
              className={cn(
                "flex min-h-8 min-w-40 items-start py-1.5 leading-snug @max-[35rem]/trace:min-h-0 @max-[35rem]/trace:min-w-0 @max-[35rem]/trace:pt-1.5 @max-[35rem]/trace:pb-0",
                "text-ink",
              )}
              style={{ paddingLeft: `${s.depth * 1.25}rem` }}
            >
              {s.depth > 0 && (
                <span aria-hidden="true" className="mr-1.5 text-faint">
                  └
                </span>
              )}
              <span className="min-w-0 wrap-anywhere">{s.name}</span>
            </div>
            <div className="relative min-h-8 @max-[35rem]/trace:h-5 @max-[35rem]/trace:min-h-0">
              {ts.map((t) => (
                <span key={t} aria-hidden="true" className="absolute inset-y-0 w-px bg-grid" style={{ left: pct(t) }} />
              ))}
              <div className="absolute inset-y-0 flex items-center" style={{ left: pct(s.start), width: pct(Math.max(s.ms, end / 400)) }}>
                {/* 棒は墨(主色)で、遅い区間だけ障害の赤にする。名前は赤くしない(名前の列に赤い字が混ざると、失敗した区間に読める)。赤は棒と長さの数だけ */}
                <span className={cn("h-3.5 w-full rounded-sm", s.slow ? "bg-err" : "bg-ink/70")} />
              </div>
              <span
                data-span-ms
                className={cn("absolute top-1/2 ml-2 -translate-y-1/2 text-xs whitespace-nowrap tabular-nums", s.slow ? "font-medium text-err" : "text-muted-foreground")}
                style={{ left: pct(s.start + s.ms) }}
              >
                {fmtDur(s.ms)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </figure>
  )
}
