// 利用速度の計測(任意実行。verify には入れない)。bun run speed [-o 出力.csv] [--only 操作名の一部]
// 手元の基準(.devview/speed.md。リポジトリには入れない)と同じ条件で測る: order-payments と cloudflare-upload の2資料、画面 1440×900、
// 標準の Chrome(channel: chrome)、外部アイコン取得なし(--no-link-icons)。各操作の初回を除き5回、連続編集は10回を記録する。
// 区間: CLI は起動から終了まで(利用時と同じく、測る DevView のリポジトリのルートで実行する)。画面は操作の開始から、描画(図の配置・fonts.ready・2フレーム)または保存(download.path())の完了まで。
// 回をまたいで残るもの(常駐の Chrome・キャッシュ)は使わない。資料は毎回作る一時フォルダに写して編集し、examples を書き換えない。
import { chromium, type Browser, type Locator, type Page } from "playwright-core"
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const args = process.argv.slice(2)
const opt = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
/** 測る DevView(ビルド済みのリポジトリ)。--repo で別の版(基準の版の作業フォルダなど)を同じ条件で測る */
const root = resolve(opt("--repo") ?? resolve(import.meta.dirname, ".."))
const cli = join(root, "packages/cli/bin/devview.js")
const DOCS = ["order-payments", "cloudflare-upload"] as const
type Doc = (typeof DOCS)[number]
/** 図を1点書き出すときの指定(元の計測と同じ図) */
const FIGURE: Record<Doc, string> = { "order-payments": "全体", "cloudflare-upload": "F-1" }
const VIEWPORT = { width: 1440, height: 900 }
const RUNS = 5
const EDITS = 10

const only = opt("--only")
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string
const out = resolve(opt("-o") ?? join(import.meta.dirname, "../.devview/benchmarks", `${new Date().toISOString().slice(0, 10)}-${version}.csv`))
const work = mkdtempSync(join(tmpdir(), "devview-speed-"))

/** 資料を一時フォルダに写す(編集しても examples を変えない) */
function copyDoc(doc: Doc) {
  const dir = mkdtempSync(join(work, `${doc}-`))
  for (const f of readdirSync(join(root, "examples")))
    if (f === `${doc}.md` || f === `${doc}.json` || (f.startsWith(`${doc}.`) && f.endsWith(".md"))) copyFileSync(join(root, "examples", f), join(dir, f))
  return dir
}

type Row = { doc: Doc; op: string; first: number; runs: number[]; bytes?: number[] }
const rows: Row[] = []
const want = (op: string) => !only || op.includes(only)

