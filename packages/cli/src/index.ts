import { VERSION, bunx, colors as c } from "./runtime.js"
import { skillCommand } from "./skills.js"
import { commandHelp, help } from "./help.js"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { guideHtml } from "./html.js"
import type { ImageFormat } from "./image.js"
import { VIEWER_DIST, NOT_BUILT } from "./viewer.js"

const [cmd, ...args] = process.argv.slice(2).filter((a) => a !== "--no-link-icons")
/** 値を取る引数(-o out など)。値がない・次が別の引数(- で始まる)なら、黙って既定値にせず止める */
const flag = (name: string, example: string) => {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  const v = args[i + 1]
  if (v === undefined || (v.startsWith("-") && !(name === "--log" && v === "-"))) {
    console.error(`${c.red}${name} の後ろに値がありません。${c.reset}${name} ${example} のように書いてください。`)
    process.exit(1)
  }
  args.splice(i, 2)
  return v
}
const usage = commandHelp(cmd)
if (usage && args.some((arg) => arg === "--help" || arg === "-h")) {
  console.log(usage)
  process.exit(0)
}

switch (cmd) {
  case "setup":
  case "skill":
    try {
      if (!bunx) throw new Error("このコマンドは bunx 版で利用できます。")
      skillCommand(cmd, args)
    } catch (e) {
      console.error((e as Error).message)
      process.exit(1)
    }
    break
  case "--version":
  case "-v":
    console.log(VERSION)
    process.exit(0)
  case "pr": {
    if (args[0] === "plan" && args.length === 2) {
      try {
        const { planReport } = await import("./pr-plan.js")
        console.log(JSON.stringify(planReport(args[1]), null, 2))
      } catch (error) {
        console.error((error as Error).message)
        process.exit(1)
      }
      break
    }
    const name = flag("--name", "資料名")
    const base = flag("--base", "SHA")
    const head = flag("--head", "SHA")
    if (!base || !head || args.length !== 2) {
      console.error(usage)
      process.exit(1)
    }
    try {
      const { attachReport } = await import("./pr.js")
      attachReport(args[0], args[1], base, head, name)
    } catch (e) {
      console.error((e as Error).message)
      process.exit(1)
    }
    break
  }
  case "recipe": {
    if (!args.length || (args.length === 1 && args[0] === "--list")) {
      console.log(usage)
      break
    }
    const out = flag("-o", "report.html")
    const log = flag("--log", "work.json")
    if (args.length !== 1 || (out && !/\.(html|md)$/.test(out))) {
      console.error(usage)
      process.exit(1)
    }
    try {
      const { writeRecipe } = await import("./recipes/index.js")
      const dest = await writeRecipe(args[0], log, out)
      console.log(`${c.green}✓${c.reset} ${dest} を${dest.endsWith(".md") ? "エディタ" : "ブラウザ"}で開いてください`)
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      console.error(err.code === "EEXIST" ? "出力先が既にあります。-o で別のファイル名を指定してください。" : err.message)
      process.exit(1)
    }
    break
  }
  case "catalog": {
    const out = flag("-o", "catalog.html")
    if (args.length) {
      console.error(usage)
      process.exit(1)
    }
    const src = resolve(import.meta.dirname, "../dist/catalog.json")
    const dest = resolve(out ?? "devview-catalog.html")
    try {
      const html = guideHtml(readFileSync(join(VIEWER_DIST, "index.html"), "utf8"), readFileSync(src, "utf8"))
      mkdirSync(dirname(dest), { recursive: true })
      // 引数なしで試すだけで、利用者が保存した同名の文書を置き換えない。
      writeFileSync(dest, html, { flag: "wx" })
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      if (err.code === "EEXIST") console.error(`${dest} は既にあります。-o で別のファイル名を指定してください。`)
      else if (err.code === "ENOENT" && (err.path === src || err.path === join(VIEWER_DIST, "index.html"))) console.error(NOT_BUILT)
      else console.error(`部品カタログを書き出せません(${err.message})`)
      process.exit(1)
    }
    console.log(`${c.green}✓${c.reset} ${dest} をブラウザで開いてください`)
    break
  }
  case "check": {
    const { check } = await import("./document-commands.js")
    const targets = args.filter((a) => a !== "--strict")
    process.exit(check(targets.length ? targets : [".devview"], args.includes("--strict")))
  }
  case "serve": {
    const port = Number(flag("--port", "4173") ?? 4173)
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      console.error(`${c.red}--port には 0〜65535 の数を指定してください。${c.reset}`)
      process.exit(1)
    }
    const { serve } = await import("./document-commands.js")
    const code = await serve(
      args.find((a) => a !== "--hear"),
      port,
      args.includes("--hear"),
    )
    if (code) process.exit(code)
    break
  }
  case "publish": {
    const pr = args.includes("--pr")
    if (pr) args.splice(args.indexOf("--pr"), 1)
    const previous = flag("--previous", "previous.html")
    if (previous && !pr) {
      console.error("--previous は --pr と一緒に指定してください。")
      process.exit(1)
    }
    const out = flag("-o", ".devview/<id>.html")
    if (!args[0]) {
      console.error(usage)
      process.exit(1)
    }
    const { publish } = await import("./document-commands.js")
    process.exit((await publish(args, out, false, true, pr, previous)) ? 0 : 1)
  }
  case "image": {
    const { isFormat, isOrient, formatOf } = await import("./image.js")
    const { images } = await import("./document-commands.js")
    const out = flag("-o", "out.webp")
    const pick = (name: string) => {
      const i = args.indexOf(name)
      return i >= 0 ? (args.splice(i, 1), true) : false
    }
    const orient = flag("--orient", "down") ?? "auto"
    const all = pick("--all")
    const section = flag("--section", "見出し")
    const pageOpt = pick("--page")
    const dark = pick("--dark")
    const list = pick("--list")
    const json = pick("--json")
    const format = flag("--format", "png")
    if (format !== undefined && !isFormat(format)) {
      console.error(`${c.red}--format には png か webp を指定してください。${c.reset}`)
      process.exit(1)
    }
    // -o の拡張子は --format と同じ意味。食い違えば Chrome を開く前に止める
    if (format && formatOf(out) && formatOf(out) !== format) {
      console.error(`${c.red}--format ${format} と -o ${out} の拡張子が食い違っています。${c.reset}どちらかに揃えてください(-o を .${format} にするか、--format を省く)。`)
      process.exit(1)
    }
    if (!isOrient(orient)) {
      console.error(`${c.red}--orient には auto・down・right のどれかを指定してください。${c.reset}`)
      process.exit(1)
    }
    if (!args[0] || (!all && !pageOpt && !list && section === undefined && !args[1])) {
      console.error(usage)
      process.exit(1)
    }
    process.exit(await images(args[0], { target: args[1], out, all, page: pageOpt, section, dark, orient, list, format: format as ImageFormat | undefined }, json))
  }
  case "outline": {
    const { outlineCmd } = await import("./document-commands.js")
    const json = args.includes("--json")
    process.exit(
      outlineCmd(
        args.find((a) => a !== "--json"),
        json,
      ),
    )
  }
  case "icons": {
    const { downloadIcons } = await import("./icons.js")
    process.exit(await downloadIcons((flag("--accept", "azure") ?? "").split(",").filter(Boolean), console.log, (s) => console.warn(`${c.yellow}${s}${c.reset}`)))
  }
  case "--help":
  case "-h":
  case undefined:
    console.log(help)
    process.exit(0)
  default:
    console.error(`${c.red}${cmd} というコマンドはありません。${c.reset}\n\n${help}`)
    process.exit(1)
}
