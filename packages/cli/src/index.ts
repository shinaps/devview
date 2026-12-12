import { execFileSync } from "node:child_process"
import { writeRecipe, recipeHelp } from "./recipes/index.js"
import { createDocumentServer } from "./server.js"
import { appendFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { homedir, tmpdir } from "node:os"
import { docPages, docBodyProse, docProse, MAX_DOC_CHARS, pageFile, pageOrder } from "@shinaps/devview-schema"
import { guideHtml } from "./html.js"
import { downloadIcons } from "./icons.js"
import { formatOf, image, isFormat, isOrient, listLines, writeOut, type ImageFormat, type ImageOpts, type Listed, type Written } from "./image.js"
import { outline, outlineLines } from "./outline.js"
import { linkIconsOff } from "./link-icons.js"
import { isSpecFile, load, pageFiles, pageOf, pageOwner, specFiles, type Loaded } from "./documents.js"
import { buildHtml } from "./delivery.js"
import { VIEWER_DIST, NOT_BUILT, viewerIsStale, STALE } from "./viewer.js"

const includeLinkIcons = !linkIconsOff(process.argv.slice(2))
const c = { red: "\x1b[31m", yellow: "\x1b[33m", green: "\x1b[32m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }

/**
 * 文書とデータはコミットしない使い捨てなので、.devview/ が git に無視されていなければ利用者のグローバルの ignore に足す。
 * リポジトリの .gitignore は人のものなので触らない。git がない・リポジトリの外なら何もしない
 */
function ignoreSpecs(files: string[]) {
  const dirs = [...new Set(files.map((f) => dirname(resolve(f))).filter((d) => basename(d) === ".devview"))]
  for (const d of dirs) {
    const git = (...a: string[]) =>
      execFileSync("git", ["-C", d, ...a], { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim()
    try {
      if (git("rev-parse", "--is-inside-work-tree") !== "true") continue
    } catch {
      continue
    }
    try {
      git("check-ignore", "-q", join(d, "x.json"))
      continue // 無視されている(終了コード0)
    } catch (e) {
      // 1 は無視されていない。それ以外(128 など)は確かめられなかったので、ignore を書き換えずに知らせる
      if ((e as { status?: number }).status !== 1) {
        console.warn(
          `${c.yellow}注意${c.reset} ${d} が git に無視されているか確かめられませんでした。.devview/ を git に入れないよう、git check-ignore ${join(d, "x.json")} で確かめてください`,
        )
        continue
      }
    }
    let f = ""
    try {
      f = git("config", "--global", "--get", "core.excludesFile").replace(/^~(?=\/|$)/, homedir())
    } catch {
      /* 未設定なら git の既定の場所 */
    }
    f ||= join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "git", "ignore")
    // 書けなくても確かめは続ける(ignore は付け足しの手間を省くためで、検証そのものではない)
    try {
      mkdirSync(dirname(f), { recursive: true })
      appendFileSync(f, "\n.devview/\n")
      console.log(`${c.dim}.devview/ を git のグローバルの ignore(${f})に足しました${c.reset}`)
    } catch (e) {
      console.warn(
        `${c.yellow}注意${c.reset} .devview/ を git のグローバルの ignore(${f})に足せませんでした(${(e as Error).message})。文書を git に入れないよう、${f} に .devview/ の行を足してください`,
      )
    }
  }
}

/* ---------- check ---------- */
/** 打ち間違えたパスを黙って飛ばすと、検証が通ったように見える。check と publish で同じ文言で知らせる */
const notFound = (t: string, hint = "") => console.error(`${c.red}文書が見つかりません:${c.reset} ${t}${hint}`)

/** 1つの文書の誤りと注意。check と publish で同じ形で出す */
function report(v: Loaded, log: (s: string) => void) {
  for (const e of v.errors) log(`  ${c.red}error${c.reset} ${c.dim}${e.path || "(root)"}${c.reset} ${e.message}`)
  for (const w of v.warnings) log(`  ${c.yellow}warn${c.reset}  ${c.dim}${w.path}${c.reset} ${w.message}`)
}

function check(targets: string[]): number {
  const missing = targets.filter((t) => !specFiles(t).length)
  for (const t of missing) notFound(t)
  // 書き手は文書を書いた .devview/ の中でそのまま check しがち。既定の .devview はその1つ上から見る場所
  if (missing.length && basename(process.cwd()) === ".devview")
    console.error(`いまは .devview/ の中にいます。1つ上のフォルダ(${dirname(process.cwd())})で devview check を実行してください(ここでなら devview check . でも見られます)`)
  const files = targets.flatMap(specFiles)
  if (!files.length) return 1
  ignoreSpecs(files)
  let bad = missing.length
  for (const f of files) {
    const v = load(f)
    // 文書(.md)も一緒に確かめたことがわかるように、組になった文書の名前も出す
    const md = f.endsWith(".json") && existsSync(f.replace(/\.json$/, ".md")) ? ` + ${basename(f.replace(/\.json$/, ".md"))}` : ""
    // ページも一緒に確かめたことがわかるように、ページのファイルの名前も出す
    const pages = pageFiles(f)
      .map((p) => ` + ${basename(p.file)}`)
      .join("")
    const name = basename(f) + md + pages
    // 字数は成功の行にも2つ出す。地の文(表・チェックリスト・注記・コードを除く)は書き手が型の目安と比べる数、全体は上限 2500 の注意と同じ数え方。
    // 2500 は目標と読まれないよう「上限」と出し、全体の後ろに置く(地の文と並べて上限が地の文に掛かると読まれないように)
    const prose = v.spec?.doc?.trim() ? ` ${c.dim}地の文 ${docBodyProse(v.spec.doc)}字・全体 ${docProse(v.spec.doc)}字(上限 ${MAX_DOC_CHARS})${c.reset}` : ""
    if (v.ok) console.log(`${c.green}✓${c.reset} ${name}${prose}${v.warnings.length ? ` ${c.yellow}(注意 ${v.warnings.length})${c.reset}` : ""}`)
    else {
      bad++
      console.log(`${c.red}✗${c.reset} ${c.bold}${name}${c.reset}`)
    }
    report(v, console.log)
  }
  return bad ? 1 : 0
}

/* ---------- serve ---------- */
/**
 * target を渡さなければ既定の .devview(なければ作る)。フォルダを渡すとその直下の文書を一覧にする。
 * 文書のファイルを渡すと、その文書(と同じ名前の .json)だけを一覧にし、その文書を選んだ URL を出す
 * (リポジトリの根の README.md を渡しても、隣の CHANGELOG.md などを文書として並べない)
 */
function serve(target: string | undefined, port: number): number | undefined {
  let dir = resolve(target ?? ".devview")
  let pick: string | undefined
  if (!existsSync(dir)) {
    // 打ち間違えたパスのフォルダを黙って作ると、空のビューアが開いて原因がわからない
    if (target) {
      console.error(`${c.red}フォルダが見つかりません:${c.reset} ${target}。文書(.devview/<id>.md)のあるフォルダか文書のファイルを渡してください(省くと .devview を開きます)`)
      return 1
    }
    mkdirSync(dir, { recursive: true })
  } else if (statSync(dir).isFile()) {
    if (!isSpecFile(dir)) {
      console.error(`${c.red}文書ではありません:${c.reset} ${target}。文書(.md)かデータ(.json)のファイルか、それらのあるフォルダを渡してください`)
      return 1
    }
    // 同じ名前の .json があれば、それと組の文書として選ぶ。ページのファイルなら、そのページの文書を選ぶ
    pick = pageOwner(dir) ?? dir
    dir = dirname(dir)
  }
  const { server, listening, initialId } = createDocumentServer(dir, pick, includeLinkIcons)
  server.on("error", (e: NodeJS.ErrnoException) => {
    console.error(`${c.red}起動できません:${c.reset} ${e.code === "EADDRINUSE" ? `ポート ${port} は使用中です。--port で別の番号を指定してください。` : e.message}`)
    process.exit(1)
  })
  // 文書と参照先のコードを返すので、同じネットワークの別の機械からは読ませない
  server.listen(port, "127.0.0.1", () => {
    console.log(`${c.green}devview${c.reset} ${dir}`)
    if (viewerIsStale()) console.warn(`  ${c.yellow}注意${c.reset} ${STALE}`)
    // --port 0 では OS が選んだ番号を出す。文書のファイルを渡されたら、その文書を選んだ URL にする
    const doc = initialId()
    console.log(`  ${c.bold}http://127.0.0.1:${listening()}/${doc ? `?doc=${encodeURIComponent(doc)}` : ""}${c.reset} をブラウザで開いてください`)
  })
}

/* ---------- publish ---------- */
/** id から作るファイル名。区切りや .. を含む id でも、今のフォルダの外やない場所に書かない */
const htmlName = (id: string) => `${id.replace(/[\\/:*?"<>|]|\.\./g, "_")}.html`

/** 複数の文書を渡すと1つの HTML にまとめ、ビューアの上のバーで切り替えられるようにする。files は渡されたパスのまま(案内に使う) */
async function publish(files: string[], out?: string, quiet = false): Promise<number> {
  // ない・フォルダのパスは check と同じく見つからないと出す(フォルダの文書を黙って読まない)
  const missing = files.filter((f) => !existsSync(f) || !statSync(f).isFile())
  for (const f of missing) notFound(f, existsSync(f) ? "(publish にはフォルダではなく、文書(.md)かデータ(.json)のファイルを渡してください)" : "")
  if (missing.length) return 1
  const vs = files.map((f) => load(resolve(f)))
  // 誤りも注意も check と同じ形で出す(注意を見ずに書き出さないように)。出力の HTML のパスと混ざらないよう stderr に
  vs.forEach((v, i) => {
    if (!v.errors.length && !v.warnings.length) return
    console.error(`${v.ok ? `${c.yellow}注意${c.reset}` : `${c.red}✗${c.reset}`} ${files[i]}`)
    report(v, console.error)
  })
  const built = await buildHtml(vs, files, includeLinkIcons)
  if ("problems" in built) {
    for (const p of built.problems) console.error(`${c.red}${p}${c.reset}`)
    return 1
  }
  if (viewerIsStale()) console.warn(`${c.yellow}注意${c.reset} ${STALE}`)
  const dest = resolve(out ?? htmlName(vs[0].spec!.feature.id))
  if (!writeOut(dest, built.html, (s) => console.error(`${c.red}${s}${c.reset}`))) return 1
  // 大きさはファイルの大きさ(バイト)で出す。文字数で数えると日本語の多い文書で小さく出る
  if (!quiet) console.log(`${c.green}✓${c.reset} ${dest} (${(Buffer.byteLength(built.html) / 1024).toFixed(0)} KB)`)
  return 0
}

/* ---------- image ---------- */
/** 文書の図・ページ全体を画像にする。一時フォルダに書き出した HTML を手元の Chrome で開き、ビューアと同じ作り方で書き出す */
async function images(file: string, o: Omit<ImageOpts, "log" | "warn" | "wrote" | "listed">, json: boolean): Promise<number> {
  const warn = (s: string) => console.error(`${c.red}${s}${c.reset}`)
  const tmp = mkdtempSync(join(tmpdir(), "devview-image-"))
  const clean = () => rmSync(tmp, { recursive: true, force: true })
  // Ctrl-C・kill で止めても一時フォルダを残さない(finally は走らない)。Chrome は playwright が終わりに閉じる
  const stop = (signal: NodeJS.Signals) => {
    clean()
    process.exit(signal === "SIGINT" ? 130 : 143)
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  try {
    const html = join(tmp, "doc.html")
    const code = await publish([file], html, true)
    if (code) return code
    const spec = load(resolve(file)).spec!
    const doc = spec.feature.id.replace(/[\\/:*?"<>|]|\.\./g, "_")
    // 図は全ページから探す(目次と同じ並び)。--page はページの名前(なければ、渡したファイルのページ)のページ全体
    const pages = spec.pages?.length ? pageOrder(spec).order : [""]
    const target = o.page && o.section === undefined ? (o.target ?? pageOf(file)) : o.target
    if (o.page && o.section === undefined && !pages.includes(target ?? "")) {
      warn(
        `ページ「${target}」がありません。--page の後ろには、ページの名前(${pageFile(spec.feature.id, "<page>")} の <page>)を書いてください。この文書のページ: ${pages.map((p) => p || "(最初のページ。名前なし)").join("・")}`,
      )
      return 1
    }
    const pageTitles = Object.fromEntries(docPages(spec).map((p) => [p.id, p.title]))
    // --json は標準出力を JSON 1つだけにする(書けた分は、途中で失敗しても出す)。注意・失敗は今どおり標準エラー
    const wrote: Written[] = []
    let listed: Listed[] | undefined
    const done = await image(html, doc, pages, {
      ...o,
      target,
      pageTitles,
      log: (s) => console.log(`${c.green}✓${c.reset} ${s}`),
      warn,
      listed: (l: Listed[]) => (listed = l),
      ...(json ? { wrote: (w: Written) => wrote.push(w) } : {}),
    })
    if (o.list && listed) console.log(json ? JSON.stringify(listed, null, 2) : listLines(listed))
    else if (json && !o.list) console.log(JSON.stringify(wrote, null, 2))
    return done
  } catch (e) {
    // 時間切れも思いがけない失敗も、スタックトレースではなく1行で出す
    const why = (e as Error).name === "TimeoutError" ? "文書と図の描画が時間内に終わりませんでした" : (e as Error).message.split("\n")[0]
    warn(`画像を書き出せませんでした(${why})。devview serve で文書を開き、図が描けるか確かめてください`)
    return 1
  } finally {
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
    clean()
  }
}

/* ---------- outline ---------- */
/**
 * レビューする側(devview-review のスキル)の手助けに、1つの文書の節ごとの部品・地の文の字数・同じ部品の続き・check の結果を出す。
 * 出すのは機械で取れる事実だけで、部品が合うかの判断は診る側がする(判断を出すと、診る側がそれを答えにして読まなくなる)
 */
function outlineCmd(file: string | undefined, json: boolean): number {
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    notFound(file ?? "(なし)", "(outline には文書(.md)かデータ(.json)のファイルを1つ渡してください)")
    return 1
  }
  const v = load(resolve(file))
  if (!v.spec) {
    console.log(`${c.red}✗${c.reset} ${file}`)
    report(v, console.log)
    return 1
  }
  const docs = [v.spec.doc ?? "", ...(v.spec.pages ?? []).map((p) => p.doc)]
  const prose = docs.reduce((n, d) => n + docBodyProse(d), 0)
  const whole = docs.reduce((n, d) => n + docProse(d), 0)
  const o = outline(v.spec)
  if (json) {
    console.log(JSON.stringify({ file: basename(v.file), prose, whole, ...o, errors: v.errors, warnings: v.warnings }, null, 2))
    return 0
  }
  console.log(`${v.spec.feature.title}(${basename(v.file)}${docs.length > 1 ? ` ほか ${docs.length - 1} ページ` : ""})  地の文 ${prose}字・全体 ${whole}字`)
  for (const l of outlineLines(o)) console.log(l)
  console.log(`check: error ${v.errors.length}・warn ${v.warnings.length}`)
  report(v, console.log)
  return 0
}

/* ---------- main ---------- */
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
const VERSION: string = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")).version
const help = `devview <command>

  recipe [名前] [-o 出力先] 開発時間・コードの構成・変更の集中を可視化（名前を省くと一覧）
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
      console.error("使い方: devview catalog [-o out.html]")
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
  case "check":
    process.exit(check(args.length ? args : [".devview"]))
  case "serve": {
    const port = Number(flag("--port", "4173") ?? 4173)
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      console.error(`${c.red}--port には 0〜65535 の数を指定してください。${c.reset}`)
      process.exit(1)
    }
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
    process.exit(await publish(args, out))
  }
  case "image": {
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
    const json = args.includes("--json")
    process.exit(
      outlineCmd(
        args.find((a) => a !== "--json"),
        json,
      ),
    )
  }
  case "icons":
    process.exit(await downloadIcons((flag("--accept", "azure") ?? "").split(",").filter(Boolean), console.log, (s) => console.warn(`${c.yellow}${s}${c.reset}`)))
  case "--help":
  case "-h":
  case undefined:
    console.log(help)
    process.exit(0)
  default:
    console.error(`${c.red}${cmd} というコマンドはありません。${c.reset}\n\n${help}`)
    process.exit(1)
}
