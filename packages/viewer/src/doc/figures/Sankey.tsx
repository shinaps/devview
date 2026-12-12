import { panelClass } from "../../components/parts"
import { sankeyLabel, sankeyLayers, type Figure } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion, useBoxWidth } from "../../lib/measure"
import { color, LINE, Lines, linesWidth, NEUTRAL, pct, SERIES, Tip, TipRow, useTip, ValueTable, withUnit, wrapLabel } from "./common"

type S = Extract<Figure, { kind: "sankey" }>

/** 節の棒の幅と、ラベルと棒の間 */
const NODE_W = rem(0.75)
const LABEL_PAD = rem(0.375)
/** 同じ列の節どうしの間 */
const NODE_GAP = rem(0.75)
/** ラベルと帯・棒の間(列を飛ばしてラベルのすぐ下を通る帯とも、この間をあける) */
const LABEL_GAP = rem(0.5)
/** 列の間のうち、ラベルを置くために帯をまっすぐ引く所の割合の上限(残りで帯を曲げる) */
const STRAIGHT_MAX = 0.6
/** いくつもの区分が混ざる節(合計の節など)の色。系列の色を使い切った後の灰色(その他)と見分けられる濃い灰色 */
const MIXED = "var(--color-muted-foreground)"

/** 色で分ける区分の列: 節が2つ以上ある一番左の列(左端が「請求」1つだけなら、その次の「本番・検証」のような内訳の列) */
function categoryCol(nodes: string[], layer: Map<string, number>) {
  const cols = Math.max(0, ...nodes.map((n) => layer.get(n)!)) + 1
  for (let c = 0; c < cols; c++) if (nodes.filter((n) => layer.get(n) === c).length > 1) return c
  return 0
}

/** 列に並べるもの。節か、列を飛ばす帯が途中の列を通る所(通り道。帯の太さの枠を列の中にとり、節の棒の裏を通らないようにする) */
type Item = { id: string; real: boolean; value: number; col: number }

/**
 * サンキー(```sankey)。「元 | 先 | 量」の流れを、左から右への帯で描く。帯の太さと節の棒の高さは量に比例させる(全部の列で同じ比)。
 * 列は、元のない節を左端、ほかは元の列の次(行き先のない節も、その深さに置く)。列を飛ばす帯は、途中の列に自分の太さの通り道をとって通す
 * (節の棒の裏を通ると、その節を経由した流れに読める)。列の中の並びは、隣の列の高さの重み付きの平均で並べ替えて交差を減らす。
 * ラベル(名前と量)は帯に重ねない: 棒の右の、出る帯の下の空き(行き先のない節なら棒の真横)に置き、入らなければ棒の上端の右に置いて、その分の枠をとる。
 * 帯は棒を出てからラベルの幅だけまっすぐ引き、その先で曲げるので、隣の節から出て曲がる帯もラベルにかからない。右端の列のラベルは右の余白に置く。
 * 色は、節が2つ以上ある一番左の列(区分の列)の節ごとに系列の色を付け、その先の節と帯は元の区分の色、手前の帯は行き先の区分の色にする
 * (いくつもの区分が混ざる節は濃い灰色)。帯と棒に指を置くと、量と、元から出る量の中の割合が出る
 */