/** 初回を除いた n 回。fn は1回の所要時間(ms)と出力の大きさを返す */
async function measure(doc: Doc, op: string, n: number, fn: (i: number) => Promise<{ ms: number; bytes?: number }>) {
  if (!want(op)) return
  const all: { ms: number; bytes?: number }[] = []
  for (let i = 0; i <= n; i++) all.push(await fn(i))
  const row: Row = { doc, op, first: all[0].ms, runs: all.slice(1).map((r) => r.ms) }
  if (all.some((r) => r.bytes !== undefined)) row.bytes = all.slice(1).map((r) => r.bytes ?? 0)
  rows.push(row)
  console.log(`${doc} ${op}: ${row.runs.map((r) => r.toFixed(1)).join(" ")} (中央値 ${median(row.runs).toFixed(1)} 最大 ${Math.max(...row.runs).toFixed(1)})`)
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const sizeOf = (p: string): number => (statSync(p).isDirectory() ? readdirSync(p).reduce((n, f) => n + sizeOf(join(p, f)), 0) : statSync(p).size)

/**
 * 要素を押し、押した時刻を返す。押せる状態(表示され、メニューが開く動きが止まった)になるまでは計時に入れない。
 * locator.click() は押す前に位置が2フレーム続けて変わらないことを確かめるので、その待ち(メニューが開く動きの間は100ms以上)が
 * 計時に入らないよう、確かめた後に座標で押す
 */
async function press(page: Page, target: Locator): Promise<number> {
  await target.click({ trial: true })
  const box = (await target.boundingBox())!
  const t = performance.now()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  return t
}

/** CLI を起動から終了まで測る */
async function runCli(argv: string[]) {
  const t = performance.now()
  const proc = Bun.spawn([process.execPath, cli, ...argv, "--no-link-icons"], { cwd: root, stdout: "pipe", stderr: "pipe" })
  const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const ms = performance.now() - t
  if (code) throw new Error(`devview ${argv.join(" ")} が失敗しました(${code}): ${stderr || stdout}`)
  return ms
}

async function cliOps(doc: Doc) {
  const src = join(root, "examples", `${doc}.md`)
  await measure(doc, "CLI 検査", RUNS, async () => ({ ms: await runCli(["check", src]) }))
  await measure(doc, "CLI HTML保存", RUNS, async (i) => {
    const o = join(work, `${doc}-${i}.html`)
    return { ms: await runCli(["publish", src, "-o", o]), bytes: sizeOf(o) }
  })
  await measure(doc, "CLI 図の一覧", RUNS, async () => ({ ms: await runCli(["image", src, "--list"]) }))
  await measure(doc, "CLI 図1枚 WebP", RUNS, async (i) => {
    const o = join(work, `${doc}-fig-${i}.webp`)
    return { ms: await runCli(["image", src, FIGURE[doc], "-o", o]), bytes: sizeOf(o) }
  })
  await measure(doc, "CLI 全図 WebP", RUNS, async (i) => {
    const o = join(work, `${doc}-all-${i}`)
    return { ms: await runCli(["image", src, "--all", "-o", o]), bytes: sizeOf(o) }
  })
  for (const [label, ext] of [
    ["WebP", "webp"],
    ["PNG", "png"],
  ] as const)
    await measure(doc, `CLI 先頭ページ ${label}`, RUNS, async (i) => {
      const d = join(work, `${doc}-page-${ext}-${i}`)
      mkdirSync(d)
      return { ms: await runCli(["image", src, "--page", "-o", join(d, `page.${ext}`)]), bytes: sizeOf(d) }
    })
}

/** 起動済みの Chrome に生成済みの HTML を渡す内部 API(exportImages)で図を1点書き出す */
async function sharedOps(doc: Doc, browser: Browser) {
  if (!want("内部API")) return
  const { load } = await import(join(root, "packages/cli/src/documents.ts"))
  const { exportImages } = await import(join(root, "packages/cli/src/image.ts"))
  const src = join(root, "examples", `${doc}.md`)
  const html = join(work, `${doc}-shared.html`)
  await runCli(["publish", src, "-o", html])
  const spec = load(src).spec!
  await measure(doc, "内部API Chrome再利用 図1枚 WebP", RUNS, async (i) => {
    const o = join(work, `${doc}-shared-${i}.webp`)
    const t = performance.now()
    const code = await exportImages(
      html,
      src,
      spec,
      { target: FIGURE[doc], out: o, all: false, page: false, dark: false, orient: "auto", log: () => {}, warn: console.error },
      false,
      () => {},
      browser,
    )
    if (code) throw new Error("内部 API で書き出せませんでした")
    return { ms: performance.now() - t, bytes: sizeOf(o) }
  })
}

/**
 * 本文の末尾に段落を足す保存。SPEED_WRITE で保存の仕方を選ぶ: append(既定。その場で追記)、
 * write(全体を書き直す)、truncate(切り詰めて30ms後に書く)、rename(一時ファイルに書いて置き換える。多くのエディタの保存)
 */
function write(file: string, text: string) {
  const how = process.env.SPEED_WRITE ?? "append"
  if (how === "append") return appendFileSync(file, text)
  const next = readFileSync(file, "utf8") + text
  if (how === "write") return writeFileSync(file, next)
  if (how === "truncate") {
    // 切り詰めてから少し遅れて書くエディタ(書きかけを読んでも、画面に誤りを出さずに最後の内容になるかを見る)
    writeFileSync(file, "")
    Bun.sleepSync(30)
    return writeFileSync(file, next)
  }
  writeFileSync(file + ".tmp", next)
  renameSync(file + ".tmp", file)
}

/** 本文の表示と図の配置・フォントの読み込みが済み、2フレーム描いた */
const SETTLED = `!!document.querySelector("main article") && !document.querySelector("[data-capture-busy], .react-flow.invisible")`
async function settled(page: Page, text?: string) {
  const cond = text ? `${SETTLED} && document.querySelector("main article").textContent.includes(${JSON.stringify(text)})` : SETTLED
  await page.waitForFunction(cond, undefined, { timeout: 15000, polling: "raf" })
  await page.evaluate(`document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`)
  await page.waitForFunction(cond, undefined, { timeout: 15000, polling: "raf" })
}

/** devview serve を起動し、URL を知らせるまでの時間と URL を返す */
async function startServe(dir: string, doc: Doc) {
  const t = performance.now()
  const proc = Bun.spawn([process.execPath, cli, "serve", join(dir, `${doc}.md`), "--port", "0", "--no-link-icons"], { cwd: root, stdout: "pipe", stderr: "pipe" })
  const reader = proc.stdout.getReader()
  let text = ""
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error(`serve が URL を出しませんでした: ${text}`)
    text += new TextDecoder().decode(value)
    const url = text.match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)?.[0]
    if (url) {
      const ms = performance.now() - t
      void (async () => {
        while (!(await reader.read()).done);
      })()
      return { ms, url, stop: () => (proc.kill(), proc.exited) }
    }
  }
}

