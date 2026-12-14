import { build } from "vite"
import { replaceOutput } from "../../scripts/build-output.ts"

// Vite の既定の出力は先に dist を空にする。単一 HTML が完成するまで既存のビューアを保持する。
const result = await build({ build: { write: false, reportCompressedSize: false } })
const files = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []))
const html = files.find((f) => f.fileName === "index.html")
if (files.length !== 1 || html?.type !== "asset") throw Error("ビューアを単一の HTML にまとめられませんでした")
replaceOutput("dist/index.html", html.source)
