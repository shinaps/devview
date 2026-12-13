import { join } from "node:path"
import { createRequire } from "node:module"
import { copyFileSync, mkdirSync } from "node:fs"

// 配布版は node_modules を持たない。固定のランタイムだけをリリース時に作り、文書からは依存を解決しない。
export async function buildRuntimes() {
  const dir = join(import.meta.dirname, "../packages/cli")
  const out = join(dir, "dist")
  mkdirSync(out, { recursive: true })
  const entry = join(dir, "react-runtime.js")
  const result = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: 'import * as React from "react";import {createRoot} from "react-dom/client";Object.assign(window,{React,createRoot})' },
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  })
  await Bun.write(join(out, "react.js"), result.outputs[0])
  copyFileSync(createRequire(entry).resolve("vue/dist/vue.runtime.global.prod.js"), join(out, "vue.js"))
}
