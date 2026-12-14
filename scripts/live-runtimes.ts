import { replaceOutput } from "./build-output.ts"
import { join } from "node:path"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"

// 配布版は node_modules を持たない。固定のランタイムだけをリリース時に作り、文書からは依存を解決しない。
export async function buildRuntimes() {
  const dir = join(import.meta.dirname, "../packages/cli")
  const out = join(dir, "dist")
  const entry = join(dir, "react-runtime.js")
  const result = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: 'import * as React from "react";import {createRoot} from "react-dom/client";Object.assign(window,{React,createRoot})' },
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  })
  replaceOutput(join(out, "react.js"), await result.outputs[0].text())
  replaceOutput(join(out, "vue.js"), readFileSync(createRequire(entry).resolve("vue/dist/vue.runtime.global.prod.js")))
}
