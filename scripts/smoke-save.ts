// 「HTML で保存」と、人に渡して開ける HTML の確かめ。smoke.ts から呼ぶ。
// 保存した HTML は devview publish と同じ1枚で開ける HTML(全ページ・データ・アイコン・画像入り)で、保存した人の画面の状態は入らない。
// 渡した先で開けない手元のファイルへのリンクは check の誤りにし、書き出した HTML には手元のパスが残らない
import { spawn } from "node:child_process"
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { validate } from "../packages/schema/src/index.ts"

/** check の誤り: 手元のファイルを指すリンクは誤り、ページ・見出し・外の URL へのリンクは通る */
export function saveSchemaChecks(failures) {
  const fail = (m) => failures.push(`[リンク check] ${m}`)
  const run = (doc, pages = []) => validate({ feature: { id: "x", title: "x" }, doc, pages: pages.map(([id, d]) => ({ id, title: id, doc: d })) })
  const local = (r) => r.errors.some((e) => e.message.includes("手元のファイルを指しています"))
  for (const href of [
    "file:///Users/a/b.md",
    "/Users/a/b.html",
    "/home/a/b.txt",
    "C:\\Users\\a\\b.md",
    "~/Downloads/a.pdf",
    "../other/a.md",
    "other.md",
    "notes.txt",
    "./img/a.png",
    "//host/a",
    "vscode://file/Users/a/b.ts",
  ])
    if (!local(run(`# x\n\n[行き先](${href})`))) fail(`手元のファイルを指すリンク ${href} を誤りにしない`)
  const ok = run("# x\n\n## 見出し\n\n[ページ](x.more.md)・[見出し](#見出し)・[外](https://example.com/a)・[![画面](shot.png)](https://example.com/b)", [
    ["more", "# 続き\n\n[戻る](x.md)"],
  ])
  // メールのリンクは手元のファイルではない
  if (local(run("# x\n\n[連絡](mailto:a@example.com)"))) fail("mailto: のリンクを手元のファイルを指すリンクとして誤りにする")
  if (!ok.ok) fail(`ページ・見出し・外の URL へのリンクが check を通らない(${ok.errors.map((e) => e.message).join(" / ")})`)
  // 画像 ![説明](パス) はリンクの規則ではなく画像の規則で見る(文書のフォルダの中の画像は埋め込む。画像を包んだリンクの中の画像も)
  if (local(run("# x\n\n![画面](shot.png)"))) fail("文書のフォルダの中の画像を、手元のファイルへのリンクとして誤りにする")
}

/** 保存の確かめに使う文書(構成図のアイコン・画像・選んで見る部品・続きのページ)。publish した HTML とその文書のフォルダを返す */
function saveDoc(root, dir) {
  const d = join(dir, "savecase")
  mkdirSync(d, { recursive: true })
  copyFileSync(join(root, "scripts/fixtures/screenshot@2x.png"), join(d, "shot@2x.png"))
  copyFileSync(join(root, "scripts/fixtures/icons/gcp/cloud-sql.svg"), join(d, "db.svg"))
  writeFileSync(
    join(d, "save.json"),
    JSON.stringify({
      feature: { id: "save", title: "保存の確かめ" },
      components: [
        { id: "api", name: "API", kind: "worker" },
        { id: "db", name: "DB", kind: "db", icon: "db.svg" },
      ],
      connections: [{ from: "api", to: "db", label: "読む" }],
    }),
  )
  writeFileSync(
    join(d, "save.md"),
    "# 保存の確かめ\n\n## 構成\n\n```devview components\n```\n\n![画面](shot@2x.png)\n\n## 選ぶ\n\n````select 見る所\n--- 一つ目\n一つ目の項目の文。\n--- 二つ目\n二つ目の項目の文。\n````\n\n[続き](save.more.md)\n",
  )
  writeFileSync(join(d, "save.more.md"), "# 続き\n\n続きのページの文。[戻る](save.md)\n")
  return d
}

/** 書き出した HTML の文書のデータ(#spec の中身そのまま) */
const specText = (html) => html.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)?.[1]

