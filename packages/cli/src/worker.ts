import { initWasm, Resvg } from "@resvg/resvg-wasm"
import wasm from "@resvg/resvg-wasm/index_bg.wasm"
import { reportSvg } from "./report-svg.js"
import type { RenderInput } from "./render-types.js"
export type { Panel } from "./render-types.js"
export type WorkerInput = OmitFormat<RenderInput>
type OmitFormat<T> = T extends unknown ? Omit<T, "format"> & { format?: "png" } : never
export type Font = { font: ArrayBuffer | Uint8Array; family: string }

let ready: Promise<void> | undefined

/** Workers の isolate 内で描画する。フォントは Wrangler の Data モジュールで渡せる。 */
export async function render(input: WorkerInput, { font, family }: Font): Promise<Uint8Array<ArrayBuffer>> {
  if (!font.byteLength || font.byteLength > 6 * 1024 * 1024 || family.length > 128 || !family.trim()) throw new RangeError("フォント名と6 MiB以内のフォントが必要です")
  const svg = reportSvg(input, family)
  await (ready ??= initWasm(wasm))
  // Rust 側の描画バッファを次のリクエストまで残さない。asPng は JS 側にコピーを返す。
  const tree = new Resvg(svg, { font: { fontBuffers: [font instanceof Uint8Array ? font : new Uint8Array(font)], defaultFontFamily: family } })
  try {
    const image = tree.render()
    try {
      return image.asPng() as Uint8Array<ArrayBuffer>
    } finally {
      image.free()
    }
  } finally {
    tree.free()
  }
}
