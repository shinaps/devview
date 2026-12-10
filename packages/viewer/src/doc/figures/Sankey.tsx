import { sankeyLabel, sankeyLayers, type Figure } from "@shinaps/devview-schema"
import { useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion } from "../../lib/measure"
import { FRAME, LINE, Lines, linesWidth, NEUTRAL, pct, Tip, TipRow, useNameColor, useTip, useWidth, withUnit, wrapLabel } from "./common"

type S = Extract<Figure, { kind: "sankey" }>

/** 節の棒の幅と、ラベルと棒の間 */
const NODE_W = rem(0.75)
const LABEL_PAD = rem(0.375)
/** 同じ列の節どうしの間。ラベルの高さより狭くはしない(下で節ごとの枠をラベルの高さ以上にとる) */
const NODE_GAP = rem(0.75)

/**
 * 色で分ける区分の列: 節が2つ以上ある一番左の列(左端が「請求」1つだけなら、その次の「本番・検証」のような内訳の列)。
 * 区分の節ごとに系列の色を順に付け、それより右の帯と節は元の区分の色、左の帯と節は行き先の区分の色にする(いくつもの区分が混ざる節は中立の色)
 */
export function sankeyCategoryCol(nodes: string[], layer: Map<string, number>) {
  const cols = Math.max(0, ...nodes.map((n) => layer.get(n)!)) + 1
  for (let c = 0; c < cols; c++) if (nodes.filter((n) => layer.get(n) === c).length > 1) return c
  return 0
}

/**
 * サンキー(```sankey)。「元 | 先 | 量」の流れを、左から右への帯で描く。帯の太さと節の棒の高さは量に比例させる(全部の列で同じ比)。
 * 列は、元のない節を左端、行き先のない節を右端にそろえ、間は元の列の次。列の中の並びは、元の高さの重み付きの平均で並べ替えて交差を減らす。
 * ラベル(名前と量)はすべて棒の右に置く(右端の列の分は右の余白を取る)。左右の列のラベルが同じ隙間に入って重ならないように。
 * 同じ列の中では、節ごとにラベルの高さ以上の枠をとるので、細い節が続いてもラベルは重ならない。
 * 帯と棒に指を置くと、量と、元から出る量の中の割合が出る
 */