export async function checkHtmlSave({ browser, base, dir, root, failures, until, cliAny }) {
  const fail = (m) => failures.push(`[HTML で保存] ${m}`)
  // 書き出した HTML(examples・fixtures を全部入れた smoke.html ほか)に、この機械のホーム・作業フォルダのパスがどこにもない
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".html"))) {
    const text = readFileSync(join(dir, f), "utf8")
    for (const p of [homedir(), root]) if (text.includes(p) || text.includes(JSON.stringify(p).slice(1, -1))) fail(`${f} に手元のパス ${p} が入っている`)
  }
  // 手元のパスを書いた文書は publish が書き出さない
  const leakDir = join(dir, "leakcase")
  mkdirSync(leakDir, { recursive: true })
  writeFileSync(join(leakDir, "leak.md"), `# 漏れ\n\n設定は \`${join(homedir(), ".config/x")}\` にある。\n`)
  const leak = await cliAny(["publish", join(leakDir, "leak.md"), "-o", join(dir, "leak.html.out")])
  if (!leak.code || !leak.out.includes("手元のパス")) fail(`ホームのパスを書いた文書を publish が書き出す(${leak.out.slice(0, 200)})`)
  // URL に書いたパス(%20 など)と、貼った SVG の中に書き出したツールが残したパスも見つける(SVG は base64 の data: で入る)
  writeFileSync(join(leakDir, "leak-url.md"), `# 漏れ\n\n[開く](https://example.com/?p=${encodeURI(join(homedir(), "my docs/x"))})\n`)
  writeFileSync(join(leakDir, "leak-svg.json"), JSON.stringify({ feature: { id: "leak-svg", title: "漏れ" }, components: [{ id: "db", name: "DB", kind: "db", icon: "db.svg" }] }))
  writeFileSync(join(leakDir, "leak-svg.md"), "# 漏れ\n\n```devview components\n```\n")
  writeFileSync(
    join(leakDir, "db.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:export-filename="${join(homedir(), "Desktop/db.png")}" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`,
  )
  for (const f of ["leak-url.md", "leak-svg.json"]) {
    const r = await cliAny(["publish", join(leakDir, f), "-o", join(dir, `${f}.out`)])
    if (!r.code || !r.out.includes("手元のパス")) fail(`手元のパスの入った ${f} を publish が書き出す(${r.out.slice(0, 200)})`)
  }

  const doc = saveDoc(root, dir)
  const pub = await cliAny(["publish", join(doc, "save.json"), join(root, "examples/order-payments.md"), "-o", join(dir, "save.html")])
  if (pub.code) return fail(`保存の確かめの文書を publish できない(${pub.out.slice(0, 300)})`)
  const original = readFileSync(join(dir, "save.html"), "utf8")
  writeFileSync(
    join(dir, "save-frame.html"),
    `<!doctype html><body style="margin:0"><iframe src="save.html" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>`,
  )

  /** 保存のメニューから「このページを HTML で保存」を選び、保存された HTML の文字を返す(保存されなければ undefined) */
  const saveFrom = async (page, app = page) => {
    await app.locator("[data-save-menu]").click()
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), app.locator('[data-save="html"]').click()]).catch(() => [])
    return dl ? { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), "utf8") } : undefined
  }
  /** 開いた HTML が同じ文書を出すか(文書の切り替え・画像・アイコン・ページ)と、保存した人の状態から始まらないか */
  const sameDoc = async (page, where) => {
    await page
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await page
      .locator("main .react-flow__node-comp")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    const got = await page.evaluate(() => ({
      specs: document.querySelector("[data-specs]")?.getAttribute("data-specs"),
      image: document.querySelectorAll('main article img[src^="data:image/png"]').length,
      icon: document.querySelectorAll('main [data-block="arch"] img[src^="data:image/svg+xml"]').length,
      pages: document.querySelectorAll("[data-page-tree] > li").length,
      item: document.querySelector("main [data-select-count]")?.getAttribute("data-select-index"),
      overlay: document.querySelectorAll("[data-overlay]").length,
      theme: document.documentElement.dataset.theme ?? "",
    }))
    if (got.specs !== "2") fail(`${where}: 文書の切り替えに2つの文書が出ない(${got.specs})`)
    if (!got.image) fail(`${where}: 文書の画像が出ない`)
    if (!got.icon) fail(`${where}: 構成図のアイコンの画像が出ない`)
    if (got.pages !== 2) fail(`${where}: 目次のページの木に2つのページが出ない(${got.pages})`)
    if (got.item !== "0") fail(`${where}: 保存した人が選んだ項目から始まる(${got.item})`)
    if (got.overlay) fail(`${where}: 保存した人が開いた大きく見る画面が開いたまま始まる`)
    if (got.theme) fail(`${where}: 保存した人のテーマ(${got.theme})で始まる`)
  }

  // 書き出した HTML を開き、項目を選び・テーマを変え・大きく見る画面を開いてから保存する
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    const page = await ctx.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(base + "save.html")
    await page
      .locator("main .react-flow__node-comp")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await page.evaluate(() => window.__devviewCapture.choose(0, 1))
    await page.locator('button[aria-label="ダークにする"]').click()
    await page.locator("main [data-block=arch] .react-flow").first().click()
    if (!(await until(async () => (await page.locator("[data-overlay]").count()) > 0))) fail("構成図を押しても大きく見る画面が開かない(開いたまま保存する確かめができない)")
    // 大きく見る画面は上のバーを覆うので、⌘K の「このページを HTML で保存」で保存する(検索から保存できることも見る)
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
    await page.locator("[cmdk-input]").fill("HTML で保存")
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.locator("[cmdk-item][data-value='act:html']").click()]).catch(() => [])
    const saved = dl && { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), "utf8") }
    if (!saved) fail("⌘K の「このページを HTML で保存」で保存されない")
    else {
      if (saved.name !== "save.html") fail(`保存した HTML のファイル名が <id>.html(save.html)でない(${saved.name})`)
      if (specText(saved.text) !== specText(original)) fail("保存した HTML の文書のデータが、publish した HTML と同じでない")
      if (!/<div id="root"[^>]*><\/div>/.test(saved.text)) fail("保存した HTML に React が描いた本文が入っている(#root が空でない)")
      if (/<html[^>]*data-theme/.test(saved.text)) fail("保存した HTML の <html> に保存した人のテーマが入っている")
      if (/data-overlay|data-select-index/.test(saved.text.replace(/<script[\s\S]*?<\/script>/g, ""))) fail("保存した HTML に、画面の状態(大きく見る画面・選んだ項目)が入っている")
      // メニューからも保存できる(大きく見る画面を閉じてから)
      await page.keyboard.press("Escape")
      await until(async () => !(await page.locator("[data-overlay]").count()))
      const again = await saveFrom(page)
      if (!again || specText(again.text) !== specText(original)) fail("上のバーの保存のメニューの「このページを HTML で保存」で、同じ HTML が保存されない")
      writeFileSync(join(dir, "saved.html"), saved.text)
    }
    if (errors.length) fail(`保存するまでにエラー(${errors.join(" | ")})`)
    await ctx.close()
  }
  // 保存した HTML を開き直す(http と file://)。同じ文書が出て、外へ通信しない
  for (const how of ["http", "file"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    const errors = []
    const outside = []
    page.on("pageerror", (e) => errors.push(e.message))
    const url = how === "http" ? base + "saved.html" : pathToFileURL(join(dir, "saved.html")).href
    page.on("request", (r) => {
      const u = r.url()
      if (!u.startsWith("data:") && !u.startsWith("blob:") && !(how === "http" ? u.startsWith(base) : u.startsWith("file:"))) outside.push(u.slice(0, 80))
    })
    await page.goto(url)
    await sameDoc(page, `保存した HTML を ${how} で開き直す`)
    if (outside.length) fail(`保存した HTML が外へ通信する(${outside.join(" ")})`)
    if (errors.length) fail(`保存した HTML を ${how} で開くとエラー(${errors.join(" | ")})`)
    await ctx.close()
  }
  // 保存した HTML を開いてもう一度保存すると、一字も違わない HTML になる(開くたびに改行などが増えていかない)
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    const page = await ctx.newPage()
    await page.goto(base + "saved.html")
    await page
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    const first = readFileSync(join(dir, "saved.html"), "utf8")
    const twice = await saveFrom(page)
    if (!twice) fail("保存した HTML を開いて、もう一度 HTML で保存できない")
    else if (twice.text !== first) fail(`保存した HTML を開いてもう一度保存すると、中身が変わる(${first.length} → ${twice.text.length} 字)`)
    await ctx.close()
  }
  // サンドボックスの枠: ダウンロードが止められるので、保存せずに案内を出す
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    const page = await ctx.newPage()
    let downloaded = false
    page.on("download", () => (downloaded = true))
    await page.goto(base + "save-frame.html")
    const app = page.frameLocator("iframe")
    await app
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await app.locator("[data-save-menu]").click()
    await app.locator('[data-save="html"]').click()
    const note = app.locator("[data-save-note]")
    if (!(await until(async () => (await note.count()) > 0, 5000))) fail("サンドボックスの枠で HTML で保存しても、案内が出ない(黙って何も起きない)")
    else {
      const text = await note.innerText()
      if (!text.includes("この枠では") || !text.includes("devview publish")) fail(`サンドボックスの枠の案内に、保存できないことと代わりの方法が出ない(${text.slice(0, 120)})`)
    }
    if (downloaded) fail("サンドボックスの枠でダウンロードを試みる")
    await ctx.close()
  }

  // serve: publish と同じ HTML を返す口。127.0.0.1 からだけで、ほかのホスト名は断る。保存のメニューでも同じものが保存される
  const port = await new Promise<number>((r) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as import("node:net").AddressInfo
      s.close(() => r(port))
    })
  })
  const proc = spawn("bun", [join(root, "packages/cli/bin/devview.js"), "serve", doc, "--port", String(port)], { stdio: "ignore" })
  process.on("exit", () => proc.kill())
  try {
    const origin = `http://127.0.0.1:${port}`
    let up = false
    for (let i = 0; i < 100 && !up; i++) {
      up = await fetch(`${origin}/api/specs`).then(
        (r) => r.ok,
        () => false,
      )
      if (!up) await new Promise((r) => setTimeout(r, 100))
    }
    if (!up) return fail("serve が立ち上がらない")
    const alone = await cliAny(["publish", join(doc, "save.json"), "-o", join(dir, "save-alone.html")])
    if (alone.code) return fail(`保存の確かめの文書を1つで publish できない(${alone.out.slice(0, 200)})`)
    const res = await fetch(`${origin}/api/specs/save/html`)
    const served = await res.text()
    if (!res.ok || specText(served) !== specText(readFileSync(join(dir, "save-alone.html"), "utf8"))) fail(`serve の HTML の口が publish と同じ HTML を返さない(${res.status})`)
    // fetch は Host を書き換えられないので、ほかのホスト名からの読み込みは http で送る
    const rebind = await new Promise((ok) =>
      httpRequest({ host: "127.0.0.1", port, path: "/api/specs/save/html", headers: { host: `evil.example:${port}` } }, (r) => (r.resume(), ok(r.statusCode)))
        .on("error", () => ok(0))
        .end(),
    )
    if (rebind !== 403) fail(`serve の HTML の口が、ほかのホスト名からの読み込みを断らない(${rebind})`)
    const missing = await fetch(`${origin}/api/specs/none/html`)
    if (missing.status !== 404) fail(`serve の HTML の口が、ない文書に 404 を返さない(${missing.status})`)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    const page = await ctx.newPage()
    await page.goto(`${origin}/`)
    await page
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await page.evaluate(() => window.__devviewCapture.choose(0, 1))
    const saved = await saveFrom(page)
    if (!saved) fail("serve で開いて HTML で保存しても保存されない")
    else {
      if (saved.name !== "save.html") fail(`serve で保存した HTML のファイル名が save.html でない(${saved.name})`)
      if (specText(saved.text) !== specText(served)) fail("serve で保存した HTML が、serve の HTML の口と同じでない")
      if (!/<div id="root"[^>]*><\/div>/.test(saved.text) || /<html[^>]*data-theme/.test(saved.text)) fail("serve で保存した HTML に画面の状態が入っている")
    }
    // 検証エラーのある文書は書き出せないので、理由を出す(空のビューアを保存しない)
    writeFileSync(join(doc, "save.json"), JSON.stringify({ feature: { id: "save", title: "保存の確かめ" }, components: [{ id: "api", name: "API", kind: "nope" }] }))
    const bad = await until(async () => (await fetch(`${origin}/api/specs/save/html`)).status === 422, 5000)
    if (!bad) fail("serve の HTML の口が、検証エラーのある文書に 422 を返さない")
    else {
      await page.reload()
      await page
        .locator("main article")
        .first()
        .waitFor({ timeout: 10000 })
        .catch(() => {})
      await page.locator("[data-save-menu]").click()
      await page.locator('[data-save="html"]').click()
      const note = page.locator("[data-save-note]")
      if (!(await until(async () => (await note.count()) > 0, 5000)) || !(await note.innerText()).includes("検証エラー"))
        fail("serve で検証エラーのある文書を HTML で保存しても、理由が出ない")
    }
    await ctx.close()
  } finally {
    proc.kill()
  }
}
