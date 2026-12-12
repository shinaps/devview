import { panelClass } from "../../components/parts"
import { pieSlices, type Figure } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { useRef, useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion, useBoxWidth } from "../../lib/measure"
import { color, LINE, Lines, NEUTRAL, ValueTable, withUnit, wrapLabel } from "./common"

type P = Extract<Figure, { kind: "pie" }>

/** 円の半径の上限と下限。ラベルの列の幅を先に取り、残りで円を大きくする */
const R_MAX = rem(8)
const R_MIN = rem(4.5)
/** 円の縁からラベルまでの引き出し線の長さ。折れ目(KNEE)から先は、ずらしたラベルへの縦の道を並べる幅になる */
const LEAD = rem(1.5)
/** 円の縁から引き出し線の折れ目までの長さ */
const KNEE = rem(0.25)
/** 引き出し線の縦の道どうしの間(px)。これより詰まると、平行に並ぶ線がどの区切りのものか追えない */
const LANE_GAP = 6
/** ドーナツの穴の半径(外の半径との比) */
const HOLE = 0.58

const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => [cx + r * Math.sin(a0), cy - r * Math.cos(a0), cx + r * Math.sin(a1), cy - r * Math.cos(a1)]

/**
 * 割合(```pie、```pie donut)。12時から時計回りに、書いた順で区切る。区切りは6つまでにし、超えた分は小さい方から「その他」にまとめる
 * (細い区切りは角度で比べられず、色も尽きる)。各区切りの外に名前・割合・値のラベルを引き出す(名前はラベルにあるので凡例は出さない)。
 * ラベルは左右の列に分け、縦に重ならないようずらす。ずらしたラベルへの引き出し線が円の上を通るときは、円の外の縦の道を通して引く。
 * 割合の小数の桁は図の中でそろえる(2% 未満の区切りがあれば全部を小数1桁に)。指を置くとその区切りを強調する(ほかを薄くする)
 */
