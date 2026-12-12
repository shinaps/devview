import { docPages, pageFile, pageOrder } from "@shinaps/devview-schema"
import { pageOf, type Loaded } from "./documents.js"
import type { Browser, BrowserContext } from "playwright-core"
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { REPO } from "./viewer.js"

/**
 * devview image: 文書の図か、ページ全体か、見出しの節を画像(WebP)に書き出す(エージェントが PR に貼る用)。
 * 書き出した HTML を手元の Chrome(playwright-core)で開き、ビューアの「画像で保存」「ページを画像で保存」と同じ作り方(window.__devviewCapture)で取り出す。
 * 作り方を CLI 用に別に持たないのは、画面で保存した画像と CLI で書き出した画像を同じにするため(WebP への変換もブラウザの中で行うので、CLI に画像の依存を足さない)。
 * -o に .png を書いたときは PNG にする(貼る先が WebP を受けないとき)
 */
export type ImageOpts = {
  target?: string
  out?: string
  all: boolean
  page: boolean
  section?: string
  dark: boolean
  orient: Orient
  /** 書き出さずに、画像にできる図の一覧を出す(listed に渡す) */
  list?: boolean
  /** 形式。-o の拡張子と同じ意味で、呼び手(index.ts)が食い違いを確かめてから渡す。なければ -o の拡張子から(既定 WebP) */
  format?: ImageFormat
  /** ページの題(ページの名前 → 題。最初のページは "")。ページの画像の代替テキストにする */
  pageTitles?: Record<string, string>
  log: (s: string) => void
  warn: (s: string) => void
  /** 書いたファイルごとに呼ぶ(--json で、貼り先のアップロードにそのまま渡せる値を出すため) */
  wrote?: (w: Written) => void
  /** --list の結果を渡す */
  listed?: (parts: Listed[]) => void
}
export type ImageFormat = "webp" | "png"
export const isFormat = (s: string): s is ImageFormat => s === "webp" || s === "png"
/** 書いたファイル。path は絶対パス、bytes は書いた大きさ、contentType はブラウザが実際に作った形式、alt は貼るときの代替テキスト(図の題か見出し) */
export type Written = { path: string; bytes: number; contentType: string; width: number; height: number; title: string; alt: string; name: string }
/** 画像にできる図。target は渡し直すとその図だけに当たる指定(当たる指定がなければ null で、--all でだけ書き出せる)。file は既定の書き先 */
export type Listed = { name: string; target: string | null; ids: string[]; title: string; heading: string; page: string; item: string; file: string }
/** --list の文の形(1行に1つの図。頭が渡し直す指定) */
export const listLines = (listed: Listed[]) =>
  listed.length
    ? listed
        .map(
          (l) =>
            `${l.target ?? "(--all でだけ書き出せる)"}  ${[l.title && `題 ${l.title}`, l.heading && `見出し ${l.heading}`, l.page && `ページ ${l.page}`, l.item && `項目 ${l.item}`].filter(Boolean).join("・")}  → ${l.file}`,
        )
        .join("\n")
    : "この文書には画像にできる図がありません。"
/**
 * -o を省いたときの書き先。エージェントが続けてアップロードに使う一時の置き場で、文書のフォルダやリポジトリを汚さない(貼った後に残っても OS が片付ける)。
 * 文書ごとに分けるのは、同じ図の名前(<id>-<題>)が別の文書と重ならないようにするため
 */
export const defaultDir = (doc: string) => join(tmpdir(), "devview-images", doc)

/** ビューアの window.__devviewCapture が返す画像。data は base64、type は作れた形式 */
type Encoded = { name: string; data: string; type: string; w: number; h: number }
const extOf = (type: string) => (type === "image/webp" ? ".webp" : ".png")
/** -o の拡張子が .png なら PNG、.webp なら WebP、ほかは決めない */
export const formatOf = (out?: string): ImageFormat | undefined => (out && /\.png$/i.test(out) ? "png" : out && /\.webp$/i.test(out) ? "webp" : undefined)

