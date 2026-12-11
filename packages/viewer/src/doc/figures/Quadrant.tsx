import { panelClass } from "../../components/parts"
import type { Figure } from "@shinaps/devview-schema"
import { useRef } from "react"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { cssWidth, FONT, rem, useFontsVersion } from "../../lib/measure"
import { color, hits, LINE, linesWidth, useWidth, wrapLabel, type Box } from "./common"

type Q = Extract<Figure, { kind: "quadrant" }>
type Corner = "tl" | "tr" | "bl" | "br"

/** 点の半径。縁取り(STROKE)は点が重なったときの区切り */
const DOT = 5
const STROKE = 1.5
/** 点の縁からラベルまでの間 */
const LABEL_GAP = 5
/** ラベルどうし・ラベルと点・軸の句の最小のあき。縦に 4px より近いと、2つのラベルが2行の1つのラベルに読める */
const CLEAR = 4
/** 値の 0・1 を描画域の端から内側へ寄せる幅。端の点とそのラベルが、上下の帯や図の端に付かないように */
const INSET = 16
/** 上下の帯(象限の名前と縦の軸の句)と描画域の間 */
const BAND_GAP = rem(0.75)
/** 描画域の縦と横の比。大きく見る画面と画像でも同じ比で描く(どこで見ても同じ形にする) */
const RATIO = 0.5
/** 軸の名前と端の言葉の間 */
const PHRASE_GAP = 4
/** 象限の名前と軸の句の間(上下の帯の中で、横に並ぶ3つがくっつかないように) */
const NAME_GAP = rem(1)
/** 枠の余白(p-4)と線の幅。大きく見る画面で、描画域の高さから図の幅を決めるのに使う */
const FRAME_PAD = rem(1) * 2 + 2

/** 1行のラベルの文字の真ん中から、アルファベットのベースラインまで(16px・13px の日本語で、字面が行の真ん中に来る位置) */
const baseline = (lineTop: number, size: number) => lineTop + LINE / 2 + size * 0.36

const quadrantOf = (p: { x: number; y: number }): Corner => (p.y >= 0.5 ? (p.x >= 0.5 ? "tr" : "tl") : p.x >= 0.5 ? "br" : "bl")

type Cand = { b: Box; leader?: { x1: number; y1: number; x2: number; y2: number } }

/**
 * 点のラベルを置く。置く場所の決まりを読み手が覚えられるよう、候補は次の順だけにする。
 * 1. 点のすぐ右・すぐ左(縦は点の真ん中に揃える)・すぐ上・すぐ下
 * 2. 横へ離す(点の縦の真ん中のまま右、次に左へずらし、点の縁からラベルへ水平の短い線を引く)
 * 3. 縦へ離す(点の真上・真下へずらし、垂直の短い線を引く)
 * どれも、点のある象限の中に収まり(区切りの線をまたぐと、どちらの象限の案か読み違える)、ほかのラベル・点・軸の句と CLEAR 以上あく所に限る。
 * 斜めの線は引かない(角に詰まった点から斜めに伸びた線は、どの点の線か読みにくい)。
 * どこにも置けないとき(1つの象限に点を詰め込みすぎたとき)は、試した候補のうち重なる相手のいちばん少ない所に置く。
 * ラベルを省いたり「…」で縮めたりはしない: 名前の出ない点は何の案か分からず、図の意味がなくなる。重なりは書き手が点を減らす・分けるきっかけとして見えるほうがよい
 */
