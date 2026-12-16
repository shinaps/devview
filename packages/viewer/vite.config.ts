import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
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
      // 図の配置(ELK、1.6MB)のソースを、JS の文字列ではなく実行しない <script type="text/plain"> で HTML に持つ(main.tsx が読んで Worker を作る)。
      // 本体の JS に入れると、文書を開くたびにそのコンパイルと評価が長くなり、評価の後に作る色付けと図の配置の Worker の起動がその分遅れる。
      // head に置くのは、元の HTML を覚える lib/original が head の要素を文字にせず参照のまま持つため(body に置くと 1.6MB の文字列を持ち続ける)。
      // 中身に閉じタグや <!-- があると HTML の解析で途中で切れ、NUL は別の文字に置き換わるので、ビルドで断る
      name: "devview-elk-source",
      transformIndexHtml() {
        const source = readFileSync(createRequire(import.meta.url).resolve("elkjs/lib/elk-worker.min.js"), "utf8")
        if (/<\/script|<!--|\0/i.test(source)) throw Error("ELK のソースを <script> の中に置けません")
        return [{ tag: "script", attrs: { type: "text/plain", id: "elk-source" }, children: source, injectTo: "head" }]
      },
    },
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
