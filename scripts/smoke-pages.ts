// ページ(1つの文書を <id>.<page>.md に分けたもの)の確かめ。smoke.ts から呼ぶ。
// 材料は examples/order-payments(最初のページ → 決済の中身(降りる先)→ API の詳細)。check の誤りの知らせは validate に小さな文書を渡して見る
import { openApiPreview } from "./daily.ts"
import { spawn } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { parseInlineSpec, validate } from "../packages/schema/src/index.ts"
import { zip } from "../packages/viewer/src/lib/zip.ts"

/** check の誤りと注意(ページのリンク・たどれないページ・parent・同じカードを2つのページに置く・中身の図のない親) */
export function pageSchemaChecks(failures) {
  const fail = (m) => failures.push(`[ページ check] ${m}`)
  const feature = { id: "x", title: "x" }
  const components = [
    { id: "a", name: "A", kind: "worker" },
    { id: "b", name: "B", kind: "worker", parent: "a" },
  ]
  const spec = (doc, pages, extra = {}) => ({ feature, components, connections: [], doc, pages: pages.map(([id, d]) => ({ id, title: id, doc: d })), ...extra })
  const has = (r, kind, text) => r[kind].some((x) => x.message.includes(text) || x.path.includes(text))
  const ok = validate(
    spec("# x\n\n```devview components\n```\n\n[詳細](x.api.md#与信)", [
      ["a", "# 中\n\n```devview a\n```"],
      ["api", "# API\n\n## 与信\n\n文"],
    ]),
  )
  if (!ok.ok || ok.warnings.length) fail(`正しいページの文書が check を通らない(${[...ok.errors, ...ok.warnings].map((e) => e.message).join(" / ")})`)
  if (!has(validate(spec("# x\n\n[詳細](x.nope.md)", [])), "errors", "リンク先のページ x.nope.md がありません")) fail("ないページへのリンクをエラーにしない")
  if (!has(validate(spec("# x\n\n```devview a\n```\n\n[詳細](x.api.md#ない)", [["api", "# API\n\n## 与信"]])), "errors", '"#ない"'))
    fail("ほかのページの # の行き先がないのをエラーにしない")
  if (!has(validate(spec("# x\n\n```devview a\n```", [["lost", "# 迷子"]])), "errors", "x.lost.md は最初のページからたどれません"))
    fail("最初のページからたどれないページをエラーにしない")
  const self = validate({ feature, components: [{ id: "a", name: "A", kind: "worker", parent: "a" }], doc: "# x" })
  if (!has(self, "errors", "自分自身")) fail("自分自身を parent にした部品をエラーにしない")
  const loop = validate({
    feature,
    components: [
      { id: "a", name: "A", kind: "worker", parent: "b" },
      { id: "b", name: "B", kind: "worker", parent: "a" },
    ],
    doc: "# x",
  })
  if (!has(loop, "errors", "輪になっています")) fail("輪になった parent をエラーにしない")
  if (!validate({ feature, components: [{ id: "a", name: "A", kind: "worker", parent: "zz" }], doc: "# x" }).errors.some((e) => e.path === "components.0.parent"))
    fail("ない部品を parent にしたのをエラーにしない")
  if (!has(validate(spec("# x\n\n```devview components\n```", [])), "warnings", "中身の図")) fail("中身の図(```devview <親>)のない親を注意しない")
  const twice = validate({
    ...spec("# x\n\n```devview a\n```\n\n```devview D-1\n```\n\n[次](x.more.md)", [["more", "# 次\n\n```devview D-1\n```"]]),
    decisions: [{ id: "D-1", title: "決め", why: "理由" }],
  })
  if (!has(twice, "warnings", "D-1 が x.md と x.more.md の両方に置かれています")) fail("同じカードを2つのページに置いたのを注意しない")
  if (!has(validate(spec("# x\n\n```devview a\n```\n\n[次](x.Bad_X.md)", [["Bad_X", "# 次"]])), "errors", 'ページの名前 "Bad_X"'))
    fail("英小文字のスラッグでないページの名前をエラーにしない")
  const q = { id: "Q-1", text: "どちらにするか", options: [{ title: "a" }, { title: "b" }] }
  if (!has(validate({ ...spec("# x\n\n```devview a\n```\n\n[次](x.more.md)", [["more", "# 次\n\n```devview Q-1\n```"]]), questions: [q] }), "warnings", "未決事項は最初のページ"))
    fail("最初のページ以外に置いた未決事項を注意しない")
  // その場の構成図は親に畳まず並べて描くので、parent を書いたら知らせる(置けない中身の図を促す注意は出さない)
  const inline = parseInlineSpec(JSON.stringify({ components, connections: [] }))
  if ("error" in inline) throw new Error(inline.error)
  if (!inline.warnings?.some((w) => w.path === "components.1.parent") || inline.warnings.some((w) => w.message.includes("どのページにもありません")))
    fail(`その場の構成図の parent を知らせないか、置けない中身の図を促す(${inline.warnings?.map((w) => w.message).join(" / ")})`)
  if (inline.spec?.components.some((c) => c.parent)) fail("その場の構成図の parent が描くデータに残る")
  // 段階の図は全体の図と同じく親に畳む。データの親の中身の図があれば何も言わず、なければ(子がどこにも描かれないので)知らせる
  const stagedSpec = (doc, pages = []) => spec(doc, pages, { components: [{ ...components[0], attach: ["V-1"] }, components[1]], views: [{ id: "V-1", title: "次", components }] })
  const staged = validate(stagedSpec("# x\n\n```devview components\n```\n\n[中](x.a.md)", [["a", "# 中\n\n```devview a\n```"]]))
  if (staged.warnings.some((w) => w.path.startsWith("views."))) fail(`中身の図のある親を畳む段階の図に注意が出る(${staged.warnings.map((w) => w.message).join(" / ")})`)
  const lost = validate({ ...stagedSpec("# x\n\n```devview components\n```"), components: [{ id: "a", name: "A", kind: "worker", attach: ["V-1"] }] })
  if (!lost.warnings.some((w) => w.path === "views.0.components.0" && w.message.includes("どのページにもありません")))
    fail(`段階の図で中身の図のない親(子が描かれない)を知らせない(${lost.warnings.map((w) => w.message).join(" / ")})`)
  const stray = validate({
    ...stagedSpec("# x\n\n```devview components\n```"),
    views: [{ id: "V-1", title: "次", components: [components[0], { ...components[1], parent: "zz" }] }],
  })
  if (!stray.warnings.some((w) => w.path === "views.0.components.1.parent")) fail("段階の図の components の、その図にない parent を知らせない")
  // 行の場所はページのファイルの行で出す(全ページを1つに数えた行ではなく)
  const where = validate(spec("# x\n\n```devview a\n```\n\n[次](x.more.md)", [["more", "# 次\n\n[ない](x.none.md)"]])).errors.find((e) => e.message.includes("x.none.md"))?.path
  if (where !== "x.more.md 3 行目") fail(`ほかのページの誤りの場所がそのページのファイルの行でない(${where})`)
}