function placeLabels(pts: { cx: number; cy: number; w: number; h: number; area: Box }[], fixed: Box[]) {
  const dots = pts.map((p) => ({ x: p.cx - DOT - STROKE, y: p.cy - DOT - STROKE, w: (DOT + STROKE) * 2, h: (DOT + STROKE) * 2 }))
  const within = (b: Box, a: Box) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h
  // 線は細い箱として確かめる
  const lineBox = (l: NonNullable<Cand["leader"]>): Box => ({ x: Math.min(l.x1, l.x2), y: Math.min(l.y1, l.y2), w: Math.abs(l.x2 - l.x1), h: Math.abs(l.y2 - l.y1) })
  const candidates = (p: (typeof pts)[number]) => {
    const r = DOT + LABEL_GAP
    // 上下に置くラベルは点の真上・真下を中心にし、象限の端や区切りの線にかかるときだけ象限の中へ寄せる(点が区切りの線の近くにあっても上下に置けるように)
    // 密集して真上がふさがるときは、点から右へ伸ばす・左へ伸ばす向きも試す(どれもラベルの下に点が来るので、垂直の線が届く)
    const clampX = (x: number) => Math.max(p.area.x, Math.min(x, p.area.x + p.area.w - p.w))
    const xs = [...new Set([p.cx - p.w / 2, p.cx - DOT, p.cx + DOT - p.w].map(clampX))]
    const cands: Cand[] = [
      { b: { x: p.cx + r, y: p.cy - p.h / 2, w: p.w, h: p.h } },
      { b: { x: p.cx - r - p.w, y: p.cy - p.h / 2, w: p.w, h: p.h } },
      { b: { x: xs[0], y: p.cy - r - p.h, w: p.w, h: p.h } },
      { b: { x: xs[0], y: p.cy + r, w: p.w, h: p.h } },
    ]
    const step = rem(0.5)
    for (const side of [1, -1])
      for (let d = r + step; d <= p.area.w; d += step) {
        const x = side > 0 ? p.cx + d : p.cx - d - p.w
        cands.push({ b: { x, y: p.cy - p.h / 2, w: p.w, h: p.h }, leader: { x1: p.cx + side * (DOT + STROKE), y1: p.cy, x2: side > 0 ? x - 2 : x + p.w + 2, y2: p.cy } })
      }
    for (const side of [-1, 1])
      for (let d = r + LINE / 2; d <= p.area.h; d += LINE / 2) {
        const y = side < 0 ? p.cy - d - p.h : p.cy + d
        for (const x of xs) cands.push({ b: { x, y, w: p.w, h: p.h }, leader: { x1: p.cx, y1: p.cy + side * (DOT + STROKE), x2: p.cx, y2: side < 0 ? y + p.h + 2 : y - 2 } })
      }
    return cands.filter((c) => within(c.b, p.area))
  }
  const all = pts.map(candidates)
  /** order の順に1つずつ置く。置けなかった(どこかに重なった)点の番号も返す */
  const run = (order: number[]) => {
    const out: Cand[] = []
    const taken: Box[] = [...fixed]
    const stuck: number[] = []
    for (const i of order) {
      const others = [...taken, ...dots.filter((_, j) => j !== i)]
      const cost = (c: Cand) => {
        const lb = c.leader && lineBox(c.leader)
        // 線もほかのラベル・点・線をまたがない(線どうしが交わると、どの点の線か追えない)
        return others.filter((o) => hits(c.b, o, CLEAR) || (lb && hits(lb, o, 1))).length
      }
      let best: { c: Cand; n: number } | undefined
      for (const c of all[i]) {
        const n = cost(c)
        if (!best || n < best.n) best = { c, n }
        if (!n) break
      }
      // 象限に入る候補がない(ラベルが象限より大きい)ことは、ラベルを象限より狭く折るので起きないが、念のため点の右に置く
      const c = best?.c ?? { b: { x: pts[i].cx + DOT + LABEL_GAP, y: pts[i].cy - pts[i].h / 2, w: pts[i].w, h: pts[i].h } }
      if (best?.n) stuck.push(i)
      out[i] = c
      taken.push(c.b)
      if (c.leader) taken.push(lineBox(c.leader))
    }
    return { out, stuck }
  }
  // 先に置いたラベルが後の点の置き場をふさぐことがある。いくつかの並び(書いた順・逆順・上から・左から)で置き、置けなかった点を先頭に回して置き直し、
  // 置けない点がいちばん少なく、その中で線の長さの合計がいちばん短い(ラベルが点のそばにある)ものを使う
  const len = (r: ReturnType<typeof run>) => r.out.reduce((t, c) => t + (c.leader ? Math.abs(c.leader.x2 - c.leader.x1) + Math.abs(c.leader.y2 - c.leader.y1) : 0), 0)
  const score = (r: ReturnType<typeof run>) => r.stuck.length * 1e6 + len(r)
  const ids = pts.map((_, i) => i)
  let best = run(ids)
  for (const start of [ids, [...ids].reverse(), [...ids].sort((i, j) => pts[i].cy - pts[j].cy), [...ids].sort((i, j) => pts[i].cx - pts[j].cx)]) {
    let order = start
    let r = run(order)
    for (let k = 0; ; k++) {
      if (score(r) < score(best)) best = r
      if (!r.stuck.length || k >= 4) break
      order = [...r.stuck, ...order.filter((i) => !r.stuck.includes(i))]
      r = run(order)
    }
  }
  return best.out
}

