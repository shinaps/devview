import { execFileSync } from "node:child_process"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { appendFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, readdirSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs"
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path"
import { homedir, tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import {
  allBlocks,
  diffSides,
  docPages,
  docBodyProse,
  docImages,
  docProse,
  fencePath,
  IMAGE_TYPES,
  MAX_DOC_CHARS,
  PAGE_ID,
  pageFile,
  pageOrder,
  parseDoc,
  parseInlineSpec,
  specBlocks,
  specCodes,
  splitTitle,
  validate,
  type Spec,
  type Validation,
} from "@shinaps/devview-schema"
import { withDocumentData } from "./html.js"
import { grammarsFor, langsFor } from "./highlight.js"
import { downloadIcons, iconCache, iconsFor, specComponents } from "./icons.js"
import { formatOf, image, isFormat, isOrient, listLines, REPO, writeOut, type ImageFormat, type ImageOpts, type Listed, type Written } from "./image.js"
import { embedImages, type DocImage } from "./embed-images.js"
import { outline, outlineLines } from "./outline.js"
import { linkHosts, linkIcons, linkIconsOff } from "./link-icons.js"

const here = dirname(fileURLToPath(import.meta.url))
const VIEWER_DIST = resolve(here, "../../viewer/dist")
const NOT_BUILT = `ビューアがビルドされていません。開発版は ${REPO} で bun run build を実行してください。配布版は https://github.com/shinaps/devview の手順で更新してください。`
/**
 * 外へのリンクのサイトのアイコンを取りに行くか(--no-link-icons・DEVVIEW_LINK_ICONS=0 で止める)。引数から外すのは main で、
 * publish・serve・image のどれでも同じ設定を使う
 */
const LINK_ICONS = !linkIconsOff(process.argv.slice(2))
/** 文書で使った外へのリンクのアイコン(ホスト → data URL)。止めているときは取りに行かず、キャッシュも見ない */
const linkIconsFor = async (specs: Spec[]) => (LINK_ICONS ? await linkIcons(linkHosts(specs)) : {})
const c = { red: "\x1b[31m", yellow: "\x1b[33m", green: "\x1b[32m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }

/** ビューアのソース(とスキーマ)が dist より新しいか。リポジトリを直接リンクして使うので、ビルドし忘れると古い見た目で書き出してしまう */
function viewerIsStale(): boolean {
  const built = join(VIEWER_DIST, "index.html")
  if (!existsSync(built)) return false
  const since = statSync(built).mtimeMs
  const newer = (dir: string): boolean =>
    existsSync(dir) &&
    readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? newer(join(dir, e.name)) : (statSync(join(dir, e.name), { throwIfNoEntry: false })?.mtimeMs ?? 0) > since,
    )
  return [resolve(here, "../../viewer/src"), resolve(here, "../../schema/src")].some(newer)
}
const STALE = `ビューアのソースがビルドより新しくなっています。pnpm --dir ${REPO} build で作り直してください。`

/**
 * 1つの文書は、文書(<id>.md)と、部品の材料のデータ(<id>.json)の組。データは文書の部品の材料なので、なくてもよい(データのない文書)。
 * フォルダからは、.json と、同じ名前の .json がない .md を文書として読む
 */
const isSpecFile = (f: string) => f.endsWith(".json") || f.endsWith(".md")

/**
 * ページのファイル(<a>.<page>.md)なら、その文書の最初のファイル(<a>.json、なければ <a>.md)。
 * <a>.md か <a>.json があるときだけページとして扱う(今ある <a>.<b>.md の読み方は変えない)
 */
function pageOwner(file: string): string | undefined {
  const m = /^(.+)\.([^.]+)\.md$/.exec(basename(file))
  if (!m || !PAGE_ID.test(m[2])) return undefined
  const dir = dirname(file)
  return [".json", ".md"].map((ext) => join(dir, m[1] + ext)).find((f) => existsSync(f))
}

/** 文書のほかのページ(最初のページを除く)。main は文書の .json か .md。並びは名前の順(画面の目次はリンクをたどった順に並べ直す) */
function pageFiles(main: string): { id: string; file: string }[] {
  const base = basename(main).replace(/\.(json|md)$/, "")
  const dir = dirname(main)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .flatMap((f) => {
      const id = f.startsWith(`${base}.`) && f.endsWith(".md") ? f.slice(base.length + 1, -3) : ""
      return PAGE_ID.test(id) ? [{ id, file: join(dir, f) }] : []
    })
    .sort((a, b) => a.id.localeCompare(b.id))
}

/** 文書のほかのページを読む。題はページの「# 題」、なければページの名前 */
function readPages(main: string): NonNullable<Spec["pages"]> {
  return pageFiles(main).map(({ id, file }) => {
    const { title, body } = splitTitle(readFileSync(file, "utf8"))
    return { id, title: title ?? id, doc: body }
  })
}

/** ページのファイル(<a>.<page>.md)なら、その <page>。最初のページか、ページでないファイルなら "" */
const pageOf = (file: string) => (pageOwner(resolve(file)) ? /\.([^.]+)\.md$/.exec(basename(file))![1] : "")

function specFiles(target: string): string[] {
  const p = resolve(target)
  if (!existsSync(p)) return []
  if (statSync(p).isFile()) return [pageOwner(p) ?? p]
  const names = readdirSync(p)
  return names
    .filter((f) => f.endsWith(".json") || (f.endsWith(".md") && !names.includes(f.replace(/\.md$/, ".json")) && !pageOwner(join(p, f))))
    .map((f) => join(p, f))
    .sort()
}

/** データの文書は、JSON と同じ名前の .md(.devview/<id>.json なら .devview/<id>.md) */
const docFile = (file: string) => file.replace(/\.json$/, ".md")

type Loaded = Validation & { file: string; images?: Record<string, DocImage> }

/** 文書の画像を読んで埋め込む。読めない画像はエラーにする(画像の抜けた文書を書き出さない) */
function withImages(v: Loaded, md: string): Loaded {
  if (!v.spec?.doc && !v.spec?.pages?.length) return v
  const before = v.errors.length
  const id = v.spec.feature.id
  const images = embedImages(md, [{ doc: v.spec.doc ?? "" }, ...(v.spec.pages ?? []).map((p) => ({ doc: p.doc, file: pageFile(id, p.id) }))], v.errors)
  return { ...v, ok: v.ok && v.errors.length === before, images }
}

/**
 * 文書とデータを読んで確かめる。読めない・ないファイルや、画像・アイコンを読む途中の失敗も、例外にせず誤りとして返す
 * (check は残りのファイルを確かめ続け、serve は動き続ける)
 */
function load(given: string): Loaded {
  // ページのファイルを渡されたら、その文書として読む(ページだけを1つの文書として確かめると、ほかのページへのリンクがみな切れる)
  const file = pageOwner(given) ?? given
  try {
    return read(file)
  } catch (e) {
    return {
      file,
      ok: false,
      errors: [{ path: "", message: `${file} を読めません(${(e as Error).message.split("\n")[0]})。ファイルがあり、読める権限があるか確かめてください` }],
      warnings: [],
    }
  }
}

function read(file: string): Loaded {
  // データのない文書。同じ名前の .json があればそちらから読む
  if (file.endsWith(".md")) {
    const json = file.replace(/\.md$/, ".json")
    if (existsSync(json)) return read(json)
    const id = basename(file, ".md")
    const { title, body } = splitTitle(readFileSync(file, "utf8"))
    const pages = readPages(file)
    const v = validate({ feature: { id, title: title ?? id }, doc: body, ...(pages.length ? { pages } : {}) })
    if (v.spec) inlineIcons(v.spec, v.warnings)
    return withImages({ file, ...v }, file)
  }
  let raw
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (e) {
    // ない・読めないファイルは load が受ける
    if (!(e instanceof SyntaxError)) throw e
    return { file, ok: false, errors: [{ path: "", message: `JSON として読めません: ${e.message}` }], warnings: [] }
  }
  // 文書は .md にだけ書く。JSON に doc があっても使わない(書き場所を1つにする)
  const inJson = raw && typeof raw === "object" && "doc" in raw
  let hidden: { md: string; data: string } | undefined
  if (raw && typeof raw === "object") {
    const md = docFile(file)
    if (existsSync(md)) {
      const { title, body } = splitTitle(readFileSync(md, "utf8"))
      raw.doc = body
      // 題名はデータの feature.title を優先し、なければ文書の「# 題」を使う
      if (title && raw.feature && typeof raw.feature === "object" && !raw.feature.title) raw.feature.title = title
      // 両方に書いて違うと、文書の「# 題」は画面のどこにも出ない。書き手は文書の題が出ると思って書くので知らせる
      else if (title && typeof raw.feature?.title === "string" && raw.feature.title.trim() !== title) hidden = { md: title, data: raw.feature.title.trim() }
    } else delete raw.doc
    const pages = readPages(file)
    if (pages.length) raw.pages = pages
    else delete raw.pages
  }
  const v = validate(raw)
  if (v.spec) {
    const before = v.errors.length
    embedIcons(file, v.spec, v.errors, v.warnings)
    inlineIcons(v.spec, v.warnings)
    v.ok &&= v.errors.length === before
  }
  if (hidden)
    v.warnings.push({
      path: "feature.title",
      message: `題名はデータの feature.title「${hidden.data}」になり、文書の最初の「# ${hidden.md}」は出ません。文書の題を出すなら feature.title を消し、データの題でよいなら文書の「# 」の行を消してください`,
    })
  if (inJson) v.warnings.push({ path: "doc", message: `文書は JSON ではなく ${basename(docFile(file))} に書いてください(JSON の doc は使いません)` })
  return withImages({ file, ...v }, docFile(file))
}

/** コンポーネントのアイコンにできる画像と、その大きさの上限(1つの HTML に入れるので、図のアイコンとして十分な大きさまで) */
const ICON_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" }
const ICON_MAX = 100 * 1024

/**
 * コンポーネントの icon(データの JSON からの相対パス)の画像を読み、data URL にして埋め込む。HTML には、使った画像だけが入る。
 * データのフォルダの外を指すもの(URL・絶対パス・..・外を指すリンク)はエラーにする(秘密のファイルを誤って HTML に入れない。文書の画像と同じ規則)。
 * 読めない・種類が違う・大きすぎるものは知らせて外す(図は種類のアイコンで描く)。
 * SVG も <img> で出すので、中のスクリプトは動かない
 */
function embedIcons(file: string, spec: Spec, errors: Validation["errors"], warnings: Validation["warnings"]) {
  const dir = realpathSync(dirname(file))
  for (const { comp, at } of specComponents(spec)) {
    if (!comp.icon || comp.icon.startsWith("data:")) continue
    const icon = comp.icon
    const path = resolve(dir, icon)
    const real = existsSync(path) ? realpathSync(path) : undefined
    const outside = /^[a-z][a-z0-9+.-]*:/i.test(icon)
      ? `アイコン ${icon} は URL です。HTML は1枚で完結させ、外の URL は読みません。画像をデータの JSON と同じフォルダか、その下に保存して相対パスで書いてください`
      : /^[/\\~]/.test(icon) || icon.split(/[/\\]/).includes("..") || (real && real !== dir && !real.startsWith(dir + sep))
        ? `アイコン ${icon} がデータの JSON のフォルダの外を指しています。秘密のファイルを誤って埋め込まないよう、画像そのものをデータの JSON と同じフォルダか、その下に置いて相対パスで書いてください`
        : ""
    if (outside) {
      errors.push({ path: at, message: outside })
      delete comp.icon
      continue
    }
    const type = ICON_TYPES[extname(path).toLowerCase()]
    const problem = !type
      ? `アイコンは ${Object.keys(ICON_TYPES).join(" / ")} の画像にしてください`
      : !real
        ? `アイコンの画像 ${icon} がありません(データの JSON からの相対パスで書きます)`
        : statSync(real).size > ICON_MAX
          ? `アイコンの画像 ${icon} が ${ICON_MAX / 1024}KB を超えています`
          : ""
    if (problem) {
      warnings.push({ path: at, message: `${problem}。種類のアイコンで描きます` })
      delete comp.icon
    } else comp.icon = `data:${type};base64,${readFileSync(real!).toString("base64")}`
  }
}

/**
 * 文書の中にその場で書いた構成図の icon(画像のパス)は、HTML に埋め込めない(文書の文字のまま描くので、ビューアは画像を読めない)。
 * 書いてあれば知らせる。service の公式アイコン・ロゴは埋め込むのでそちらを案内する
 */
function inlineIcons(spec: Spec, warnings: Validation["warnings"]) {
  for (const b of allBlocks(specBlocks(spec))) {
    if (b.type !== "arch" || b.inline === undefined) continue
    const r = parseInlineSpec(b.inline, spec)
    if ("error" in r) continue
    // その場の手順図がデータから引いたコンポーネントの icon は、データの側で埋め込む
    for (const comp of r.spec.components)
      if (comp.icon && !comp.icon.startsWith("data:") && !spec.components.some((d) => d.id === comp.id && d.icon === comp.icon))
        warnings.push({
          path: `文書 ${b.line} 行目`,
          message: `その場で書いた${r.label}のコンポーネント ${comp.id} の icon(${comp.icon})は HTML に埋め込めません(書き出した HTML やアーティファクトでは画像が出ません)。画像のアイコンを使うなら、コンポーネントをデータの JSON の components に書いて \`\`\`devview <id> で置くか、service を書いて devview icons のアイコンで描いてください`,
        })
  }
}

/* ---------- 実装レビューのコード ---------- */

/** 文書のファイルの、リポジトリ(git のルート、なければ文書のフォルダ)からの相対パス。コピーする文でどの文書かを示すのに使う */
function specFile(file: string): { file: string } {
  const dir = dirname(file)
  let root = realpathSync(dir)
  try {
    root = realpathSync(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim())
  } catch {
    /* git の外 */
  }
  return { file: relative(root, realpathSync(file)) }
}

/** 実装レビューと文書が指すファイルのパスと、文書のコードの囲みの言語。色付けする言語を決めるのに使う */
const codePaths = (spec: Spec) =>
  new Set([
    ...specCodes(spec).map((x) => x.code.path),
    // 文書のふつうのコードの囲み(JSON の例など)も、書いた言語で色付けする
    ...allBlocks(specBlocks(spec)).flatMap((b) => (b.type === "code" && b.lang ? [fencePath(b.lang)] : [])),
  ])

/**
 * 色付けするコードと言語(要る文法を選ぶのに使う)。ビューアが色付けするのと同じ単位にする: 差分は変更前・変更後のそれぞれ(diffSides)、
 * 文書のコードの囲みはその中身
 */
const codeTexts = (spec: Spec, langs: Record<string, string>) =>
  [
    ...specCodes(spec).flatMap((x) => (x.code.diff ? diffSides(x.code.diff).map((side) => ({ path: x.code.path, text: side.join("\n") })) : [])),
    ...allBlocks(specBlocks(spec)).flatMap((b) => (b.type === "code" && b.lang ? [{ path: fencePath(b.lang), text: b.text }] : [])),
  ].flatMap((c) => (langs[c.path] ? [{ lang: langs[c.path], text: c.text }] : []))

/** serve が1つの文書と一緒に返す、文書のファイル・言語・文法と、使ったクラウドの公式アイコン(取得してあれば) */
async function withCode(file: string, spec: Spec) {
  const langs = langsFor(codePaths(spec))
  return { ...specFile(file), langs, grammars: await grammarsFor(Object.values(langs), codeTexts(spec, langs)), icons: iconsFor([spec]), linkIcons: await linkIconsFor([spec]) }
}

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
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
}

/**
 * 文書のファイルが読む画像とアイコンのファイル(絶対パス)。画像やアイコンを保存・削除したとき、読み直す文書を選ぶのに使う。
 * 読めないファイルは何も読まないものとする(そのファイル自身の保存で読み直す)
 */
function assetsOf(f: string): Set<string> {
  const out = new Set<string>()
  try {
    const md = docFile(f)
    for (const page of [md, ...pageFiles(f).map((p) => p.file)])
      if (existsSync(page)) for (const x of docImages(parseDoc(readFileSync(page, "utf8")))) out.add(resolve(dirname(page), x.path))
    if (f.endsWith(".json")) {
      const raw = JSON.parse(readFileSync(f, "utf8"))
      const comps = [...(raw?.components ?? []), ...(raw?.views ?? []).flatMap((v: { components?: unknown[] }) => v?.components ?? [])]
      for (const comp of comps) if (typeof comp?.icon === "string" && !comp.icon.startsWith("data:")) out.add(resolve(dirname(f), comp.icon))
    }
  } catch {
    /* 読めないファイル */
  }
  return out
}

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
    const main = pageOwner(dir) ?? dir
    pick = main.endsWith(".md") && existsSync(main.replace(/\.md$/, ".json")) ? main.replace(/\.md$/, ".json") : main
    dir = dirname(dir)
  }
  /** 一覧に出す文書。ファイルを渡したときはその文書だけ(消すと空になる) */
  const files = () => specFiles(pick ?? dir)
  const clients = new Set<ServerResponse>()
  // 同じ feature.id のファイルが複数あると片方が隠れるので、2つ目以降はファイル名で区別する
  // 編集の途中で読めなくなったファイルは、最後に読めたときの id と題名で返す。ファイル名に変わると、ビューアが別の文書と思って
  // 描き直し(スクロールの位置を失う)、切り替えのメニューにもファイル名が出る。serve を起動してから一度も読めていなければファイル名
  const lastGood = new Map<string, { id: string; title: string }>()
  const known = (f: string) => lastGood.get(f) ?? { id: basename(f).replace(/\.(json|md)$/, ""), title: basename(f) }
  const named = (f: string, v: Validation) => {
    if (v.spec) lastGood.set(f, { id: v.spec.feature.id, title: v.spec.feature.title })
    return known(f)
  }
  /** 一覧の id(重なれば「id (ファイル名)」)とファイル。名前は最後に読めたときのものを使い、ここでは読まない */
  const keys = () => {
    const m = new Map<string, string>()
    for (const f of files()) {
      const { id } = known(f)
      m.set(m.has(id) ? `${id} (${basename(f)})` : id, f)
    }
    return m
  }
  const byId = () => {
    const m = new Map<string, { v: Loaded; f: string; title: string }>()
    for (const f of files()) {
      const v = load(f)
      const { id, title } = named(f, v)
      m.set(m.has(id) ? `${id} (${basename(f)})` : id, { v, f, title })
    }
    return m
  }
  /**
   * 1つの文書を返すときは、一覧を出したときの名前から先にファイルを引き、そのファイルだけを読む(全部の文書を読み直さない)。
   * 読んだ後も同じ id に当たるときだけ使い、id が変わっていれば全部を読み直して引く
   */
  const one = (id: string) => {
    const f = keys().get(id)
    if (f) {
      const v = load(f)
      const { title } = named(f, v)
      if (keys().get(id) === f) return { v, f, title }
    }
    return byId().get(id)
  }
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
    res.end(JSON.stringify(body))
  }
  const send = (event: string, data: unknown) => {
    for (const r of clients) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  // 文書のファイルを読み直して知らせる。消えたファイルも知らせる(ビューアは通知で一覧から読み直すので、消えた文書は一覧から外れ、
  // 開いていたなら最初の文書に移る)
  const reload = (f: string) => {
    if (!existsSync(f)) {
      const { id } = known(f)
      lastGood.delete(f)
      return send("spec-updated", { id, file: basename(f) })
    }
    const v = load(f)
    send(v.ok ? "spec-updated" : "spec-invalid", { id: named(f, v).id, file: basename(f) })
  }
  // 保存は続けて何度も来る(エディタの書き込みが複数回のイベントになる)ので、ファイルごとに少し待ってまとめる。
  // 待ちをファイルごとに分けるのは、続けて別のファイルを保存したとき、先のファイルの通知を消さないため
  const timers = new Map<string, NodeJS.Timeout>()
  const later = (key: string, fn: () => void) => {
    clearTimeout(timers.get(key))
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        fn()
      }, 80),
    )
  }
  /** 保存・削除されたファイル(絶対パス)に合わせて、読み直す文書を知らせる */
  const changedFile = (changed: string) => {
    const ext = extname(changed).toLowerCase()
    // 画像・アイコンを保存・削除したときは、それを貼った・使った文書を読み直す
    if (IMAGE_TYPES[ext] || ICON_TYPES[ext])
      return later(changed, () => {
        for (const f of files()) if (assetsOf(f).has(changed)) reload(f)
      })
    // 文書はフォルダの直下だけ
    if (dirname(changed) !== dir) return
    // 文書(.md)を保存したときは、同じ名前の .json があればそのデータと一緒に読み直す。ページ(<id>.<page>.md)はその文書を読み直す
    const name = basename(changed)
    const owner = name.endsWith(".md") ? pageOwner(changed) : undefined
    const spec = owner ? basename(owner) : name.endsWith(".md") && existsSync(join(dir, name.replace(/\.md$/, ".json"))) ? name.replace(/\.md$/, ".json") : name
    if (!isSpecFile(spec) || (pick && join(dir, spec) !== pick)) return
    later(spec, () => {
      reload(join(dir, spec))
      // 貼った画像・使う icon が変わったかもしれないので、見張る所を合わせ直す
      if (pick) watchPicked()
    })
  }
  /**
   * ファイルを渡したときに見張るフォルダ(その文書のフォルダと、使う画像・icon のフォルダ。下のフォルダは見ない)。
   * ファイルそのものではなくフォルダを見張るのは、エディタが別名に書いて置き換える保存でも見失わないため。
   * フォルダの中のほかのファイルは changedFile で外す(文書のフォルダがリポジトリの根でも、node_modules まで見張らない)
   */
  const watchers = new Map<string, FSWatcher>()
  const watchPicked = () => {
    const want = new Set([dir, ...files().flatMap((f) => [...assetsOf(f)].map((a) => dirname(a)))])
    for (const [d, w] of watchers)
      if (!want.has(d)) {
        w.close()
        watchers.delete(d)
      }
    for (const d of want) {
      if (watchers.has(d) || !existsSync(d)) continue
      const w = watch(d, (_e, name) => name && changedFile(resolve(d, name)))
      // 見張るフォルダが消えても serve は止めない(次に文書を保存したときに合わせ直す)
      w.on("error", () => watchers.delete(d))
      watchers.set(d, w)
    }
  }
  if (pick) watchPicked()
  // フォルダを渡したときは、画像・アイコンを文書の下のフォルダにも置けるので、下のフォルダの保存も聞く
  else watch(dir, { recursive: true }, (_e, name) => name && changedFile(resolve(dir, name)))

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      // 1回の失敗でサーバーごと止めない
      console.error(`${c.red}error${c.reset} ${req.url} ${(e as Error).message}`)
      if (!res.headersSent) json(res, 500, { code: "internal_error" })
      else res.end()
    })
  })
  const listening = () => (server.address() as AddressInfo).port
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    // 別の名前のホストからの読み込みは断る。悪意のあるページが自分の名前を 127.0.0.1 に向け直すと(DNS rebinding)、
    // ブラウザは同じオリジンとして /api の文書や参照先のコードを読ませてしまうため。
    // 見るのはホスト名だけ(rebinding はホスト名で防げる)。SSH のポート転送で手元の番号が変わっても開けるよう、ポートは問わない
    const hostname = /^(\[[^\]]*\]|[^:]*)(?::\d+)?$/.exec(req.headers.host ?? "")?.[1]
    if (hostname !== "127.0.0.1" && hostname !== "localhost" && hostname !== "[::1]") {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" })
      return res.end(`http://127.0.0.1:${listening()} から開いてください(ほかのホスト名からの読み込みは断ります)。`)
    }
    const url = new URL(req.url ?? "/", "http://localhost")
    const m = url.pathname.match(/^\/api\/specs\/([^/]+)$/)
    if (url.pathname === "/api/specs") {
      return json(res, 200, {
        specs: [...byId()].map(([id, { v, f, title }]) => ({ id, title, errors: v.errors.length, file: basename(f) })),
      })
    }
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(": connected\n\n")
      clients.add(res)
      req.on("close", () => clients.delete(res))
      return
    }
    // ビューアの「HTML で保存」: その文書を devview publish と同じ1枚の HTML にして返す(読めない文書は理由を返し、空のビューアを保存させない)。
    // 下の静的ファイルの受け口は知らないパスにもビューアを返すので、その前で受ける
    const asHtml = url.pathname.match(/^\/api\/specs\/([^/]+)\/html$/)
    if (asHtml) {
      let id: string
      try {
        id = decodeURIComponent(asHtml[1])
      } catch {
        return json(res, 400, { code: "bad_id" })
      }
      const hit = one(id)
      if (!hit) return json(res, 404, { code: "spec_not_found", message: `文書 ${id} が見つかりません` })
      const built = await buildHtml([hit.v], [basename(hit.f)])
      if ("problems" in built) return json(res, 422, { code: "not_publishable", message: built.problems.join("\n") })
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      return res.end(built.html)
    }
    if (m) {
      let id: string
      try {
        id = decodeURIComponent(m[1])
      } catch {
        return json(res, 400, { code: "bad_id" })
      }
      const hit = one(id)
      if (!hit) return json(res, 404, { code: "spec_not_found" })
      if (req.method === "GET")
        return json(res, 200, {
          spec: hit.v.spec ?? null,
          validation: { ok: hit.v.ok, errors: hit.v.errors, warnings: hit.v.warnings },
          images: hit.v.images ?? {},
          ...(hit.v.spec ? await withCode(hit.f, hit.v.spec) : {}),
        })
    }
    // 静的ファイル(ビューア)
    if (!existsSync(VIEWER_DIST)) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" })
      return res.end(NOT_BUILT)
    }
    let p = join(VIEWER_DIST, url.pathname === "/" ? "index.html" : url.pathname)
    if (!p.startsWith(VIEWER_DIST) || !existsSync(p) || statSync(p).isDirectory()) p = join(VIEWER_DIST, "index.html")
    res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" })
    res.end(readFileSync(p))
  }
  server.on("error", (e: NodeJS.ErrnoException) => {
    console.error(`${c.red}起動できません:${c.reset} ${e.code === "EADDRINUSE" ? `ポート ${port} は使用中です。--port で別の番号を指定してください。` : e.message}`)
    process.exit(1)
  })
  // 文書と参照先のコードを返すので、同じネットワークの別の機械からは読ませない
  server.listen(port, "127.0.0.1", () => {
    console.log(`${c.green}devview${c.reset} ${dir}`)
    if (viewerIsStale()) console.warn(`  ${c.yellow}注意${c.reset} ${STALE}`)
    // --port 0 では OS が選んだ番号を出す。文書のファイルを渡されたら、その文書を選んだ URL にする
    const doc = pick ? [...byId()].find(([, x]) => x.f === pick)?.[0] : undefined
    console.log(`  ${c.bold}http://127.0.0.1:${listening()}/${doc ? `?doc=${encodeURIComponent(doc)}` : ""}${c.reset} をブラウザで開いてください`)
  })
}