async function uiOps(doc: Doc, browser: Browser) {
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: VIEWPORT, acceptDownloads: true })
    return { ctx, page: await ctx.newPage() }
  }
  // 起動時の URL 通知と、サーバー起動から表示完了まで
  await measure(doc, "サーバー起動 URL通知", RUNS, async () => {
    const s = await startServe(copyDoc(doc), doc)
    await s.stop()
    return { ms: s.ms }
  })
  await measure(doc, "サーバー起動から表示完了", RUNS, async () => {
    const { ctx, page } = await newPage()
    const t = performance.now()
    const s = await startServe(copyDoc(doc), doc)
    await page.goto(s.url)
    await settled(page)
    const ms = performance.now() - t
    await ctx.close()
    await s.stop()
    return { ms }
  })
  // publish した HTML を開いたときの最初の描画と表示完了(移動の開始から)
  const html = join(work, `${doc}-view.html`)
  await runCli(["publish", join(root, "examples", `${doc}.md`), "-o", html])
  for (const op of ["HTML 初回コンテンツ描画", "HTML 表示完了"])
    await measure(doc, op, RUNS, async () => {
      const { ctx, page } = await newPage()
      await page.goto(pathToFileURL(html).href)
      await settled(page)
      const ms = (await page.evaluate(
        op.includes("初回")
          ? `new Promise(r => { const f = () => { const e = performance.getEntriesByName("first-contentful-paint")[0]; e ? r(e.startTime) : setTimeout(f, 10) }; f() })`
          : `performance.now()`,
      )) as number
      await ctx.close()
      return { ms }
    })

  const dir = copyDoc(doc)
  const s = await startServe(dir, doc)
  try {
    const md = join(dir, `${doc}.md`)
    let n = 0
    /** 本文の末尾に一意の段落を追記し、画面に出て描き終わるまで */
    const edit = async (page: Page) => {
      const mark = `速度計測の段落${Date.now()}x${n++}`
      const t = performance.now()
      write(md, `\n${mark}\n`)
      await settled(page, mark)
      return performance.now() - t
    }
    await measure(doc, "初回表示直後に保存→反映", RUNS, async () => {
      const { ctx, page } = await newPage()
      await page.goto(s.url)
      await settled(page)
      const ms = await edit(page)
      await ctx.close()
      return { ms }
    })
    {
      const { ctx, page } = await newPage()
      await page.goto(s.url)
      await settled(page)
      await measure(doc, "連続編集 保存→反映", EDITS, async () => {
        await Bun.sleep(1000)
        return { ms: await edit(page) }
      })
      await ctx.close()
    }
  } finally {
    await s.stop()
  }
  // ページ移動と画面からの保存は、編集していない写しと新しい serve で測る(追記で文書の長さを変えない)
  {
    const fresh = await startServe(copyDoc(doc), doc)
    const { ctx, page } = await newPage()
    try {
      await page.goto(fresh.url)
      await settled(page)
      // ページ移動: 左のページ一覧から API のページへ(初めのページに戻してから)
      if (doc === "order-payments")
        await measure(doc, "画面 APIへ移動", RUNS, async () => {
          await page.locator('aside [data-page-link=""]').first().click()
          await page.waitForFunction(`document.querySelector("main article")?.getAttribute("data-page") === ""`)
          await settled(page)
          const t = await press(page, page.locator('aside [data-page-link="api"]').first())
          await page.waitForFunction(`document.querySelector("main article")?.getAttribute("data-page") === "api"`, undefined, { polling: "raf" })
          await settled(page)
          return { ms: performance.now() - t }
        })
      // 画面からの保存: メニュー内のボタンを押してから download.path() の完了まで
      for (const [op, kind] of [
        ["画面 HTML保存", "html"],
        ["画面 全ページ画像保存", "image"],
      ] as const)
        await measure(doc, op, RUNS, async () => {
          await page.locator("[data-save-menu]").click()
          const download = page.waitForEvent("download", { timeout: 30000 })
          const t = await press(page, page.locator(`[data-save="${kind}"]`))
          const dl = await download
          const path = await dl.path()
          const ms = performance.now() - t
          await page.waitForFunction(`document.querySelector("[data-save-menu]")?.getAttribute("data-save-menu") !== "busy"`)
          return { ms, bytes: statSync(path).size }
        })
    } finally {
      await ctx.close()
      await fresh.stop()
    }
  }
}

