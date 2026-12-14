import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { basename, dirname, extname, join, resolve, sep } from "node:path"
import { allBlocks, docImages, PAGE_ID, pageFile, parseDoc, parseInlineSpec, specBlocks, splitTitle, validate, Spec, type Validation, type DocImage } from "@shinaps/devview-schema"
import { specComponents } from "./icons.js"
import { liveExamples } from "./live.js"
import { embedImages } from "./embed-images.js"

/**
 * 1つの文書は、文書(<id>.md)と、部品の材料のデータ(<id>.json)の組。データは文書の部品の材料なので、なくてもよい(データのない文書)。
 * フォルダからは、.json と、同じ名前の .json がない .md を文書として読む
 */
export const isSpecFile = (f: string) => f.endsWith(".json") || f.endsWith(".md")

function pageName(file: string) {
  const m = /^(.+)\.([^.]+)\.md$/.exec(basename(file))
  return m && PAGE_ID.test(m[2]) ? { base: m[1], id: m[2] } : undefined
}

/**
 * ページのファイル(<a>.<page>.md)なら、その文書の最初のファイル(<a>.json、なければ <a>.md)。
 * <a>.md か <a>.json があるときだけページとして扱う(今ある <a>.<b>.md の読み方は変えない)
 */
export function pageOwner(file: string): string | undefined {
  const page = pageName(file)
  if (!page) return undefined
  return [".json", ".md"].map((ext) => join(dirname(file), page.base + ext)).find((f) => existsSync(f))
}

type PagePath = { id: string; file: string }

// 一覧の取得や一括検証で、文書の数だけ同じフォルダを走査しない。
// ページの追加・削除を次の保存で拾えるよう、索引は1回の読み込みの間だけ共有する。
export function pageIndex() {
  const dirs = new Map<string, Map<string, PagePath[]>>()
  return (main: string) => {
    const dir = dirname(main)
    let index = dirs.get(dir)
    if (!index) {
      index = new Map<string, PagePath[]>()
      for (const name of existsSync(dir) ? readdirSync(dir) : []) {
        const page = pageName(name)
        if (!page) continue
        const pages = index.get(page.base) ?? []
        pages.push({ id: page.id, file: join(dir, name) })
        index.set(page.base, pages)
      }
      for (const pages of index.values()) pages.sort((a, b) => a.id.localeCompare(b.id))
      dirs.set(dir, index)
    }
    return index.get(basename(main).replace(/\.(json|md)$/, "")) ?? []
  }
}

/** 文書のほかのページを読む。題はページの「# 題」、なければページの名前 */
function readPages(files: PagePath[]): NonNullable<Spec["pages"]> {
  return files.map(({ id, file }) => {
    const { title, body } = splitTitle(readFileSync(file, "utf8"))
    return { id, title: title ?? id, doc: body }
  })
}

/** ページのファイル(<a>.<page>.md)なら、その <page>。最初のページか、ページでないファイルなら "" */
export const pageOf = (file: string) => (pageOwner(resolve(file)) ? pageName(file)!.id : "")

export function specFiles(target: string): string[] {
  const p = resolve(target)
  if (!existsSync(p)) return []
  if (statSync(p).isFile()) return [pageOwner(p) ?? p]
  const names = readdirSync(p)
  const all = new Set(names)
  return names
    .filter((f) => f.endsWith(".json") || (f.endsWith(".md") && !all.has(f.replace(/\.md$/, ".json")) && !pageOwner(join(p, f))))
    .map((f) => join(p, f))
    .sort()
}

/** データの文書は、JSON と同じ名前の .md(.devview/<id>.json なら .devview/<id>.md) */
const docFile = (file: string) => file.replace(/\.json$/, ".md")

export type Loaded = Validation & { file: string; live?: ReturnType<typeof liveExamples>; images?: Record<string, DocImage> }

/** 文書の画像を読んで埋め込む。読めない画像はエラーにする(画像の抜けた文書を書き出さない) */
function withImages(v: Loaded, md: string): Loaded {
  if (!v.spec?.doc && !v.spec?.pages?.length) return v
  const before = v.errors.length
  const id = v.spec.feature.id
  const images = embedImages(md, [{ doc: v.spec.doc ?? "" }, ...(v.spec.pages ?? []).map((p) => ({ doc: p.doc, file: pageFile(id, p.id) }))], v.errors)
  return { ...v, ok: v.ok && v.errors.length === before, images }
}

/**
 * 読んだ文書を書き出せない理由(1行ずつ)。検証エラーのある文書と、同じ feature.id の文書(ビューアは文書を id で切り替えるので片方を開けない)。
 * names は文書を示す名前(案内に使う)。HTML を書き出す publish と、書き出さずに図を求める image --list が同じ条件で断る
 */