/* ---------- publish ---------- */
/** id から作るファイル名。区切りや .. を含む id でも、今のフォルダの外やない場所に書かない */
const htmlName = (id: string) => `${id.replace(/[\\/:*?"<>|]|\.\./g, "_")}.html`

/**
 * 書き出した HTML に、書き手の手元を指すものが残っていないか。HTML は人に渡して開くものなので、渡した先にない手元のパス
 * (ホーム・作業フォルダ・devview 本体・アイコンのキャッシュ)や file://、外から読み込む URL があると、開けないか手元の様子を漏らす。
 * 外の URL は、ビューア(template)の中の読み込む書き方(script・link・CSS の url()・@import。ビルドが書く小文字だけ。文言の「URL(https://…)」は拾わない)だけを見る。文書の文字はビューアが文字として描くだけで
 * 読み込まれず(画像・アイコンは data: だけを埋め込む)、文の中の http(s) のリンクは押して開く普通のリンクなので許す。
 * 文書の文字はデータの JSON の中に入る(JSON では \\ が2つになる)ので、パスはそのままと JSON の書き方の両方で探す。区切りは / と \ のどちらで書いても、
 * URL に書いたとき(%20 など)も同じパスとして探す。macOS と Windows のファイル名は大文字・小文字を区別しないので、そこでは大小を問わない。
 * 埋め込んだ SVG(アイコン・画像は base64 の data: で入る)は、書き出したツールが手元のパスを中に残すことがある(inkscape:export-filename など)ので、
 * 開いて同じように探す。
 * / やホームのように短すぎるパスは、ほかの文字と見分けられないので探さない
 */
