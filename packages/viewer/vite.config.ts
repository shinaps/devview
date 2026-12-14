import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { readFileSync } from "node:fs"
import { guideHtml } from "../cli/src/html.ts"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"

// publish でスペックを埋め込めるよう、ビューアは1枚の HTML にまとめてビルドする。
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    {
      name: "devview-guide",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use("/devview-guide.html", (_req, res) => {
          res.setHeader("Content-Type", "text/html; charset=utf-8")
          res.end(readFileSync(new URL("../../dist/site/index.html", import.meta.url)))
        })
      },
      transformIndexHtml(html, ctx) {
        if (ctx.path === "/sample") return html
        return guideHtml(html, readFileSync(new URL("../cli/dist/catalog.json", import.meta.url), "utf8"))
      },
    },
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      onLog(level, log, handler) {
        // React Compiler が変換済みの依存物。実行時にはコンパイラ向けの指示は不要。
        if (log.code === "MODULE_LEVEL_DIRECTIVE" && log.message.includes('"use no memo"') && log.message.includes("react-compiler-runtime/dist/index.js")) return
        handler(level, log)
      },
    },
  },
})
