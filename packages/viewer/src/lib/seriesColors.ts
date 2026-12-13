import { SERIES_COLORS, type SeriesColor } from "@shinaps/devview-schema"

// Tailwind が参照を見つけられるように変数名は組み立てない。
export const seriesColor: Record<SeriesColor, string> = {
  blue: "var(--color-series-1)",
  orange: "var(--color-series-2)",
  teal: "var(--color-series-3)",
  yellow: "var(--color-series-4)",
  purple: "var(--color-series-5)",
  green: "var(--color-series-6)",
}

export const SERIES = SERIES_COLORS.map((name) => seriesColor[name])
