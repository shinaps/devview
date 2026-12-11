import type { Figure as F } from "@shinaps/devview-schema"
import { CalcFigure } from "./Calc"
import { MathBlock } from "./MathBlock"
import { Pie } from "./Pie"
import { Sankey } from "./Sankey"

/** 量の図(```pie・```sankey など)と試算・数式を、種類ごとの部品で描く。描けない中身(check がエラーにするもの)は描かない */
export function Figure({ figure: f }: { figure: F }) {
  switch (f.kind) {
    case "sankey":
      return f.links.length > 0 && <Sankey f={f} />
    case "pie":
      return f.slices.length > 0 && <Pie f={f} />
    case "calc":
      return f.calc.lines.length > 0 && <CalcFigure f={f} />
    case "math":
      return f.items.length > 0 && <MathBlock f={f} />
  }
}
