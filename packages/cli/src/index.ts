import { VERSION, bunx, cli, colors as c } from "./runtime.js"
import { skillCommand } from "./skills.js"
import { recipeHelp } from "./recipes/menu.js"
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
  if (v === undefined || v.startsWith("-")) {
    console.error(`${c.red}${name} の後ろに値がありません。${c.reset}${name} ${example} のように書いてください。`)
    process.exit(1)
  }
  args.splice(i, 2)
  return v
}
const help = `${cli} <command>

${
  bunx
    ? `  setup                    従来の方法でスキルを登録する（移行用）
  skill <名前>             スキルの手順のパスを出す
`
    : ""
}  recipe [名前] [-o 出力先] 開発時間・コードの構成・変更の集中を可視化（名前を省くと一覧）
  catalog [-o out.html]    部品ガイドを1つの HTML に書き出す(既定: devview-catalog.html)
  check [dir|file...]      文書とデータを検証する(既定: .devview)
  serve [dir|file] [--port n] [--no-link-icons]
                           ビューアをローカルで開く(既定: .devview, 4173。文書のファイルならその文書だけを開く)
  publish <file...> [-o out] [--no-link-icons]
                           文書とデータを埋め込んだ単一 HTML を書き出す(複数なら切り替えられる)
  image <file> <ID|題|見出し> [-o out.webp] [--dark] [--orient auto|down|right]
                           文書の図を WebP に書き出す(PR に貼る用。等倍の2倍、背景・見出し付き。-o に .png を書くと PNG)。
                           要素の ID か、図の題か、図の前の見出しの文字で図を選ぶ(続きのページの図も探す)。手元の Chrome を使う。
                           拡大・移動できる図は中身の縦横の比が 0.75 以上で 16:10 に最も大きく収まる組み方で組む(--orient down で縦、right で横に決める)
  image <file> --all [-o dir] [--dark] [--orient auto|down|right]
                           文書の全部の図を1つのフォルダに書き出す(既定: 一時フォルダの devview-images/<id>)
  image <file> --page [<page>] [-o out.webp] [--dark]
                           ページ全体(題から最後まで)を縦長の WebP に書き出す(名前は <id>.webp、続きのページは <id>.<page>.webp)。
                           <page> で続きのページ(<id>.<page>.md)を選ぶ(なければ渡したファイルのページ)。
                           長くて1枚に入らない文書は見出しの前で区切り、<名前>-01.webp・-02.webp… に分ける
  image <file> --list [--json]
                           画像にできる図の一覧(渡し直すとその図だけに当たる指定 target・ID・題・前の見出し・ページ・
                           選んで見る部品の項目・既定の書き先)を出す。--json で配列にする
  image <file> --section <見出し> [-o out.webp] [--dark]
                           見出し(# 〜 ###)の節(その見出しから、次の同じ段以上の見出しの前まで)を WebP に書き出す
                           (名前は <id>-<見出し>.webp)。見出しは文字か # のリンクの行き先で選ぶ(続きのページも探す)。
                           長い節はページと同じく -01.webp・-02.webp… に分ける
  image の共通: -o を省くと、OS の一時フォルダの devview-images/<id>/ に書く(文書のフォルダやリポジトリには書かない)。
                           --format png|webp で形式を選ぶ(既定 webp。-o の拡張子と同じ意味で、食い違えば止める)。
                           --json で書いたファイルごとの {path(絶対パス), bytes, contentType, width, height, title, alt, name} を配列で出す
  outline <file> [--json]  文書をレビューする側のための事実の一覧(節ごとの見出し・部品のキーと行・地の文の字数、
                           部品の数、同じ部品の続き、check の error と warn)を出す。判断は出さない
  icons [--accept azure]   クラウドの公式アイコンを各社の配布元から、公式のないサービスのロゴを
                           Iconify のアイコン集(npm)から取得する(service から自動で出る)。
                           配布ページで同意を求める提供元は、規約を読んで同意したときだけ --accept で取る
  --no-link-icons          publish・serve・image で、外へのリンク(https)の前に出すサイトのアイコンを取りに行かない
                           (既定は書き出す時にリンク先のサイトから /favicon などを取り、HTML に埋め込む。
                           ~/.cache/devview/favicons に 30 日置く。環境変数 DEVVIEW_LINK_ICONS=0 でも止まる)
  -v, --version            版を出す
  -h, --help               この説明を出す`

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
  case "recipe": {
    if (!args.length || (args.length === 1 && ["--help", "-h", "--list"].includes(args[0]))) {
      console.log(recipeHelp)
      break
    }
    const out = flag("-o", "report.html")
    const log = flag("--log", "work.json")
    if (args.length !== 1 || (out && !/\.(html|md)$/.test(out))) {
      console.error(recipeHelp)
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
      console.error(`使い方: ${cli} catalog [-o out.html]`)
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
    process.exit(check(args.length ? args : [".devview"]))
  }
  case "serve": {
    const port = Number(flag("--port", "4173") ?? 4173)
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      console.error(`${c.red}--port には 0〜65535 の数を指定してください。${c.reset}`)
      process.exit(1)
    }
    const { serve } = await import("./document-commands.js")
    const code = serve(args[0], port)
    if (code) process.exit(code)
    break
  }
  case "publish": {
    const out = flag("-o", ".devview/<id>.html")
    if (!args[0]) {
      console.error(help)
      process.exit(1)
    }
    const { publish } = await import("./document-commands.js")
    process.exit((await publish(args, out)) ? 0 : 1)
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
      console.error(help)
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
