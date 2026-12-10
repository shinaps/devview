import { nodeValue, type Figure, type FigureNode } from "@shinaps/devview-schema"
import { useState } from "react"
import { useOverlayHeight } from "@/lib/overlay"
import { cn } from "@/lib/utils"
import { FONT, rem, useFontsVersion } from "../../lib/measure"
import { FRAME, Legend, LINE, Lines, linesWidth, pct, Tip, TipRow, useTip, useWidth, withUnit, wrapLabel, useNameColor, type Box } from "./common"

type T = Extract<Figure, { kind: "treemap" }>

/**
 * 面積が量に比例する長方形の敷き詰め(squarified)。細長い区画ができにくいよう、行の中の一番悪い縦横比が悪くならない間だけ同じ行に足す。
 * 区画の面積は box の面積 × 量の割合ちょうどにする(余白を引かない。量の比べやすさを、見た目の余白より優先する)
 */
function squarify<T>(items: { v: number; item: T }[], box: Box): { b: Box; item: T }[] {
  const total = items.reduce((a, x) => a + x.v, 0)
  if (!total || !items.length) return []
  const scale = (box.w * box.h) / total
  const rest = [...items].sort((a, b) => b.v - a.v).map((x) => ({ ...x, a: x.v * scale }))
  const out: { b: Box; item: T }[] = []
  let r = { ...box }
  const worst = (row: typeof rest, side: number) => {
    const s = row.reduce((a, x) => a + x.a, 0)
    const mx = Math.max(...row.map((x) => x.a))
    const mn = Math.min(...row.map((x) => x.a))
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn))
  }
  while (rest.length) {
    const side = Math.min(r.w, r.h)
    const row = [rest.shift()!]
    while (rest.length && worst([...row, rest[0]], side) <= worst(row, side)) row.push(rest.shift()!)
    const s = row.reduce((a, x) => a + x.a, 0)
    if (r.w >= r.h) {
      // 縦に並べる行(左に積む)
      const w = s / r.h
      let yy = r.y
      for (const x of row) {
        const hh = x.a / w
        out.push({ b: { x: r.x, y: yy, w, h: hh }, item: x.item })
        yy += hh
      }
      r = { x: r.x + w, y: r.y, w: r.w - w, h: r.h }
    } else {
      const hh = s / r.w
      let xx = r.x
      for (const x of row) {
        const w = x.a / hh
        out.push({ b: { x: xx, y: r.y, w, h: hh }, item: x.item })
        xx += w
      }
      r = { x: r.x, y: r.y + hh, w: r.w, h: r.h - hh }
    }
  }
  return out
}

type Leaf = { node: FigureNode; path: string[]; top: number; b: Box }

/**
 * ツリーマップ(```treemap)。入れ子の量を面積で見せる(費用の内訳のどこが大きいか)。区画の面積は量に比例させる。
 * 最上位のまとまりごとに系列の色を決まった順で付け(7つ目からは中立の色)、まとまりの名前と合計は凡例に出す(区画の中に見出しの帯をとると、面積が量に比例しなくなるため)。
 * 区画には名前と量を折って入れ、入りきらない小さな区画の名前は図の下にまとめて書く(名前を「…」で切らず、黙って消さない)。
 * 指を置くと、まとまりの道筋・量・全体の中の割合が出る
 */
