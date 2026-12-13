export type Panel =
  | { type: "chart"; data: { x?: string; series: readonly string[]; rows: readonly { at: string; values: readonly (number | null)[] }[] } }
  | { type: "stats"; data: readonly { label: string; value: string | number; note?: string; tone?: "good" | "warn" | "bad" }[] }
  | { type: "trace"; data: readonly { name: string; start: number; ms: number; slow?: boolean; color?: "blue" | "orange" | "teal" | "yellow" | "purple" | "green" }[] }

export type RenderInput = (Panel | { type: "report"; data: readonly Panel[] }) & {
  title?: string
  format?: "png" | "webp"
  dark?: boolean
}