export function unpublishable(vs: Loaded[], names: string[]): string[] {
  const bad = names.filter((_, i) => !vs[i].ok || !vs[i].spec)
  if (bad.length) return [`検証エラーがあるため書き出せません。error を直し、devview check ${bad.join(" ")} で確かめてください。`]
  const ids = vs.map((v) => v.spec!.feature.id)
  const dup = ids.find((id, i) => ids.indexOf(id) !== i)
  return dup ? [`feature.id "${dup}" の文書が複数あります。別の id にしてから書き出してください。`] : []
}

/**
 * 文書とデータを読んで確かめる。読めない・ないファイルや、画像・アイコンを読む途中の失敗も、例外にせず誤りとして返す
 * (check は残りのファイルを確かめ続け、serve は動き続ける)
 */
export function load(given: string, pages = pageIndex()): Loaded {
  // ページのファイルを渡されたら、その文書として読む(ページだけを1つの文書として確かめると、ほかのページへのリンクがみな切れる)
  let file = given
  try {
    file = documentFile(given)
    const result = read(file, pages)
    if (result.spec && result.ok) {
      result.live = liveExamples(result.spec, result.errors)
      result.ok = result.errors.length === 0
    }
    return result
  } catch (e) {
    return {
      file,
      ok: false,
      errors: [{ path: "", message: `${file} を読めません(${(e as Error).message.split("\n")[0]})。ファイルがあり、読める権限があるか確かめてください` }],
      warnings: [],
    }
  }
}

/** ページ、本文、同名のデータのどれを保存しても同じ文書を指す。 */
export function documentFile(path: string) {
  const main = pageOwner(path) ?? path
  if (!main.endsWith(".md")) return main
  const json = main.replace(/\.md$/, ".json")
  return existsSync(json) ? json : main
}
// BOM 付きで保存されたデータも、表示と監視対象の探索で同じ内容を読む。
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))

function read(file: string, pageFiles: ReturnType<typeof pageIndex>): Loaded {
  if (file.endsWith(".md")) {
    const id = basename(file, ".md")
    const { title, body } = splitTitle(readFileSync(file, "utf8"))
    const pages = readPages(pageFiles(file))
    const v = validate({ feature: { id, title: title ?? id }, doc: body, ...(pages.length ? { pages } : {}) })
    if (v.spec) inlineIcons(v.spec, v.warnings)
    return withImages({ file, ...v }, file)
  }
  let raw
  try {
    raw = readJson(file)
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
      // 本文と部品だけの組でも Markdown 単独と同じ ID を使う。無関係な JSON や壊れた feature は補わない。
      if (title && !("feature" in raw)) {
        const keys = Object.keys(raw).filter((key) => key !== "specVersion")
        if (keys.length && keys.every((key) => key !== "doc" && key !== "pages" && Object.hasOwn(Spec.shape, key))) raw.feature = { id: basename(md, ".md"), title }
      }
      raw.doc = body
      // 題名はデータの feature.title を優先し、なければ文書の「# 題」を使う
      if (title && raw.feature && typeof raw.feature === "object" && !raw.feature.title) raw.feature.title = title
      // 両方に書いて違うと、文書の「# 題」は画面のどこにも出ない。書き手は文書の題が出ると思って書くので知らせる
      else if (title && typeof raw.feature?.title === "string" && raw.feature.title.trim() !== title) hidden = { md: title, data: raw.feature.title.trim() }
    } else delete raw.doc
    const pages = readPages(pageFiles(file))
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
export const ICON_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" }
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

/**
 * 文書のファイルが読む画像とアイコンのファイル(絶対パス)。画像やアイコンを保存・削除したとき、読み直す文書を選ぶのに使う。
 * 読めないファイルは何も読まないものとする(そのファイル自身の保存で読み直す)
 */
export function assetsOf(f: string, pageFiles = pageIndex()): Set<string> {
  const out = new Set<string>()
  try {
    const md = docFile(f)
    for (const page of [md, ...pageFiles(f).map((p) => p.file)])
      if (existsSync(page)) for (const x of docImages(parseDoc(readFileSync(page, "utf8")))) out.add(resolve(dirname(page), x.path))
    if (f.endsWith(".json")) {
      const raw = readJson(f)
      const comps = [...(raw?.components ?? []), ...(raw?.views ?? []).flatMap((v: { components?: unknown[] }) => v?.components ?? [])]
      for (const comp of comps) if (typeof comp?.icon === "string" && !comp.icon.startsWith("data:")) out.add(resolve(dirname(f), comp.icon))
    }
  } catch {
    /* 読めないファイル */
  }
  return out
}
