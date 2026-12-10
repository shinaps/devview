import type { Figure as F } from "@shinaps/devview-schema"
import { BlockDiagram } from "./BlockDiagram"
import { Packet } from "./Packet"
import { Pie } from "./Pie"
import { Quadrant } from "./Quadrant"
import { Radar } from "./Radar"
import { Sankey } from "./Sankey"
import { Treemap } from "./Treemap"
import { MindMap, Wbs } from "./Trees"

/** 量と木の図(```mindmap・```pie など)を、種類ごとの部品で描く。描けない中身(check がエラーにするもの)は描かない */
export function Figure({ figure: f }: { figure: F }) {
  switch (f.kind) {
    case "mindmap":
      return f.root && <MindMap root={f.root} />
    case "wbs":
      return f.root && <Wbs root={f.root} />
    case "quadrant":
      return f.points.length > 0 && <Quadrant f={f} />
    case "sankey":
      return f.links.length > 0 && <Sankey f={f} />
    case "pie":
      return f.slices.length > 0 && <Pie f={f} />
    case "treemap":
      return f.roots.length > 0 && <Treemap f={f} />
    case "radar":
      return f.series.length > 0 && f.axes.length >= 3 && <Radar f={f} />
    case "packet":
      return f.fields.length > 0 && <Packet f={f} />
    case "block":
      return f.rows.some((r) => r.some(Boolean)) && <BlockDiagram f={f} />
  }
}
