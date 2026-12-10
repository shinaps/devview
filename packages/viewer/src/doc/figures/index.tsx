import type { Figure as F } from "@shinaps/devview-schema"
import { Pie } from "./Pie"
import { Quadrant } from "./Quadrant"
import { Sankey } from "./Sankey"

/** 量の図(```pie・```sankey など)を、種類ごとの部品で描く。描けない中身(check がエラーにするもの)は描かない */
export function Figure({ figure: f }: { figure: F }) {
  switch (f.kind) {
    case "quadrant":
      return f.points.length > 0 && <Quadrant f={f} />
    case "sankey":
      return f.links.length > 0 && <Sankey f={f} />
    case "pie":
      return f.slices.length > 0 && <Pie f={f} />
  }
}
