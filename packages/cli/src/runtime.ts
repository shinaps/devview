import { latestCommand } from "@shinaps/devview-schema/commands"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

export const { version: VERSION, bunx }: { version: string; bunx?: boolean } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"))
export const cli = bunx ? latestCommand : "devview"
export const colors = { red: "\x1b[31m", yellow: "\x1b[33m", green: "\x1b[32m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }
