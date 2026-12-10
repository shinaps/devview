import { sankeyLabel, sankeyLayers, type Figure as F } from "@shinaps/devview-schema"
import { NEUTRAL, SERIES } from "./common"
import { BlockDiagram } from "./BlockDiagram"
import { Pie } from "./Pie"
import { Quadrant } from "./Quadrant"
import { Sankey, sankeyCategoryCol } from "./Sankey"

/** 量の図(```pie・```sankey など)を、種類ごとの部品で描く。描けない中身(check がエラーにするもの)は描かない */
export function Figure({ figure: f }: { figure: F }) {
  switch (f.kind) {
    case "quadrant":
      return f.points.length > 0 && <Quadrant f={f} />
    case "sankey":
      return f.links.length > 0 && <Sankey f={f} />
    case "pie":
      return f.slices.length > 0 && <Pie f={f} />
    case "block":
      return f.rows.some((r) => r.some(Boolean)) && <BlockDiagram f={f} />
  }
}

/**
 * 文書の中の区分の名前と色の表。サンキーの区分の節の名前を、文書に出てくる順に系列の色の順で並べ、
 * 7つ目からは中立の色にする。同じ名前は、どの図でも同じ色になる
 */
export function docNameColors(figures: F[]) {
  const names: string[] = []
  for (const f of figures) {
    if (f.kind === "sankey" && f.links.length) {
      const { nodes, layer } = sankeyLayers(f.links)
      const c = sankeyCategoryCol(nodes, layer)
      names.push(...nodes.filter((n) => layer.get(n) === c).map((n) => sankeyLabel(n, nodes)))
    }
  }
  const out = new Map<string, string>()
  for (const n of names) if (!out.has(n)) out.set(n, out.size < SERIES.length ? SERIES[out.size] : NEUTRAL)
  return out
}
