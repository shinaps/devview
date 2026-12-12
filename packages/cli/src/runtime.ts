import { readFileSync } from "node:fs"
import { resolve } from "node:path"

export const { version: VERSION, npm }: { version: string; npm?: boolean } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"))
export const cli = npm ? "bunx @shinaps/devview@latest" : "devview"