export function Sankey({ f }: { f: S }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<string | null>(null)
  const nameColor = useNameColor()
  const { nodes, layer, kept } = sankeyLayers(f.links)
  // 「本番/計算」は図には「計算」と出す(同じ名前の別の節)
  const shown = (n: string) => sankeyLabel(n, nodes)
  const cols = Math.max(...nodes.map((n) => layer.get(n)!)) + 1
  const ins = (n: string) => kept.filter((l) => l.to === n).reduce((a, l) => a + l.value, 0)
  const outs = (n: string) => kept.filter((l) => l.from === n).reduce((a, l) => a + l.value, 0)
  const val = (n: string) => Math.max(ins(n), outs(n))
  // ラベルの幅: 列の間から棒とラベルの余白を引いた幅。右端の列のラベルは右の余白に入れる(余白は幅の1/4まで)
  const labelText = (n: string) => [shown(n), withUnit(val(n), f.unit)]
  const lastNodes = nodes.filter((n) => layer.get(n) === cols - 1)
  const wide = (n: string) => linesWidth(labelText(n), FONT.sm, 500)
  const right = Math.min(Math.max(rem(4), ...lastNodes.map(wide)) + LABEL_PAD, W / 4)
  const step = cols > 1 ? (W - right - NODE_W) / (cols - 1) : 0
  const labelMax = Math.max(rem(4), (cols > 1 ? step - NODE_W : right) - LABEL_PAD * 2)
  const lastMax = right - LABEL_PAD
  const label = (n: string) => {
    const max = layer.get(n) === cols - 1 ? lastMax : labelMax
    const name = wrapLabel(shown(n), max, FONT.sm, 500)
    return { name, value: wrapLabel(withUnit(val(n), f.unit), max, FONT.sm, 400) }
  }
  const labelOf = new Map(nodes.map((n) => [n, label(n)]))
  const lh = (n: string) => (labelOf.get(n)!.name.length + labelOf.get(n)!.value.length) * LINE
  // 列ごとの節。最初は書いた順、そのあと左の元の高さの平均で2回並べ替える
  const byCol = [...Array(cols).keys()].map((c) => nodes.filter((n) => layer.get(n) === c))
  // 量の比: 一番量の多い列が、決めた高さに入る比。列の節の数ぶんの間は先に引く
  const target = overlay === null ? Math.max(rem(14), Math.min(rem(24), W * 0.4)) : Math.max(rem(14), overlay - rem(5))
  const k = Math.min(...byCol.map((ns) => (target - (ns.length - 1) * NODE_GAP) / Math.max(1e-9, ns.reduce((a, n) => a + val(n), 0))))
  const h = (n: string) => Math.max(1, val(n) * k)
  const slot = (n: string) => Math.max(h(n), lh(n))
  const y = new Map<string, number>()
  const stack = (ns: string[]) => {
    let acc = 0
    for (const n of ns) {
      y.set(n, acc + (slot(n) - h(n)) / 2)
      acc += slot(n) + NODE_GAP
    }
    return acc - NODE_GAP
  }
  byCol.forEach(stack)
  // 交差を減らす: 隣の列の節の高さの、量の重み付きの平均で並べ替える。左から右(元の高さ)と右から左(行き先の高さ)を交互に繰り返す
  // (右から左もしないと、左の列が書いた順のままになり、右の列の並びと食い違って帯が交差する)
  const center = (n: string, side: "from" | "to") => {
    const ls = kept.filter((l) => (side === "from" ? l.to : l.from) === n)
    const w = ls.reduce((a, l) => a + l.value, 0)
    const o = (l: (typeof ls)[number]) => (side === "from" ? l.from : l.to)
    return w ? ls.reduce((a, l) => a + (y.get(o(l))! + h(o(l)) / 2) * l.value, 0) / w : y.get(n)! + h(n) / 2
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let c = 1; c < cols; c++) {
      byCol[c].sort((p, q) => center(p, "from") - center(q, "from"))
      stack(byCol[c])
    }
    for (let c = cols - 2; c >= 0; c--) {
      byCol[c].sort((p, q) => center(p, "to") - center(q, "to"))
      stack(byCol[c])
    }
  }
  const heights = byCol.map((ns) => ns.reduce((a, n) => a + slot(n), 0) + (ns.length - 1) * NODE_GAP)
  const H = Math.max(...heights) + rem(1)
  // 列ごとに縦の真ん中にそろえる
  byCol.forEach((ns, c) => ns.forEach((n) => y.set(n, y.get(n)! + (H - heights[c]) / 2)))
  const x = (n: string) => layer.get(n)! * step
  // 区分の色(sankeyCategoryCol)。区分の名前の色は文書の中でそろえる(同じ名前はほかのサンキーでも同じ色)
  const cat = sankeyCategoryCol(nodes, layer)
  const cats = new Map<string, Set<string>>()
  const catsOf = (n: string): Set<string> => {
    const hit = cats.get(n)
    if (hit) return hit
    const c = layer.get(n)!
    const out = new Set<string>()
    cats.set(n, out)
    if (c === cat) out.add(n)
    else for (const l of kept) if (c > cat ? l.to === n : l.from === n) for (const k of catsOf(c > cat ? l.from : l.to)) out.add(k)
    return out
  }
  const catColor = new Map(nodes.filter((n) => layer.get(n) === cat).map((n, i) => [n, nameColor(shown(n), i)]))
  const colorOf = new Map(
    nodes.map((n) => {
      const s = catsOf(n)
      return [n, s.size === 1 ? catColor.get([...s][0])! : NEUTRAL]
    }),
  )
  const bandColor = (l: { from: string; to: string }) => colorOf.get(layer.get(l.from)! >= cat ? l.from : l.to)
  // 帯の端の位置: 元では行き先の高さの順、先では元の高さの順に、上から積む
  const outY = new Map<string, number>()
  const inY = new Map<string, number>()
  const yc = (n: string) => y.get(n)! + h(n) / 2
  const sorted = [...kept].sort((a, b) => yc(a.to) - yc(b.to) || yc(a.from) - yc(b.from))
  const bands = sorted.map((l) => {
    const w = l.value * k
    const y0 = (outY.get(l.from) ?? y.get(l.from)!) + w / 2
    outY.set(l.from, y0 + w / 2)
    return { l, w, y0, y1: 0 }
  })
  for (const b of [...bands].sort((p, q) => yc(p.l.from) - yc(q.l.from) || yc(p.l.to) - yc(q.l.to))) {
    b.y1 = (inY.get(b.l.to) ?? y.get(b.l.to)!) + b.w / 2
    inY.set(b.l.to, b.y1 + b.w / 2)
  }
  const unit = f.unit
  return (
    <figure data-figure="sankey" className={cn(FRAME, "px-4 pt-3 pb-2")}>
      <div ref={box} className="relative" onPointerLeave={() => (hide(), setHot(null))}>
        <svg width={W} height={H} role="img" aria-label="流れの量のサンキー図" className="block">
          {bands.map((b, i) => {
            const x0 = x(b.l.from) + NODE_W
            const x1 = x(b.l.to)
            const mx = (x0 + x1) / 2
            const on = hot === null || hot === b.l.from || hot === b.l.to || hot === `${i}`
            // 帯は上下の縁の曲線で囲んだ面で塗る。太い線(stroke)で描くと、太さが線に垂直にとられ、傾いた所で隣の帯と重なり、
            // 半透明の重なりが濃い筋になる。縁の曲線は隣の帯と同じ式なので、隣とは重ならず隙間もできない
            const t = Math.max(1, b.w) / 2
            const edge = (d: number) => `${mx},${b.y0 + d} ${mx},${b.y1 + d}`
            return (
              <path
                key={i}
                data-sankey-link={`${b.l.from}→${b.l.to}`}
                data-value={b.l.value}
                data-width={2 * t}
                d={`M${x0},${b.y0 - t}C${edge(-t)} ${x1},${b.y1 - t}L${x1},${b.y1 + t}C${mx},${b.y1 + t} ${mx},${b.y0 + t} ${x0},${b.y0 + t}Z`}
                fill={bandColor(b.l)}
                fillOpacity={on ? 0.4 : 0.12}
                onPointerEnter={(e) => {
                  setHot(`${i}`)
                  show(
                    e,
                    <>
                      <TipRow c={bandColor(b.l)} strong>
                        {shown(b.l.from)} → {shown(b.l.to)}
                      </TipRow>
                      <div>
                        {withUnit(b.l.value, unit)}({shown(b.l.from)} から出る量の {pct(b.l.value / outs(b.l.from))})
                      </div>
                    </>,
                  )
                }}
              />
            )
          })}
          {nodes.map((n) => (
            <rect
              key={n}
              data-sankey-node={n}
              data-value={val(n)}
              x={x(n)}
              y={y.get(n)}
              width={NODE_W}
              height={h(n)}
              rx={2}
              fill={colorOf.get(n)}
              onPointerEnter={(e) => {
                setHot(n)
                show(
                  e,
                  <>
                    <TipRow c={colorOf.get(n)} strong>
                      {shown(n)}
                    </TipRow>
                    {ins(n) > 0 && <div>入る量: {withUnit(ins(n), unit)}</div>}
                    {outs(n) > 0 && <div>出る量: {withUnit(outs(n), unit)}</div>}
                  </>,
                )
              }}
            />
          ))}
          {nodes.map((n) => {
            const lb = labelOf.get(n)!
            const top = yc(n) - lh(n) / 2
            const tx = x(n) + NODE_W + LABEL_PAD
            // 帯の上に重なっても読めるよう、文字の周りを、文字の後ろにある色で縁取る。棒の右から出る帯の上なら、その帯の色(半透明の帯を面に重ねた色)、
            // 帯がなければ面の色。いつも面の色で縁取ると、ダークでは帯の上に暗い縁が浮いて、文字が灰色ににじんで見える
            const under = bands.find((b) => b.l.from === n && Math.abs(b.y0 - yc(n)) <= b.w / 2)
            const halo = under ? `color-mix(in srgb, ${bandColor(under.l)} 40%, var(--color-panel))` : "var(--color-panel)"
            return (
              <g key={n} data-sankey-label={n} className="pointer-events-none [paint-order:stroke] [stroke-linejoin:round] [stroke-width:4px]" style={{ stroke: halo }}>
                <Lines lines={lb.name} x={tx} y={top + LINE / 2} className="fill-ink text-sm font-medium" />
                <Lines lines={lb.value} x={tx} y={top + LINE / 2 + lb.name.length * LINE} className="fill-muted-foreground text-sm tabular-nums" />
              </g>
            )
          })}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
    </figure>
  )
}