/**
 * 象限図(```quadrant)。2つの軸で4つの象限に分け、案を点で置く。効果と工数のような優先度づけに使う。
 *
 * 形の理由:
 * - 区切りは描画域の端から端までの十字の線だけ。描画域の枠と象限の網は描かない(外の枠の中にもう1つ枠を作ると「枠の中の枠」になり、
 *   網は意味の正反対な2つの象限(すぐやる・やらない)を同じ色にして仲間に見せ、目が点より先に灰色の面へ行く)。十字は唯一の軸なので、線の中でいちばん濃い faint で引く
 * - 象限の名前は描画域の外、上下の帯の外側の端に固定する(左上の象限の名前は上の帯の左端)。点とは別の帯なので、点や点のラベルとぶつからず、ずらす必要がない
 *   (中に置いて点に合わせてずらすと、置き場所の決まりが読めず、点のラベルと上下に並んで1つのラベルに読める)
 * - 縦の軸は、軸の名前と端の言葉を1つの句(「効果 高い」)にして、上下の帯の真ん中(縦の線の端の真上・真下)に置く。横の軸の句(「工数 小さい」)は横の線のすぐ下の両端に置く。
 *   名前と言葉を離して置くと、3つで1つの軸だと読みにくい。縦書きにもしない(長い軸の名前が縦の棒になる)
 * - 文字は3段: 象限の名前(600)・点のラベル(500)は本文と同じ 1rem、軸の句は図の目盛りと同じ text-fine。
 *   文字は 1rem を最小にする決まり(styles.css)があるので、名前とラベルは大きさでなく太さと置き場(帯と描画域)で分ける
 * - 点の位置の値(0〜1)は出さない(吹き出しもない)。値は書き手が決めた相対の位置で、読み手の判断材料にならない。位置は図そのものが見せている
 */