function writeCsv() {
  const max = Math.max(RUNS, EDITS)
  const head = [`DevView ${version}`, "操作", "初回 ms", ...Array.from({ length: max }, (_, i) => `${i + 1} ms`), "中央値 ms", "最小 ms", "最大 ms", "出力バイト 中央値"]
  const lines = rows.map((r) => {
    const runs = Array.from({ length: max }, (_, i) => (r.runs[i] === undefined ? "" : r.runs[i].toFixed(1)))
    return [
      r.doc,
      r.op,
      r.first.toFixed(1),
      ...runs,
      median(r.runs).toFixed(1),
      Math.min(...r.runs).toFixed(1),
      Math.max(...r.runs).toFixed(1),
      r.bytes ? median(r.bytes).toFixed(0) : "",
    ].join(",")
  })
  mkdirSync(resolve(out, ".."), { recursive: true })
  writeFileSync(out, "﻿" + [head.join(","), ...lines].join("\n") + "\n")
  console.log(`→ ${out}`)
}

// CLI は Chrome を起動する前に測る(計測側の Chrome が動いていると、CLI の起動が数十ms遅く測られる)
try {
  for (const doc of DOCS) await cliOps(doc)
  if (!only || !only.startsWith("CLI")) {
    const browser = await chromium.launch({ channel: "chrome" })
    try {
      for (const doc of DOCS) {
        await sharedOps(doc, browser)
        await uiOps(doc, browser)
      }
    } finally {
      await browser.close()
    }
  }
  writeCsv()
} finally {
  rmSync(work, { recursive: true, force: true })
}