function leaks(html: string, template: string): string[] {
  const paths = [homedir(), process.cwd(), REPO, process.env.DEVVIEW_HOME, iconCache()].filter((p): p is string => !!p && p.split(/[\\/]/).filter(Boolean).length >= 2)
  const fold = process.platform === "darwin" || process.platform === "win32" ? (s: string) => s.toLowerCase() : (s: string) => s
  const svgs = [...html.matchAll(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1], "base64").toString("utf8"))
  const texts = [html, ...svgs].map((t) => ({ raw: t, hay: fold(t) }))
  const out: string[] = []
  const near = (t: string, i: number, len: number) => t.slice(Math.max(0, i - 30), i + len + 30).replace(/\s+/g, " ")
  for (const p of new Set(paths)) {
    const slash = p.replace(/\\/g, "/")
    const forms = new Set([p, slash, p.replace(/\//g, "\\"), encodeURI(slash)].flatMap((f) => [f, JSON.stringify(f).slice(1, -1)]).map(fold))
    const hit = texts.flatMap((t) => [...forms].map((f) => ({ t: t.raw, i: t.hay.indexOf(f), len: f.length }))).find((x) => x.i >= 0)
    if (hit) out.push(`手元のパス ${p} が入っています(…${near(hit.t, hit.i, hit.len)}…)。文書(と貼った画像・アイコン)から手元のパスを消してください`)
  }
  const file = texts.map((t) => ({ t: t.raw, m: /file:\/\//i.exec(t.raw) })).find((x) => x.m)
  if (file) out.push(`file:// が入っています(…${near(file.t, file.m!.index, 7)}…)。手元のファイルは渡した先で開けません。文書(と貼った画像・アイコン)から消してください`)
  const load = /<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import\s+["']?(?:url\()?\s*["']?(?:https?:)?\/\//.exec(
    template,
  )
  if (load)
    out.push(
      `ビューアが外から読み込む URL を含んでいます(…${template.slice(Math.max(0, load.index - 30), load.index + load[0].length + 30)}…)。HTML は1枚で完結させ、外のものを読み込みません。ビューアのビルドを確かめてください`,
    )
  return out
}

/**
 * 読んだ文書から、1枚で開ける HTML(全ページ・データ・アイコン・画像・ビューア入り)を作る。publish と、serve の「HTML で保存」が同じものを返す。
 * 作れなければ理由(1行ずつ)を返す。names は文書を示す名前(案内に使う)
 */
async function buildHtml(vs: Loaded[], names: string[]): Promise<{ html: string } | { problems: string[] }> {
  const bad = names.filter((_, i) => !vs[i].ok || !vs[i].spec)
  if (bad.length) return { problems: [`検証エラーがあるため書き出せません。error を直し、devview check ${bad.join(" ")} で確かめてください。`] }
  // ビューアは文書を feature.id で切り替えるので、同じ id が2つあると片方を開けない
  const ids = vs.map((v) => v.spec!.feature.id)
  const dup = ids.find((id, i) => ids.indexOf(id) !== i)
  if (dup) return { problems: [`feature.id "${dup}" の文書が複数あります。別の id にしてから書き出してください。`] }
  const tpl = join(VIEWER_DIST, "index.html")
  if (!existsSync(tpl)) return { problems: [NOT_BUILT] }
  // 文法は全文書で共有するので1回だけ入れ、文書ごとにはパスと言語の対応だけを持たせる
  const entries = vs.map((v) => ({ spec: v.spec!, ...specFile(v.file), langs: langsFor(codePaths(v.spec!)), images: v.images ?? {} }))
  const grammars = await grammarsFor(
    entries.flatMap((e) => Object.values(e.langs)),
    entries.flatMap((e) => codeTexts(e.spec, e.langs)),
  )
  // U+FFFD は文法の文字範囲などに正しく含まれるが、そのまま書くと壊れた UTF-8 と見分けられず、アーティファクトのアップロードが拒否する。
  // JSON のエスケープにすると読み込み後の値は同じになる
  // クラウドの公式アイコンも文法と同じく全文書で1回だけ入れる。文書で使ったものだけ
  // 外へのリンクのサイトのアイコンも全文書で1回だけ。開いた人の画面は外へ取りに行かないので、書き出す時に取って埋め込む
  const linkIcons = await linkIconsFor(entries.map((e) => e.spec))
  const data = JSON.stringify({ specs: entries, grammars, icons: iconsFor(entries.map((e) => e.spec)), linkIcons })
    .replace(/</g, "\\u003c")
    .replace(/\uFFFD/g, "\\ufffd")
  const template = readFileSync(tpl, "utf8")
  const html = withDocumentData(template, data)
  const leaked = leaks(html, template)
  return leaked.length ? { problems: leaked } : { html }
}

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
  const built = await buildHtml(vs, files)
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
const VERSION: string = JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8")).version
const help = `devview <command>

  catalog [-o out.html]    図や表の見本を1つの HTML に書き出す(既定: devview-catalog.html)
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
  case "catalog": {
    const out = flag("-o", "catalog.html")
    if (args.length) {
      console.error("使い方: devview catalog [-o out.html]")
      process.exit(1)
    }
    const src = resolve(here, "../dist/catalog.json")
    const dest = resolve(out ?? "devview-catalog.html")
    try {
      const html = withDocumentData(readFileSync(join(VIEWER_DIST, "index.html"), "utf8"), readFileSync(src, "utf8"))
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