export function Quadrant({ f }: { f: Q }) {
  useFontsVersion()
  const overlay = useOverlayHeight()
  const ref = useRef<HTMLDivElement>(null)
  const W = useWidth(ref)

  // 上下の帯: 外側の端に象限の名前、真ん中に縦の軸の句。名前は句とくっつかない幅で折る(省かない)
  const phrase = (name: string, end: string) => ({ name, end, w: cssWidth(name, FONT.fine, 600) + PHRASE_GAP + cssWidth(end, FONT.fine, 400) })
  const topPhrase = phrase(f.y.name, f.y.high)
  const bottomPhrase = phrase(f.y.name, f.y.low)
  const nameLines = (k: Corner, mid: number) => (f.corners[k] ? wrapLabel(f.corners[k], Math.max(rem(4), (W - mid) / 2 - NAME_GAP), FONT.sm, 600, true) : [])
  const names = {
    tl: nameLines("tl", topPhrase.w),
    tr: nameLines("tr", topPhrase.w),
    bl: nameLines("bl", bottomPhrase.w),
    br: nameLines("br", bottomPhrase.w),
  }
  const topH = Math.max(1, names.tl.length, names.tr.length) * LINE
  const bottomH = Math.max(1, names.bl.length, names.br.length) * LINE

  // 大きく見る画面では、高さに入るよう幅を絞る(縦横の比は本文と同じ)。帯は1行として見積もる(折り返しで幅が変わり、測り直しがくり返さないように)
  const fitW = overlay === null ? null : Math.max(rem(20), (overlay - FRAME_PAD - LINE * 2 - BAND_GAP * 2) / RATIO)
  const plotH = Math.max(rem(16), W * RATIO)
  const plotTop = topH + BAND_GAP
  const midY = plotTop + plotH / 2
  const H = plotTop + plotH + BAND_GAP + bottomH

  const X = (v: number) => INSET + v * (W - INSET * 2)
  const Y = (v: number) => plotTop + INSET + (1 - v) * (plotH - INSET * 2)

  // 横の軸の句: 横の線のすぐ下の両端。点のラベルはこれも避ける
  const xLow = phrase(f.x.name, f.x.low)
  const xHigh = phrase(f.x.name, f.x.high)
  const xTop = midY + rem(0.25)
  const axisBoxes: Box[] = [
    { x: 0, y: xTop, w: xLow.w, h: LINE },
    { x: W - xHigh.w, y: xTop, w: xHigh.w, h: LINE },
  ]

  // 象限の箱(ラベルが区切りの線に付かないよう、線から CLEAR 離す)
  const half = { w: W / 2 - CLEAR, h: plotH / 2 - CLEAR }
  const areas: Record<Corner, Box> = {
    tl: { x: 0, y: plotTop, ...half },
    tr: { x: W / 2 + CLEAR, y: plotTop, ...half },
    bl: { x: 0, y: midY + CLEAR, ...half },
    br: { x: W / 2 + CLEAR, y: midY + CLEAR, ...half },
  }
  // ラベルは象限の幅の 3/4 まで(右にも左にも置けない幅だと、上下か離れた所にしか置けない)
  const labelMax = Math.max(rem(6), (W / 2) * 0.75)
  const pts = f.points.map((p) => {
    const lines = wrapLabel(p.name, labelMax, FONT.sm, 500, true)
    return { ...p, lines, q: quadrantOf(p), cx: X(p.x), cy: Y(p.y), w: linesWidth(lines, FONT.sm, 500), h: lines.length * LINE }
  })
  const placed = placeLabels(
    pts.map((p) => ({ cx: p.cx, cy: p.cy, w: p.w, h: p.h, area: areas[p.q] })),
    axisBoxes,
  )

  // 読み上げ: 図は1枚の絵として読ませ、象限ごとの案の名前を言葉で渡す(点の位置は目でしか追えないため)
  const spoken = (["tl", "tr", "bl", "br"] as const)
    .map((k) => {
      const inK = pts.filter((p) => p.q === k).map((p) => p.name)
      return inK.length ? `${f.corners[k] || { tl: "左上", tr: "右上", bl: "左下", br: "右下" }[k]}: ${inK.join("、")}` : ""
    })
    .filter(Boolean)
    .join("。")

  const topBase = baseline(topH - LINE, FONT.sm)
  const bottomTop = plotTop + plotH + BAND_GAP
  const bottomBase = baseline(bottomTop, FONT.sm)
  // 帯の中の3つ(左の名前・軸の句・右の名前)は同じベースラインに揃える。名前が折れて2行以上になるときは、描画域に近い行
  // (上の帯は最後の行、下の帯は最初の行)で揃える。軸の句は縦の線の端を名指すので、線に近い所に置きたいため
  const nameText = (k: Corner) => {
    const lines = names[k]
    if (!lines.length) return null
    const right = k.endsWith("r")
    const top = k.startsWith("t")
    const y0 = top ? topBase - (lines.length - 1) * LINE : bottomBase
    return (
      <text key={k} data-quadrant-name={k} x={right ? W : 0} y={y0} textAnchor={right ? "end" : "start"} className="fill-ink text-sm font-semibold">
        {lines.map((l, i) => (
          <tspan key={i} x={right ? W : 0} dy={i ? LINE : 0}>
            {l}
          </tspan>
        ))}
      </text>
    )
  }
  const phraseText = (p: ReturnType<typeof phrase>, x: number, y: number, anchor: "start" | "middle" | "end", axis: string) => (
    <text data-quadrant-axis={axis} x={x} y={y} textAnchor={anchor} className="text-fine">
      <tspan className="fill-muted-foreground font-semibold">{p.name}</tspan>
      <tspan dx={PHRASE_GAP} className="fill-faint">
        {p.end}
      </tspan>
    </text>
  )

  return (
    <figure data-figure="quadrant" className={cn(panelClass, "mx-auto p-4")} style={fitW === null ? undefined : { maxWidth: fitW + FRAME_PAD }}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={ref}>
        <svg width={W} height={H} role="img" aria-label={`${f.y.name}と${f.x.name}の象限図。${spoken}`} className="block">
          <g data-quadrant-plot className="stroke-faint">
            <line x1={W / 2} x2={W / 2} y1={plotTop} y2={plotTop + plotH} />
            <line x1={0} x2={W} y1={midY} y2={midY} />
          </g>
          {phraseText(topPhrase, W / 2, baseline(topH - LINE, FONT.sm), "middle", "y-high")}
          {phraseText(bottomPhrase, W / 2, bottomBase, "middle", "y-low")}
          {phraseText(xLow, 0, baseline(xTop, FONT.fine), "start", "x-low")}
          {phraseText(xHigh, W, baseline(xTop, FONT.fine), "end", "x-high")}
          {(["tl", "tr", "bl", "br"] as const).map(nameText)}
          {pts.map((p, i) => {
            const l = placed[i].leader
            return l ? <line key={`l${i}`} data-quadrant-leader={p.name} {...l} className="stroke-faint" strokeWidth={1} /> : null
          })}
          {pts.map((p, i) => (
            <circle key={`d${i}`} data-quadrant-point={p.name} cx={p.cx} cy={p.cy} r={DOT} fill={color(0)} className="stroke-panel" strokeWidth={STROKE} />
          ))}
          {pts.map((p, i) => {
            const b = placed[i].b
            return (
              <text key={`t${i}`} data-quadrant-label={p.name} x={b.x} y={baseline(b.y, FONT.sm)} className="fill-ink text-sm font-medium">
                {p.lines.map((l, j) => (
                  <tspan key={j} x={b.x} dy={j ? LINE : 0}>
                    {l}
                  </tspan>
                ))}
              </text>
            )
          })}
        </svg>
      </div>
    </figure>
  )
}