export function Treemap({ f }: { f: T }) {
  useFontsVersion()
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const overlay = useOverlayHeight()
  const [hot, setHot] = useState<string | null>(null)
  // 一番上のまとまりの色は名前で決める(文書の中の同じ名前は、サンキーでも同じ色)
  const nameColor = useNameColor()
  const color = (top: number) => nameColor(f.roots[top].name, top)
  const normal = Math.max(rem(16), Math.min(rem(26), W * 0.5))
  const H = overlay === null ? normal : Math.max(normal, overlay - rem(7))
  const total = f.roots.reduce((a, r) => a + nodeValue(r), 0)
  const nested = f.roots.some((r) => r.children.length)
  const leaves: Leaf[] = []
  const groups: { b: Box; top: number; depth: number; name: string }[] = []
  const lay = (ns: FigureNode[], b: Box, path: string[], top: number | null, depth: number) => {
    const placed = squarify(
      ns.filter((n) => nodeValue(n) > 0).map((n) => ({ v: nodeValue(n), item: n })),
      b,
    )
    placed.forEach(({ b: nb, item: n }) => {
      const t = top ?? f.roots.indexOf(n)
      if (n.children.length) {
        groups.push({ b: nb, top: t, depth, name: n.name })
        lay(n.children, nb, [...path, n.name], t, depth + 1)
      } else leaves.push({ node: n, path: [...path, n.name], top: t, b: nb })
    })
  }
  lay(f.roots, { x: 0, y: 0, w: W, h: H }, [], null, 0)
  const PAD = rem(0.375)
  const labeled = leaves.map((l) => {
    const max = l.b.w - PAD * 2
    const name = max > rem(1) ? wrapLabel(l.node.name, max, FONT.sm, 500) : []
    const value = max > rem(1) ? wrapLabel(withUnit(nodeValue(l.node), f.unit), max, FONT.sm, 400) : []
    const fits = name.length > 0 && (name.length + value.length) * LINE + PAD * 2 <= l.b.h && linesWidth([...name, ...value], FONT.sm, 500) <= max
    return { ...l, name, value, fits }
  })
  const rest = labeled.filter((l) => !l.fits)
  const tipOf = (l: Leaf) => (
    <>
      <TipRow c={color(l.top)} strong>
        {l.path.join(" / ")}
      </TipRow>
      <div>
        {withUnit(nodeValue(l.node), f.unit)}(全体の {pct(nodeValue(l.node) / total)})
      </div>
    </>
  )
  return (
    <figure data-figure="treemap" data-treemap-total={total} className={cn(FRAME, "px-4 pt-3 pb-3")}>
      {(nested || f.title || f.unit) && (
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          {nested ? <Legend items={f.roots.map((r, i) => ({ name: r.name, c: color(i), note: withUnit(nodeValue(r), f.unit) }))} /> : <span />}
          {(f.title || f.unit) && (
            <span className="text-xs text-muted-foreground">
              {f.title}
              {f.unit && `(${f.unit})`}
            </span>
          )}
        </div>
      )}
      <div ref={box} className="relative" onPointerLeave={() => (hide(), setHot(null))}>
        <svg width={W} height={H} role="img" aria-label={`${f.title || "量"}のツリーマップ`} className="block">
          {labeled.map((l, i) => (
            <rect
              key={i}
              data-treemap-leaf={l.path.join("/")}
              data-value={nodeValue(l.node)}
              x={l.b.x}
              y={l.b.y}
              width={l.b.w}
              height={l.b.h}
              fill={color(l.top)}
              fillOpacity={hot === l.path.join("/") ? 0.42 : 0.24}
              className="stroke-panel"
              strokeWidth={2}
              onPointerEnter={(e) => {
                setHot(l.path.join("/"))
                show(e, tipOf(l))
              }}
            />
          ))}
          {/* まとまりの境は、そのまとまりの色の線で囲む(区画の面積は変えない) */}
          {groups.map((g, i) => (
            <rect key={i} data-treemap-group={g.name} x={g.b.x + 1} y={g.b.y + 1} width={Math.max(0, g.b.w - 2)} height={Math.max(0, g.b.h - 2)} fill="none" stroke={color(g.top)} strokeWidth={g.depth ? 1.5 : 2.5} className="pointer-events-none" />
          ))}
          {labeled
            .filter((l) => l.fits)
            .map((l, i) => (
              <g key={i} data-treemap-label={l.path.join("/")} className="pointer-events-none">
                <Lines lines={l.name} x={l.b.x + PAD} y={l.b.y + PAD + LINE / 2} className="fill-ink text-sm font-medium" />
                <Lines lines={l.value} x={l.b.x + PAD} y={l.b.y + PAD + LINE / 2 + l.name.length * LINE} className="fill-muted-foreground text-sm tabular-nums" />
              </g>
            ))}
        </svg>
        <Tip tip={tip} width={W} />
      </div>
      {rest.length > 0 && (
        <div data-treemap-rest className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {rest.map((l, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: color(l.top) }} aria-hidden="true" />
              {l.path.join(" / ")}
              <span className="text-faint tabular-nums">{withUnit(nodeValue(l.node), f.unit)}</span>
            </span>
          ))}
        </div>
      )}
    </figure>
  )
}
