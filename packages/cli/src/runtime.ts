import { latestCommand } from "@shinaps/devview-schema"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

export const { version: VERSION, bunx }: { version: string; bunx?: boolean } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"))
export const cli = bunx ? latestCommand : "devview"
