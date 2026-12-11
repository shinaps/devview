import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/**
 * devview image: 文書の図を PNG に書き出す(エージェントが PR に貼る用)。
 * 書き出した HTML を手元の Chrome(playwright-core)で開き、ビューアの「画像で保存」と同じ作り方(window.__devviewCapture)で取り出す。
 * 作り方を CLI 用に別に持たないのは、画面で保存した画像と CLI で書き出した画像を同じにするため
 */
export type ImageOpts = { target?: string; out?: string; all: boolean; dark: boolean; orient: Orient; log: (s: string) => void; warn: (s: string) => void }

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

/** 使う Chrome の候補。DEVVIEW_CHROME・インストール済みの Chrome・Playwright のキャッシュの順(smoke と同じ) */
function chromes(): { channel?: string; executablePath?: string }[] {
  if (process.env.DEVVIEW_CHROME) return [{ executablePath: process.env.DEVVIEW_CHROME }]
  const caches = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright"), join(homedir(), "AppData/Local/ms-playwright")].filter((d): d is string => !!d)
  const bins = ["Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "Chromium.app/Contents/MacOS/Chromium", "chrome", "chrome.exe"]
  const dirs = (d: string, prefix: string) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith(prefix)).map((e) => join(d, e.name)) : [])
  const cached = caches
    .flatMap((c) => dirs(c, "chromium-").sort().reverse())
    .flatMap((d) => dirs(d, "chrome-").flatMap((x) => bins.map((b) => join(x, b))))
    .filter((p) => existsSync(p))
  return [{ channel: "chrome" }, ...cached.map((executablePath) => ({ executablePath }))]
}

const NO_CHROME = "Chrome を起動できません。Google Chrome をインストールするか、DEVVIEW_CHROME に Chrome(Chromium)の実行ファイルのパスを入れてください。"

/** devview のリポジトリ。別のリポジトリから呼ばれても直す場所がわかるよう、案内に入れる */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")

/** html: publish で書き出した HTML。doc: ファイル名の頭に付ける文書の id */
export async function image(html: string, doc: string, o: ImageOpts): Promise<number> {
  // 書き出す先の誤りは、Chrome を開いて描く前に知らせる
  const dir = o.all ? resolve(o.out ?? `${doc}-images`) : undefined
  if (dir && existsSync(dir) && !statSync(dir).isDirectory()) {
    o.warn(`書き出す先 ${dir} はファイルです。--all の -o には図を入れるフォルダを指定してください`)
    return 1
  }
  let chromium: typeof import("playwright-core").chromium
  try {
    ;({ chromium } = await import("playwright-core"))
  } catch {
    o.warn(`playwright-core が入っていません。devview のリポジトリ(${REPO})で pnpm install を実行してください。`)
    return 1
  }
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  for (const opts of chromes()) {
    browser = await chromium.launch(opts).catch(() => undefined)
    if (browser) break
  }
  if (!browser) {
    o.warn(NO_CHROME)
    return 1
  }
  try {
    const ctx = await browser.newContext({ viewport: VIEWPORT, colorScheme: o.dark ? "dark" : "light", reducedMotion: "reduce" })
    const page = await ctx.newPage()
    // 待ちの時間切れ(TimeoutError)は、呼び出し元(index.ts の images)が文にする
    await page.goto(pathToFileURL(html).href)
    await page.locator("main article").first().waitFor({ timeout: 15000 })
    // 図の配置(構成図・ER図などは配置を非同期に計算する)とフォントの読み込みが済むまで待つ
    // ページの中で動かす式は文字列で渡す(CLI の型には DOM がないため)
    await page.waitForFunction(`!!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")`, undefined, { timeout: 30000 })
    await page.evaluate(`document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 300)))`)
    const parts = (await page.evaluate(`window.__devviewCapture.list()`)) as Part[]
    if (!parts.length) {
      o.warn("この文書には画像にできる図がありません。")
      return 1
    }
    const picks = o.all
      ? parts.map((p, i) => ({ p, i }))
      : (() => {
          const t = o.target!.trim()
          const i = [(p: Part) => p.ids.includes(t), (p: Part) => p.title === t, (p: Part) => p.heading === t, (p: Part) => p.title.includes(t), (p: Part) => p.heading.includes(t)].map((f) => parts.findIndex(f)).find((x) => x >= 0)
          return i === undefined ? [] : [{ p: parts[i], i }]
        })()
    if (!picks.length) {
      o.warn(`「${o.target}」に当たる図がありません。要素の ID か、図の題か、図の前の見出しの文字を指定してください。画像にできる図:\n${parts.map((p) => `  ${[p.ids.length ? `ID ${p.ids.join(" ")}` : "", p.title ? `題 ${p.title}` : "", !p.ids.length && p.heading ? `見出し ${p.heading}` : ""].filter(Boolean).join("・") || "(ID も題も見出しもない。--all で書き出す)"}  → ${p.name}.png`).join("\n")}`)
      return 1
    }
    // --all は1枚の失敗で止めず、全部を試してから書き出せなかった図をまとめて出す
    const failed: string[] = []
    for (const { p, i } of picks) {
      const dest = dir ? join(dir, `${p.name}.png`) : resolve(o.out ?? `${p.name}.png`)
      const png = await (page.evaluate(`window.__devviewCapture.png(${i}, "${o.orient}")`) as Promise<string>).catch((e: Error) => {
        o.warn(`${p.name}: ${e.message.split("\n")[0]}`)
        return undefined
      })
      const buf = png ? Buffer.from(png, "base64") : undefined
      if (!buf || !writeOut(dest, buf, o.warn, ".png")) {
        failed.push(p.name)
        continue
      }
      o.log(`${dest} (${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)})`)
    }
    if (failed.length && o.all) o.warn(`書き出せなかった図(${failed.length} / ${picks.length}): ${failed.join(" ")}`)
    return failed.length ? 1 : 0
  } finally {
    await browser.close()
  }
}

/** ビューアの window.__devviewCapture.list() が返す、画像にできる図 */
type Part = { name: string; ids: string[]; title: string; heading: string; width: number }