/** 書き出す先のファイルを書く。フォルダを指す・途中にファイルがあるなど書けないときは、直し方を出して false */
export function writeOut(dest: string, data: string | Buffer, warn: (s: string) => void, ext = ".html"): boolean {
  if (existsSync(dest) && statSync(dest).isDirectory()) {
    warn(`書き出す先 ${dest} はフォルダです。-o にはファイルの名前(例: ${join(dest, `out${ext}`)})を指定してください`)
    return false
  }
  try {
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, data)
    return true
  } catch (e) {
    warn(`${dest} に書き出せません(${(e as Error).message.split("\n")[0]})。-o の行き先の途中にファイルがないか、書き込めるフォルダか確かめてください`)
    return false
  }
}

/** 図の向き。auto は本文の縮図と同じ組み方(中身の縦横の比が 0.75 以上で 16:10 に最も大きく収まるもの)、down は本文と同じ縦に流す配置、right は横に流す配置(ビューアの CaptureOrient と同じ) */
export type Orient = "auto" | "down" | "right"
export const isOrient = (s: string): s is Orient => s === "auto" || s === "down" || s === "right"

/**
 * 画面の大きさ。拡大・移動できる図は画面によらず 16:10 の枠で組み直すが、表やグラフは本文の列の幅のまま写すので、列の幅が決まるよう決めておく
 */
const VIEWPORT = { width: 1440, height: 1000 }