export function Sankey({ f }: { f: S }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useBoxWidth(box, 240)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<string | null>(null)
  const { nodes, layer, kept } = sankeyLayers(f.links)
  // 「本番/計算」は図には「計算」と出す(同じ名前の別の節)
  const shown = (n: string) => sankeyLabel(n, nodes)
  const cols = Math.max(...nodes.map((n) => layer.get(n)!)) + 1
  const ins = (n: string) => kept.filter((l) => l.to === n).reduce((a, l) => a + l.value, 0)
  const outs = (n: string) => kept.filter((l) => l.from === n).reduce((a, l) => a + l.value, 0)
  const val = (n: string) => Math.max(ins(n), outs(n))
  // 帯ごとの通り道: 元の節、途中の列の通り道、先の節を順に並べ、隣どうしを区間でつなぐ
  const items = new Map<string, Item>(nodes.map((n) => [n, { id: n, real: true, value: val(n), col: layer.get(n)! }]))
  const chains = kept.map((l, i) => {
    const a = layer.get(l.from)!
    const b = layer.get(l.to)!
    const via = [...Array(Math.max(0, b - a - 1)).keys()].map((j) => {
      const it = { id: `\u0000${i}:${a + 1 + j}`, real: false, value: l.value, col: a + 1 + j }
      items.set(it.id, it)
      return it.id
    })
    return [l.from, ...via, l.to]
  })
  const segs = chains.flatMap((ch, i) => ch.slice(1).map((to, j) => ({ from: ch[j], to, value: kept[i].value, link: i })))
  const right = (() => {
    const last = nodes.filter((n) => layer.get(n) === cols - 1)
    return Math.min(Math.max(rem(4), ...last.map((n) => linesWidth([shown(n), withUnit(val(n), f.unit)], FONT.sm, 500))) + LABEL_PAD, W / 4)
  })()
  const step = cols > 1 ? (W - right - NODE_W) / (cols - 1) : 0
  // ラベルの幅: 右端の列は右の余白、ほかは列の間のうち帯をまっすぐ引ける所に入る幅で折る
  const innerMax = Math.max(rem(4), (cols > 1 ? (step - NODE_W) * STRAIGHT_MAX : right) - LABEL_PAD * 2)
  const label = (n: string) => {
    const max = layer.get(n) === cols - 1 ? right - LABEL_PAD : innerMax
    // 量(「14,000人」)は折らない(数の途中で折ると読めない)。その幅が上限を超えれば、まっすぐ引く所を広げてとる
    return { name: wrapLabel(shown(n), max, FONT.sm, 500), value: [withUnit(val(n), f.unit)] }
  }
  const labelOf = new Map(nodes.map((n) => [n, label(n)]))
  const lh = (n: string) => (labelOf.get(n)!.name.length + labelOf.get(n)!.value.length) * LINE
  const lw = (n: string) => linesWidth([...labelOf.get(n)!.name, ...labelOf.get(n)!.value], FONT.sm, 500)
  // 列ごとの、棒を出てから帯をまっすぐ引く長さ(その列のラベルの幅。名前は上で折ってあるので、折らない量の幅だけが上限を超えうる)
  const straight = [...Array(cols).keys()].map((c) => {
    const ws = nodes.filter((n) => layer.get(n) === c).map(lw)
    return c === cols - 1 || !ws.length ? 0 : Math.max(...ws) + LABEL_PAD * 2
  })
  const byCol = [...Array(cols).keys()].map((c) => [...items.values()].filter((it) => it.col === c).map((it) => it.id))
  // 量の比: 一番量の多い列が、決めた高さに入る比。列の節の数ぶんの間は先に引く
  const target = overlay === null ? Math.max(rem(14), Math.min(rem(24), W * 0.4)) : Math.max(rem(14), overlay - rem(5))
  const k = Math.min(
    ...byCol.map(
      (ids) =>
        (target - (ids.length - 1) * NODE_GAP) /
        Math.max(
          1e-9,
          ids.reduce((a, id) => a + items.get(id)!.value, 0),
        ),
    ),
  )
  const h = (id: string) => Math.max(1, items.get(id)!.value * k)
  // 枠の中の置き方: 棒の上端の位置(off)と、ラベルの上端(label)。出る帯は棒の上から積むので、下の空きにラベルが入らなければ棒の下へはみ出させる
  const frame = (id: string) => {
    const it = items.get(id)!
    if (!it.real) return { slot: h(id), off: 0, label: 0 }
    const H0 = h(id)
    const L = lh(id)
    const out = outs(id) * k
    if (out === 0) {
      const slot = Math.max(H0, L)
      return { slot, off: (slot - H0) / 2, label: (slot - L) / 2 }
    }
    if (H0 - out >= L + LABEL_GAP * 2) return { slot: H0, off: 0, label: out + (H0 - out - L) / 2 }
    // 出る帯の下に入らなければ、棒の上端の右に置く(棒の下にはみ出させると、高い棒では名前が目の行く上端から遠くなり、
    // 棒の右と下に置く節が混ざって置き方の決まりが見えなくなる)
    return { slot: L + LABEL_GAP + H0, off: L + LABEL_GAP, label: 0 }
  }
  const frames = new Map([...items.keys()].map((id) => [id, frame(id)]))
  const slot = (id: string) => frames.get(id)!.slot
  const top = new Map<string, number>()
  const y = (id: string) => top.get(id)! + frames.get(id)!.off
  const stack = (ids: string[]) => {
    let acc = 0
    for (const id of ids) {
      top.set(id, acc)
      acc += slot(id) + NODE_GAP
    }
    return acc - NODE_GAP
  }
  byCol.forEach(stack)
  // 交差を減らす: 隣の列の高さの、量の重み付きの平均で並べ替える。左から右(元の高さ)と右から左(行き先の高さ)を交互に繰り返す
  const mid = (id: string) => y(id) + h(id) / 2
  const center = (id: string, side: "from" | "to") => {
    const ss = segs.filter((s) => (side === "from" ? s.to : s.from) === id)
    const w = ss.reduce((a, s) => a + s.value, 0)
    return w ? ss.reduce((a, s) => a + mid(side === "from" ? s.from : s.to) * s.value, 0) / w : mid(id)
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let c = 1; c < cols; c++) {
      byCol[c].sort((p, q) => center(p, "from") - center(q, "from"))
      stack(byCol[c])
    }
    for (let c = cols - 2; c >= 0; c--) {
      byCol[c].sort((p, q) => center(p, "to") - center(q, "to"))
      stack(byCol[c])
    }
  }
  const heights = byCol.map((ids) => ids.reduce((a, id) => a + slot(id), 0) + (ids.length - 1) * NODE_GAP)
  const H = Math.max(...heights) + rem(1)
  // 列ごとに縦の真ん中にそろえる
  byCol.forEach((ids, c) => ids.forEach((id) => top.set(id, top.get(id)! + (H - heights[c]) / 2)))
  const x = (id: string) => items.get(id)!.col * step
  // 区分の色: 区分の列の節ごとに系列の色を順に付ける(7つ目からは灰色)。いくつもの区分が混ざる節は濃い灰色
  const cat = categoryCol(nodes, layer)
  const catColor = new Map(nodes.filter((n) => layer.get(n) === cat).map((n, i) => [n, i < SERIES.length ? color(i) : NEUTRAL]))
  const cats = new Map<string, Set<string>>()
  const catsOf = (n: string): Set<string> => {
    const hit = cats.get(n)
    if (hit) return hit
    const c = layer.get(n)!
    const out = new Set<string>()
    cats.set(n, out)
    if (c === cat) out.add(n)
    else for (const l of kept) if (c > cat ? l.to === n : l.from === n) for (const q of catsOf(c > cat ? l.from : l.to)) out.add(q)
    return out
  }
  const colorOf = new Map(
    nodes.map((n) => {
      const s = catsOf(n)
      return [n, s.size === 1 ? catColor.get([...s][0])! : MIXED]
    }),
  )
  const bandColor = (l: { from: string; to: string }) => colorOf.get(layer.get(l.from)! >= cat ? l.from : l.to)
  // 区間の端の位置: 元では行き先の高さの順、先では元の高さの順に、上から積む
  const outY = new Map<string, number>()
  const inY = new Map<string, number>()
  const ends = segs.map((s) => ({ s, w: s.value * k, y0: 0, y1: 0 }))
  for (const e of [...ends].sort((a, b) => mid(a.s.to) - mid(b.s.to) || mid(a.s.from) - mid(b.s.from))) {
    e.y0 = (outY.get(e.s.from) ?? y(e.s.from)) + e.w / 2
    outY.set(e.s.from, e.y0 + e.w / 2)
  }
  for (const e of [...ends].sort((a, b) => mid(a.s.from) - mid(b.s.from) || mid(a.s.to) - mid(b.s.to))) {
    e.y1 = (inY.get(e.s.to) ?? y(e.s.to)) + e.w / 2
    inY.set(e.s.to, e.y1 + e.w / 2)
  }
  // 帯の面: 区間ごとに、棒(通り道)を出てまっすぐ引き、列の間の残りで曲げる。上の縁を左から、下の縁を右から引いて囲む
  // (太い線で描くと、太さが線に垂直にとられ、傾いた所で隣の帯と重なって濃い筋になる)
  const bands = kept.map((l, i) => {
    const parts = ends.filter((e) => e.s.link === i)
    const w = l.value * k
    const t = Math.max(1, w) / 2
    const edge = (d: number) =>
      parts.map((e) => {
        const x0 = x(e.s.from) + (items.get(e.s.from)!.real ? NODE_W : 0)
        const xs = x(e.s.from) + NODE_W + straight[items.get(e.s.from)!.col]
        const x1 = x(e.s.to)
        const mx = (xs + x1) / 2
        return { x0, xs, x1, mx, a: e.y0 + d, b: e.y1 + d }
      })
    const upper = edge(-t)
    const lower = edge(t).reverse()
    const d =
      `M${upper[0].x0},${upper[0].a}` +
      upper.map((p) => `L${p.xs},${p.a}C${p.mx},${p.a} ${p.mx},${p.b} ${p.x1},${p.b}`).join("") +
      `L${lower[0].x1},${lower[0].b}` +
      lower.map((p) => `C${p.mx},${p.b} ${p.mx},${p.a} ${p.xs},${p.a}L${p.x0},${p.a}`).join("") +
      "Z"
    return { l, w: 2 * t, d }
  })
  const unit = f.unit
  return (
    <figure data-figure="sankey" className={cn(panelClass, "px-4 pt-3 pb-2")}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={box} className="relative" onPointerLeave={() => (hide(), setHot(null))}>
        <svg width={W} height={H} role="img" aria-label={`${f.title || "流れの量"}のサンキー`} className="block">
          {bands.map((b, i) => {
            const on = hot === null || hot === b.l.from || hot === b.l.to || hot === `${i}`
            return (
              <path
                key={i}
                data-sankey-link={`${b.l.from}→${b.l.to}`}
                data-value={b.l.value}
                data-width={b.w}
                d={b.d}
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
              y={y(n)}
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
            const ly = top.get(n)! + frames.get(n)!.label
            const tx = x(n) + NODE_W + LABEL_PAD
            return (
              <g key={n} data-sankey-label={n} className="pointer-events-none">
                <Lines lines={lb.name} x={tx} y={ly + LINE / 2} className="fill-ink text-sm font-medium" />
                <Lines lines={lb.value} x={tx} y={ly + LINE / 2 + lb.name.length * LINE} className="fill-muted-foreground text-sm tabular-nums" />
              </g>
            )
          })}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
      <ValueTable caption={`${f.title || "流れの量"}の流れ`} head={["元", "先", f.title || "量"]} rows={kept.map((l) => [shown(l.from), shown(l.to), withUnit(l.value, unit)])} />
    </figure>
  )
}