const KEY = process.platform === "darwin" ? "Meta+k" : "Control+k"

/** ブラウザでページの間を行き来する。publish は全ページを1つの HTML に入れ、serve はどのページの保存でも読み直す */
export async function checkPages({ browser, base, dir, root, failures, until, cliAny }) {
  const fail = (m) => failures.push(`[ページ] ${m}`)
  const html = join(dir, "pages.html")
  const pub = await cliAny(["publish", join(root, "examples/order-payments.md"), "-o", html])
  if (pub.code) return fail(`examples/order-payments.md を publish できない(${pub.out.slice(0, 200)})`)
  // ほかのページの文も HTML に入る(1つの HTML で全ページを開ける)
  const text = readFileSync(html, "utf8")
  for (const w of ["同じ注文の ID で2回呼ばれたら", "確定ワーカーが出荷の知らせを受けて"]) if (!text.includes(w)) fail(`publish した HTML にほかのページの文(${w})が入っていない`)
  writeFileSync(
    join(dir, "pages-frame.html"),
    `<!doctype html><body style="margin:0"><iframe src="pages.html" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>`,
  )

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  const shown = () => page.locator("main article").getAttribute("data-page")
  const scroll = () => page.evaluate(() => document.querySelector("main").scrollTop)
  await page.goto(base + "pages.html")
  await page
    .locator("main .react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})

  // 全体の図: 子(決済 API など)は親(決済)の箱に畳み、子の線は親の線にまとめて本数をラベルにする
  const nodes = await page.locator("main .react-flow__node-comp").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-id")))
  if (nodes.some((id) => id?.startsWith("pay-"))) fail(`全体の図に親へ畳むはずの子が出ている(${nodes.join(", ")})`)
  if (!nodes.includes("pay")) fail("全体の図に親(決済)の箱がない")
  // 箱の計測後に線とラベルが描かれるため、箱だけ出たフレームで判定しない。
  if (!(await until(async () => (await page.locator("main [data-block=arch]").first().innerText()).includes("2本")))) fail("子の線を親へまとめた線に本数(2本)のラベルがない")

  // 左のページ一覧: 最初のページの下にほかのページ、今のページを示す
  const side = await page.locator("aside [data-page-tree]").boundingBox()
  const main = await page.locator("main").boundingBox()
  if (!side || !main || side.x + side.width > main.x + 1) fail("ページ一覧が本文の左側にない")
  await page.getByRole("button", { name: "サイドバーを閉じる" }).click()
  if ((await page.locator("aside [data-page-tree]").isVisible()) || (await page.locator("main").boundingBox()).width <= main.width)
    fail("サイドバーを閉じても本文の領域が広がらない")
  await page.getByRole("button", { name: "サイドバーを開く" }).click()
  const tree = await page.locator("[data-page-tree] > li > a").allInnerTexts()
  if (tree.length !== 3 || !tree[0].includes("注文と決済の構成")) fail(`左のページ一覧が最初のページとほかの2ページでない(${tree.join(" / ")})`)
  if (
    (await page
      .locator('[data-page-tree] a[aria-current="page"]')
      .innerText()
      .catch(() => "")) !== "注文と決済の構成"
  )
    fail("左のページ一覧が今のページ(最初のページ)を示さない")
  if (await page.locator("[data-breadcrumb]").count()) fail("最初のページでパンくずが出ている(1段だけの道筋は何も伝えない)")

  // 降りる印: 親の中身の図を置いたページへ移り、中身の図に着く。中身の図は子と外の相手を描く
  // 押す前に印を画面に入れておき、その位置を覚える(押すときに送られると、覚えた位置と違う所から降りる)
  await page.locator('[data-drill-mark="pay"]').scrollIntoViewIfNeeded()
  await page.locator("main").evaluate((m) => m.scrollBy(0, 40))
  const before = await scroll()
  if (before < 100) fail(`降りる前に本文を送れていない(${before})`)
  await page.locator('[data-drill-mark="pay"]').click()
  if (!(await until(async () => (await shown()) === "pay"))) fail("降りる印を押しても、中身の図のページへ移らない")
  if (!page.url().includes("page=pay")) fail(`降りた先の URL が ?page=pay でない(${page.url()})`)
  await page
    .locator("main [data-drill=pay] .react-flow__node-comp")
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const inner = await page.locator("main [data-drill=pay] .react-flow__node-comp").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-id")))
  for (const id of ["pay-api", "pay-worker", "pay-db", "orders", "psp"]) if (!inner.includes(id)) fail(`中身の図に ${id} がない(${inner.join(", ")})`)
  if (inner.includes("pay")) fail("中身の図に親(決済)の箱そのものが出ている")
  if (
    (await page
      .locator('[data-page-tree] a[aria-current="page"]')
      .innerText()
      .catch(() => "")) !== "決済の中身"
  )
    fail("ページを移っても、左のページ一覧が今のページを示さない")
  if ((await page.locator("main h1").first().innerText()) !== "決済の中身") fail("ほかのページの題がそのページの題でない")
  const crumbs = await crumbsOf(page)
  if (crumbs !== "注文と決済の構成 > [決済の中身]") fail(`続きのページのパンくずが「最初のページ / 今のページ(太字の文字)」でない(${crumbs})`)
  // ほかのページの要素のチップ: そのページへ移ってから要素へ着く
  await page.locator('main article button[data-copy="E-1"]').first().click()
  if (!(await until(async () => (await shown()) === "api"))) fail("ほかのページの要素のチップを押しても、そのページへ移らない")
  // 途中のページから保存しても、開いているページを変えずに目次順で全ページが入る。
  const beforeSave = page.url()
  await page.locator("[data-save-menu]").click()
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 10000 }), page.locator('[data-save="image"]').click()])
  const archive = readFileSync(await download.path())
  const names = tree.map((title, index) => `order-payments/0${index + 1}-${title.trim().replaceAll(" ", "-")}.webp`)
  const offsets = names.map((name) => archive.indexOf(name + "RIFF"))
  if (download.suggestedFilename() !== "order-payments.zip" || archive.readUInt16LE(archive.length - 12) !== names.length || offsets.some((at, i) => at <= (offsets[i - 1] ?? -1)))
    fail("ZIP に目次順の全ページの画像が揃わない")
  if (page.url() !== beforeSave || (await shown()) !== "api") fail("画像保存で表示中のページが変わった")
  const headings = page.locator('aside [data-page-link="api"][aria-current="page"] + nav[aria-label="目次"] a')
  if ((await headings.allInnerTexts()).join("/") !== "与信/出荷の知らせ") fail("現在のページの直下に見出しが並ばない")
  const landed = await until(() =>
    page.evaluate(() => {
      const b = document.querySelector('main [data-ref="E-1"]')?.getBoundingClientRect()
      return !!b && b.top >= 0 && b.top < innerHeight
    }),
  )
  if (!landed) fail("ほかのページの要素のチップで移ったのに、その要素が画面に入らない")

  // ブラウザの戻る: 前のページへ戻る(2つ戻ると最初のページの、降りる前の位置)
  await page.goBack()
  if (!(await until(async () => (await shown()) === "pay"))) fail("ブラウザの戻るで前のページへ戻らない")
  await page.goBack()
  if (!(await until(async () => (await shown()) === "" && Math.abs((await scroll()) - before) < 4)))
    fail(`ブラウザの戻るで最初のページの降りる前の位置へ戻らない(${await scroll()} / ${before})`)

  // ページへのリンク: 印(アイコン)が付き、押すとそのページへ移る。# の見出しがあればそこへ着く
  const link = page.locator('main article a[data-page-link="api"]')
  if (!(await link.locator("svg").count())) fail("ほかのページへのリンクに印がない")
  await openApiPreview(page)
  await page.locator('main article a[data-page-link=""]').click()
  const head = await until(
    async () =>
      (await shown()) === "" &&
      (await page.evaluate(() => {
        const h = [...document.querySelectorAll("main article [data-heading]")].find((e) => e.textContent === "全体")?.getBoundingClientRect()
        return !!h && h.top >= 0 && h.top < 300
      })),
  )
  if (!head) fail("[文](order-payments.md#全体) のリンクで、最初のページの見出しへ着かない")

  // 大きく見る画面の降りる印: 画面を閉じて中身の図のページへ移る
  await page.locator('[data-page-tree] a[data-page-link=""]').click()
  await until(async () => (await shown()) === "")
  await page.locator("main [data-block=arch] .react-flow").first().click()
  if (!(await until(async () => (await page.locator("[data-overlay] [data-drill-mark]").count()) > 0))) fail("大きく見る画面の親の箱に降りる印がない")
  else {
    await page.locator("[data-overlay] [data-drill-mark]").first().click()
    if (!(await until(async () => (await shown()) === "pay" && !(await page.locator("[data-overlay]").count()))))
      fail("大きく見る画面の降りる印で、画面を閉じて中身の図のページへ移らない")
  }

  // ⌘K: ほかのページの見出し・文・要素も引け、候補にページの名前が付く。選ぶとそのページへ移る
  await page.keyboard.press(KEY)
  await page.locator("[cmdk-input]").fill("同じ注文の ID")
  const hit = page.locator("[cmdk-item][data-value^='page:text:']").first()
  if (!(await until(async () => (await hit.count()) > 0, 2000))) fail("⌘K でほかのページの文を引けない")
  else if (!(await hit.innerText()).includes("API の詳細")) fail("⌘K のほかのページの候補にページの名前がない")
  await page.locator("[cmdk-input]").fill("与信")
  const e1 = page
    .locator("[cmdk-item]")
    .filter({ has: page.locator("[data-hit-page]") })
    .first()
  if (!(await until(async () => (await e1.count()) > 0, 2000))) fail("⌘K でほかのページに置いた要素・見出しにページの名前が付かない")
  await page.locator("[cmdk-input]").fill("出荷の知らせ")
  await page
    .locator("[cmdk-item][data-value^='page:head:']")
    .first()
    .click()
    .catch(() => fail("⌘K でほかのページの見出しが出ない"))
  if (!(await until(async () => (await shown()) === "api"))) fail("⌘K でほかのページの見出しを選んでも、そのページへ移らない")
  if (errors.length) fail(`ページを移る間にエラー: ${errors.join(" | ")}`)
  await ctx.close()

  // サンドボックスの枠(履歴を積めない): 左上の「← 前のページ」で戻る。claude.ai のアーティファクトの枠のように、
  // 枠の中で履歴を積むと拒まれる所を、pushState が投げるようにして作る(smoke の枠は同じ場所の HTML なので積めてしまう)
  const fctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await fctx.addInitScript(() => {
    if (window !== window.top)
      history.pushState = () => {
        throw new DOMException("拒否", "SecurityError")
      }
  })
  const fpage = await fctx.newPage()
  await fpage.goto(base + "pages-frame.html")
  const app = fpage.frameLocator("iframe")
  await app
    .locator('[data-drill-mark="pay"]')
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  if (await app.locator("[data-page-back]").count()) fail("枠で開いた直後から戻るボタンが出ている")
  await app.locator('[data-drill-mark="pay"]').click()
  const back = app.locator("[data-page-back]")
  if (!(await until(async () => (await app.locator("main article").getAttribute("data-page")) === "pay" && (await back.count()) > 0)))
    fail("サンドボックスの枠でページを移っても、戻るボタンが出ない")
  else {
    if (!(await back.innerText()).includes("注文と決済の構成")) fail(`戻るボタンに前のページの題がない(${await back.innerText()})`)
    // 枠だけに現れる戻るボタンが画像に混じらないことを、変換前の SVG で確かめる。
    const captured = await app.locator("main article").evaluate(async () => {
      const serialize = XMLSerializer.prototype.serializeToString
      const parts: string[] = []
      XMLSerializer.prototype.serializeToString = function (node) {
        const svg = serialize.call(this, node)
        parts.push(svg)
        return svg
      }
      try {
        await window.__devviewCapture.page()
        return parts.join("\n")
      } finally {
        XMLSerializer.prototype.serializeToString = serialize
      }
    })
    if (!captured.includes("決済の中身") || captured.includes("data-page-back")) fail("続きのページの画像に本文がないか、戻るボタンが入る")
    await back.click()
    if (!(await until(async () => (await app.locator("main article").getAttribute("data-page")) === "" && !(await back.count()))))
      fail("サンドボックスの枠の戻るボタンで前のページへ戻らない")
    // パンくずも、履歴を積めない枠で押して上のページへ戻れる
    await app.locator('[data-drill-mark="pay"]').click()
    await until(async () => (await app.locator("main article").getAttribute("data-page")) === "pay")
    await app.locator('[data-breadcrumb] a[data-crumb=""]').click()
    if (!(await until(async () => (await app.locator("main article").getAttribute("data-page")) === "" && !(await app.locator("[data-breadcrumb]").count()))))
      fail("サンドボックスの枠でパンくずの最初のページを押しても、最初のページへ戻らない")
  }
  await fctx.close()

  await checkBreadcrumb({ browser, base, dir, root, fail, until, cliAny })
  await checkPagesServe({ browser, dir, root, fail, until })
  await checkStagedParents({ browser, base, dir, root, fail, until, cliAny })
  await checkZipDate(fail)
}