/** 使う Chrome の候補。DEVVIEW_CHROME・インストール済みの Chrome・Playwright のキャッシュの順。検査では軽い headless shell を優先できる */
export function chromes({ preferShell = false } = {}): { channel?: string; executablePath?: string }[] {
  if (process.env.DEVVIEW_CHROME) return [{ executablePath: process.env.DEVVIEW_CHROME }]
  const caches = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), "Library/Caches/ms-playwright"),
    join(homedir(), ".cache/ms-playwright"),
    join(homedir(), "AppData/Local/ms-playwright"),
  ].filter((d): d is string => !!d)
  const bins = ["Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "Chromium.app/Contents/MacOS/Chromium", "chrome", "chrome.exe"]
  const dirs = (d: string, prefix: string) =>
    existsSync(d)
      ? readdirSync(d, { withFileTypes: true })
          .filter((e) => e.isDirectory() && e.name.startsWith(prefix))
          .map((e) => join(d, e.name))
      : []
  const cached = caches
    .flatMap((c) => dirs(c, "chromium-").sort().reverse())
    .flatMap((d) => dirs(d, "chrome-").flatMap((x) => bins.map((b) => join(x, b))))
    .filter((p) => existsSync(p))
  const shells = preferShell
    ? caches
        .flatMap((c) => dirs(c, "chromium_headless_shell-").sort().reverse())
        .flatMap((d) => dirs(d, "chrome-headless-shell-").map((x) => join(x, process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell")))
        .filter((p) => existsSync(p))
    : []
  return [...shells.map((executablePath) => ({ executablePath })), { channel: "chrome" }, ...cached.map((executablePath) => ({ executablePath }))]
}

const NO_CHROME = "Chrome を起動できません。Google Chrome をインストールするか、DEVVIEW_CHROME に Chrome(Chromium)の実行ファイルのパスを入れてください。"

export async function exportImages(
  html: string,
  file: string,
  spec: NonNullable<Loaded["spec"]>,
  o: Omit<ImageOpts, "pageTitles" | "listed" | "wrote">,
  json: boolean,
  output: (s: string) => void,
  shared?: Browser,
) {
  const { warn } = o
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
  const done = await image(
    html,
    doc,
    pages,
    {
      ...o,
      target,
      pageTitles,
      listed: (l: Listed[]) => (listed = l),
      ...(json ? { wrote: (w: Written) => wrote.push(w) } : {}),
    },
    shared,
  )
  if (o.list && listed) output(json ? JSON.stringify(listed, null, 2) : listLines(listed))
  else if (json && !o.list) output(JSON.stringify(wrote, null, 2))
  return done
}

async function launchBrowser(warn: ImageOpts["warn"]) {
  let chromium: typeof import("playwright-core").chromium
  try {
    ;({ chromium } = await import("playwright-core"))
  } catch {
    warn(`playwright-core が入っていません。devview のリポジトリ(${REPO})で pnpm install を実行してください。`)
    return
  }
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  for (const opts of chromes()) {
    browser = await chromium.launch(opts).catch(() => undefined)
    if (browser) break
  }
  if (!browser) {
    warn(NO_CHROME)
    return
  }
  return browser
}

/**
 * html: publish で書き出した HTML。doc: ファイル名の頭に付ける文書の id。
 * pages: 文書のページ(最初のページ "" から、目次と同じ並び)。図は描いた画面から探すので、続きのページ(<id>.<page>.md)の図は、そのページを開いてから探す。
 * --page(o.page)のときは o.target がページの名前("" は最初のページ)
 */
async function image(html: string, doc: string, pages: string[], o: ImageOpts, shared?: Browser): Promise<number> {
  // 書き出す先の誤りは、Chrome を開いて描く前に知らせる
  const base = defaultDir(doc)
  const dir = o.all && !o.page && !o.list ? (o.out ? resolve(o.out) : base) : undefined
  if (dir && existsSync(dir) && !statSync(dir).isDirectory()) {
    o.warn(`書き出す先 ${dir} はファイルです。--all の -o には図を入れるフォルダを指定してください`)
    return 1
  }
  const browser = shared ?? (await launchBrowser(o.warn))
  if (!browser) return 1
  let ctx: BrowserContext | undefined
  try {
    ctx = await browser.newContext({ viewport: VIEWPORT, colorScheme: o.dark ? "dark" : "light", reducedMotion: "reduce" })
    const page = await ctx.newPage()
    const settle = () => page.waitForFunction(`!document.querySelector("[data-capture-busy], .react-flow.invisible")`, undefined, { timeout: 30000 })
    /** そのページを開き、図の配置とフォントの読み込みが済むまで待つ。ページは URL の ?page= で開く(ビューアが開いたときに読む) */
    let opened: string | undefined
    const open = async (id: string) => {
      const url = new URL(pathToFileURL(html).href)
      if (id) url.searchParams.set("page", id)
      // 待ちの時間切れ(TimeoutError)は、呼び出し元(index.ts の images)が文にする
      await page.goto(url.href)
      await page.locator("main article").first().waitFor({ timeout: 15000 })
      // 図の配置(構成図・ER図などは配置を非同期に計算する)とフォントの読み込みが済むまで待つ
      // ページの中で動かす式は文字列で渡す(CLI の型には DOM がないため)
      await page.waitForFunction(`!!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")`, undefined, { timeout: 30000 })
      // フォント適用による ResizeObserver の再配置を描画後にもう一度確認する。
      await page.evaluate(`document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`)
      await settle()
      // ない名前のページはビューアが黙って最初のページを描くので、開けたかを確かめる(呼び手はページの名前を確かめてから渡す)
      const shown = await page.locator("main article").first().getAttribute("data-page")
      if ((shown ?? "") !== id) throw new Error(`ページ ${id} を開けません`)
      opened = id
    }
    const type = o.format ?? formatOf(o.out) ?? "webp"
    /** -o を省いたときの書き先(既定の名前) */
    const outPath = (name: string) => (o.out ? resolve(o.out) : join(base, name))
    /** 1つのファイルを書き、書けたら知らせる。題と代替テキストは貼るときに使う */
    const put = (dest: string, img: Encoded, title: string) => {
      const buf = Buffer.from(img.data, "base64")
      if (!writeOut(dest, buf, o.warn, extOf(img.type))) return false
      if (o.wrote) o.wrote({ path: dest, bytes: buf.length, contentType: img.type, width: img.w, height: img.h, title, alt: title || img.name, name: img.name })
      else o.log(`${dest} (${img.w}×${img.h})`)
      return true
    }
    /** 画像を書く。何枚かに分かれたときは、-o の名前(なければ 1枚目の名前)に -01・-02… を付けて同じフォルダに並べる(題に (1/3) などを付ける) */
    const writeAll = (imgs: Encoded[], first: string, title: string) => {
      const stem = first.replace(/\.(webp|png)$/i, "")
      let ok = true
      for (const [k, img] of imgs.entries()) {
        const dest = imgs.length > 1 ? `${stem}-${String(k + 1).padStart(2, "0")}${extOf(img.type)}` : first
        if (!put(dest, img, imgs.length > 1 ? `${title}(${k + 1}/${imgs.length})` : title)) ok = false
      }
      return ok ? 0 : 1
    }
    if (o.section !== undefined) {
      // 見出しの節。ページを順に開き、# のリンクと同じ照らし方で見出しを探す(最初に当たったページの節)
      const heads: string[] = []
      for (const pg of pages) {
        await open(pg)
        const imgs = (await page.evaluate(`window.__devviewCapture.section(${JSON.stringify(o.section)}, "${type}")`)) as Encoded[] | null
        if (imgs) {
          // 区切ったときの名前は <名前>-01 なので、頭の名前は区切りの番号を外したもの
          const name = imgs.length > 1 ? imgs[0].name.replace(/-01$/, "") : imgs[0].name
          return writeAll(imgs, outPath(`${name}${extOf(imgs[0].type)}`), o.section.trim().replace(/^#+\s*/, ""))
        }
        heads.push(...((await page.evaluate(`window.__devviewCapture.sections()`)) as string[]))
      }
      o.warn(`「${o.section}」に当たる見出しがありません。節の画像にできるのは # 〜 ### の見出しです。この文書の見出し:\n${heads.map((h) => `  ${h}`).join("\n")}`)
      return 1
    }
    if (o.page) {
      // ページ全体(--page <ページ> ならそのページ)。長くて何枚かに分かれたときは、-o の名前に -01・-02… を付けて同じフォルダに並べる
      const pg = o.target ?? ""
      await open(pg)
      const imgs = (await page.evaluate(`window.__devviewCapture.page("${type}")`)) as Encoded[]
      return writeAll(imgs, outPath(`${doc}${pg ? `.${pg}` : ""}${extOf(imgs[0].type)}`), o.pageTitles?.[pg] ?? "")
    }
    // 図を集める。ページごとに、そのページを開いて集める(図は描いた画面から探すので、続きのページの図はそのページを開かないと見つからない)。
    // 選んで見る部品(```select)は選んだ項目しか描かないので、一番外の select の項目を1つずつ選び、その項目の中の図も集める
    //(選んでいない select は最初の項目のまま。どの図も、それを描けるページ page と選び方 at と一緒に覚える)
    const choose = async (at?: [number, number], back?: [number, number]) => {
      if (back) await page.evaluate(`window.__devviewCapture.choose(${back[0]}, 0)`)
      if (at) await page.evaluate(`window.__devviewCapture.choose(${at[0]}, ${at[1]})`)
      if (at || back) await settle()
    }
    const list = () => page.evaluate(`window.__devviewCapture.list()`) as Promise<Part[]>
    const used = new Set<string>()
    const unique = (n: string) => {
      let name = n
      for (let k = 2; used.has(name); k++) name = `${n}-${k}`
      used.add(name)
      return name
    }
    const parts: Found[] = []
    for (const pg of pages) {
      await open(pg)
      parts.push(...(await list()).map((p, i) => ({ p: { ...p, name: unique(p.name) }, i, page: pg })))
      const counts = (await page.evaluate(`window.__devviewCapture.selects()`)) as number[]
      for (const [sel, n] of counts.entries())
        for (let item = 1; item < n; item++) {
          await choose([sel, item])
          for (const [i, p] of (await list()).entries()) if (p.pick === `${sel}:${item}`) parts.push({ p: { ...p, name: unique(p.name) }, i, page: pg, at: [sel, item] })
          if (item === n - 1) await choose(undefined, [sel, 0])
        }
      // 要素の ID がそのまま当たる図(いちばん先に選ぶ当たり方)が見つかったら、残りのページは開かない
      if (!o.all && !o.list && parts.some(({ p }) => p.ids.includes(o.target!.trim()))) break
    }
    if (o.list) {
      const listed = parts.map(({ p, page: pg }) => {
        const self = parts.findIndex((x) => x.p === p)
        const target = [...p.ids, p.title, p.heading, p.item].find((t) => t && find(parts, t) === self) ?? null
        return { name: p.name, target, ids: p.ids, title: p.title, heading: p.heading, page: pg, item: p.item, file: join(base, `${p.name}.${type}`) }
      })
      o.listed?.(listed)
      return 0
    }
    if (!parts.length) {
      o.warn("この文書には画像にできる図がありません。")
      return 1
    }
    const picks = o.all
      ? parts
      : (() => {
          const i = find(parts, o.target!)
          return i === undefined ? [] : [parts[i]]
        })()
    if (!picks.length) {
      o.warn(
        `「${o.target}」に当たる図がありません。要素の ID か、図の題か、図の前の見出しの文字か、選んで見る部品の項目の名前を指定してください。画像にできる図:\n${parts.map(({ p }) => `  ${[p.ids.length ? `ID ${p.ids.join(" ")}` : "", p.title ? `題 ${p.title}` : "", !p.ids.length && p.heading ? `見出し ${p.heading}` : "", p.item ? `項目 ${p.item}` : ""].filter(Boolean).join("・") || "(ID も題も見出しもない。--all で書き出す)"}  → ${p.name}.${type}`).join("\n")}\n(devview image <文書> --list --json で、渡し直すとその図だけに当たる指定 target と一緒に出せる)`,
      )
      return 1
    }
    // --all は1枚の失敗で止めず、全部を試してから書き出せなかった図をまとめて出す
    const failed: string[] = []
    let shown: [number, number] | undefined
    for (const { p, i, page: pg, at } of picks) {
      // ページを開き直すと、どの select も最初の項目に戻る
      if (pg !== opened) {
        await open(pg)
        shown = undefined
      }
      if (at?.join() !== shown?.join()) {
        await choose(at, shown)
        shown = at
      }
      const img = await (page.evaluate(`window.__devviewCapture.image(${i}, "${o.orient}", "${type}")`) as Promise<Encoded>).catch((e: Error) => {
        o.warn(`${p.name}: ${e.message.split("\n")[0]}`)
        return undefined
      })
      const dest = img && (dir ? join(dir, `${p.name}${extOf(img.type)}`) : outPath(`${p.name}${extOf(img.type)}`))
      // 名前は重なりを避けた p.name(ビューアの名前は同じ題の図で重なる)
      if (!img || !dest || !put(dest, { ...img, name: p.name }, p.title || p.heading || p.item)) failed.push(p.name)
    }
    if (failed.length && o.all) o.warn(`書き出せなかった図(${failed.length} / ${picks.length}): ${failed.join(" ")}`)
    return failed.length ? 1 : 0
  } finally {
    if (shared) await ctx?.close()
    else await browser.close()
  }
}

/** ビューアの window.__devviewCapture.list() が返す、画像にできる図。pick は図が入っている一番外の select とその項目("<番号>:<項目>")、外なら "" */
type Part = { name: string; ids: string[]; title: string; heading: string; item: string; width: number; pick: string }
/** 集めた図。i は図を描けるページ(page)と選び方(at。なければ最初の項目のまま)での、list() の番号 */
type Found = { p: Part; i: number; page: string; at?: [number, number] }
/** 指定に当たる図の番号。ID → 題 → 見出し → 項目 → それぞれの部分一致の順に照らし、最初に当たったもの */
const find = (parts: Found[], target: string) => {
  const t = target.trim()
  return [
    (p: Part) => p.ids.includes(t),
    (p: Part) => p.title === t,
    (p: Part) => p.heading === t,
    (p: Part) => p.item === t,
    (p: Part) => p.title.includes(t),
    (p: Part) => p.heading.includes(t),
    (p: Part) => !!p.item && p.item.includes(t),
  ]
    .map((f) => parts.findIndex((x) => f(x.p)))
    .find((x) => x >= 0)
}