export function Pie({ f }: { f: P }) {
  useFontsVersion()
  const box = useRef<HTMLDivElement>(null)
  const W = useBoxWidth(box, 240)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<number | null>(null)
  const slices = pieSlices(f.slices)
  // まとめた「その他」は灰にする(系列の色を付けると、ほかの区切りの色と近くなり、同じ仲間に読める)
  const other = (s: (typeof slices)[number]) => ("merged" in s && !!s.merged) || s.name === "その他"
  const fillOf = (i: number) => (other(slices[i]) ? NEUTRAL : color(i))
  // 割合で書いたドーナツは、穴に出す合計がないので穴を空けない(空の穴は飾り)
  const donut = f.donut && !f.percent
  const total = slices.reduce((a, s) => a + s.value, 0)
  /** 引き出し線の長さ lead で、円の大きさ・ラベルの位置・引き出し線の道を決める */
  const layout = (lead: number) => {
    // ラベルの列の幅。左右に1列ずつ取り、残りを円にする。狭い枠では円を下限まで小さくし、ラベルを折る
    const colMax = rem(11)
    const side = 2 * (lead + rem(0.75))
    // とても狭い枠(比較の片側など)では、ラベルの列を 5rem 残すために円を下限より小さくする(ラベルを枠の外に出さない)
    const r0 = Math.min(Math.max(R_MIN, Math.min(R_MAX, (W - side - 2 * colMax) / 2)), Math.max(rem(3), (W - side - 2 * rem(5)) / 2))
    const r = overlay === null ? r0 : Math.max(r0, Math.min((overlay - rem(8)) / 2, (W - 2 * colMax) / 2 - lead * 2))
    const col = (W - 2 * r - side) / 2
    const cx = W / 2
    // 区切りの始まりの角度は、それより前の区切りの量の和から(12時が 0、時計回り)
    // 割合の小数の桁は全部の区切りでそろえる(8% と 5.7% のように混ぜない)。整数では見分けられない小さい区切り(2% 未満。0.7% と 1.1% がどちらも 1% になる)があるときだけ小数1桁
    const digits = slices.some((x) => x.value / total < 0.002) ? 2 : slices.some((x) => x.value / total < 0.02) ? 1 : 0
    const pct = (q: number) => `${(q * 100).toFixed(digits)}%`
    const starts = slices.map((_, i) => (slices.slice(0, i).reduce((acc, s) => acc + s.value, 0) / total) * Math.PI * 2)
    const parts = slices.map((s, i) => {
      const a0 = starts[i]
      const a1 = a0 + (s.value / total) * Math.PI * 2
      const mid = (a0 + a1) / 2
      // まとめた「その他」には、まとめた名前を添える(凡例を出さないので、ラベルで何をまとめたかを読ませる)
      const name = wrapLabel("merged" in s && s.merged ? `${s.name}(${s.merged.join("・")})` : s.name, col, FONT.sm, 500)
      // % で書いた割合は、書いた値をそのまま出す(量から計算した割合と同じ数を2回並べない)
      const detail = f.percent ? withUnit(s.value, "%") : `${pct(s.value / total)} · ${withUnit(s.value, f.unit)}`
      // 割合と値は数の途中で折らず、入らなければ「 · 」の所で割合と値の2行に分ける(「300万/円」のように数と単位が離れないように)
      const parts2 = wrapLabel(detail, col, FONT.sm, 400).length > 1 ? detail.split(" · ") : [detail]
      const lines = [...name, ...parts2]
      return { ...s, title: s.name, i, a0, a1, mid, name, lines, nameLines: name.length, right: Math.sin(mid) >= 0 }
    })
    // ラベルの縦の位置: 区切りの真ん中の角度の高さに置き、同じ側で重なるものは下へずらす。下にはみ出したら上へ戻す
    const GAP = rem(0.375)
    const place = (half: typeof parts) => [...half].sort((p, q) => -Math.cos(p.mid) - -Math.cos(q.mid)).map((p) => ({ p, h: p.lines.length * LINE, y: 0 }))
    const sides = [place(parts.filter((p) => p.right)), place(parts.filter((p) => !p.right))]
    const need = Math.max(...sides.map((s) => s.reduce((acc, x) => acc + x.h + GAP, 0)))
    const H = Math.max(2 * r + rem(2), need + rem(1))
    const cy = H / 2
    for (const items of sides) {
      let floor = 0
      for (const x of items) {
        const want = cy - (r + KNEE) * Math.cos(x.p.mid) - x.h / 2
        x.y = Math.max(floor, want)
        floor = x.y + x.h + GAP
      }
      let ceil = H
      for (const x of [...items].reverse()) {
        x.y = Math.min(x.y, ceil - x.h)
        ceil = x.y - GAP
      }
    }
    const labels = sides.flat()
    // 引き出し線: 区切りの縁 → 縁の少し外(折れ目) → ラベルの高さまで縦の道 → ラベル。ずらしていないラベルは折れ目から水平にまっすぐ引く。
    // ずらしたラベルへの線は、円とラベルの列の間の縦の道を通す。線どうしが交差しないよう、道は次の順で外から内へ割り当てる:
    // 下へずらしたラベルは上のものほど外の道、上へずらしたラベルは下のものほど外の道(外の道の線の縦の部分を、内の道の線の水平の部分がまたがない)
    const knee = (p: (typeof parts)[number]) => arc(cx, cy, r + KNEE, p.mid, p.mid)
    const endX = (p: (typeof parts)[number]) => (p.right ? cx + r + lead : cx - r - lead)
    const route = new Map<number, number[][]>()
    let most = 0
    for (const items of sides) {
      const moved = items.filter(({ p, y, h }) => Math.abs(y + h / 2 - knee(p)[1]) > 0.5)
      const down = moved.filter(({ p, y, h }) => y + h / 2 > knee(p)[1])
      const up = moved.filter(({ p, y, h }) => y + h / 2 < knee(p)[1]).reverse()
      const lanes = [...down, ...up]
      // 道は折れ目より外、ラベルの手前に並べる(折れ目より内の道があると、9時・3時の近くの区切りでは折れ目から内へ戻って順が崩れる)。
      // 道の間は LANE_GAP(線どうしを見分けられる間)。足りなければ呼ぶ側が引き出し線を長くして作り直す
      most = Math.max(most, lanes.length)
      // 水平の線(折れ目の高さ)も LANE_GAP 離す。隣り合う小さい区切り(12時の近くの S3・開発環境・その他)の折れ目は 1px ほどしか違わず、
      // 水平の線が詰まって並ぶと、どの線がどの区切りか追えない。線が交差しない順(下へずらしたものは外の道ほど上、上へずらしたものは外の道ほど下)を保ち、
      // 折れ目を引き出し線の向きに沿って円から遠ざける向き(負でない伸び)で離せる方を選ぶ
      const nat = lanes.map(({ p }) => knee(p)[1])
      const isDown = (j: number) => down.includes(lanes[j])
      const spread = (fromOuter: boolean) => {
        const ky = [...nat]
        const order = lanes.map((_, j) => j)
        if (!fromOuter) order.reverse()
        for (let t = 1; t < order.length; t++) {
          const j = order[t]
          const k = order[t - 1]
          if (isDown(j) !== isDown(k)) continue
          // 外の道 o と内の道 i の高さの差: 下へずらしたものは ky[i] - ky[o] >= GAP、上へずらしたものは ky[o] - ky[i] >= GAP
          const sign = isDown(j) ? 1 : -1
          const o = fromOuter ? k : j
          const i = fromOuter ? j : k
          if (fromOuter) ky[i] = sign > 0 ? Math.max(ky[i], ky[o] + LANE_GAP) : Math.min(ky[i], ky[o] - LANE_GAP)
          else ky[o] = sign > 0 ? Math.min(ky[o], ky[i] - LANE_GAP) : Math.max(ky[o], ky[i] + LANE_GAP)
        }
        // 折れ目を ky の高さに置くための、引き出し線の向きに沿った伸び(負なら円の内へ戻る)
        const grow = ky.map((y, j) => {
          const c = -Math.cos(lanes[j].p.mid)
          return Math.abs(c) < 0.05 ? (Math.abs(y - nat[j]) < 0.5 ? 0 : -Infinity) : (y - cy) / c - (r + KNEE)
        })
        return { ky, grow, bad: grow.filter((g) => g < -0.5).length, cost: grow.reduce((acc, g) => acc + Math.abs(g), 0) }
      }
      const [best] = [spread(false), spread(true)].sort((p, q) => p.bad - q.bad || p.cost - q.cost)
      lanes.forEach(({ p, y, h }, j) => {
        const off = r + lead - 2 - j * LANE_GAP
        const lx = p.right ? cx + off : cx - off
        // 円の内へ戻る伸びは取らず、折れ目は道の手前で止める
        const g = Math.max(0, Math.min(best.grow[j], (off - r - KNEE - 2) / Math.max(0.2, Math.abs(Math.sin(p.mid)))))
        const [kx, ky] = arc(cx, cy, r + KNEE + g, p.mid, p.mid)
        route.set(p.i, [
          [kx, ky],
          [lx, ky],
          [lx, y + h / 2],
        ])
      })
    }
    return { r, col, cx, parts, H, cy, labels, knee, endX, route, most, lead, pct }
  }
  // 道の数に対して引き出し線が短く、道の間が LANE_GAP を割るときは、要る長さで作り直す
  const first = layout(LEAD)
  const { r, cx, parts, H, cy, labels, knee, endX, route, lead, pct } = first.most * LANE_GAP + KNEE + 6 <= LEAD ? first : layout(first.most * LANE_GAP + KNEE + 6)
  const hole = donut ? r * HOLE : 0
  const path = (p: (typeof parts)[number], rr: number) => {
    if (slices.length === 1) {
      // 1つだけなら円そのもの(弧の始まりと終わりが同じ点になり、描けないため)
      return hole
        ? `M${cx},${cy - rr}A${rr},${rr} 0 1 1 ${cx - 0.01},${cy - rr}ZM${cx},${cy - hole}A${hole},${hole} 0 1 0 ${cx + 0.01},${cy - hole}Z`
        : `M${cx},${cy - rr}A${rr},${rr} 0 1 1 ${cx - 0.01},${cy - rr}Z`
    }
    const big = p.a1 - p.a0 > Math.PI ? 1 : 0
    const [x0, y0, x1, y1] = arc(cx, cy, rr, p.a0, p.a1)
    if (!hole) return `M${cx},${cy}L${x0},${y0}A${rr},${rr} 0 ${big} 1 ${x1},${y1}Z`
    const [i0, j0, i1, j1] = arc(cx, cy, hole, p.a0, p.a1)
    return `M${x0},${y0}A${rr},${rr} 0 ${big} 1 ${x1},${y1}L${i1},${j1}A${hole},${hole} 0 ${big} 0 ${i0},${j0}Z`
  }
  return (
    <figure data-figure="pie" data-pie-total={total} className={cn(panelClass, "px-4 pt-3 pb-2")}>
      <FigureBar className={FIGURE_BAR} />
      {/* 見出しは折れ線の頭と同じ形・大きさ(「単位 万円」と何の値か)にそろえる */}
      {(f.title || (f.unit && !f.percent)) && (
        <div data-pie-title className="mb-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          {f.unit && !f.percent && (
            <span data-chart-unit className="text-faint">
              単位 {f.unit}
            </span>
          )}
          {f.title && <span className="font-medium">{f.title}</span>}
        </div>
      )}
      <div ref={box} className="relative" onPointerLeave={() => setHot(null)}>
        <svg
          width={W}
          height={H}
          role="img"
          aria-label={`${f.title ? `${f.title}の` : ""}${donut ? "ドーナツ" : "円"}グラフ`}
          data-pie-circle={`${cx},${cy},${r}`}
          className="block"
        >
          {parts.map((p) => (
            <path
              key={p.i}
              data-pie-slice={p.title}
              data-value={p.value}
              data-a0={p.a0}
              data-a1={p.a1}
              d={path(p, hot === p.i ? r + 3 : r)}
              fill={fillOf(p.i)}
              // 指を置いた区切りを、ほかを薄くして強調する(値はどの区切りにもラベルで出ているので、同じ文の吹き出しは出さない)
              fillOpacity={hot !== null && hot !== p.i ? 0.35 : 1}
              className="stroke-panel"
              strokeWidth={2}
              strokeLinejoin="round"
              onPointerEnter={() => setHot(p.i)}
            />
          ))}
          {donut && (
            <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className="fill-ink text-sm font-semibold tabular-nums">
              {withUnit(total, f.unit)}
            </text>
          )}
          {labels.map(({ p, y, h }) => {
            const [ex, ey] = arc(cx, cy, r, p.mid, p.mid)
            const tx = p.right ? cx + r + lead + rem(0.25) : cx - r - lead - rem(0.25)
            const ly = y + h / 2
            const pts = [[ex, ey], ...(route.get(p.i) ?? [knee(p)]), [endX(p), ly]]
            return (
              <g key={p.i}>
                <polyline data-pie-leader={p.title} points={pts.map((q) => q.join(",")).join(" ")} fill="none" className="stroke-faint" strokeWidth={1} />
                <g data-pie-label={p.title}>
                  <Lines lines={p.lines.slice(0, p.nameLines)} x={tx} y={y + LINE / 2} anchor={p.right ? "start" : "end"} className="fill-ink text-sm font-medium" />
                  <Lines
                    lines={p.lines.slice(p.nameLines)}
                    x={tx}
                    y={y + LINE / 2 + p.nameLines * LINE}
                    anchor={p.right ? "start" : "end"}
                    className="fill-muted-foreground text-sm tabular-nums"
                  />
                </g>
              </g>
            )
          })}
        </svg>
      </div>
      <ValueTable
        caption={`${f.title ? `${f.title}の` : ""}内訳`}
        head={["区切り", "値", "割合"]}
        rows={parts.map((p) => [p.title, withUnit(p.value, f.percent ? "%" : f.unit), pct(p.value / total)])}
      />
    </figure>
  )
}