/** パンくずの項目を「上のページ > … > [今のページ]」の形で(今のページは aria-current の文字で、リンクでないこと) */
const crumbsOf = (page) =>
  page
    .locator("[data-breadcrumb] [data-crumb]")
    .evaluateAll((cs) =>
      cs.map((c) => (c.getAttribute("aria-current") === "page" && c.tagName !== "A" ? `[${c.textContent}]` : c.tagName === "A" ? c.textContent : `?${c.textContent}`)).join(" > "),
    )
    .catch(() => "")

/**
 * 3段のページ(最初のページ → 決済 → 返金。返金へは決済のページからだけリンクする)のパンくず。scripts/fixtures/breadcrumb。
 * URL で直に深いページを開いても道筋が全部出て(来た順の履歴ではなく、ページのつながりから決める)、上の段を押すとそのページへ移る
 */
async function checkBreadcrumb({ browser, base, dir, root, fail, until, cliAny }) {
  const pub = await cliAny(["publish", join(root, "scripts/fixtures/breadcrumb.md"), "-o", join(dir, "breadcrumb.html")])
  if (pub.code) return fail(`scripts/fixtures/breadcrumb.md を publish できない(${pub.out.slice(0, 200)})`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const shown = () => page.locator("main article").getAttribute("data-page")
  await page.goto(base + "breadcrumb.html?page=refund")
  await until(async () => (await shown()) === "refund")
  const branch = page.locator("aside [data-page-tree] button[aria-expanded]")
  const nested = page.locator('aside [data-page-tree] ol [data-page-link="refund"]')
  if (!(await nested.isVisible())) fail("直アクセスした子ページの親が開かない")
  await branch.click({ timeout: 1800 })
  if (await nested.isVisible()) fail("折りたたんでも子ページが見える")
  await branch.click({ timeout: 1800 })
  if (!(await nested.isVisible()) || (await page.locator("main article").getAttribute("data-page")) !== "refund") fail("親の開閉で現在のページが変わった")
  const want =
    "注文から出荷までの流れを、決済と在庫の引き当てを含めて見直す > 決済の与信と売上の確定を、別々の時点で行う理由 > [出荷の前に取り消された注文の、与信の取り消しと返金の扱い]"
  const got = await crumbsOf(page)
  if (got !== want) fail(`3段目のページのパンくずが最初のページからの道筋でない(${got})`)
  // 題は省略しない(切り詰めの … を付けず、項目の幅いっぱいに収める)
  if (
    await page.locator("[data-breadcrumb] [data-crumb]").evaluateAll((cs) => cs.some((c) => c.scrollWidth > c.clientWidth + 1 || getComputedStyle(c).textOverflow === "ellipsis"))
  )
    fail("パンくずの題が切り詰められている")
  await page.locator('[data-breadcrumb] a[data-crumb="pay"]').click()
  if (!(await until(async () => (await shown()) === "pay"))) fail("パンくずの上のページを押しても、そのページへ移らない")
  else if ((await crumbsOf(page)) !== "注文から出荷までの流れを、決済と在庫の引き当てを含めて見直す > [決済の与信と売上の確定を、別々の時点で行う理由]")
    fail(`上のページへ移った後のパンくずが違う(${await crumbsOf(page)})`)
  await page.locator('[data-breadcrumb] a[data-crumb=""]').click()
  if (!(await until(async () => (await shown()) === "" && !(await page.locator("[data-breadcrumb]").count()))))
    fail("パンくずの最初のページを押しても、最初のページへ戻らない(か、最初のページでパンくずが残る)")
  await page.goBack()
  if (!(await until(async () => (await shown()) === "pay"))) fail("パンくずで移った後、ブラウザの戻るで前のページへ戻らない")
  // 狭い画面: バーの2段目に幅いっぱいで置く(メニュー・検索と同じ行に詰めない)
  await page.setViewportSize({ width: 390, height: 844 })
  const narrow = await page.evaluate(() => {
    const n = document.querySelector("[data-breadcrumb]")?.getBoundingClientRect()
    const bar = document.querySelector("header")?.getBoundingClientRect()
    return n && bar ? { full: n.width > bar.width - 40, below: n.top > bar.top + 30 } : null
  })
  if (!narrow?.full || !narrow.below) fail(`狭い画面でパンくずがバーの2段目に幅いっぱいで置かれない(${JSON.stringify(narrow)})`)
  // 印刷では上のバーごと出さない
  await page.getByRole("button", { name: "メニューを開く" }).click()
  await page.locator('dialog [data-page-link=""]').click()
  if (!(await until(async () => (await shown()) === "" && !(await page.locator("dialog[open]").count())))) fail("狭い画面でページ一覧から移動しても本文に戻れない")
  await page.goBack()
  if (!(await until(async () => (await shown()) === "pay"))) fail("ページ一覧からの移動で履歴が残らない")
  await page.emulateMedia({ media: "print" })
  if (await page.locator("[data-breadcrumb]").isVisible()) fail("印刷でパンくずが出ている(上のバーと同じく出さない)")
  await ctx.close()
}

/**
 * 段階の図の中の構成図も、子を親の箱に畳む(子の線は親の線にまとめて本数の札に)。段階で子が増えた・消えた親は「変更」のピルになる。
 * 段階の図の降りる印は、モーダルを閉じて中身の図のページへ移る。同じ全体の図をページをまたいで描くときは、配置をやり直さず(ELK を呼ばず)同じ位置に描く。
 * 材料は scripts/fixtures/parent-stages(全体の図を最初のページと more に置き、決済の中身を pay に置く)
 */
async function checkStagedParents({ browser, base, dir, root, fail, until, cliAny }) {
  const pub = await cliAny(["publish", join(root, "scripts/fixtures/parent-stages.md"), "-o", join(dir, "parent-stages.html")])
  if (pub.code) return fail(`scripts/fixtures/parent-stages.md を publish できない(${pub.out.slice(0, 200)})`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(base + "parent-stages.html")
  const comps = (scope) => page.locator(`${scope} .react-flow__node-comp`)
  await comps("main [data-block=arch]")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})

  // ページをまたいで同じ全体の図: 配置をやり直さず、同じ位置に描く
  const places = () => comps("main [data-block=arch]").evaluateAll((ns) => ns.map((n) => `${n.getAttribute("data-id")}@${n.style.transform}`).join(" "))
  const laidCount = () => page.evaluate(() => window.__devviewLayouts ?? 0)
  await until(async () => (await places()).includes("pay@"))
  const first = await places()
  const laid = await laidCount()
  await page.locator('main article a[data-page-link="more"]').click()
  if (!(await until(async () => (await page.locator("main article").getAttribute("data-page")) === "more" && (await comps("main [data-block=arch]").count()) > 0)))
    fail("parent-stages の more のページへ移れない")
  else {
    if ((await laidCount()) !== laid) fail(`ページを移って同じ全体の図を描くと、配置をやり直している(配置の回数 ${laid} → ${await laidCount()})`)
    if ((await places()) !== first) fail(`ページを移って描いた同じ全体の図の位置が違う(${first} / ${await places()})`)
  }
  await page.goBack()
  await until(async () => (await page.locator("main article").getAttribute("data-page")) === "")

  // 段階の図: 子は親(決済)の箱に畳まれ、子の線は本数の札にまとまる。子を足した段階(V-2)の親は「変更」のピル
  const open = async (id) => {
    await page.locator(`main [data-view-chip="${id}"]`).first().click()
    const modal = page.locator(`[data-view-modal="${id}"]`)
    await modal
      .locator(".react-flow__node-comp")
      .first()
      .waitFor({ timeout: 8000 })
      .catch(() => {})
    return modal
  }
  const stage = async (id) => {
    const modal = await open(id)
    const got = await modal.evaluate((m) => ({
      nodes: [...m.querySelectorAll(".react-flow__node-comp")].map((n) => n.getAttribute("data-id")),
      pill: m.querySelector('.react-flow__node-comp[data-id="pay"] [data-pill]')?.getAttribute("data-pill") ?? null,
      drill: !!m.querySelector('[data-drill-mark="pay"]'),
    }))
    return { modal, ...got }
  }
  const v1 = await stage("V-1")
  if (v1.nodes.some((x) => x.startsWith("pay-")) || !v1.nodes.includes("pay")) fail(`段階の図 V-1 で子が親(決済)の箱に畳まれない(${v1.nodes.join(", ")})`)
  if (v1.pill !== "new") fail(`段階の図 V-1 で新規の親(決済)のピルが新規でない(${v1.pill})`)
  await page.keyboard.press("Escape")
  const v2 = await stage("V-2")
  if (v2.nodes.some((x) => x.startsWith("pay-"))) fail(`段階の図 V-2 で子が親の箱に畳まれない(${v2.nodes.join(", ")})`)
  // 線の札は箱より後に描かれる(負荷が高いと、箱が出た時にはまだない)
  if (!(await until(async () => (await v2.modal.innerText()).includes("2本"), 5000))) fail("段階の図 V-2 で、子から同じ相手への線が本数の札(2本)にまとまらない")
  if (v2.pill !== "modified") fail(`段階の図 V-2 で子(確定ワーカー)を足した親(決済)のピルが「変更」でない(${v2.pill})`)
  if (!v2.drill) fail("段階の図 V-2 の親(決済)の箱に降りる印がない")
  else {
    await v2.modal.locator('[data-drill-mark="pay"]').click()
    if (!(await until(async () => (await page.locator("main article").getAttribute("data-page")) === "pay" && !(await page.locator("[data-view-modal]").count()))))
      fail("段階の図の降りる印で、モーダルを閉じて中身の図のページへ移らない")
    else if (!(await until(async () => (await page.locator("main [data-drill=pay] .react-flow__node-comp").count()) > 0, 8000))) fail("段階の図から降りた先に決済の中身の図がない")
  }
  if (errors.length) fail(`段階の図の親を畳む間にエラー: ${errors.join(" | ")}`)
  await ctx.close()
}

