import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig, type Plugin } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"

/**
 * `@shikijs/langs/<言語>?core` で、その言語の文法だけを読み込む。
 * shiki の言語モジュールは埋め込みに使う別言語の文法を丸ごと並べて書き出すため(Ruby は C++ や HTML まで引き込む)、
 * そのままでは使わない文法まで1枚の HTML に入る。import と並べた文法を外し、本体の文法だけを返す
 */
function shikiCore(): Plugin {
  return {
    name: "shiki-lang-core",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith("?core")) return
      return code.replace(/^import .*$/gm, "").replace(/export default \[[\s\S]*\]\s*$/, "export default [lang]")
    },
  }
}

// publish でスペックを埋め込めるよう、ビューアは1枚の HTML にまとめてビルドする。
export default defineConfig({
  plugins: [shikiCore(), react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { chunkSizeWarningLimit: 4000 },
})
