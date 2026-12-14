import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

// serve と検査はビルド中も直前の完成品を読む。同じファイルシステム内で完成した一つのファイルだけを差し替える。
export function replaceOutput(file: string, data: string | Uint8Array) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + "." + crypto.randomUUID() + ".tmp"
  try {
    writeFileSync(temp, data, { flag: "wx" })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}
