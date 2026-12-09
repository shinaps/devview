#!/usr/bin/env node
// 開発中は tsx で TypeScript を直接実行する。npm 公開時はビルド済み JS に差し替える。
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
const here = dirname(fileURLToPath(import.meta.url))
const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(here, "../src/index.ts"), ...process.argv.slice(2)], { stdio: "inherit" })
process.exit(r.status ?? 1)