/** ページの画像の zip の日時の欄が、作った日(DOS の日時。0 だと 1980 年になる) */
async function checkZipDate(fail) {
  const bytes = new DataView(await (await zip([{ name: "a.webp", blob: new Blob([new Uint8Array([1, 2, 3])]) }])).arrayBuffer())
  const now = new Date()
  const today = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const cen = bytes.byteLength - 22 - 46 - "a.webp".length
  const local = bytes.getUint16(12, true)
  const central = bytes.getUint16(cen + 14, true)
  if (local !== today || central !== today) fail(`zip の日付の欄が今日でない(ローカル ${local}・中央 ${central} / 今日 ${today})`)
}

/** serve: ほかのページを保存しても読み直す */
async function checkPagesServe({ browser, dir, root, fail, until }) {
  const live = join(dir, "pages-live")
  mkdirSync(live)
  for (const f of ["order-payments.json", "order-payments.md", "order-payments.pay.md", "order-payments.api.md"]) cpSync(join(root, "examples", f), join(live, f))
  const port = await new Promise<number>((r) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as import("node:net").AddressInfo
      s.close(() => r(port))
    })
  })
  const proc = spawn("bun", [join(root, "packages/cli/bin/devview.js"), "serve", join(live, "order-payments.md"), "--port", String(port)], { stdio: "ignore" })
  process.on("exit", () => proc.kill())
  try {
    let up = false
    for (let i = 0; i < 100 && !up; i++) {
      up = await fetch(`http://127.0.0.1:${port}/api/specs`).then(
        (r) => r.ok,
        () => false,
      )
      if (!up) await new Promise((r) => setTimeout(r, 100))
    }
    if (!up) return fail("serve が立ち上がらない")
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=api`)
    await until(async () => (await page.locator("main article").getAttribute("data-page")) === "api", 10000)
    const api = join(live, "order-payments.api.md")
    writeFileSync(api, readFileSync(api, "utf8").replace("## 与信", "## 与信を取る"))
    if (!(await until(async () => (await page.locator("main article").innerText()).includes("与信を取る"), 5000)))
      fail("serve でほかのページ(order-payments.api.md)を保存しても読み直さない")
    else if ((await page.locator("main article").getAttribute("data-page")) !== "api") fail("serve で保存して読み直したら、開いていたページから離れた")
    await page.locator('[data-breadcrumb] a[data-crumb=""]').click()
    if (!(await until(async () => (await page.locator("main article").getAttribute("data-page")) === ""))) fail("serve でパンくずの最初のページを押しても、最初のページへ戻らない")
    await ctx.close()
  } finally {
    proc.kill()
  }
}
