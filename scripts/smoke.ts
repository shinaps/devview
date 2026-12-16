// 操作や実際の寸法が必要な箇所を、違いが出る文書・画面幅・埋め込み条件で確かめる。
// DEVVIEW_CHROME を指定しなければ、Playwright の headless shell、Chrome の順で探す。
// push 前とリリース時は verify --full。
// - 時間はほぼ CPU(ページを開くたびのビューア約 3MB の読み込みと図の配置)。確かめは同じ HTML・画面の大きさで開いている組に足し、文書ごとの確かめは smoke.html の中で切り替える(eachDoc)
// - 固定の時間で待たない(waitForTimeout)。until / still で条件を見る。再生などの時間は ctx.clock で早送りする
// - SMOKE_TIME=1 で組ごとの時間と、時間切れまで待った until が出る
import { execFile, execFileSync, spawn } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { crc32, gzipSync } from "node:zlib"
import { queue, verificationJobs } from "./parallel.ts"
import { buildHtml } from "../packages/cli/src/delivery.ts"
import { load as loadDocument, pageIndex } from "../packages/cli/src/documents.ts"
import { exportImages, type ImageOpts, type Listed } from "../packages/cli/src/image.ts"
import { launch } from "./chrome.ts"
import { checkRender } from "./smoke-render.ts"
import {
  allBlocks,
  chartAxisKind,
  chartTimes,
  docBodyProse,
  diffSides,
  docImages,
  docProse,
  embedGroups,
  flowScenes,
  SERIES_COLORS,
  ganttSchedule,
  ganttShown,
  gitCommits,
  hubIds,
  Kind,
  limitSeries,
  metricTrend,
  parseDoc,
  QUADRANT_GONE,
  splitTitle,
  quantity,
  removedPart,
  Spec,
  timelineTimes,
  unitMismatch,
  validate,
  viewTables,
  waterfallBars,
} from "../packages/schema/src/index.ts"
import { crossings, landscapeRead } from "../packages/viewer/src/lib/fit.ts"
import { catalogItems, expressions, headHref, itemLink } from "./catalog-doc.ts"
import { checkFigures } from "./smoke-figures.ts"
import { checkCalc } from "./smoke-calc.ts"
import { checkPages } from "./smoke-pages.ts"
import { checkInlineFlow } from "./smoke-inline-flow.ts"
import { checkHtmlSave } from "./smoke-save.ts"
import { checkLinkIcons, linkIconUnitChecks } from "./smoke-link-icons.ts"
import {
  checkCardHeads,
  checkCompareCode,
  checkDataParts,
  checkErrorRows,
  checkChartHeads,
  checkExtremeData,
  checkFieldTables,
  checkLineCharts,
  checkNumUnits,
  checkPieLeaders,
  checkRoutes,
  checkRuledTables,
  checkTableCards,
} from "./smoke-data.ts"

const root = resolve(fileURLToPath(import.meta.url), "../..")
const dir = mkdtempSync(join(tmpdir(), "devview-smoke-"))
process.on("exit", () => rmSync(dir, { recursive: true, force: true }))
const html = join(dir, "smoke.html")
// クラウドの公式アイコンのキャッシュ。利用者が devview icons で取得していても、確かめは取得していない見た目で行う
// (子プロセスの CLI にも渡る)。公式アイコンの確かめだけ、fixtures の小さなテスト用 SVG をキャッシュにする
process.env.DEVVIEW_ICONS = join(dir, "no-icons")
// 外へのリンクのサイトのアイコンは、確かめでは取りに行かない(examples・カタログの https のリンクでネットに出て、遅くなったり揺れたりしないように)。
// 取りに行く所の確かめは smoke-link-icons.ts が、取りに行く関数を差し替えるか、置いたキャッシュで行う
process.env.DEVVIEW_LINK_ICONS = "0"
const iconFixtures = join(root, "scripts/fixtures/icons")
// examples に加えて、構成図の崩れやすい形(横に長い・線が密)のスペックも通す
const jsons = (d) =>
  readdirSync(join(root, d))
    .filter((f) => f.endsWith(".json"))
    .map((f) => join(root, d, f))
const examples = [...jsons("examples"), ...jsons("scripts/fixtures")]
// 見つけた不具合。途中で落ちずに最後まで調べ、まとめて出す
const failures = []
// 差分の確かめが空回りしていないか(折り返さない表示ではみ出す枠を、どこかで1度は見たか)。scripts/fixtures/diff の文書が持つ
const diffSeen = { more: 0 }
// 差分の見出しを、最初の表示(折り返さない)で見たか(doc)・折り返す表示で見たか(wrapped)と、片側だけの差分を見たか(oneSided)
const fitSeen = { doc: 0, wrapped: 0, oneSided: 0 }
/**
 * 差分の見出し(hunk)ごとに、今の表示(折り返さない・折り返す)のまま、左右の境目が真ん中(±1px)にあり、どの行も頭から見えるか。
 * 折り返さない表示: 最初から横に送っておらず、行の頭が留めた行番号の下に隠れない(見出しごと横にはみ出さず、横に送るのは片側の枠)。
 * 折り返す表示: 横にはみ出さず、続きの行は字下げされ、左右の同じ段の行の頭の高さが揃う。
 * 片側だけの差分(追加だけ・削除だけ)も数える。plain・wrapped はそれぞれの表示で見た見出しの数。ブラウザの中で動かす(evaluate に渡す)ので、外の変数を使わない
 */
const diffFit = async (root) => {
  await document.fonts.ready
  // 大きく見る画面では中身を枠の高さを測ってから描くので、開いた直後には見出しがまだないことがある
  const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()))
  for (let i = 0; i < 300 && !root.querySelector("[data-diff-hunk]"); i++) await frame()
  await frame()
  const out = []
  const counts = []
  let plain = 0
  let wrapped = 0
  let oneSided = 0
  for (const d of root.querySelectorAll("[data-split-diff]")) {
    const where = d.closest("[data-copy]")?.dataset.copy ?? ""
    if (!d.clientWidth) continue
    // 折り返す表示は行に data-diff-side、折り返さない表示は片側の枠に data-diff-pane を持つ
    const lines = (side) => d.querySelectorAll(`[data-diff-side="${side}"][data-line], [data-diff-pane="${side}"] [data-line]`).length
    const sides = [lines("left"), lines("right")]
    counts.push(sides)
    if (sides.includes(0)) oneSided++
    for (const h of d.querySelectorAll("[data-diff-hunk]")) {
      const box = h.getBoundingClientRect()
      const mid = box.left + box.width / 2
      const split =
        !!h.querySelector('[data-diff-side="left"][data-line], [data-diff-pane="left"] [data-line]') &&
        !!h.querySelector('[data-diff-side="right"][data-line], [data-diff-pane="right"] [data-line]')
      if (!split) {
        const cells = [...h.children].map((c) => c.getBoundingClientRect())
        if (
          !cells.length ||
          Math.abs(cells[0].left - box.left) > 1 ||
          Math.abs(cells.at(-1).right - box.right) > 1 ||
          (h.matches("[data-wrapped]") ? new Set([...h.children].map((c) => c.dataset.diffSide)).size : cells.length) !== 1
        )
          out.push(`${where}: 片側だけの差分が全幅でない`)
      }
      if (h.scrollWidth > h.clientWidth + 1) out.push(`${where}: 差分の見出しごと横にはみ出す`)
      if (!h.matches("[data-wrapped]")) {
        plain++
        const panes = [...h.querySelectorAll("[data-diff-pane]")]
        if (panes.length !== (split ? 2 : 1)) {
          out.push(`${where}: 折り返さない表示の差分が左右に並ばない`)
          continue
        }
        // 境目(右の枠の、区切りの線を持つ親の左の縁)が真ん中にある
        const edge = panes[1]?.parentElement.getBoundingClientRect().left ?? mid
        if (Math.abs(edge - mid) > 1) out.push(`${where}: 左右の境目が真ん中にない(${Math.round(edge - box.left)}px / 幅 ${Math.round(box.width)}px)`)
        for (const pane of panes) if (pane.scrollLeft > 1) out.push(`${where}: 折り返さない表示で、最初から横に送っている(行の頭が隠れる)`)
        // 字のある行の頭が、留めた行番号の右に見えている
        for (const l of h.querySelectorAll("[data-line]")) {
          const num = l.previousElementSibling?.getBoundingClientRect()
          const t = l.firstElementChild?.getBoundingClientRect()
          if (num && t && l.textContent.trim() && t.left < num.right - 0.5) {
            out.push(`${where}: 行の頭が隠れている(${l.textContent.trim().slice(0, 20)})`)
            break
          }
        }
        continue
      }
      wrapped++
      // 境目(右の側の最初の列の左の縁)が真ん中にある
      const firstRight = h.querySelector('[data-diff-side="right"]')
      if (split && (!firstRight || Math.abs(firstRight.getBoundingClientRect().left - mid) > 1))
        out.push(`${where}: 左右の境目が真ん中にない(${Math.round((firstRight?.getBoundingClientRect().left ?? 0) - box.left)}px / 幅 ${Math.round(box.width)}px)`)
      // 字のある行の頭が、その列の中に見えている(列の左の縁より左に出ていない)
      for (const l of h.querySelectorAll("[data-line]")) {
        const t = l.querySelector("[data-line] > span > span:last-child")?.getBoundingClientRect()
        if (t && l.textContent.trim() && t.left < l.getBoundingClientRect().left - 0.5) {
          out.push(`${where}: 行の頭が隠れている(${l.textContent.trim().slice(0, 20)})`)
          break
        }
      }
      // 折り返した続きの行は、その行の最初の字より右から始まる(続きが同じ位置から始まると、字下げが消えて次の行に見える)
      for (const l of h.querySelectorAll("[data-line]")) {
        const code = l.querySelector(".whitespace-pre-wrap")
        const rs = code ? [...code.getClientRects()].filter((r) => r.width > 0) : []
        const first = rs[0]
        const cont = rs.filter((r) => first && r.top > first.top + 2)
        if (first && cont.some((r) => r.left < first.left + 4)) {
          out.push(`${where}: 折り返した続きの行が字下げされない(${l.textContent.trim().slice(0, 20)})`)
          break
        }
      }
      // 左右の同じ段の行は、頭の高さが揃う(段ごとに、左の側と右の側の最初の列の上端が同じ)
      const tops = (side) => [...h.children].filter((c) => c.dataset.diffSide === side && !c.matches("[data-line]")).map((c) => Math.round(c.getBoundingClientRect().top))
      const [lt, rt] = [tops("left"), tops("right")]
      if (split && (lt.length !== rt.length || lt.some((t, i) => Math.abs(t - rt[i]) > 1))) out.push(`${where}: 折り返した差分で、左右の行の頭の高さが揃わない`)
    }
  }
  return { out, plain, wrapped, oneSided, counts }
}
/**
 * 差分の「折り返す」を1つだけ押し、画面の差分すべてが want の表示(true: 折り返す)に揃って変わるまで待つ。
 * 折り返すかは画面の差分で1つの値なので、全部のボタンを押すと押した数だけ行き来して、元の表示に戻ってしまう。ブラウザの中で動かす
 */
const flipDiffWrap = async (root, want) => {
  const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()))
  root.querySelector("[data-diff-wrap]").click()
  const done = () => [...root.querySelectorAll("[data-diff-hunk]")].every((h) => h.matches("[data-wrapped]") === want)
  for (let i = 0; i < 120 && !done(); i++) await frame()
  return done()
}
// 文書のどこかに出るはずの部品の形。サンプルにないと確かめが黙って飛ばされるので、最後に全部見たかを確かめる
const seen = new Set()
// SMOKE_TIME=1 で、確かめる組ごと・手順ごとにかかった時間を出す(遅くなった所を見つけるため)
const timed = async (label, fn) => {
  const t = performance.now()
  const r = await fn()
  // 始まった時刻(smoke の開始から)も出す。最後に残る長い組や、空いている時間を見つけるため
  if (process.env.SMOKE_TIME) console.error(`  ${((performance.now() - t) / 1000).toFixed(1)}s ${label} (${(t / 1000).toFixed(1)}s から)`)
  return r
}
/** 条件が満たされるまで短い間隔で確かめる。固定の時間で待つと、遅い機械では早すぎ、速い機械では無駄になる */
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; ;) {
    if (await fn().catch(() => false)) return true
    if (Date.now() > end) {
      // 時間切れまで待った所は、条件が満たされないまま上限の分だけ時間を使っている(結果を見ない呼び出しもある)
      if (process.env.SMOKE_TIME)
        console.error(
          `    until が ${ms}ms で時間切れ ${new Error().stack
            .split("\n")
            .slice(2)
            .find((l) => /smoke[-\w]*\.ts/.test(l) && !/at (until|still) /.test(l))
            ?.trim()}`,
        )
      return false
    }
    await new Promise((r) => setTimeout(r, 50))
  }
}

/** 動きが止まる(続けて読んだ値が同じになる)まで待つ。配置やアニメーションの終わりを、固定の時間ではなく実際の位置で見る */
// 吹き出しが隠している、光っている線・部品・ラベル(手順図の section の中で測る。flow.evaluate に渡す)
const bubbleCovers = (f) => {
  const b = f.querySelector("[data-bubble] > div")
  if (!b) return ""
  const r = b.getBoundingClientRect()
  const inR = (x, y) => x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1
  const out = []
  for (const n of f.querySelectorAll(".react-flow__node-comp [data-ref]")) {
    if (n.className.includes("opacity-45")) continue
    const q = n.getBoundingClientRect()
    const c = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top))
    if (c > 0.05 * q.width * q.height) out.push(n.getAttribute("data-ref"))
  }
  for (const c of f.querySelectorAll("circle animateMotion")) {
    const path = c.closest("g")?.querySelector("path.react-flow__edge-path")
    if (!path) continue
    const m = path.getScreenCTM()
    const L = path.getTotalLength()
    let hit = 0
    for (let t = 0; t <= L; t += 4) {
      const p = path.getPointAtLength(t)
      if (inR(m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f)) hit += 4
    }
    if (hit > 24) out.push(`線 ${Math.round(hit)}px`)
  }
  // 光っている線のラベル(手順の番号とラベル)も隠さない
  for (const l of f.querySelectorAll(".react-flow__edgelabel-renderer > [data-on]")) {
    const q = l.getBoundingClientRect()
    const c = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top))
    if (c > 0.1 * q.width * q.height) out.push(`ラベル「${l.textContent}」`)
  }
  return out.join(", ")
}

// いまの手順の図で、光っている部品(線の両端)のうち、図の枠の外に切れているもの(手順図の section の中で測る。flow.evaluate に渡す)
const litCut = (f) => {
  const stage = f.querySelector("[data-stage][data-current]") ?? f
  const frame = stage.querySelector(".react-flow")?.parentElement?.getBoundingClientRect()
  if (!frame) return ""
  const out = []
  for (const n of stage.querySelectorAll(".react-flow__node-comp [data-ref]")) {
    if (n.className.includes("opacity-45")) continue
    const q = n.getBoundingClientRect()
    if (q.left < frame.left - 1 || q.right > frame.right + 1 || q.top < frame.top - 1 || q.bottom > frame.bottom + 1) out.push(n.getAttribute("data-ref"))
  }
  return out.join(", ")
}

const still = async (read, ms = 3000) => {
  let last
  return until(async () => {
    const now = JSON.stringify(await read())
    const same = now === last
    last = now
    return same
  }, ms)
}

/**
 * 画面が止まるまで待つ: スクロール・本文の列の幅・文書の高さ・図の拡大と位置・配置の途中の印・重なって出るもの、が hold ms 変わらないまで。
 * ビューアはタイマーで後から組み直す所がある(図の幅の変更は 150ms、拡大縮小の後の選び直しは 200ms 待つ)ので、続けて読んだ2回が同じ(still)では
 * 組み直しの前に止まったと見誤る。固定の時間で待つ代わりに使う(動いている間は待ち続ける)
 */
const settled = (page, hold = 250, ms = 5000) => {
  let last
  let since = 0
  return until(async () => {
    const now = await page
      .evaluate(() => {
        const m = document.querySelector("main")
        return [
          m?.scrollTop,
          m?.scrollHeight,
          document.scrollingElement.scrollTop,
          document.body.scrollHeight,
          document.querySelector("[data-column]")?.getBoundingClientRect().width,
          document.querySelectorAll(".react-flow.invisible, [data-capture-busy]").length,
          [...document.querySelectorAll(".react-flow__viewport, [data-zoom-view]")].map((e) => (e as HTMLElement).style.transform).join("|"),
          document.querySelectorAll('[role="tooltip"], [role="dialog"], [data-overlay]').length,
        ].join(" ")
      })
      .catch(() => "")
    if (now !== last) {
      last = now
      since = Date.now()
    }
    return Date.now() - since >= hold
  }, ms)
}

/**
 * 本文の手順図(縮図)を押して大きく見る画面で開き、その中の手順図を返す(再生の操作はそこにだけある)。
 * card は手順図を含む本文の要素。開いている大きく見る画面があれば先に閉じる。clock は偽の時計を入れたコンテキスト(待つ間に時計を進める)
 */
const openFlow = async (page, card, clock = undefined) => {
  if (await page.locator("[data-overlay]").count()) {
    await page.keyboard.press("Escape")
    await until(async () => (clock && (await clock.runFor(100)), !(await page.locator("[data-overlay]").count())), 3000)
  }
  // 縮図は配置を求め終えてから出る(偽の時計では、時計を進めないと終わらない)
  const thumb = card.locator("[data-flow-steps] [data-thumb]").first()
  await until(async () => (clock && (await clock.runFor(100)), (await thumb.count()) > 0 && !(await card.locator("[data-flow-steps] [data-capture-busy]").count())), 15000)
  // 真ん中は部品の影響の札(押すと影響のカードへ移る)に当たることがあるので、図のない左上の隅を押す
  await thumb.click({ position: { x: 4, y: 4 } })
  const flow = page.locator("[data-overlay] [data-flow-steps]").first()
  await until(async () => (clock && (await clock.runFor(100)), await flow.locator("[data-player]").isVisible()), 10000)
  return flow
}

// 部品の種類ごとの色: CSS の色は型で照合されないので、種類を足したのに色がない(くすんだ既定色になる)を見つける
{
  const css = readFileSync(join(root, "packages/viewer/src/styles.css"), "utf8")
  const missing = Kind.options.filter((k) => !css.includes(`[data-kind="${k}"]`))
  if (missing.length) throw new Error(`styles.css に部品の種類の色がありません: ${missing.join(", ")}`)
}

// 書き出しと check は別々のプロセスで、互いに関係しないので同時に走らせる(1つずつだと数秒かかる)
// 同時に走る出力が混ざらないよう、知らせ(stderr)は失敗したときだけ出す
const run = (cmd, args, opts = {}) =>
  new Promise<string>((ok, fail) =>
    execFile(cmd, args, { encoding: "utf8", ...opts }, (e, stdout, stderr) => {
      if (!e) return ok(stdout)
      process.stderr.write(stderr)
      fail(e)
    }),
  )
// CLI の色指定だけを取り除いて文面を比較する。
const ansiColor = /\x1b\[\d+m/g // oxlint-disable-line no-control-regex
const cli = (...args) => run("bun", [join(root, "packages/cli/bin/devview.js"), ...args])
/** 公式アイコンのキャッシュを fixtures の小さなテスト用 SVG にして CLI を走らせる */
const cliIcons = (...args) => run("bun", [join(root, "packages/cli/bin/devview.js"), ...args], { env: { ...process.env, DEVVIEW_ICONS: iconFixtures } })
/** 終わり方によらず、CLI の終了コードと出力(stdout と stderr を合わせたもの)を返す。失敗を確かめる所で使う */
const cliAny = (args, opts = {}) =>
  new Promise<{ code: number | string; out: string }>((ok) =>
    execFile("bun", [join(root, "packages/cli/bin/devview.js"), ...args], { encoding: "utf8", ...opts }, (e, stdout, stderr) =>
      ok({ code: e ? (e.code ?? 1) : 0, out: `${stdout}${stderr}`.replaceAll(ansiColor, "") }),
    ),
  )

/** 材料(.json)の文書の id(上のバーのメニューで切り替える先) */
const docId = (json) => JSON.parse(readFileSync(json, "utf8")).feature.id
/** 複数の文書を入れた HTML で、上のバーのメニューから id の文書に切り替える。切り替わったのを見てから戻る */
const switchDoc = async (app, id) => {
  const sw = app.locator('[aria-label="文書を切り替える"]')
  await sw.click()
  const item = app
    .getByRole("menuitem")
    .filter({ has: app.locator(`span[title="${id}"]`) })
    .first()
  const title = (await item.innerText()).trim()
  await item.click()
  if (!(await until(async () => (await sw.innerText()).trim() === title))) throw new Error(`「${title}」に切り替わらない(${(await sw.innerText()).trim()})`)
}
/** smoke.html を画面の大きさ viewport で開き、files(.json)の文書を順に切り替えて check(file, page) を行う */
const eachDoc = async (label, viewport, files, check) => {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "smoke.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  for (const f of files) {
    const t = performance.now()
    // メニューの操作は checkFrame で確かめる。図の照合では、見本ごとにメニューを開く待ち時間を省き、履歴から文書を復元する経路を使う。
    const id = docId(f)
    await page.evaluate((doc) => {
      history.replaceState(null, "", "?doc=" + encodeURIComponent(doc))
      dispatchEvent(new PopStateEvent("popstate"))
    }, id)
    const ok = await page
      .waitForFunction((doc) => document.querySelector("main article")?.getAttribute("data-doc-id") === doc, id, { timeout: 10000 })
      .then(
        () => true,
        (e) => (failures.push(`[${label} ${f.split("/").pop()}] ${e.message.split("\n")[0]}`), false),
      )
    const t1 = performance.now()
    if (ok) await check(f, page)
    if (process.env.SMOKE_TIME)
      console.error(
        `    ${((performance.now() - t) / 1000).toFixed(1)}s [${label} ${viewport.width}x${viewport.height}] ${f.split("/").pop()}(切り替え ${((t1 - t) / 1000).toFixed(1)}s)`,
      )
  }
  await ctx.close()
}

// 書き出し・check と並べて Chrome を起動しておく。全部の文書の smoke.html ができたら、ほかの書き出しを待たずにそれを開く組から始める
const tPrep = performance.now()
const JOBS = verificationJobs()
const schedule = queue(JOBS)
const filter = process.env.SMOKE_ONLY ? new RegExp(process.env.SMOKE_ONLY) : null
// 個別実行では選んだ組が必要とする HTML だけを用意する。同じ HTML を使う組は書き出しを共有する。
function once<T>(start: () => Promise<T>) {
  let result: Promise<T> | undefined
  return () => (result ??= start())
}
const browserLaunch = launch()
const browserReady = () => browserLaunch
// 表示検査の入力を作るだけのときは、CLI と同じ関数を使って Bun の起動を省く。
// 引数、終了コード、環境変数を確かめる検査では CLI を別プロセスで実行する。
async function fixtureHtml(file: string, ...sources: string[]) {
  const pages = pageIndex()
  const built = await buildHtml(
    sources.map((source) => loadDocument(source, pages)),
    sources,
    false,
  )
  if ("problems" in built) throw new Error(built.problems.join("\n"))
  writeFileSync(join(dir, file), built.html)
}
const smokeHtml = once(() => schedule(() => cli("publish", ...examples, "-o", html)).then((out) => process.stdout.write(out)))
const catalogHtml = once(() => schedule(() => run(process.execPath, ["scripts/catalog.ts", "--flat", "-o", join(dir, "catalog.html")], { cwd: root })))
const prepareFiles = () => [
  smokeHtml(),
  // 表現のキーと名前(利用者が「これで表現して」と頼む呼び名): キーは一意で小文字の kebab-case(描く部品が違うものだけ。変わり種のキーの / や名前の括弧は作らない)、
  // 名前も一意で、手引きの早見表にすべてのキーと名前の組がある(キーか名前から書き方を引けないと、頼まれても書けない)
  schedule(async () => {
    const xs = expressions(readFileSync(join(root, "catalog/parts.md"), "utf8"))
    for (const [what, vs] of [
      ["キー", xs.map((x) => x.key)],
      ["名前", xs.map((x) => x.name)],
    ] as const) {
      const dup = vs.filter((n, i) => vs.indexOf(n) !== i)
      if (dup.length) failures.push(`[表現の名前] 同じ${what}が2つある: ${[...new Set(dup)].join("・")}`)
    }
    const bad = xs.filter((x) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(x.key)).map((x) => x.key)
    if (bad.length) failures.push(`[表現の名前] キーが小文字の kebab-case でない(変わり種は / のキーにせず、元の部品の節の「書けること」に足す): ${bad.join("・")}`)
    const variant = xs.filter((x) => /\(.+\)$/.test(x.name)).map((x) => x.name)
    if (variant.length) failures.push(`[表現の名前] 括弧の付いた名前(変わり種)がある。元の部品の節の「書けること」に足してください: ${variant.join("・")}`)
    const skill = readFileSync(join(root, ".claude/skills/devview/devview.md"), "utf8")
    const rows = new Set([...skill.matchAll(/^\| `([^`|]+)` \| ([^|]+?) \| .* \| \d+–\d+ \|$/gm)].map((m) => `${m[1]} ${m[2]}`))
    const lost = xs.filter((x) => !rows.has(`${x.key} ${x.name}`)).map((x) => x.key)
    if (lost.length) failures.push(`[表現の名前] 手引きの早見表にないキー: ${lost.join("・")}`)
  }),
  schedule(async () => {
    const skill = readFileSync(join(root, ".claude/skills/devview/data.md"), "utf8")
    const tpl = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]).find((b) => b.includes('"components"'))
    writeFileSync(join(dir, "template.json"), tpl)
    await cli("check", join(dir, "template.json"))
  }),
  // check の成功の行に、地の文(型の目安と比べる)と全体(上限と比べる)の字数が出る
  schedule(async () => {
    const f = join(dir, "prose.md")
    writeFileSync(f, "# 題\n\nあいう えお `ls`\n\n- [ ] か\n\n> [!NOTE]\n> き\n\n| a |\n|---|\n\n```sh\nls\n```\n")
    const out = await cli("check", f)
    if (!out.includes("地の文 5字・全体 31字(上限 2500)")) failures.push(`[check] 成功の行に地の文と全体の字数が出ない(${out.trim()})`)
  }),
  // outline: レビューする側のための事実の一覧。節ごとの見出しと部品のキー・行・地の文の字数、地の文を挟んでも続く同じ部品、check の結果を出す
  schedule(async () => {
    const f = join(dir, "outline.md")
    writeFileSync(f, "# 題\n\n結論です。\n\n## 流れ\n\n```states\nA -> B: x\n```\n\nあいだの文。\n\n```states\nB -> C: y\n```\n\n## 数\n\n| a | b |\n|---|---|\n| 1 | 2 |\n")
    const out = (await cli("outline", f)).replaceAll(ansiColor, "")
    for (const x of [
      "部品の数: states 2・md-table 1",
      "同じ部品の続き: states ×2(7・13 行目)",
      "## 流れ  5行目  地の文 6字",
      "    states  7行目  遷移 1",
      "    md-table  19行目  1行",
      "check: error 0・warn 0",
    ])
      if (!out.includes(x)) failures.push(`[outline] 「${x}」が出ない(${out.trim().slice(0, 300)})`)
    const json = JSON.parse(await cli("outline", f, "--json"))
    if (json.runs?.[0]?.key !== "states" || json.runs[0].count !== 2) failures.push(`[outline] --json に同じ部品の続きが出ない(${JSON.stringify(json.runs)})`)
  }),
  // スキルのフォルダはどれも install.sh がユーザーのスキルにリンクする(足したスキルがほかのリポジトリで使えないままにならない)。
  // devview-review の手引き(核・型・書き方・データ)・カタログは devview のフォルダへのリンクで読むので、リンク先があることも見る
  schedule(async () => {
    const install = readFileSync(join(root, "scripts/install.sh"), "utf8")
    for (const name of readdirSync(join(root, ".claude/skills")))
      if (!install.includes(`link .claude/skills/${name} "$skills_dir/${name}"`)) failures.push(`[install] scripts/install.sh が .claude/skills/${name} をリンクしない`)
    for (const f of ["devview.md", "syntax.md", "data.md", "data-sections.md", "types", "catalog.md"])
      if (!existsSync(join(root, ".claude/skills/devview-review", f))) failures.push(`[install] .claude/skills/devview-review/${f} のリンク先がない`)
  }),
  // データの feature.title が文書の「# 題」を置き換えるときは知らせる。題の行を外しても、check の行の番号は .md の行の番号のまま
  schedule(async () => {
    writeFileSync(join(dir, "titled.json"), JSON.stringify({ feature: { id: "titled", title: "データの題" } }))
    writeFileSync(join(dir, "titled.md"), "# 文書の題\n\n```chart waterfall\n項目 | 値\n開始 | 10\n増 | 5\n合計 | 10\n```\n")
    const out = await cli("check", join(dir, "titled.json"))
    if (!out.includes("「# 文書の題」は出ません")) failures.push(`[check] feature.title が文書の題を置き換えるのを知らせない(${out.trim()})`)
    if (!out.includes("文書 6 行目")) failures.push(`[check] 題の行を外した文書で、check の行の番号が .md の行とずれる(${out.trim()})`)
  }),
  // 例の文書(エージェントがまねる型)は、読み手に決めてほしいこと(ask のある注目点と未決事項)を全部「決めてほしいこと」の節に置き、
  // 結論からは節か該当する ID を指す(期限のある未決事項が文書の終わりに埋もれたり、ask の文を結論で書き写したりしない)
  schedule(async () => {
    for (const name of ["cloudflare-upload", "devview", "infra-multicloud"]) {
      const spec = JSON.parse(readFileSync(join(root, `examples/${name}.json`), "utf8"))
      const md = readFileSync(join(root, `examples/${name}.md`), "utf8")
      const asks = [...(spec.review?.focus ?? []).filter((f) => f.ask), ...(spec.questions ?? [])]
      if (!asks.length) continue
      const section = (head) => md.split(/^## /m).find((x) => x.startsWith(`${head}\n`)) ?? ""
      const embedded = new Set([...section("決めてほしいこと").matchAll(/```devview ([^\n]+)/g)].flatMap((m) => m[1].trim().split(/\s+/)))
      const pointed = new Set([...section("結論").matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]))
      const conclusion = section("結論")
      for (const x of asks) {
        if (!embedded.has(x.id)) failures.push(`[examples] ${name} の ${x.id}(決めてほしいこと)が「決めてほしいこと」の節にない`)
        if (!conclusion.includes("](#決めてほしいこと)") && !pointed.has(x.id)) failures.push(`[examples] ${name} の ${x.id}(決めてほしいこと)を結論から指していない`)
        const said = (x.ask ?? x.text).replace(/[。?？]$/, "")
        if (conclusion.includes(said.slice(0, 12))) failures.push(`[examples] ${name} の結論が ${x.id} の決めてほしいことを書き写している`)
      }
    }
  }),
  // 部品カタログ: 書き出せる(parts.md の書き方と、書き出す描かれ方だけの文書が check を通る)
  // 選んで見るの項目は全部並べて書き出す(見本の描かれ方の確かめは、選ばれていない項目も見る)。選んで見るそのものは、ほどかない catalog-select.html で確かめる
  catalogHtml(),
  // 選んで見る(select)の確かめの文書: 写真のアップロードのデータに、構成図・API・手順図を選んで見る文書を書き、ほかの文書と一緒に書き出す(上のバーの文書の切り替えのボタンと見比べる)
  schedule(async () => {
    copyFileSync(join(root, "examples/cloudflare-upload.json"), join(dir, "select.json"))
    writeFileSync(
      join(dir, "select.md"),
      "# 選んで見る\n\n[[E-2]] と [[F-1]] を見る。\n\n````select 見本\n--- 構成\n```devview components\n```\n--- API\n```devview E-2\n```\n--- 手順\n```devview F-1\n```\n--- 説明\n概要\n````\n\n" +
        "続きの段落。\n\n".repeat(16) +
        "```chart stacked\n月 | 計算(万円) | DB(万円) | NAT(万円) | S3(万円) | 開発環境(万円)\n2026-07 | 374 | 167 | 104 | 84 | 70\n2026-08 | 378 | 168 | 106 | 86 | 70\n```\n",
    )
    await fixtureHtml("select.html", join(dir, "select.json"), join(root, "examples/devview.json"))
  }),
  // 書き出しの中身: 参照するファイルの中身は入れない(本物の .env も)。参照するファイルの言語の文法だけが入る。
  // .env は利用者のグローバルの git ignore で無視されがちなので、リポジトリに置かずここで作る
  schedule(async () => {
    const repo = join(dir, "envcase")
    mkdirSync(repo)
    const files = {
      ".env": "TOKEN=smoke-secret-1\n",
      ".env.local": "TOKEN=smoke-secret-2\n",
      ".env.example": "TOKEN=smoke-example\n",
      Dockerfile: "FROM node:22\n",
      "main.tf": 'resource "x" "y" {}\n',
    }
    for (const [f, t] of Object.entries(files)) writeFileSync(join(repo, f), t)
    symlinkSync(".env", join(repo, "config.txt"))
    const spec = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
    spec.review.items[0].code = [...Object.keys(files), "config.txt"].map((path) => ({ path, diff: "@@ -1 +1 @@\n+TOKEN=xxx\n" }))
    writeFileSync(join(repo, "spec.json"), JSON.stringify(spec))
    const out = join(dir, "envcase.html")
    await cli("publish", join(repo, "spec.json"), "-o", out)
    const text = readFileSync(out, "utf8")
    const data = JSON.parse(text.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1])
    const names = data.grammars.map((g) => g.name)
    if (/smoke-secret/.test(text)) failures.push("[envcase] 本物の .env の中身が HTML に入っている")
    for (const l of ["dotenv", "docker", "terraform"]) if (!names.includes(l)) failures.push(`[envcase] ${l} の文法が入っていない`)
    if (names.includes("python")) failures.push("[envcase] 参照していない言語の文法が入っている")
  }),
  // 文書の画像: どの誤りも公開を止めるエラーにする(画像の抜けた文書を見せず、文書のフォルダの外・外の URL は読まない)
  schedule(async () => {
    const repo = join(dir, "imagecase")
    mkdirSync(join(repo, "doc"), { recursive: true })
    copyFileSync(join(root, "scripts/fixtures/screenshot@2x.png"), join(repo, "doc/ok@2x.png"))
    writeFileSync(join(repo, "secret.png"), "TOKEN=smoke-secret-3")
    symlinkSync("../secret.png", join(repo, "doc/link.png"))
    writeFileSync(join(repo, "doc/broken.png"), "not a png")
    writeFileSync(join(repo, "doc/big.png"), Buffer.alloc(3 * 1024 * 1024 + 1))
    const cases = [
      ["![](ok@2x.png)", "説明がありません"],
      ["![ない](missing.png)", "missing.png がありません"],
      ["![上](../secret.png)", "フォルダの外"],
      ["![絶対](/etc/passwd.png)", "フォルダの外"],
      ["![リンク](link.png)", "リンクで文書のフォルダの外"],
      ["![URL](https://example.com/a.png)", "URL です"],
      ["![SVG](a.svg)", "貼れない形式"],
      ["![大きい](big.png)", "1枚 3.0MB まで"],
      ["![壊れ](broken.png)", "寸法が読めません"],
      // 表のセルの画像も同じ規則で確かめる。1つのセルに1枚だけで、文と混ぜたセル・2枚のセルはエラー
      ["| 前 |\n|---|\n| ![セル](cell-missing.png) |", "cell-missing.png がありません"],
      ["| 前 |\n|---|\n| ![a](ok@2x.png) ![b](ok@2x.png) |", "画像が2枚以上"],
      ["| 前 |\n|---|\n| 画面 ![a](ok@2x.png) |", "文と混ぜると画像になりません"],
    ]
    writeFileSync(join(repo, "doc/bad.md"), `# 誤り\n\n${cases.map(([l]) => l).join("\n\n")}\n`)
    // エラーで終わる(終了コードが 1)ので、出力は終わり方によらず受け取る
    const out = await new Promise<string>((r) =>
      execFile("bun", [join(root, "packages/cli/bin/devview.js"), "check", join(repo, "doc/bad.md")], { encoding: "utf8" }, (_e, stdout) => r(stdout)),
    )
    for (const [l, msg] of cases) if (!out.includes(msg)) failures.push(`[画像の貼り付け] ${l} を check がエラーにしない(「${msg}」が出ない)`)
    // 前後の比較の左右に置いた画像も埋め込む。合計の上限は、1枚ずつは通る画像を何枚も貼ったときに効く
    // 表のセルの画像も埋め込む(コードの中の ![ ] は書き方の例なので画像にもエラーにもしない)
    copyFileSync(join(root, "scripts/fixtures/screenshot@2x.png"), join(repo, "doc/cell@2x.png"))
    writeFileSync(
      join(repo, "doc/good.md"),
      "# 画面\n\n```compare 前 | 後\n![前の画面](ok@2x.png)\n---\n![後の画面](ok@2x.png)\n```\n\n| 画面 | 書き方 |\n|:---:|---|\n| ![表の画面](cell@2x.png) | `![説明](パス)` |\n",
    )
    await cli("publish", join(repo, "doc/good.md"), "-o", join(repo, "good.html"))
    const text = readFileSync(join(repo, "good.html"), "utf8")
    const images = JSON.parse(text.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]).specs[0].images
    const img = images?.["ok@2x.png"]
    if (!img?.src.startsWith("data:image/png;base64,")) failures.push("[画像の貼り付け] 比較の左右の画像が data URI で埋め込まれない")
    // @2x の画像は、画素の半分の大きさで描く(Retina のスクリーンショット)
    else if (img.w !== 360 || img.h !== 216) failures.push(`[画像の貼り付け] @2x の画像を半分の大きさにしない(${img.w}×${img.h})`)
    if (text.includes("smoke-secret-3")) failures.push("[画像の貼り付け] 文書のフォルダの外のファイルが HTML に入っている")
    if (!images?.["cell@2x.png"]?.src.startsWith("data:image/png;base64,")) failures.push("[画像の貼り付け] 表のセルの画像が data URI で埋め込まれない")
  }),
  // 部品のアイコン(icon): データの JSON からの相対パスの画像を data URL にして入れる。ない画像は知らせて外す
  schedule(async () => {
    const repo = join(dir, "iconcase")
    mkdirSync(repo)
    writeFileSync(join(repo, "run.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#4285f4"/></svg>')
    const spec = JSON.parse(readFileSync(join(root, "examples/infra-multicloud.json"), "utf8"))
    spec.components.find((c) => c.id === "api").icon = "run.svg"
    spec.components.find((c) => c.id === "db").icon = "missing.svg"
    writeFileSync(join(repo, "infra.json"), JSON.stringify(spec))
    const out = await cli("check", join(repo, "infra.json"))
    if (!out.includes("missing.svg")) failures.push("[icon] ない画像のアイコンを check が知らせない")
    await fixtureHtml("icon.html", join(repo, "infra.json"))
    const n = (readFileSync(join(dir, "icon.html"), "utf8").match(/data:image\/svg\+xml;base64,/g) ?? []).length
    if (n !== 1) failures.push(`[icon] 使ったアイコンの画像が1つだけ入っていない(${n} 個)`)
    // 公式アイコン: キャッシュにあり、文書で使った service(部品とゾーン)のものだけが入る。使っていないもの(aws/lambda)は入らない
    await cliIcons("publish", join(repo, "infra.json"), "-o", join(dir, "cloudicon.html"))
    // 文の中のチップも、図の箱と同じ公式アイコンで出るかを見るための文書(図と、db・api のチップ)
    writeFileSync(join(repo, "chipicon.json"), JSON.stringify(spec))
    writeFileSync(join(repo, "chipicon.md"), "## 構成\n\n```devview components\n```\n\n[[db]] に書き、[[api]] から読む。\n")
    await cliIcons("publish", join(repo, "chipicon.json"), "-o", join(dir, "chipicon.html"))
    const text = readFileSync(join(dir, "cloudicon.html"), "utf8")
    const icons = JSON.parse(text.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]).icons
    const keys = Object.keys(icons).sort().join(" ")
    // api は自分の icon で描くので、gcp/cloud-run の公式アイコンは入れない
    if (keys !== "gcp/cloud-sql gcp/project gcp/vpc") failures.push(`[cloud icon] 文書で使った公式アイコンだけが入っていない(${keys})`)
    if (text.includes(readFileSync(join(iconFixtures, "aws/lambda.svg")).toString("base64"))) failures.push("[cloud icon] 使っていない公式アイコンが HTML に入っている")
    // 文書の中にその場で書いた構成図(データなしの文書だけ)の service からも選ぶ
    const inline = readFileSync(join(root, "catalog/parts.md"), "utf8").match(/```devview\n(\{\n  "zones"[\s\S]*?\n\})\n```/)[1]
    writeFileSync(join(repo, "inline.md"), `# その場の構成図\n\n\`\`\`devview\n${inline}\n\`\`\`\n`)
    await cliIcons("publish", join(repo, "inline.md"), "-o", join(dir, "inline-icon.html"))
    const inlineKeys = Object.keys(
      JSON.parse(readFileSync(join(dir, "inline-icon.html"), "utf8").match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]).icons,
    )
      .sort()
      .join(" ")
    if (inlineKeys !== "gcp/cloud-run gcp/cloud-sql gcp/project gcp/vpc") failures.push(`[cloud icon] その場で書いた構成図の公式アイコンが入っていない(${inlineKeys})`)
  }),
  // 部品の icon がデータのフォルダの外(..・絶対パス・外を指すリンク)を指したら、エラーにして公開を止め、外のファイルを読まない。
  // 段階に添付する図(views)の部品の icon も同じく埋め込み、その service の公式アイコンも入れる。その場で書いた構成図の icon は埋め込めないので知らせる
  schedule(async () => {
    const repo = join(dir, "iconbad")
    mkdirSync(join(repo, "data"), { recursive: true })
    writeFileSync(join(repo, "secret.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><text>smoke-secret-4</text></svg>')
    symlinkSync("../secret.svg", join(repo, "data/link.svg"))
    writeFileSync(join(repo, "data/ok.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#0f9d58"/></svg>')
    const spec = JSON.parse(readFileSync(join(root, "examples/infra-multicloud.json"), "utf8"))
    const outside = ["../secret.svg", join(repo, "secret.svg"), "link.svg"]
    outside.forEach((icon, i) => (spec.components[i].icon = icon))
    writeFileSync(join(repo, "data/bad.json"), JSON.stringify(spec))
    for (const cmd of ["check", "publish"]) {
      const { code, out } = await cliAny([cmd, join(repo, "data/bad.json"), ...(cmd === "publish" ? ["-o", join(repo, "bad.html")] : [])])
      if (!code) failures.push(`[icon] フォルダの外を指す icon を ${cmd} がエラーにしない`)
      for (const [i, icon] of outside.entries())
        if (!out.includes(`components.${i}.icon`) || !out.includes(`アイコン ${icon} がデータの JSON のフォルダの外`))
          failures.push(`[icon] ${cmd} が ${icon} をフォルダの外と知らせない`)
    }
    if (existsSync(join(repo, "bad.html"))) failures.push("[icon] フォルダの外を指す icon のある文書を publish が書き出した")
    const view = {
      feature: { id: "viewicon", title: "添付する図のアイコン" },
      components: [{ id: "api", name: "API", kind: "worker", attach: "V-1" }],
      views: [
        {
          id: "V-1",
          title: "段階1",
          components: [
            { id: "w", name: "W", kind: "worker", icon: "ok.svg" },
            { id: "db", name: "DB", kind: "postgres", service: "gcp/cloud-sql" },
          ],
          connections: [],
        },
      ],
    }
    writeFileSync(join(repo, "data/view.json"), JSON.stringify(view))
    writeFileSync(
      join(repo, "data/view.md"),
      '## 構成\n\n```devview components\n```\n\n```devview\n{"components":[{"id":"q","name":"Q","kind":"worker","icon":"ok.svg"}],"connections":[]}\n```\n',
    )
    const { code, out } = await cliAny(["publish", join(repo, "data/view.json"), "-o", join(repo, "view.html")], { env: { ...process.env, DEVVIEW_ICONS: iconFixtures } })
    if (code) failures.push(`[icon] views の部品のある文書を publish できない(${out.trim().slice(0, 200)})`)
    else {
      const text = readFileSync(join(repo, "view.html"), "utf8")
      const data = JSON.parse(text.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1])
      if (!data.specs[0].spec.views[0].components[0].icon?.startsWith("data:image/svg+xml;base64,")) failures.push("[icon] views の部品の icon が data URL で埋め込まれない")
      if (!data.icons["gcp/cloud-sql"]) failures.push("[cloud icon] views の部品の service の公式アイコンが入っていない")
      if (text.includes("smoke-secret-4")) failures.push("[icon] フォルダの外のファイルが HTML に入っている")
    }
    // 注意も publish が check と同じ形で出す
    if (!out.includes("warn") || !out.includes("コンポーネント q の icon(ok.svg)は HTML に埋め込めません"))
      failures.push(`[icon] その場で書いた構成図の icon を publish が注意として出さない(${out.trim().slice(0, 200)})`)
  }),
  // CLI の入口: ない・読めない・フォルダの引数、値のない引数、書けない出力先は、スタックトレースではなく直し方の文で止める。
  // 1つのファイルが読めなくても、check は残りを確かめる
  schedule(async () => {
    const repo = join(dir, "clicase")
    mkdirSync(join(repo, "docs/broken.md"), { recursive: true })
    writeFileSync(join(repo, "docs/ok.md"), "# 読める\n\n本文\n")
    writeFileSync(join(repo, "docs/x.json"), "{ broken")
    const trace = (out) => /\n\s+at .+:\d+:\d+/.test(out)
    const cases: [string[], number, string[]][] = [
      [["check", join(repo, "docs")], 1, ["✓ ok.md", "broken.md を読めません", "JSON として読めません"]],
      [["check", join(repo, "nope.md")], 1, ["文書が見つかりません"]],
      [
        ["publish", join(repo, "docs"), join(repo, "nope.md")],
        1,
        ["文書が見つかりません: " + join(repo, "docs") + "(publish にはフォルダではなく", "文書が見つかりません: " + join(repo, "nope.md")],
      ],
      [["publish", join(repo, "docs/x.json")], 1, ["JSON として読めません", `devview check ${join(repo, "docs/x.json")}`]],
      [["publish", join(repo, "docs/ok.md"), "-o", join(repo, "docs")], 1, ["はフォルダです"]],
      [["publish", join(repo, "docs/ok.md"), "-o", join(repo, "docs/ok.md/x.html")], 1, ["に書き出せません"]],
      [["publish", join(repo, "docs/ok.md"), "-o"], 1, ["-o の後ろに値がありません"]],
      [["serve", "--port", "--x"], 1, ["--port の後ろに値がありません"]],
      [["image", join(repo, "docs/ok.md"), "--all", "--orient"], 1, ["--orient の後ろに値がありません"]],
      [["serve", join(repo, "nope")], 1, ["フォルダが見つかりません"]],
      // image の --all の -o がファイルなら、Chrome を開く前に文で止める
      [["image", join(repo, "docs/ok.md"), "--all", "-o", join(repo, "docs/ok.md")], 1, ["はファイルです"]],
      // --format は -o の拡張子と同じ意味。食い違い・ない形式は Chrome を開く前に止める
      [["image", join(repo, "docs/ok.md"), "x", "--format", "png", "-o", join(repo, "x.webp")], 1, ["--format png と -o", "食い違っています"]],
      [["image", join(repo, "docs/ok.md"), "x", "--format", "gif"], 1, ["--format には png か webp"]],
      [["--help"], 0, ["-v, --version"]],
      [["-h"], 0, ["-h, --help"]],
      [["serve", "-h"], 0, ["serve [dir|file]", "--port 0"]],
    ]
    for (const [args, want, says] of cases) {
      const { code, out } = await cliAny(args, { cwd: repo })
      const label = `devview ${args.map((a) => a.replace(repo, "…")).join(" ")}`
      if ((code === 0) !== (want === 0)) failures.push(`[cli] ${label} の終了コードが ${code}(${want} のはず)`)
      if (trace(out)) failures.push(`[cli] ${label} がスタックトレースを出す`)
      for (const x of says) if (!out.includes(x)) failures.push(`[cli] ${label} が「${x.replace(repo, "…")}」を出さない(${out.trim().slice(0, 200)})`)
    }
    if (existsSync(join(repo, "nope"))) failures.push("[cli] serve が打ち間違えたフォルダを作った")
    // git のグローバルの ignore に書けなくても、check は注意を出して通る
    const git = join(repo, "git")
    mkdirSync(join(git, ".devview"), { recursive: true })
    writeFileSync(join(git, ".devview/a.md"), "# 題\n\n本文\n")
    writeFileSync(join(repo, "gitconfig"), "[core]\n\texcludesFile = /dev/null/ignore\n")
    execFileSync("git", ["init", "-q", git])
    const { code, out } = await cliAny(["check"], { cwd: git, env: { ...process.env, GIT_CONFIG_GLOBAL: join(repo, "gitconfig") } })
    if (code || !out.includes("足せませんでした") || trace(out)) failures.push(`[cli] git の ignore に書けないと check が落ちる(${out.trim().slice(0, 200)})`)
  }),
  // serve: --port 0 は実際の番号を出す。別のホスト名からの読み込みは断る(ポートは問わない)。
  // 続けて別のファイルを保存しても両方を知らせ、消したファイルも知らせる
  schedule(async () => {
    const live = join(dir, "serve-cli")
    mkdirSync(live)
    writeFileSync(join(live, "a.md"), "# A\n\n本文\n")
    writeFileSync(join(live, "b.md"), "# B\n\n本文\n")
    const proc = spawn("bun", [join(root, "packages/cli/bin/devview.js"), "serve", live, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"] })
    process.on("exit", () => proc.kill())
    try {
      let log = ""
      proc.stdout.on("data", (d) => (log += d))
      if (!(await until(async () => /http:\/\/127\.0\.0\.1:\d+/.test(log), 10000))) return failures.push(`[serve] --port 0 で開く URL を出さない(${log.trim()})`)
      const url = log.match(/http:\/\/127\.0\.0\.1:(\d+)\/(\S*)/)
      if (url[1] === "0") failures.push("[serve] --port 0 で :0 の URL を出す")
      const port = Number(url[1])
      const status = (host) =>
        new Promise((ok) => {
          const r = httpRequest({ host: "127.0.0.1", port, path: "/api/specs", headers: { host } }, (res) => (res.resume(), ok(res.statusCode)))
          r.on("error", () => ok(0))
          r.end()
        })
      for (const [host, want] of [
        [`evil.example:${port}`, 403],
        [`127.0.0.1.evil.example:${port}`, 403],
        [`127.0.0.1:${port}`, 200],
        [`localhost:${port}`, 200],
        ["127.0.0.1:18080", 200],
        ["[::1]:18080", 200],
        ["localhost", 200],
      ]) {
        const got = await status(host)
        if (got !== want) failures.push(`[serve] Host ${host} への応答が ${got}(${want} のはず)`)
      }
      let events = ""
      const es = httpRequest({ host: "127.0.0.1", port, path: "/api/events", headers: { host: `127.0.0.1:${port}` } }, (res) => res.on("data", (d) => (events += d)))
      es.on("error", () => {})
      es.end()
      if (!(await until(async () => events.includes("event: ready")))) failures.push("[serve] 更新通知の接続を確認できない")
      const seen = (file) => events.split("\n\n").filter((e) => e.includes(`"file":"${file}"`)).length
      // 80ms の待ちの内に2つのファイルを保存する
      writeFileSync(join(live, "a.md"), "# A2\n")
      writeFileSync(join(live, "b.md"), "# B2\n")
      if (!(await until(async () => seen("a.md") >= 1 && seen("b.md") >= 1)))
        failures.push(`[serve] 続けて2つのファイルを保存すると、片方の通知が消える(${events.replace(/\n+/g, " ")})`)
      const before = seen("a.md")
      rmSync(join(live, "a.md"))
      if (!(await until(async () => seen("a.md") > before))) failures.push("[serve] 文書を消しても知らせない")
      // 部品の icon の画像を保存し直したら、それを使う文書を読み直して知らせる
      writeFileSync(join(live, "i.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>')
      writeFileSync(join(live, "c.json"), JSON.stringify({ feature: { id: "c", title: "C" }, components: [{ id: "x", name: "X", kind: "worker", icon: "i.svg" }] }))
      await until(async () => seen("c.json") >= 1)
      const iconBefore = seen("c.json")
      writeFileSync(join(live, "i.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>')
      if (!(await until(async () => seen("c.json") > iconBefore))) failures.push("[serve] 部品の icon の画像を保存し直しても知らせない")
      es.destroy()
    } finally {
      proc.kill()
    }
  }),
  // serve に文書のファイルを渡すと、その文書(と同じ名前の .json)だけを一覧にし、その文書を選んだ URL を出す。
  // 見張るのもその文書と、使う icon だけ(隣の文書・下のフォルダの文書の保存は知らせない)
  schedule(async () => {
    const live = join(dir, "serve-file")
    mkdirSync(live, { recursive: true })
    mkdirSync(join(live, "sub"))
    writeFileSync(join(live, "a.md"), "# A\n\n本文\n")
    writeFileSync(join(live, "b.md"), "# B\n\n本文\n")
    writeFileSync(join(live, "b.json"), JSON.stringify({ feature: { id: "b", title: "B" }, components: [{ id: "x", name: "X", kind: "worker", icon: "icons/i.svg" }] }))
    const proc = spawn("bun", [join(root, "packages/cli/bin/devview.js"), "serve", join(live, "b.md"), "--port", "0"], { stdio: ["ignore", "pipe", "pipe"] })
    process.on("exit", () => proc.kill())
    try {
      let log = ""
      proc.stdout.on("data", (d) => (log += d))
      if (!(await until(async () => /http:\/\/127\.0\.0\.1:\d+/.test(log), 10000))) return failures.push(`[serve-file] 開く URL を出さない(${log.trim()})`)
      const url = log.match(/http:\/\/127\.0\.0\.1:(\d+)\/(\S*)/)
      if (!url[2].startsWith("?doc=b")) failures.push(`[serve-file] 文書のファイルを渡しても、その文書を選んだ URL を出さない(${url[0]})`)
      const port = Number(url[1])
      const specs = await new Promise<string[]>((ok) => {
        const r = httpRequest({ host: "127.0.0.1", port, path: "/api/specs" }, (res) => {
          let body = ""
          res.on("data", (d) => (body += d))
          res.on("end", () => ok(JSON.parse(body).specs.map((x) => x.file)))
        })
        r.on("error", () => ok([]))
        r.end()
      })
      if (specs.join() !== "b.json") failures.push(`[serve-file] 文書のファイルを渡すと、ほかの文書も一覧に出す(${specs.join("・")})`)
      let events = ""
      const es = httpRequest({ host: "127.0.0.1", port, path: "/api/events" }, (res) => res.on("data", (d) => (events += d)))
      es.on("error", () => {})
      es.end()
      if (!(await until(async () => events.includes("event: ready")))) failures.push("[serve] 更新通知の接続を確認できない")
      const seen = (file) => events.split("\n\n").filter((e) => e.includes(`"file":"${file}"`)).length
      writeFileSync(join(live, "a.md"), "# A2\n")
      writeFileSync(join(live, "sub/c.md"), "# C\n")
      writeFileSync(join(live, "b.md"), "# B2\n")
      if (!(await until(async () => seen("b.json") >= 1))) failures.push("[serve-file] 渡した文書を保存しても知らせない")
      const before = seen("b.json")
      // 文書を書いた後で、まだなかったフォルダごと画像を追加する。
      mkdirSync(join(live, "icons"))
      writeFileSync(join(live, "icons/i.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>')
      if (!(await until(async () => seen("b.json") > before))) failures.push("[serve-file] 文書が使う icon の画像を後から追加しても知らせない")
      if (seen("a.md") || seen("c.md")) failures.push(`[serve-file] 渡していない文書の保存も知らせる(${events.replace(/\n+/g, " ")})`)
      es.destroy()
    } finally {
      proc.kill()
    }
  }),
  // devview icons: 配布ページで同意を求める提供元(Azure)は、利用者が --accept で同意したときだけ取る。同意の要らない AWS はそのまま取る。
  // ネットにはつながず、fixtures の SVG を各社の zip と同じ名前で入れた小さな zip を DEVVIEW_ICON_ZIPS から読ませる
  schedule(async () => {
    const zips = join(dir, "icon-zips")
    mkdirSync(zips)
    /** 無圧縮の zip(CLI の zip の読み方を通すだけの最小のもの) */
    const zip = (files) => {
      const local = []
      const central = []
      let at = 0
      for (const [name, data] of files) {
        const n = Buffer.from(name)
        const h = Buffer.alloc(30)
        h.writeUInt32LE(0x04034b50, 0)
        h.writeUInt32LE(crc32(data), 14)
        h.writeUInt32LE(data.length, 18)
        h.writeUInt32LE(data.length, 22)
        h.writeUInt16LE(n.length, 26)
        const c = Buffer.alloc(46)
        c.writeUInt32LE(0x02014b50, 0)
        c.writeUInt32LE(crc32(data), 16)
        c.writeUInt32LE(data.length, 20)
        c.writeUInt32LE(data.length, 24)
        c.writeUInt16LE(n.length, 28)
        c.writeUInt32LE(at, 42)
        local.push(h, n, data)
        central.push(c, n)
        at += 30 + n.length + data.length
      }
      const cd = Buffer.concat(central)
      const end = Buffer.alloc(22)
      end.writeUInt32LE(0x06054b50, 0)
      end.writeUInt16LE(files.length, 8)
      end.writeUInt16LE(files.length, 10)
      end.writeUInt32LE(cd.length, 12)
      end.writeUInt32LE(at, 16)
      return Buffer.concat([...local, cd, end])
    }
    const svg = readFileSync(join(iconFixtures, "aws/lambda.svg"))
    writeFileSync(join(zips, "aws.zip"), zip([["Architecture-Service-Icons_X/Arch_Compute/48/Arch_AWS-Lambda_48.svg", svg]]))
    writeFileSync(join(zips, "azure.zip"), zip([["Azure_Public_Service_Icons/Icons/compute/10029-icon-service-Function-Apps.svg", svg]]))
    // 案内は注意として stderr に出るので、両方を読む(終わりの状態は問わない)。stdin は端末でないので、y/N は聞かれない
    const icons = (cache, ...args) =>
      new Promise<string>((ok) =>
        execFile(
          "bun",
          [join(root, "packages/cli/bin/devview.js"), "icons", ...args],
          { encoding: "utf8", env: { ...process.env, DEVVIEW_ICONS: cache, DEVVIEW_ICON_ZIPS: zips } },
          (_, stdout, stderr) => ok(`${stdout}${stderr}`),
        ),
      )
    const plain = join(dir, "icons-plain")
    const agreed = join(dir, "icons-agreed")
    const out = await icons(plain)
    await icons(agreed, "--accept", "azure")
    if (!existsSync(join(plain, "aws/lambda.svg"))) failures.push("[icons] 同意の要らない AWS のアイコンを取得していない")
    if (existsSync(join(plain, "azure/functions.svg"))) failures.push("[icons] 同意していないのに Azure のアイコンを取得している")
    if (!out.includes("devview icons --accept azure")) failures.push("[icons] Azure を飛ばしたときに、同意の仕方(--accept azure)を案内していない")
    if (!existsSync(join(agreed, "azure/functions.svg"))) failures.push("[icons] --accept azure で同意しても Azure のアイコンを取得しない")
  }),
  // アイコン集(Iconify の logos・simple-icons): 公式アイコンのないサービスをロゴで描く。使う順は 公式 → アイコン集 → 種類のアイコン。
  // 埋め込みは fixtures のキャッシュ(iconify/ の下)で、取得は手で作った小さな tarball で、ネットにつながずに確かめる
  schedule(async () => {
    const repo = join(dir, "librarycase")
    mkdirSync(repo)
    const spec = {
      feature: { id: "library", title: "アイコン集", summary: "公式アイコンのないサービス", updated: "2026-12-10" },
      zones: [],
      components: [
        { id: "events", name: "EVENTS", kind: "stream", service: "kafka" },
        { id: "dash", name: "ダッシュボード", kind: "monitor", service: "grafana" },
        { id: "db", name: "DB", kind: "postgres", service: "gcp/cloud-sql" },
        // 製品ごとのロゴのない Cloudflare の R2 は、キャッシュに古い雲のロゴが残っていても入れず、種類のアイコンにする
        { id: "files", name: "FILES", kind: "storage", service: "cloudflare/r2" },
      ],
      connections: [
        { from: "events", to: "dash" },
        { from: "events", to: "db" },
        { from: "events", to: "files" },
      ],
    }
    writeFileSync(join(repo, "library.json"), JSON.stringify(spec))
    writeFileSync(join(repo, "library.md"), "## 構成\n\n```devview components\n```\n\n[[events]] から [[dash]] へ。\n")
    await cliIcons("publish", join(repo, "library.json"), "-o", join(dir, "library.html"))
    const icons = JSON.parse(readFileSync(join(dir, "library.html"), "utf8").match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]).icons
    const keys = Object.keys(icons).sort().join(" ")
    if (keys !== "gcp/cloud-sql grafana kafka")
      failures.push(`[library icon] 文書で使ったアイコン集のロゴだけが入っていない(製品ごとのロゴのない Cloudflare の R2 に雲のロゴが入る、など)(${keys})`)
    // 公式の対応表にあるサービスは、アイコン集のキャッシュに同じキーがあっても公式で描く
    if (icons["gcp/cloud-sql"] !== `data:image/svg+xml;base64,${readFileSync(join(iconFixtures, "gcp/cloud-sql.svg")).toString("base64")}`)
      failures.push("[library icon] 公式アイコンのあるサービスが、アイコン集のロゴで描かれている")

    // devview icons: npm の配布物(package/ の下の icons.json・package.json・info.json)から、対応表のロゴだけを置き、集の名前・版・利用条件を出す
    const tgzs = join(dir, "icon-tgzs")
    mkdirSync(tgzs)
    const tgz = (files: Record<string, string>) => {
      const blocks = []
      for (const [name, text] of Object.entries(files)) {
        const data = Buffer.from(text)
        const h = Buffer.alloc(512)
        h.write(`package/${name}`, 0)
        h.write(data.length.toString(8).padStart(11, "0"), 124)
        h.write("0", 156)
        blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
      }
      return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
    }
    const collection = (prefix, version, icons) => ({
      "package.json": JSON.stringify({ name: `@iconify-json/${prefix}`, version }),
      "info.json": JSON.stringify({ prefix, name: prefix, license: { title: "CC0", spdx: "CC0-1.0", url: `https://example.com/${prefix}/LICENSE` } }),
      "icons.json": JSON.stringify({ prefix, width: 24, height: 24, icons }),
    })
    writeFileSync(join(tgzs, "simple-icons.tgz"), tgz(collection("simple-icons", "9.9.1", { apachekafka: { body: '<path fill="currentColor" d="M0 0h24v24H0z"/>' } })))
    writeFileSync(join(tgzs, "logos.tgz"), tgz(collection("logos", "9.9.2", { grafana: { body: '<circle cx="12" cy="12" r="10" fill="#f05a28"/>' } })))
    const cache = join(dir, "icons-library")
    const out = await new Promise<string>((ok) =>
      execFile(
        "bun",
        [join(root, "packages/cli/bin/devview.js"), "icons"],
        { encoding: "utf8", env: { ...process.env, DEVVIEW_ICONS: cache, DEVVIEW_ICON_ZIPS: tgzs } },
        (_, stdout, stderr) => ok(`${stdout}${stderr}`),
      ),
    )
    for (const [prefix, version] of [
      ["logos", "9.9.2"],
      ["simple-icons", "9.9.1"],
    ])
      if (!out.split("\n").some((l) => l.includes(`@iconify-json/${prefix} ${version}`) && l.includes(`CC0-1.0(https://example.com/${prefix}/LICENSE)`)))
        failures.push(`[icons] アイコン集 ${prefix} の名前・版・利用条件の行が出ていない`)
    const kafka = join(cache, "iconify/kafka.svg")
    if (!existsSync(kafka) || !readFileSync(kafka, "utf8").includes("currentColor")) failures.push("[icons] アイコン集の単色のロゴ(kafka)をキャッシュに置いていない")
    if (!existsSync(join(cache, "iconify/grafana.svg"))) failures.push("[icons] アイコン集のカラーのロゴ(grafana)をキャッシュに置いていない")
  }),
  // ハブの省略を無効にして、密な線の交差と向きの切り替えを確かめる。
  // 大きく見る画面の横と縮めたときの組み替えは、線をまとめない(hub: false)写しで見る。まとめると線が減って横の図が短くならず、
  // 線の多い図を横にしたときの確かめにならないため
  schedule(async () => {
    const hub = JSON.parse(readFileSync(join(root, "scripts/fixtures/hub.json"), "utf8"))
    for (const c of hub.components) c.hub = false
    writeFileSync(join(dir, "hub-lines.json"), JSON.stringify(hub))
    writeFileSync(join(dir, "hub-lines.md"), readFileSync(join(root, "scripts/fixtures/hub.md"), "utf8"))
    await fixtureHtml("hub.html", join(dir, "hub-lines.json"))
  }),
  // 分岐の枝の続き・終わり・新規の手順のピル・説明のホバーを確かめる文書(請求書の IDOR)も、単独で書き出す
  schedule(() => fixtureHtml("data-extreme.html", join(root, "scripts/fixtures/data-extreme.json"))),
  schedule(() => fixtureHtml("runbook.html", join(root, "scripts/fixtures/runbook.json"))),
  schedule(async () =>
    writeFileSync(
      join(dir, "runbook-frame.html"),
      `<!doctype html><body style="margin:0"><iframe src="runbook.html" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>`,
    ),
  ),
  // .devview/ の中で check すると、既定の .devview が見つからない。1つ上で実行するよう案内する
  schedule(async () => {
    const inside = join(dir, "cwd-check", ".devview")
    mkdirSync(inside, { recursive: true })
    writeFileSync(join(inside, "a.md"), "# 題\n\nあ\n")
    const out = await new Promise<string>((ok) =>
      execFile("bun", [join(root, "packages/cli/bin/devview.js"), "check"], { cwd: inside, encoding: "utf8" }, (_, stdout, stderr) => ok(`${stdout}${stderr}`)),
    )
    if (!out.includes("1つ上のフォルダ")) failures.push(`[check] .devview/ の中で実行したとき、1つ上で実行するよう案内しない(${out.trim()})`)
  }),
]
const prep = once(() => Promise.all(prepareFiles()).then(() => process.env.SMOKE_TIME && console.error(`  ${((performance.now() - tPrep) / 1000).toFixed(1)}s 書き出しと check`)))
// 待つのは組を始めるとき。それまでに失敗しても、未処理の拒否で落とさない
if (!filter) prep().catch(() => {})

// 分岐の枝の続き・終わり・合流の書き方: 同じ when の続きは同じ枝の文字で次の番号、end で終わった枝の続き・すべての枝が終わった後の手順・when のない end は check が知らせる
{
  const steps = (xs) => xs.map(([from, to, when, end]) => ({ from, to, label: "x", ...(when ? { when } : {}), ...(end ? { end } : {}) }))
  const spec = (xs) => ({
    feature: { id: "x", title: "x" },
    components: ["a", "b", "c"].map((id) => ({ id, name: id, kind: "worker" })),
    flows: [{ id: "F-1", title: "x", participants: ["a", "b", "c"], steps: steps(xs) }],
  })
  const errs = (xs) => validate(spec(xs)).errors.map((e) => e.path)
  const fail = (m) => failures.push(`[flow-branch-schema] ${m}`)
  const ok = [
    ["a", "b"],
    ["b", "c", "許可なら"],
    ["b", "a", "拒否なら", true],
    ["c", "a", "許可なら"],
    ["b", "a"],
  ]
  if (errs(ok).length) fail(`枝の続き・終わり・合流の書き方が check を通らない(${errs(ok).join(", ")})`)
  if (flowScenes(steps(ok)).nums.join() !== "①,②a,②b,③a,④") fail(`枝の続きの番号が ③a にならない(${flowScenes(steps(ok)).nums.join()})`)
  if (
    !errs([
      ["a", "b", "x"],
      ["a", "c", "y", true],
      ["b", "c", "y"],
    ]).includes("flows.0.steps.2.when")
  )
    fail("end で終わった枝の続きを check が知らせない")
  if (
    !errs([
      ["a", "b", "x", true],
      ["a", "c", "y", true],
      ["b", "c"],
    ]).includes("flows.0.steps.2")
  )
    fail("すべての枝が終わった後の手順を check が知らせない")
  if (!errs([["a", "b", undefined, true]]).includes("flows.0.steps.0.end")) fail("when のない手順の end を check が知らせない")
}

// 案を比べる数(metrics・values)と部品の量(metric)。項目にない名前の数は check が知らせ、量の文字は単位や桁の記号を読んで比べる
{
  const fail = (m) => failures.push(`[metric-schema] ${m}`)
  const q = {
    id: "Q-1",
    text: "x",
    metrics: [{ name: "月額", better: "lower" }],
    options: [
      { title: "a", values: { 月額: 1, 工数: 2 } },
      { title: "b", values: { 月額: 2 } },
    ],
  }
  const r = validate({
    feature: { id: "x", title: "x" },
    questions: [q],
    components: [{ id: "a", name: "a", kind: "worker", metric: { label: "月額", before: "¥320k", after: 120000 } }],
  })
  if (!r.ok) fail(`metrics・values・metric の書き方が check を通らない(${r.errors.map((e) => e.path).join(", ")})`)
  if (!r.warnings.some((w) => w.path === "questions.0.options.0.values" && w.message.includes("工数"))) fail("metrics にない名前の数(工数)を check が知らせない")
  if (r.warnings.some((w) => w.path === "questions.0.options.1.values")) fail("metrics にある名前だけの数を check が知らせる")
  // 未決事項の決める人・期限: 片方でも欠ければ知らせ(人・日付を作らず「未定」で足りることも示す)、両方あれば知らせない
  const who = (extra) =>
    validate({ feature: { id: "x", title: "x" }, questions: [{ id: "Q-1", text: "x", ...extra }] })
      .warnings.filter((w) => w.path === "questions.0")
      .map((w) => w.message)
      .join(" / ")
  if (!who({ owner: "PM" }).includes("期限(due)") || who({ owner: "PM" }).includes("決める人(owner)") || !who({}).includes("未決事項を消して") || !who({}).includes("作らない"))
    fail(`決める人・期限のない未決事項を check が知らせない(${who({ owner: "PM" })})`)
  if (who({ owner: "PM", due: "2026-12-20" })) fail(`決める人と期限のある未決事項を check が知らせる(${who({ owner: "PM", due: "2026-12-20" })})`)
  if (who({ owner: "未定", due: "未定" })) fail(`決める人・期限を「未定」と書いた未決事項を check が知らせる`)
  // 推す案: 案が2つ以上あって推す案がなければ知らせ、推す案があるか案が1つ以下なら知らせない
  const rec = (extra) =>
    validate({
      feature: { id: "x", title: "x" },
      questions: [{ id: "Q-1", text: "x", owner: "PM", due: "未定", options: [{ title: "a" }, { title: "b" }], ...extra }],
    }).warnings.some((w) => w.path === "questions.0.recommend")
  if (!rec({})) fail("案が2つあって推す案(recommend)のない未決事項を check が知らせない")
  if (rec({ recommend: 1 }) || rec({ options: [{ title: "a" }] })) fail("推す案のある未決事項・案が1つの未決事項を、推す案がないと check が知らせる")
  for (const [t, v] of [
    ["¥320k", 320000],
    ["1,200万円", 12000000],
    ["$1.5M", 1500000],
    ["120ms", 120],
    ["92%", 92],
  ])
    if (quantity(t) !== v) fail(`量の文字 ${t} を ${v} と読まない(${quantity(t)})`)
  if (metricTrend({ before: "¥320k", after: "¥120k" }) !== 1) fail("費用が減ったのを良くなったと決めない")
  if (metricTrend({ before: "90%", after: "80%", better: "higher" }) !== -1) fail("大きいほど良い量が減ったのを悪くなったと決めない")
  if (!unitMismatch("120ms", "1.2s") || !unitMismatch("¥320k", "$3k")) fail("前後で単位(ms と s、¥ と $)が違うのを見分けない")
  if (unitMismatch("¥320k", "¥1,200,000") || unitMismatch("1.5MB", "800KB") || unitMismatch("¥320k", 120000) || unitMismatch("320k", "120k円"))
    fail("同じ単位か、片方にしか単位のない前後を違う単位とみなす")
  const mixed = validate({ feature: { id: "x", title: "x" }, components: [{ id: "a", name: "a", kind: "worker", metric: { before: "120ms", after: "1.2s" } }] })
  if (!mixed.warnings.some((w) => w.path === "components.0.metric")) fail("部品の量の前後の単位が違う(120ms と 1.2s)のを check が知らせない")
  if (metricTrend({ after: "¥120k" }) !== 0 || metricTrend({ before: "多い", after: "少ない" }) !== 0) fail("片方だけ・読めない量に良し悪しの色を付ける")
}

// 前の種類の名前(r2・d1・kv)で書いたデータも通り、今の名前で読まれる(examples は今の名前で書くので、前の名前はここで確かめる)
{
  const old = { r2: "storage", d1: "db", kv: "cache" }
  const spec = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
  spec.components.push(...Object.keys(old).map((k) => ({ id: `old-${k}`, name: k, kind: k })))
  const got = Object.keys(old).map((k) => Spec.safeParse(spec).data?.components.find((c) => c.id === `old-${k}`)?.kind)
  if (!validate(spec).ok || got.join() !== Object.values(old).join()) failures.push(`[kind] 前の種類の名前 r2・d1・kv が今の名前で読まれない(${got.join(", ")})`)
}

// check: 前提の置き場所を2つ書いたら注意し、status も code もないエラーは通さない
{
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/procedure.json"), "utf8"))
  const md = readFileSync(join(root, "scripts/fixtures/procedure.md"), "utf8")
  const twice = validate({ ...spec, doc: `${md}\n\`\`\`devview assumptions\n\`\`\`\n` })
  if (!twice.warnings.some((w) => w.message.includes("devview assumptions が2つ以上"))) failures.push("[procedure] ```devview assumptions を2つ置いても check が注意しない")
  if (!validate({ ...spec, doc: md }).ok) failures.push("[procedure] 手続き型の API と code だけのエラーが check を通らない")
  const bare = structuredClone(spec)
  bare.endpoints[0].errors.push({ desc: "名前も数字もない" })
  if (!validate({ ...bare, doc: md }).errors.some((e) => e.path === "endpoints.0.errors.2")) failures.push("[procedure] status も code もないエラーを check が知らせない")
}

// check: 前の値のない変更の項目と、説明で改名と分かる削除と新規の対を知らせる(説明に改名の言葉がなければ知らせない)
{
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/api-migration.json"), "utf8"))
  const doc = splitTitle(readFileSync(join(root, "scripts/fixtures/api-migration.md"), "utf8")).body
  const fail = (m) => failures.push(`[api-migration] ${m}`)
  const has = (s, path, word) => validate({ ...s, doc }).warnings.some((w) => w.path === path && w.message.includes(word))
  const clean = validate({ ...spec, doc })
  if (!clean.ok || clean.warnings.length) fail(`見本が check を注意なしで通らない(${[...clean.errors, ...clean.warnings].map((w) => w.message).join(" / ")})`)
  const bare = structuredClone(spec)
  delete bare.endpoints[0].request[0].before
  if (!has(bare, "endpoints.0.request.0", "before")) fail("変更(modified)の項目に before も renamedFrom もないのに、check が知らせない")
  const split = structuredClone(spec)
  split.endpoints[0].request.splice(
    1,
    1,
    { name: "source", type: "string", desc: "支払い手段", change: "removed" },
    { name: "payment_method", type: "string", desc: "source を改名したもの", change: "new" },
  )
  if (!has(split, "endpoints.0.request.2", 'renamedFrom を "source"')) fail("説明で改名と分かる削除と新規の項目の対を、check が renamedFrom に促さない")
  split.endpoints[0].request[2].desc = "支払い手段の ID"
  if (validate({ ...split, doc }).warnings.some((w) => w.message.includes("名前の変更に見えます"))) fail("改名の言葉のない削除と新規の項目の対まで、check が改名として知らせる")
}

// check: どの案にも値(values)のない案の比較の項目(metrics)は、表に列として出ないので知らせる。値のある項目は知らせない
{
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/judge.json"), "utf8"))
  const doc = readFileSync(join(root, "scripts/fixtures/judge.md"), "utf8")
  const got = validate({ ...spec, doc })
    .warnings.filter((w) => /^questions\.\d+\.metrics\.\d+$/.test(w.path))
    .map((w) => w.path)
    .join()
  if (got !== "questions.0.metrics.2,questions.0.metrics.4,questions.1.metrics.0") failures.push(`[judge] どの案にも値のない項目だけを check が知らせない(${got})`)
}

// check: イベント(method: event)は受ける部品を書き、ペイロードは fields に。発行を subscription で書いたら event に促す。
// event 以外は response を書く。review の code の line は差分の見出しの範囲の中。地の文に [[ ]] なしで書いた ID も文書に出てきたものとして数える
{
  const fail = (m) => failures.push(`[saga] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/saga.json"), "utf8"))
  const doc = readFileSync(join(root, "scripts/fixtures/saga.md"), "utf8")
  const run = (s, d = doc) => validate({ ...s, doc: d })
  const warnAt = (r, path) => r.warnings.some((w) => w.path === path)
  const base = run(spec)
  if (!base.ok) fail(`見本が check を通らない(${base.errors.map((e) => e.message).join(" / ")})`)
  const ev = spec.endpoints.findIndex((e) => e.method === "event")
  // 差分の外の行番号は、見出しの範囲(変更後か変更前)に入らないものだけを知らせる
  const lines = spec.review.focus[0].code.map((c, j) => warnAt(base, `review.focus.0.code.${j}.line`))
  if (lines.join() !== "false,true") fail(`差分の範囲の外の行番号だけを check が知らせない(${lines.join()})`)
  const noConsumers = structuredClone(spec)
  noConsumers.endpoints[ev].consumers = []
  if (!warnAt(run(noConsumers), `endpoints.${ev}.consumers`)) fail("受ける部品のないイベントを check が知らせない")
  const asSub = structuredClone(spec)
  const e = asSub.endpoints[ev]
  Object.assign(e, { method: "subscription", response: { status: "event", fields: e.fields }, calls: [{ to: "bus", label: "発行" }] })
  delete e.consumers
  delete e.fields
  delete e.key
  if (!warnAt(run(asSub), `endpoints.${ev}.method`)) fail("イベントの発行を subscription で書いても、check が event に促さない")
  const noResponse = structuredClone(spec)
  delete noResponse.endpoints[0].response
  if (!run(noResponse).errors.some((x) => x.path === "endpoints.0.response")) fail("返すもの(response)のない API を check が通す")
  // 結果の一覧に行が出るだけの API・テーブルは、項目・列が文書にないので知らせる。カードで置けば知らせない
  const listOnly = (r, id) => r.warnings.some((w) => w.message.startsWith(`${id} は実装レビューの結果の一覧に行が出るだけ`))
  const noCard = structuredClone(spec)
  noCard.review.items.push({ target: "processed_events", status: "ok" })
  if (listOnly(run(noCard), "E-1") || listOnly(run(noCard), "processed_events")) fail("カードで置いた API・テーブルまで、結果の一覧に行が出るだけと check が知らせる")
  const onlyList = run(noCard, doc.replace("```devview E-1 E-9\n```", "```devview E-9\n```").replace("```devview processed_events\n```", ""))
  if (!listOnly(onlyList, "E-1") || !listOnly(onlyList, "processed_events"))
    fail(`結果の一覧に行が出るだけの API・テーブルを check が知らせない(${onlyList.warnings.map((w) => w.message).join(" / ")})`)
  const quiet = run(spec, doc.replace("```devview Q-1 Q-2 Q-3\n```", "Q-1 と Q-2 と Q-3 を決めてください。"))
  if (quiet.warnings.some((w) => /Q-2|Q-3/.test(w.message) && w.message.includes("文書に出てきません")))
    fail(`地の文に書いた Q-2 を、文書に出てこないと check が知らせる(${quiet.warnings.map((w) => w.message).join(" / ")})`)
}

// 線のたどりやすさ: 交わりは縦と横の区間が両方の内側で交わる所だけを数え(同じ所から出て重なる線・端で触れるだけの線は数えない)、
// 縮図は大きさがほぼ同じ(いちばん大きく入る候補の 0.85 倍以上)候補の中で線のたどりやすいものを選ぶ(細長い帯を選ばない)
{
  const fail = (m) => failures.push(`[線の読みやすさ] ${m}`)
  const P = (...xy) => xy.map(([x, y]) => ({ x, y }))
  if (crossings([P([0, 5], [10, 5]), P([5, 0], [5, 10])]) !== 1) fail("十字に交わる2本の線を交わりと数えない")
  if (crossings([P([0, 0], [10, 0], [10, 10]), P([0, 0], [10, 0], [10, -10])]) !== 0) fail("同じ所から出て重なる線を交わりと数える")
  if (crossings([P([0, 5], [10, 5]), P([10, 0], [10, 10])]) !== 0) fail("端で触れるだけの線を交わりと数える")
  if (crossings([P([0, 5], [10, 5], [10, 20]), P([5, 0], [5, 10])]) !== 1) fail("曲がる線の途中の交わりを数えない")
  // 1600×1000 の枠に 0.89 倍で入る縦と、0.6 倍の細長い横(線は横のほうがたどりやすい)では、大きさを先にして縦を選ぶ
  if (
    landscapeRead(
      [
        { width: 1104, height: 1118 },
        { width: 2653, height: 556 },
      ],
      [6000, 4500],
    ) !== 0
  )
    fail("縮図が、大きく入る配置より細長い帯の配置を線で選ぶ")
  if (
    landscapeRead(
      [
        { width: 1300, height: 900 },
        { width: 1350, height: 880 },
      ],
      [6000, 4500],
    ) !== 1
  )
    fail("同じくらいの大きさの配置から、線のたどりやすいほうを選ばない")
}

// 書き手が手引きだけで書く書き方: 時系列の段階の札、しきい値の系列、トレースの単位、見出しへのリンク、同じ形の部品の数
{
  const fail = (m) => failures.push(`[書き方] ${m}`)
  const run = (doc, extra = {}) => validate({ feature: { id: "x", title: "x" }, doc, ...extra })
  const [tl, tr, ch] = parseDoc(
    "```timeline\n09:00 | 検知 | 鳴る\n09:05 調べる\n2026-01-01 09:10 | 戻す\n```\n```trace\na | 0 | 7min\n  b | 2s | 1.5s\n```\n```chart\nt | 失敗率(%) | 5xx\n1 | 1 | 20\n2 | 3 | 40\n= 1 | x | 失敗率\n= 5 | y\n```",
  )
  if (tl.type !== "timeline" || tr.type !== "trace" || ch.type !== "chart") throw new Error("時系列・トレース・グラフの読み取りに失敗")
  if (tl.items[0].phase !== "検知" || tl.items[1].phase || tl.items[2].phase || tl.items[2].at !== "2026-01-01 09:10")
    fail(`時系列の段階の札の読み方が違う(${JSON.stringify(tl.items)})`)
  if (tr.spans[0].ms !== 420000 || tr.spans[1].start !== 2000 || tr.spans[1].ms !== 1500) fail(`トレースの s・min がミリ秒に読まれない(${JSON.stringify(tr.spans)})`)
  if (ch.chart.limits[0].series !== "失敗率" || ch.chart.limits[1].series) fail(`しきい値の系列の読み方が違う(${JSON.stringify(ch.chart.limits)})`)
  if (!run("```chart\nt | A\n1 | 1\n2 | 2\n= 1 | x | B\n```").warnings.some((w) => w.message.includes('しきい値の系列 "B"'))) fail("ない系列のしきい値を check が知らせない")
  // しきい値の危険な側(4つ目)・単位の付いた数の横軸・段階の名前の横軸・時系列の時刻の読み方
  const [side] = parseDoc("```chart\n段階 | A\n社内 | 1\n1% | 2\n= 1.5 | 戻す | | below\n= 3 | x | A | above\n```")
  if (side.type !== "chart") throw new Error("chart として読めない")
  if (side.chart.limits.map((l) => l.side ?? "").join(",") !== "below,above" || side.badSide.length) fail(`しきい値の危険な側の読み方が違う(${JSON.stringify(side.chart.limits)})`)
  if (!run("```chart\nt | A\n1 | 1\n2 | 2\n= 1 | x | | 下がる\n```").warnings.some((w) => w.message.includes("危険な側"))) fail("読めない危険な側を check が知らせない")
  if (!run("```chart\n段階 | A | しきい値\n1 | 1 | 5\n2 | 2 | 5\n```").warnings.some((w) => w.message.includes("= 5 | ラベル")))
    fail("系列の列に書いたしきい値を check が知らせない")
  if (chartAxisKind(side.chart) !== "category" || chartTimes(side.chart)) fail("段階の名前の横軸が等間隔(文字の軸)にならない")
  const [units] = parseDoc("```chart\nワーカー数 | A\n1台 | 4\n2台 | 2\n16台 | 1\n```")
  if (units.type !== "chart") throw new Error("chart として読めない")
  if (chartAxisKind(units.chart) !== "number" || JSON.stringify(chartTimes(units.chart)) !== "[1,2,16]")
    fail(`「1台」「16台」の横軸が数として間隔どおりに読まれない(${JSON.stringify(chartTimes(units.chart))})`)
  const [mixed] = parseDoc("```chart\nx | A\n1台 | 4\n2人 | 2\n```")
  if (mixed.type !== "chart") throw new Error("chart として読めない")
  if (chartTimes(mixed.chart)) fail("単位の違う数の横軸を、数として比べている")
  const [days] = parseDoc("```chart\n日 | A\n1月1日 | 1\n1月4日 | 2\n```")
  if (days.type !== "chart") throw new Error("chart として読めない")
  if (chartAxisKind(days.chart) !== "time") fail("日付の横軸が時刻の軸として読まれない")
  // レビューへの対応: --- で指摘ごとに分け(中の囲みの --- では分けない)、人と場所は順を問わず読み、状態のない・理由のない対応を知らせる
  {
    const [rp] = parseDoc("````replies\n直した | src/a.ts:3 | alice\n> 定数を設定に\n直しました。\n```diff src/a.ts:3\n-a\n+b\n```\n---\n直さない | bob\n> x\n---\n済み\n> y\n````")
    if (rp.type !== "replies") throw new Error("replies として読めない")
    const [a, b] = rp.items ?? []
    if (rp.type !== "replies" || rp.items.length !== 3) fail(`レビューへの対応の指摘の数が違う(${JSON.stringify(rp.items?.length)})`)
    else {
      if (a.at !== "src/a.ts:3" || a.who !== "alice" || a.line !== 2 || a.parts.map((x) => x.type).join() !== "md,diff" || a.quote[0]?.line !== 3)
        fail(`レビューへの対応の指摘の読み方が違う(${JSON.stringify(a)})`)
      if (b.who !== "bob" || b.at) fail("場所のない指摘の、指摘した人が読めない")
      const r = run("````replies\n直した | src/a.ts:3 | alice\n> 定数を設定に\n直しました。\n```diff src/a.ts:3\n-a\n+b\n```\n---\n直さない | bob\n> x\n---\n済み\n> y\n````")
      if (!r.errors.some((e) => e.message.includes('"済み" は対応の状態ではありません'))) fail("対応の状態でない語を check が知らせない")
      if (!r.warnings.some((w) => w.path === "文書 10 行目" && w.message.includes("対応を書いてください")))
        fail(`対応のない指摘を check が知らせない(${JSON.stringify(r.warnings)})`)
      if (r.warnings.some((w) => w.path === "文書 2 行目")) fail("差分と文のある対応まで check が知らせる")
      if (!run("```replies\n直した\n> x\n```diff a.ts\n-a\n+b\n```\n```").errors.some((e) => e.message.includes("囲みが閉じています")))
        fail("中の囲みで閉じたレビューへの対応を check が知らせない")
      if (!run("````replies\n直さない\n> x\n```ts\nconst a = 1\n```\n````").warnings.some((w) => w.message.includes("直さない理由")))
        fail("理由の文のない「直さない」を check が知らせない")
    }
    // 人の札を画像で書くと、説明が名前・パスが人のアイコンになり(パスを場所と取り違えない)、画像として埋め込む・確かめる対象に入る
    const face = parseDoc("```replies\n直した | ![alice](avatars/alice.png) | src/a.ts:3\n> x\n直しました。\n```")[0]
    if (face.type !== "replies") throw new Error("replies として読めない")
    const f = face.items?.[0]
    if (f?.who !== "alice" || f?.avatar !== "avatars/alice.png" || f?.at !== "src/a.ts:3") fail(`レビューへの対応の人のアイコンの読み方が違う(${JSON.stringify(f)})`)
    if (!docImages([face]).some((x) => x.path === "avatars/alice.png" && x.alt === "alice")) fail("レビューへの対応の人のアイコンが、埋め込む画像に入らない")
    if (!run("```replies\n直した | ![alice](https://example.com/a.png)\n> x\n直しました。\n```").errors.some((e) => e.message.includes("URL")))
      fail("人のアイコンに外の URL を書いても check が知らせない")
  }
  // 画像(注釈): 1行目の画像と、点(x y)・範囲(x y 幅 高さ)の注釈を読み、% の字は付けても付けなくてもよい。読めない行・画像の外・はみ出す範囲・文のない注釈・画像のない囲みは check のエラー
  {
    const [sh] = parseDoc("```image\n![画面](a.png)\n10 20 | 点\n30% 40% 20% 10% | 範囲\n```")
    const [ml] = parseDoc("```image\n![画面](a.png)\n10 20 | 1行目\n  2行目\n```")
    if (ml.type !== "image-notes" || ml.notes.length !== 1 || ml.notes[0].text !== "1行目\n2行目") fail(`画像の注釈の、字下げした続きの行が改行にならない(${JSON.stringify(ml)})`)
    const ok =
      sh.type === "image-notes" &&
      sh.path === "a.png" &&
      sh.alt === "画面" &&
      sh.notes.length === 2 &&
      sh.notes[0].x === 10 &&
      sh.notes[0].w === undefined &&
      sh.notes[1].w === 20 &&
      sh.notes[1].h === 10 &&
      sh.notes[1].text === "範囲" &&
      sh.notes[1].line === 4
    if (!ok) fail(`画像の注釈の読み方が違う(${JSON.stringify(sh)})`)
    if (!docImages([sh]).some((x) => x.path === "a.png")) fail("画像(注釈)の画像が、埋め込む画像に入らない")
    const errs = (md) =>
      run(md)
        .errors.map((e) => e.message)
        .join(" / ")
    if (!errs("```image\n![画面](a.png)\nボタン | x\n```").includes("x y | 注釈")) fail("読めない注釈の行を check が知らせない")
    if (!errs("```image\n![画面](a.png)\n120 20 | x\n```").includes("画像の外")) fail("画像の外を指す注釈を check が知らせない")
    if (!errs("```image\n![画面](a.png)\n90 20 20 10 | x\n```").includes("はみ出す")) fail("画像からはみ出す範囲を check が知らせない")
    if (!errs("```image\n![画面](a.png)\n10 20 |\n```").includes("注釈の文")) fail("文のない注釈を check が知らせない")
    if (!errs("```image\n10 20 | x\n```").includes("1行目に")) fail("画像のない ```image を check が知らせない")
    const [tn] = parseDoc("```image\n![画面](a.png)\n10 20 30 10 新規 | 足した\n```")
    if (tn.type !== "image-notes" || tn.notes[0].tone !== "新規" || tn.notes[0].w !== 30 || tn.notes[0].text !== "足した")
      fail(`画像の注釈の色の言葉を読めない(${JSON.stringify(tn)})`)
    if (!errs("```image\n![画面](a.png)\n10 20 青 | x\n```").includes("色の言葉")) fail("注釈の色の言葉でない言葉を check が知らせない")
  }
  if (timelineTimes([{ at: "09:12" }, { at: "2026-12-09 09:41" }]) || timelineTimes([{ at: "1" }, { at: "2" }]) || timelineTimes([{ at: "10:00" }, { at: "09:00" }]))
    fail("時刻の種類が混ざる・数だけ・時間の順でない時系列を、間隔どおりに並べている")
  const tlDays = timelineTimes([{ at: "2026-12-14" }, { at: "2026-12-25" }])
  if (!tlDays || tlDays.values[1] - tlDays.values[0] !== 11 * 86400000) fail("日付の時系列の間隔が読めない")
  // 範囲の網「@ 開始..終了 | 文」と信頼区間「値 [下限..上限]」。点の出来事とは .. の有無で分かれ、範囲の外・逆順・並びの違う区間は check が知らせる
  const [band] = parseDoc("```chart\n日 | A | B\n1月1日 | 9.0 [8.6..9.4] | 3\n1月4日 | 9.2 [8.8..9.6] |\n@ 1月1日..1月3日 | 除く\n@ 1月2日 | 点\n```")
  if (band.type !== "chart") throw new Error("chart として読めない")
  if (JSON.stringify(band.chart.ranges) !== '[{"from":"1月1日","to":"1月3日","label":"除く"}]' || band.chart.events.length !== 1)
    fail(`範囲の網の読み方が違う(${JSON.stringify(band.chart.ranges)} / ${JSON.stringify(band.chart.events)})`)
  if (JSON.stringify(band.chart.rows.map((r) => r.bands)) !== "[[[8.6,9.4],null],[[8.8,9.6],null]]" || band.chart.rows[0].values[0] !== 9 || band.bad.length)
    fail(`信頼区間の読み方が違う(${JSON.stringify(band.chart.rows)})`)
  if (chartTimes(band.chart)?.[1] - chartTimes(band.chart)?.[0] !== 3 * 86400000) fail("「1月1日」「1月4日」の日付が間隔どおりに読まれない(横軸が等間隔になる)")
  const rangeWarn = (body) =>
    run("```chart\nt | A\n09:00 | 1\n09:10 | 2\n" + body + "\n```")
      .warnings.map((w) => w.message)
      .join(" / ")
  if (!rangeWarn("@ 08:00..09:05 | x").includes('範囲の時刻 "08:00"')) fail("行の範囲の外の範囲を check が知らせない")
  if (!rangeWarn("@ 09:08..09:02 | x").includes("開始を終了より前")) fail("逆順の範囲を check が知らせない")
  if (rangeWarn("@ 09:02..09:08 | x")) fail(`正しい範囲を check が警告する(${rangeWarn("@ 09:02..09:08 | x")})`)
  if (!run("```chart\nt | A\n1 | 5 [6..7]\n2 | 2\n```").warnings.some((w) => w.message.includes("下限・値・上限の順"))) fail("値が信頼区間の外にあるのを check が知らせない")
  // 積み上げ「```chart stacked」: 読めること、書き間違い・積み上げにできない中身・色の尽きる系列の数を check が知らせること
  const chartWarn = (head, body) =>
    run("```" + head + "\n" + body + "\n```")
      .warnings.map((w) => w.message)
      .join(" / ")
  const [stk] = parseDoc("```chart stacked\nt | A | B\n1 | 1 | 2\n2 | 2 | 3\n```")
  if (stk.type !== "chart") throw new Error("chart として読めない")
  if (!stk.chart.stacked || stk.unknown.length) fail(`「chart stacked」が積み上げとして読まれない(${JSON.stringify(stk.chart.stacked)})`)
  if (chartWarn("chart stacked", "t | A | B\n1 | 1 | 2\n2 | 2 | 3")) fail(`正しい積み上げを check が警告する(${chartWarn("chart stacked", "t | A | B\n1 | 1 | 2\n2 | 2 | 3")})`)
  if (!chartWarn("chart stack", "t | A | B\n1 | 1 | 2\n2 | 2 | 3").includes('"stack" は読めません')) fail("「chart stack」の書き間違いを check が知らせない")
  if (!chartWarn("chart stacked", "t | A | B\n1 | -1 | 2\n2 | 2 | 3").includes("負の値")) fail("積み上げの負の値を check が知らせない")
  if (!chartWarn("chart stacked", "t | A\n1 | 1\n2 | 2").includes("2つ以上")) fail("系列が1つの積み上げを check が知らせない")
  // 積み上げは空のセルを 0 として積むので、見込みの書き方(実績の最後の行を両方の列に書く)はその行を二重に数える
  if (!chartWarn("chart stacked", "t | 売上 | 売上(見込み)\n1 | 1 |\n2 | 2 | 2\n3 | | 3").includes("二重に数えられます")) fail("積み上げの見込みの系列を check が知らせない")
  if (!chartWarn("chart", "t | A | B | C | D | E | F | G\n1 | 1 | 2 | 3 | 4 | 5 | 6 | 7\n2 | 1 | 2 | 3 | 4 | 5 | 6 | 7").includes("色が 6 つを超えて"))
    fail("色の数を超える系列を check が知らせない")
  // ウォーターフォール「```chart waterfall」: 最初と最後の行は地から立てる棒、間の行は符号があれば増減・なければ途中の合計。
  // 途中・最後の合計がそこまでの和と合うときだけ check が黙る(符号を落とした増減も、和が合わないことで見つかる)
  const wf = (body) => "項目 | 値(万円)\n" + body
  const [wfb] = parseDoc("```chart waterfall\n" + wf("開始 | +120\nNAT 削減 | -18\n予約 | −25\n小計 | 77\n新機能 | +9\n合計 | 86") + "\n```")
  if (wfb.type !== "chart") throw new Error("chart として読めない")
  const kinds = waterfallBars(wfb.chart)
    .map((b) => `${b.kind}:${b.from}>${b.to}`)
    .join(" ")
  if (kinds !== "level:0>120 delta:120>102 delta:102>77 level:0>77 delta:77>86 level:0>86" || wfb.unknown.length || wfb.bad.length)
    fail(`ウォーターフォールの棒の読み方が違う(${kinds})`)
  const wfOk = chartWarn("chart waterfall", wf("開始 | 120\nNAT 削減 | -18\n小計 | 102\n新機能 | +0.1\n追加 | +0.2\n合計 | 102.3"))
  if (wfOk) fail(`和の合うウォーターフォールを check が警告する(${wfOk})`)
  for (const body of ["開始 | 120\nNAT 削減 | -18\n合計 | 100", "開始 | 120\nNAT 削減 | -18\n小計 | 100\n新機能 | +2\n合計 | 104"])
    if (!chartWarn("chart waterfall", wf(body)).includes("ここまでの増減を足した")) fail(`合計の合わないウォーターフォールを check が知らせない(${body.replace(/\n/g, " / ")})`)
  // 符号を落とした増減の行は、その行を指して1件だけ知らせ、増減として読めば合うと言う(後の合計への警告を連鎖させない)
  const dropped = run("```chart waterfall\n" + wf("開始 | 120\nNAT 削減 | 18\n予約 | -25\n小計 | 77\n合計 | 77") + "\n```").warnings
  if (dropped.length !== 1 || dropped[0].path !== "文書 4 行目" || !dropped[0].message.includes("増減(-18)として読めば"))
    fail(`符号を落としたウォーターフォールの行を、その行の番号で1件だけ知らせない(${dropped.map((w) => `${w.path}: ${w.message}`).join(" / ")})`)
  if (!chartWarn("chart waterfall", "項目 | A | B\n開始 | 1 | 2\n増 | +1 | +1\n合計 | 2 | 3").includes("値は1列")) fail("値が2列のウォーターフォールを check が知らせない")
  // ガントで今日の線を書くと、作業中なのに終わりの日が過ぎた作業は遅れとして描くので、その行を指して知らせる(期限内の作業中は黙る)
  const late = run("```gantt\ntoday 2026-12-10\n過ぎた | 2026-12-01 | 2d | 田中 | 作業中\n期限内 | 2026-12-01 | 20d | 田中 | 作業中\n```").warnings
  if (late.length !== 1 || late[0].path !== "文書 3 行目" || !late[0].message.includes("遅れとして描きます"))
    fail(`作業中で終わりの日が過ぎたガントの行を、check がその行で知らせない(${late.map((w) => `${w.path}: ${w.message}`).join(" / ")})`)
  // 種類の名前を ID と並べた ```devview E-1 tables``` は、参照がないではなく、別の囲みに分けるよう案内する
  const kindMix = run("```devview E-1 tables\n```")
  if (![...(kindMix.errors ?? []), ...kindMix.warnings].some((w) => w.message.includes("```devview tables``` に分けて")))
    fail(`種類の名前を ID と並べた devview に、別の囲みに分ける案内が出ない(${[...(kindMix.errors ?? []), ...kindMix.warnings].map((w) => w.message).join(" / ")})`)
  // 部品の量の名前に矢印があると、箱の「名前 前 → 後」の矢印と混ざる
  if (
    !run("", { components: [{ id: "a", name: "A", kind: "worker", metric: { label: "月額(A → B)", before: "1万円", after: "2万円" } }] }).warnings.some((w) =>
      w.message.includes("矢印があります"),
    )
  )
    fail("部品の量の名前の矢印を check が知らせない")
  // 大きく見る画面でも一目で読めない構成図(部品・描く線が多い)は、図を分けるよう check が注意する(hub: true は効かないので勧めない)。ハブへまとめる線は数えない
  // from 個の部品から c9 へ、ラベルの違う線を per 本ずつ。5つ以上から入る c9 はハブになり、線を描かない
  const fan = (from, per) => ({
    components: [...Array(10)].map((_, i) => ({ id: `c${i}`, name: `C${i}`, kind: "worker" })),
    connections: [...Array(from)].flatMap((_, i) => [...Array(per)].map((_, j) => ({ from: `c${i}`, to: "c9", label: `L${j}` }))),
  })
  const tallWarn = (from, per) =>
    run("", fan(from, per))
      .warnings.filter((w) => w.message.includes("全体が入らず"))
      .map((w) => w.message)
      .join(" / ")
  if (tallWarn(9, 2)) fail(`ハブへまとめる線まで数えて、構成図が大きく見る画面に入らないと check が知らせる(${tallWarn(9, 2)})`)
  if (!tallWarn(4, 5).includes("図を分けて") || tallWarn(4, 5).includes("hub")) fail(`描く線の多い構成図に、check が hub を勧めずに図を分けるよう注意しない(${tallWarn(4, 5)})`)
  // hub: true は効かない(ハブは入ってくるコンポーネントの数で決める)。書かれていれば check が消してよいと知らせる
  const hubTrue = run("", {
    components: [
      { id: "a", name: "A", kind: "worker" },
      { id: "b", name: "B", kind: "worker", hub: true },
    ],
    connections: [{ from: "a", to: "b" }],
  }).warnings
  if (!hubTrue.some((w) => w.path === "components.1.hub" && w.message.includes("効きません")))
    fail(`hub: true に、効かないので消してよいと check が知らせない(${hubTrue.map((w) => w.message).join(" / ")})`)
  if (
    hubIds({
      components: [
        { id: "a", name: "a", tech: "", desc: "" },
        { id: "b", name: "b", tech: "", desc: "", hub: true },
      ],
      connections: [{ from: "a", to: "b", label: "ab" }],
    }).size
  )
    fail("1つからしか線の入らない hub: true のコンポーネントをハブにして、入る線を描かない")
  // クラス図の箱に modified を付け、属性の change だけで変更を書いたときは、before を求めずに箱の change を外す案内をする
  const boxWarn = run("", { models: [{ id: "m", boxes: [{ id: "S", change: "modified", attrs: [{ name: "x", change: "new" }] }] }] })
    .warnings.map((w) => w.message)
    .join(" / ")
  if (!boxWarn.includes("箱の change は外してください") || boxWarn.includes("変更前の値(before)がありません"))
    fail(`属性の change だけの箱の modified に、箱の change を外す案内が出ない(${boxWarn})`)
  // 表の合計の行(最後の行の1列目が「合計」「計」): 数値の列の和が合わなければ check が知らせる。カンマ・単位・符号(+ - − ▲)を読み、文字の列・和を取らない空の列は照らさない
  const tableWarn = (rows) =>
    run("| 費目 | 月額 | 前月比 | 単価 | メモ |\n|---|---|---|---|---|\n" + rows)
      .warnings.filter((w) => w.message.includes("表の「"))
      .map((w) => w.message)
      .join(" / ")
  const sumOk = tableWarn("| 計算 | 1,200万円 | +2 | 3 | 夜間 |\n| DB | 800万円 | ▲1.5 | 4 | 主 |\n| NAT | 0.5万円 | −0.5 | 5 | - |\n| **合計** | **2,000.5万円** | 0 | | - |")
  if (sumOk) fail(`和の合う表の合計を check が警告する(${sumOk})`)
  const gap = tableWarn("| 計算 | 1,200万円 | +2 | 3 | a |\n| DB | 800万円 | -1 | 4 | b |\n| 計 | 2,100万円 | +1 | | c |")
  if (!gap.includes("「月額」の合計 2100") || gap.includes("前月比")) fail(`和の合わない列だけを check が知らせない(${gap})`)
  if (tableWarn("| 計算 | 1,200万円 | +2 | 3 | a |\n| 合算 | 1万円 | 0 | 4 | b |")) fail("1列目が合計でない最後の行を、check が合計として照らす")
  // 指標のカードの値が、文書のほか(表・地の文・ほかの部品)かデータにも出れば知らせる。前後の数字に続く所・2桁までの素の数は照らさない
  const statWarn = (doc, extra = {}) =>
    run(doc, extra)
      .warnings.filter((w) => w.message.includes("指標のカード"))
      .map((w) => `${w.path} ${w.message}`)
      .join(" / ")
  const stats = "```stats\n約2,100万円 | 月額 | 試算\n約30分 → 12分 | 復旧 | 速くなる\n3 | 案 | 数\n```\n"
  const dupTable = statWarn(stats + "| 費目 | 月額 |\n|---|---|\n| 計 | 2100万円 |\n")
  if (!dupTable.includes("「約2,100万円」が、文書 8 行目")) fail(`指標のカードと同じ値の表のセルを check が知らせない(${dupTable})`)
  const dupData = statWarn(stats, { impacts: [{ id: "I-1", when: "a", then: "12分で戻る" }] })
  if (!dupData.includes("「約30分 → 12分」が、データ(I-1)")) fail(`指標のカードの → の後ろの値がデータに出るのを check が知らせない(${dupData})`)
  const apart = statWarn(stats + "月額は 12,100万円、復旧は 112分、案は 3 つ。\n")
  // 吹き出しにしか出ない部品の desc と、試算の元を書く前提は照らさない(手引きが、そこにも書くよう促す所)
  if (statWarn(stats, { components: [{ id: "a", name: "A", kind: "worker", desc: "月額 約2,100万円" }], assumptions: ["12分は 3 回の平均"] }))
    fail("部品の desc や前提にある値まで、指標のカードの重なりとして知らせる")
  if (apart) fail(`前後の数字に続く所や2桁までの素の数まで、指標のカードの重なりとして知らせる(${apart})`)
  // グラフ・トレースは形を見せる部品なので、決め手の数をカードにも置いてよい(性能・障害の型のカードを落とさせない)
  if (statWarn(stats + "```chart\n日 | 月額(万円)\n11/01 | 2100\n@ 11/01 | 着地 2,100万円\n```\n\n```trace\n12分で復旧 | 0 | 12min\n```\n"))
    fail("グラフ・トレースにある値まで、指標のカードの重なりとして知らせる")
  // 地の文がグラフ・トレース・案の数を同じ単位で読み上げたら知らせる。しきい値の線・単位の違う数(200ms と 0.2 秒)・1桁の整数・コードの中は照らさない。「約」は部品の値を丸めて照らす
  const proseWarn = (doc, extra = {}) =>
    run(doc, extra)
      .warnings.filter((w) => w.message.includes("地の文の「"))
      .map((w) => `${w.path} ${w.message}`)
      .join(" / ")
  const chart = "```chart\n日 | 月額(万円) | 遅れ(秒)\n11/01 | 404 | 0.2\n12/01 | 449 | 6.9\n= 300 | 目標\n```\n"
  const read = proseWarn(chart + "\n月額は 404 万円から 449 万円に増え、遅れは 6.9 秒まで伸びた。\n")
  if (!read.includes("文書 8 行目") || !read.includes("「404 万円」「449 万円」「6.9 秒」") || !read.includes("折れ線グラフ(1 行目)"))
    fail(`地の文がグラフの値を読み上げるのを check が知らせない(${read})`)
  const near = proseWarn("案 B は約 357 万円。\n", {
    questions: [
      {
        id: "Q-1",
        text: "x",
        owner: "a",
        due: "b",
        metrics: [{ name: "月額", unit: "万円/月" }],
        options: [
          { title: "A", values: { 月額: 385.3 } },
          { title: "B", values: { 月額: 357.3 } },
        ],
      },
    ],
  })
  if (!near.includes("Q-1 の案の数")) fail(`地の文が「約」で丸めて案の数を読み上げるのを check が知らせない(${near})`)
  const calm = proseWarn(chart + "\n目標は 300 万円。200ms の休みで 6 秒。`404 万円` は例。\n| 月 | 月額 |\n|---|---|\n| 11 月 | 404 万円 |\n")
  if (calm) fail(`しきい値・単位の違う数・1桁の整数・コード・表の数まで、地の文の読み上げとして知らせる(${calm})`)
  // 地の文の段落・箇条書きが、隣の部品(表・指標のカード・手順図)の中身を並べ直したら知らせる。結論の段落が部品の数を1つ引くのは知らせない
  {
    const again = (doc, extra = {}) =>
      run(doc, extra)
        .warnings.filter((w) => w.message.includes("と同じ内容を繰り返しています"))
        .map((w) => `${w.path} ${w.message}`)
        .join(" / ")
    const table =
      "| アラート | 発火(4週) | 対応した割合 | 判断 |\n|---|---:|---:|---|\n| api-cpu-high | 112 | 3% | 消す |\n| disk-usage-80 | 96 | 4% | 消す |\n| pod-restart | 60 | 0% | 消す |\n| payment-timeout | 4 | 100% | 残す |\n"
    const listed = again(
      table +
        "\n- api-cpu-high は 112 回鳴り、対応したのは 3% なので消す\n- disk-usage-80 は 96 回鳴り、対応は 4% で消す\n- pod-restart は 60 回鳴って 0% なので消す\n- payment-timeout は 4 回で 100% 対応しているので残す\n",
    )
    if (!listed.includes("文書 8 行目 この箇条書きは直前の表と同じ内容を繰り返しています。表に任せて、表から読み取れない判断・理由だけを書いてください"))
      fail(`表の行を箇条書きで並べ直したのを check が知らせない(${listed || "知らせない"})`)
    const stats = "```stats\n1.8s | p95 の応答 | 目標 0.8s | bad\n2.4% | 決済のエラー率 | 平時 0.3% | bad\n1,240 件 | 影響を受けた注文 | 12/01 09:10〜09:55 | bad\n```\n"
    const said = run(stats + "\np95 の応答は 1.8s で目標の 0.8s を超え、決済のエラー率は 2.4% と平時の 0.3% の8倍、影響を受けた注文は 1,240 件でした。\n").warnings
    if (!said.some((w) => w.message.startsWith("この段落は直前の指標のカードと同じ内容を繰り返しています")))
      fail(`指標のカードの数を段落で読み直したのを check が知らせない(${said.map((w) => w.message).join(" / ") || "知らせない"})`)
    // 段落ごとの繰り返しを知らせたら、その段落の数ごとの重なり(指標のカード)は重ねて知らせない
    if (said.length !== 1) fail(`段落ごとの繰り返しに、同じ段落の数の重なりの注意を重ねる(${said.map((w) => w.message).join(" / ")})`)
    const flow = {
      flows: [
        {
          id: "F-1",
          title: "アップロード",
          participants: ["web", "api"],
          steps: [
            { from: "web", to: "api", label: "URL を頼む", say: "利用者が写真を選ぶと、画面が API にアップロード先の URL を頼む" },
            { from: "api", to: "api", label: "署名", say: "API が R2 の鍵で、5分だけ有効な書き込み用の URL に署名する" },
            { from: "api", to: "web", label: "URL", say: "署名した URL を画面に返す" },
            { from: "web", to: "api", label: "登録", say: "送り終えたら、画面が API に写真の登録を伝える" },
          ],
        },
      ],
      components: [
        { id: "web", name: "画面" },
        { id: "api", name: "API" },
      ],
    }
    const steps = again(
      "```devview F-1\n```\n\n1. 利用者が写真を選ぶと、画面が API にアップロード先の URL を頼む\n2. API が R2 の鍵で、5分だけ有効な URL に署名する\n3. 署名した URL を画面に返す\n4. 送り終えたら、画面が API に写真の登録を伝える\n",
      flow,
    )
    if (!steps.includes("この箇条書きは直前の手順図と同じ内容を繰り返しています")) fail(`手順図の手順を箇条書きで再掲したのを check が知らせない(${steps || "知らせない"})`)
    const calm = again(
      "まず api-cpu-high を消します。4週で 112 回鳴るのに、鳴っても誰も手を動かしておらず、当番の夜を削っているいちばんの原因だからです。\n\n" +
        table +
        "\n消す3つは、当番の手順書からも外します。payment-timeout は鳴れば必ず対応しているので、しきい値も今のまま残します。\n",
    )
    if (calm) fail(`結論で表の数を1つ引く段落・表から読めない判断を書いた段落まで、繰り返しとして知らせる(${calm})`)
    // 手本の文書(examples)・fixtures・部品カタログの地の文では出ない(しきい値はここで誤検知が出ない所に置いた)
    const corpus = ["examples", "scripts/fixtures"].flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((f) => f.endsWith(".md") && f.split(".").length === 2)
        .map((f) => {
          const base = f.slice(0, -3)
          const json = join(root, dir, base + ".json")
          const raw = existsSync(json) ? JSON.parse(readFileSync(json, "utf8")) : { feature: { id: base, title: base } }
          raw.doc = readFileSync(join(root, dir, f), "utf8").replace(/^# .*\n/, "")
          const pages = readdirSync(join(root, dir))
            .filter((g) => g.startsWith(base + ".") && g.endsWith(".md") && g !== f)
            .map((g) => ({ id: g.slice(base.length + 1, -3), title: g, doc: readFileSync(join(root, dir, g), "utf8") }))
          if (pages.length) raw.pages = pages
          return [`${dir}/${f}`, raw]
        }),
    )
    const shop = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
    shop.data.tables.push(...JSON.parse(readFileSync(join(root, "catalog/shop-tables.json"), "utf8")).tables)
    corpus.push(["catalog/parts.md", { ...shop, doc: readFileSync(join(root, "catalog/parts.md"), "utf8") }])
    for (const [name, raw] of corpus) {
      const hit = validate(raw).warnings.filter((w) => w.message.includes("と同じ内容を繰り返しています"))
      if (hit.length) fail(`${name} の地の文を、部品の繰り返しとして知らせる(${hit.map((w) => `${w.path} ${w.message}`).join(" / ")})`)
    }
  }
  const links = run("## 戻し方 の手順\n\n[戻す](#戻し方の手順) と [ない所](#ない)").warnings.filter((w) => w.message.includes("リンクの行き先"))
  // ビューアが自動で足す「前提」の見出しへのリンクも、ビューアと同じく行き先として認める
  if (run("[前提を見る](#前提)", { assumptions: ["a"] }).warnings.some((w) => w.message.includes("リンクの行き先")))
    fail("ビューアが足す「前提」の見出しへのリンクを check が行き先なしとする")
  if (links.length !== 1 || !links[0].message.includes("#ない")) fail(`見出しへのリンクと行き先のないリンクの見分けが違う(${links.map((w) => w.message).join(" / ")})`)
  const many = run("```devview components\n```", { components: [{ id: "jobs", name: "業務システム", kind: "external", count: 5 }] })
  if (!many.ok || Spec.safeParse({ feature: { id: "x", title: "x" }, components: [{ id: "a", name: "a", kind: "worker", count: 1 }] }).success)
    fail("部品の count(2以上)の検証が違う")
  // スキーマの誤りは日本語で、項目と書く形を言う。スキーマの誤りがあっても検証を続け、参照の誤り・綴りの違う項目・文書の誤り・多重度までを1回で出す
  // (スキーマの誤りで止めると、直すたびに次の層が出て何往復もかかる)
  const layered = validate({
    featur: { id: "x", title: "x" },
    models: [
      {
        id: "m1",
        boxes: [{ id: "A", kind: "klass" }, { id: "B" }],
        relations: [
          { from: "A", to: "B", kind: "composition", toMult: "1..n" },
          { from: "A", to: "Nothing", kind: "dependency" },
          { from: "A", kind: "dependency" },
        ],
      },
    ],
    doc: "```devview m1\n```\n\n```states\n待機 → 完了: 押す\n```",
  })
  const lines = [...layered.errors, ...layered.warnings].map((w) => `${w.path}: ${w.message}`)
  const want: [string, RegExp][] = [
    ["feature", /"feature".*がありません。\{ "id": …, "title": … \} のオブジェクト/],
    ["models.0.boxes.0.kind", /"klass" は書けません。書けるのは "class"/],
    ["models.0.relations.2.to", /"to" がありません。文字列で/],
    ["models.0.relations.1.to", /箱 "Nothing" がありません/],
    ["featur", /スキーマにない項目/],
    ["models.0.relations.0.toMult", /多重度 "1\.\.n" は読めません.*1\.\.\*/],
    ["文書 5 行目", /状態遷移の行は/],
  ]
  for (const [path, re] of want) if (!lines.some((l) => l.startsWith(`${path}: `) && re.test(l))) fail(`1回の check で ${path} の誤りが日本語で出ない(${lines.join(" / ")})`)
  if (lines.some((l) => /Invalid|expected|received|placeholder/.test(l))) fail(`check に Zod の英語の文や仮の値が出る(${lines.join(" / ")})`)
}

// 時間とレーンの図(gantt・journey・gitgraph)の読み方と、書き間違いを check が知らせること
{
  const fail = (m) => failures.push(`[レーン] ${m}`)
  const warn = (head, body) =>
    validate({ feature: { id: "x", title: "x" }, doc: "```" + head + "\n" + body + "\n```" })
      .warnings.map((w) => w.message)
      .join(" / ")
  const D = 86400000
  const [g] = parseDoc("```gantt\ntoday 2026-12-10\nsection 準備\n設計 | 2026-12-01 | 2026-12-03 | 田中 | 済み\n実装 | after 設計 | 2w | 佐藤 | 作業中\n◆ 出す | after 実装\n```")
  if (g.type !== "gantt") throw new Error("gantt として読めない")
  const sch = ganttSchedule(g.gantt)
  // 終了の日付はその日を含み、after は前の作業が終わった次の日から、期間の 2w は14日
  if (
    sch.spans[0].to - sch.spans[0].from !== 3 * D ||
    sch.spans[1].from !== sch.spans[0].to ||
    sch.spans[1].to - sch.spans[1].from !== 14 * D ||
    sch.spans[2].from !== sch.spans[2].to ||
    sch.spans[2].from !== sch.spans[1].to ||
    sch.problems.length
  )
    fail(`ガントの日付の解決が違う(${JSON.stringify(sch)})`)
  if (g.gantt.tasks[0].section !== "準備" || g.gantt.tasks[1].assignee !== "佐藤" || g.gantt.tasks[1].status !== "active" || !g.gantt.tasks[2].milestone)
    fail(`ガントの行の読み方が違う(${JSON.stringify(g.gantt.tasks)})`)
  // 今日の線を書いたら、済みでなく終わりが今日より前の作業は遅れとして描く
  const [late] = parseDoc("```gantt\ntoday 2026-12-10\nA | 2026-12-01 | 3d | | 作業中\nB | 2026-12-01 | 3d | | 済み\n```")
  if (late.type !== "gantt") throw new Error("gantt として読めない")
  const ls = ganttSchedule(late.gantt)
  if (ganttShown(late.gantt.tasks[0], ls.spans[0], ls.today) !== "late" || ganttShown(late.gantt.tasks[1], ls.spans[1], ls.today) !== "done")
    fail("今日より前に終わるはずの済みでない作業が、遅れにならない")
  const good = "today 2026-12-10\nA | 2026-12-01 | 3d | | 済み\nB | after A | 1w | 佐藤 | 未着手\n◆ C | 2026-12-20"
  if (warn("gantt", good)) fail(`正しいガントを check が警告する(${warn("gantt", good)})`)
  if (!warn("gantt", "A | after Z | 3d").includes("「Z」という作業がありません")) fail("ガントのない作業への after を check が知らせない")
  if (!warn("gantt", "A | after B | 3d\nB | after A | 3d").includes("自分を指しています")) fail("ガントの循環する after を check が知らせない")
  if (!warn("gantt", "A | 2026-12-01 | 3d | | 終わった").includes("状態「終わった」は読めません")) fail("ガントの読めない状態を check が知らせない")
  if (!warn("gantt", "A | 2026-12-05 | 2026-12-01").includes("始まりより前")) fail("ガントの終わりが始まりより前の作業を check が知らせない")
  // ガントの日付は YYYY-MM-DD だけ。年のない 12/05 を 2000 年に読むと軸が 26 年に伸び、今日の線も消えるので、check のエラーにして書き方を案内する(today も同じ)
  const err = (head, body) =>
    validate({ feature: { id: "x", title: "x" }, doc: "```" + head + "\n" + body + "\n```" })
      .errors.map((w) => w.message)
      .join(" / ")
  for (const body of ["A | あした | 3d", "A | 12/05 | 2d", "A | 2026/12/05 | 2d", "A | 2026-02-30 | 2d", "A | 2026-12-01 | 12/05", "today 2026/12/10\nA | 2026-12-01 | 2d"])
    if (!err("gantt", body).includes("2026-12-01 のように"))
      fail(`ガントの YYYY-MM-DD でない日付を check がエラーにしない(${body.replace(/\n/g, " / ")}: ${err("gantt", body) || warn("gantt", body)})`)
  // 段階(section)より前の行動・説明のない commit を、check が知らせる
  if (!warn("journey", "選ぶ | 4 | 利用者\nsection 待つ\n待つ | 3").includes("どの段階(section)にも入っていません")) fail("ジャーニーの段階より前の行動を check が知らせない")
  // なくした象限図は、以前の文書が通るよう誤りにせず、振り分け表へ案内する注意にする(前後の比較の中でも)
  {
    const gone = validate({ feature: { id: "x", title: "x" }, doc: "````compare a | b\n```quadrant\n横 | 工数 | 小 | 大\nA | 0.2 | 0.8\n```\n---\nb\n````" })
    if (gone.errors.length || !gone.warnings.some((w) => w.message === QUADRANT_GONE))
      fail(
        `\`\`\`quadrant を check が誤りにせず振り分け表へ案内する注意にしない(誤り: ${gone.errors.map((e) => e.message).join(" / ") || "なし"}・注意: ${gone.warnings.map((e) => e.message).join(" / ") || "なし"})`,
      )
    if (!/^象限図はなくなりました。.+振り分け表.+にしてください$/.test(QUADRANT_GONE)) fail(`象限図の案内の文の形が違う(${QUADRANT_GONE})`)
  }
  if (!warn("gitgraph", "commit\ncommit a\nbranch dev\ncommit").includes("説明のない commit が 2 つ")) fail("ブランチ図の説明のない commit を check が知らせない")
  if (warn("gitgraph", "commit a\nbranch dev\ncommit b\ncheckout main\nmerge dev"))
    fail(`説明を書いたブランチ図を check が警告する(${warn("gitgraph", "commit a\nbranch dev\ncommit b\ncheckout main\nmerge dev")})`)
  if (!warn("gantt more", "A | 2026-12-01 | 3d").includes('"more" は読めません')) fail("```gantt の後ろの書き間違いを check が知らせない")
  const [j] = parseDoc("```journey\nsection 探す\n選ぶ | 4 | 利用者, 家族\n```")
  if (j.type !== "journey") throw new Error("journey として読めない")
  if (j.journey.steps[0].score !== 4 || j.journey.steps[0].actors.join() !== "利用者,家族" || j.journey.steps[0].section !== "探す")
    fail(`ジャーニーの読み方が違う(${JSON.stringify(j.journey)})`)
  if (!warn("journey", "section a\n選ぶ | 6 | 利用者").includes("1〜5 の数")) fail("ジャーニーの範囲の外の満足度を check が知らせない")
  // 満足度は調査の平均の小数も受ける。十進の形でないもの(0x2 など)は数に読まない
  const [jd] = parseDoc("```journey\nsection a\n選ぶ | 1.8 | 利用者\n```")
  if (jd.type !== "journey") throw new Error("journey として読めない")
  if (jd.journey.steps[0]?.score !== 1.8) fail(`ジャーニーの小数の満足度を読めない(${JSON.stringify(jd.journey)})`)
  if (!warn("journey", "section a\n選ぶ | 0x2 | 利用者").includes("1〜5 の数")) fail("ジャーニーの十進でない満足度を check が知らせない")
  const [gg] = parseDoc("```gitgraph\ncommit a\nbranch dev\ncommit b\ncheckout main\ncommit c\nmerge dev | v1\nbranch fix\ncommit d\ncheckout dev\ncherry-pick d\n```")
  if (gg.type !== "gitgraph") throw new Error("gitgraph として読めない")
  const gc = gitCommits(gg.git)
  const merge = gc.commits.find((c) => c.kind === "merge")
  const pick = gc.commits.find((c) => c.kind === "cherry-pick")
  if (
    gc.problems.length ||
    gc.branches.join() !== "main,dev,fix" ||
    merge?.parents.join() !== "2,1" ||
    merge?.tags.join() !== "v1" ||
    pick?.branch !== "dev" ||
    gc.commits[pick?.source]?.text !== "d"
  )
    fail(`ブランチ図のたどり方が違う(${JSON.stringify(gc)})`)
  if (!warn("gitgraph", "commit a\ncheckout dev").includes("ブランチ「dev」がありません")) fail("ブランチ図のない checkout を check が知らせない")
  if (!warn("gitgraph", "commit a\nmerge main").includes("自分自身をマージ")) fail("ブランチ図の自分自身へのマージを check が知らせない")
  if (!warn("gitgraph", "commit a\ncherry-pick z").includes("「z」というコミットがありません")) fail("ブランチ図のない cherry-pick を check が知らせない")
  if (!warn("gitgraph", "commit a\npush").includes("ブランチ図の行は")) fail("ブランチ図の読めない行を check が知らせない")
  // 図の添付「attach V-1」のセルは、どの位置に書いても抜き出し、ほかの欄の位置をずらさない。ない図は check が知らせる
  const [at] = parseDoc("```gantt\nA | 2026-12-01 | attach V-9 | 3d | 田中\n```")
  if (at.type !== "gantt") throw new Error("gantt として読めない")
  if (at.gantt.tasks[0].attach.join() !== "V-9" || at.gantt.tasks[0].end !== "3d" || at.gantt.tasks[0].assignee !== "田中")
    fail(`ガントの attach のセルの読み方が違う(${JSON.stringify(at.gantt.tasks[0])})`)
  const noView = validate({ feature: { id: "x", title: "x" }, doc: "```journey\nsection a\n選ぶ | 4 | 利用者 | attach V-9\n```" })
  if (!noView.errors.some((e) => e.message.includes('"V-9" が views にありません'))) fail("ジャーニーの行動に添付したない図を check が知らせない")
  // なくした部品(役割の重なる図)は、黙って捨てたりコードとして出したりせず、代わりの部品とカタログの節を案内するエラーにする
  for (const k of ["```mindmap", "```wbs", "```treemap", "```radar", "```packet", "```kanban", "```timing"]) {
    const errs = validate({ feature: { id: "x", title: "x" }, doc: "````compare a | b\n" + k + "\nx\n```\n---\nb\n````" }).errors
    if (!errs.some((e) => e.message === removedPart(k) && /はありません。.+「.+」の節.*で書いてください$/.test(e.message)))
      fail(`${k} を check が代わりの部品を案内するエラーにしない(${errs.map((e) => e.message).join(" / ") || "なし"})`)
  }
  // なくした部品の案内が添える代わりの表現のキー(`flow` など)は、カタログにあるキー(キーで覚えた書き手が、そのまま早見表で引ける)
  {
    const keys = new Set(expressions(readFileSync(join(root, "catalog/parts.md"), "utf8")).map((x) => x.key))
    const block = validate({ feature: { id: "x", title: "x" }, doc: "```block\nx\n```" }).errors.find((e) => e.message.startsWith("ブロック図はありません"))?.message ?? ""
    for (const m of [
      block,
      QUADRANT_GONE,
      ...["activities", "usecases", "requirements", "kind: object", "```mindmap", "```wbs", "```treemap", "```radar", "```packet", "```kanban", "```timing"].map(removedPart),
    ]) {
      const named = [...(m ?? "").matchAll(/`([^`]+)`/g)].map((x) => x[1])
      if (!named.length || named.some((k) => !keys.has(k))) fail(`なくした部品の案内に、代わりの表現のキーがないか、カタログにないキーがある(${m || "案内なし"})`)
    }
  }
  for (const [k, spec] of [
    ["usecases", { usecases: [] }],
    ["requirements", { requirements: [] }],
    ["activities", { activities: [] }],
    ["kind: object", { models: [{ id: "m", boxes: [{ id: "a", kind: "object" }] }] }],
  ] as const) {
    const errs = validate({ feature: { id: "x", title: "x" }, doc: "x", ...spec }).errors
    if (errs.length !== 1 || errs[0].message !== removedPart(k))
      fail(`${k} を check が代わりの部品を案内するエラー1つにしない(${errs.map((e) => e.message).join(" / ") || "なし"})`)
  }
  // 前の図を元に差だけを書いた図(base): 元の図の段階を終えた後に差を重ね、変更の before は元との違いから作る。誤った差は check が知らせる
  const staged = (v2) => ({
    feature: { id: "x", title: "x" },
    components: [{ id: "db", name: "DB", kind: "db" }],
    doc: "[[V-1]] [[V-2]]",
    views: [
      {
        id: "V-1",
        title: "1",
        tables: [
          {
            store: "db",
            name: "users",
            columns: [
              { name: "id", type: "TEXT", key: "PK" },
              { name: "nick", type: "TEXT", null: true, change: "new", desc: "1回目だけの説明" },
              { name: "old", type: "TEXT", change: "removed" },
            ],
          },
        ],
      },
      { id: "V-2", title: "2", base: "V-1", ...v2 },
    ],
  })
  const goodBase = staged({
    tables: [
      {
        name: "users",
        columns: [
          { name: "nick", null: false },
          { name: "label", type: "TEXT" },
        ],
      },
    ],
  })
  const gv = validate(goodBase)
  const v2 = gv.spec && viewTables(gv.spec, gv.spec.views[1]).find((t) => t.name === "users")?.columns
  if (
    gv.errors.length ||
    v2?.map((c) => `${c.name}:${c.change ?? ""}:${JSON.stringify(c.before ?? {})}:${c.desc}`).join(" ") !== 'id::{}: nick:modified:{"null":true}: label:new:{}:'
  )
    fail(`base の図に差を重ねたテーブルが違う(${gv.errors.map((e) => e.message).join(" / ") || JSON.stringify(v2)})`)
  const bad = validate(staged({ tables: [{ name: "users", columns: [{ name: "gone", change: "removed" }, { name: "x" }, { name: "id", change: "new" }] }] }))
  for (const want of ["users.gone が元の図 V-1 にありません", "型(type)を書いてください", "users.id は元の図 V-1 にもあります"])
    if (!bad.errors.some((e) => e.message.includes(want))) fail(`base の図の誤った差を check が知らせない(${want})`)
  if (!validate(staged({ base: "V-2", tables: [] })).errors.some((e) => e.message.includes("輪になっています"))) fail("自分を元にする図(base)を check が知らせない")
  if (!validate(staged({ base: "V-9", tables: [] })).errors.some((e) => e.message.includes('"V-9" が views にありません'))) fail("ない図を元にする図(base)を check が知らせない")
}

// 書き手が繰り返し困った所: 地の文の字数、ID の名前空間、チップだけの部品、グラフの空のセル
{
  const fail = (m) => failures.push(`[書き手] ${m}`)
  const base = { feature: { id: "x", title: "x" } }
  // 地の文の字数は囲みの外の空白以外の字だけ。check の注意と成功の行で同じ数え方
  const doc = "## 題\n\nあいう えお\n\n```chart\nt | A\n1 | 1\n2 | 2\n```\n\n| a | b |\n|---|---|\n| c | d |\n"
  const want = "##題あいうえお|a|b||---|---||c|d|".length
  if (docProse(doc) !== want) fail(`地の文の字数の数え方が違う(${docProse(doc)} 字。囲みの外の空白以外は ${want} 字)`)
  // 地の文は、全体から表・チェックリスト・囲み・インラインのコードを除く(型の必須の部品だけで目安を超えないように)
  const body = "あい `cmd`\n\n- [ ] う\n- [x] え\n\n> [!WARNING] 見出し\n> お\n\nか\n\n| a | b |\n|---|---|\n"
  if (docBodyProse(body) !== 3) fail(`地の文(表・チェックリスト・囲み・コードを除く)の字数が違う(${docBodyProse(body)} 字。あい・か の 3 字)`)
  // トレースの子の区間が親の範囲を超えたら知らせる(材料の読み違い)。親の中に収まる子と、根を2つ並べた比べは知らせない
  const traceWarn = (t) =>
    validate({ ...base, doc: "```trace\n" + t + "\n```\n" })
      .warnings.filter((w) => w.message.includes("親の"))
      .map((w) => `${w.path} ${w.message}`)
  const over = traceWarn("普通の日 | 0 | 158min\n  集計 | 0 | 100min\n  書き出し | 150min | 12min")
  if (over.length !== 1 || !over[0].startsWith("文書 4 行目") || !over[0].includes('"書き出し"'))
    fail(`親の範囲を超えるトレースの子を check が知らせない(${over.join(" / ") || "なし"})`)
  if (traceWarn("直す前 | 0 | 4200\n  DB | 100 | 4000\n直した後 | 0 | 380\n  DB | 100 | 200").length) fail("親の中に収まるトレースの子(根が2つ)を、範囲を超えると知らせる")
  const many = "あ".repeat(2501)
  if (!validate({ ...base, doc: many }).warnings.some((w) => w.message.includes(`${docProse(many)} 字`))) fail("地の文が目安を超えても、check が同じ字数で知らせない")
  // 部品・テーブルなどの ID は1つの名前空間。重なったら、そのことを言うエラーにする
  const dup = validate({
    ...base,
    doc: "x",
    components: [{ id: "orders", name: "注文", kind: "db" }],
    data: { tables: [{ store: "orders", name: "orders", columns: [{ name: "id", type: "TEXT" }] }] },
  })
  if (!dup.errors.some((e) => e.message.includes("同じ名前空間")))
    fail(`部品とテーブルの名前が重なったエラーが、同じ名前空間だと言わない(${dup.errors.map((e) => e.message).join(" / ")})`)
  // チップで名指しした要素は、部品でもほかの要素でも、どこにも描かれていなければ同じく知らせる。部品はどこかの図に描かれていれば足りる
  const comps = {
    components: [
      { id: "web", name: "Web", kind: "worker" },
      { id: "logs", name: "ログ", kind: "monitor" },
    ],
    connections: [{ from: "web", to: "logs" }],
    impacts: [{ id: "I-1", when: "a", then: "b" }],
  }
  const chipOnly = (d, extra = {}) =>
    validate({ ...base, ...comps, ...extra, doc: d })
      .warnings.filter((w) => w.message.includes("名前が出るだけ"))
      .map((w) => w.path)
  if (chipOnly("[[logs]] と [[I-1]]").join() !== "components.1,impacts.0") fail(`チップだけの部品と影響を、そろって知らせない(${chipOnly("[[logs]] と [[I-1]]").join() || "なし"})`)
  if (chipOnly("[[logs]]\n\n```devview web\n```\n\n```devview I-1\n```").length) fail("構成図(強調付き)に描かれた部品を、チップだけと知らせる")
  const flow = { flows: [{ id: "F-1", title: "f", participants: ["web", "logs"], steps: [{ from: "web", to: "logs", label: "書く" }] }] }
  if (chipOnly("[[logs]]\n\n```devview F-1 I-1\n```", flow).length) fail("置いたフローの手順図に描かれた部品を、チップだけと知らせる")
  // 種類の名前を1つだけ書いた囲みは一覧になるので、同じ id の要素があれば、その要素は出ないと知らせる(id を並べた囲みは構成図なので知らせない)
  const kindIds = (d) =>
    validate({ ...base, doc: d, components: [{ id: "api", name: "API", kind: "worker" }] }).warnings.filter((w) => w.message.includes("種類の名前として読まれ"))
  if (kindIds("```devview api\n```").length !== 1 || !kindIds("```devview api\n```")[0].message.includes("api-server"))
    fail("部品の id と同じ種類の名前を1つだけ書いた囲みを、check が書き換える名前の例つきで知らせない")
  if (kindIds("```devview api web\n```\n\n```devview components\n```").length) fail("id を並べた囲みまで、種類の名前と重なると知らせる")
  // グラフの空のセルは値なし(線を切る)で、注意しない。「-」も同じ。空でない読めないセルは知らせる
  const [gap] = parseDoc("```chart\n月 | 売上 | 売上(見込み)\n1 | 5 |\n2 | 6 | 6\n3 | - | 7\n4 | | 8\n```")
  if (gap.type !== "chart") throw new Error("chart として読めない")
  if (gap.bad.length || JSON.stringify(gap.chart.rows.map((r) => r.values)) !== "[[5,null],[6,6],[null,7],[null,8]]")
    fail(`グラフの空のセルが値なしに読まれない(${JSON.stringify(gap.chart.rows.map((r) => r.values))}・読めない行 ${gap.bad})`)
  if (!validate({ ...base, doc: "```chart\nt | A | B\n1 | 1 | x\n2 | 2 | 3\n```" }).warnings.some((w) => w.message.includes("数として読めません")))
    fail("空でない読めないセルを、ほかのセルに値があると check が知らせない")
}

// 11周目の書き手が困った所: 要素を指す欄の列の指し方、しきい値の系列の省き方、時刻でない横軸、.devview/ の中での check
{
  const fail = (m) => failures.push(`[書き手11] ${m}`)
  const base = {
    feature: { id: "x", title: "x" },
    components: [{ id: "db", name: "DB", kind: "db" }],
    data: {
      tables: [
        {
          store: "db",
          name: "users",
          columns: [
            { name: "id", type: "TEXT" },
            { name: "deleted_at", type: "TIMESTAMP", change: "new" },
          ],
        },
      ],
    },
    doc: "```devview users D-1 Q-1 I-1\n```",
  }
  // 判断・未決事項・影響は、どれも要素の ID と同じく「テーブル名.列名」(新規の列も)を受け、ない列は同じ言い方のエラーにする
  const targets = (t) => ({
    decisions: [{ id: "D-1", title: "t", targets: [t] }],
    questions: [{ id: "Q-1", text: "q", target: t }],
    impacts: [{ id: "I-1", when: "a", then: "b", targets: [t] }],
  })
  const okCol = validate({ ...base, ...targets("users.deleted_at") })
  if (okCol.errors.length) fail(`判断・未決事項・影響の対象に書いた「テーブル名.列名」を check が受けない(${okCol.errors.map((e) => `${e.path} ${e.message}`).join(" / ")})`)
  const noCol = validate({ ...base, ...targets("users.nothing") }).errors.filter((e) => e.message.includes("「テーブル名.列名」"))
  if (noCol.map((e) => e.path).join() !== "decisions.0.targets.0,impacts.0.targets.0,questions.0.target")
    fail(`ない列を指した判断・未決事項・影響を、同じ言い方で知らせない(${noCol.map((e) => e.path).join() || "なし"})`)
  // 照合は要素ごと、ストーリーの refs はフロー・API・部品なので、列やテーブルを書いたら書く場所を案内する
  const review = validate({ ...base, review: { items: [{ target: "users.deleted_at", status: "ok" }] } }).errors.find((e) => e.path === "review.items.0.target")
  if (!review?.message.includes('テーブル "users"')) fail(`照合の対象に列を書いたとき、テーブルに付けるよう案内しない(${review?.message})`)
  const story = validate({ ...base, stories: [{ id: "US-1", who: "a", want: "b", refs: ["users"] }] }).errors.find((e) => e.path === "stories.0.refs.0")
  if (!story?.message.includes("[[users]]")) fail(`ストーリーの refs にテーブルを書いたとき、文の [[ ]] で書くよう案内しない(${story?.message})`)
  // しきい値の系列は、末尾の単位と「(見込み)」を省いても当たる。見込みを書けば見込みの系列に、省いて複数に当たれば候補を知らせる
  const head = "t | 売上(万円) | 売上(見込み)(万円) | 費用(万円)\n1 | 1 | | 1\n2 | 2 | 2 | 1\n"
  const limitWarn = (limit) =>
    validate({ feature: { id: "x", title: "x" }, doc: "```chart\n" + head + limit + "\n```" })
      .warnings.map((w) => w.message)
      .join(" / ")
  for (const name of ["売上", "売上(万円)", "売上(見込み)", "売上(見込み)(万円)", "費用"])
    if (limitWarn(`= 1 | x | ${name}`)) fail(`しきい値の系列 "${name}" が見出しに当たらない(${limitWarn(`= 1 | x | ${name}`)})`)
  const forecast = parseDoc("```chart\n" + head + "```")[0]
  if (forecast.type !== "chart" || limitSeries(forecast.chart, "売上(見込み)") !== 1) fail("しきい値の系列「売上(見込み)」が、見込みの系列に当たらない")
  const twin = validate({ feature: { id: "x", title: "x" }, doc: "```chart\nt | 遅延(ms) | 遅延(秒)\n1 | 1 | 1\n2 | 2 | 2\n= 1 | x | 遅延\n```" })
    .warnings.map((w) => w.message)
    .join(" / ")
  if (!twin.includes("遅延(ms) / 遅延(秒) に当たります")) fail(`単位を省いて複数の系列に当たるしきい値を、候補つきで知らせない(${twin || "なし"})`)
  // 段階を横軸にしたグラフは、書いた順に等間隔(時間の軸にしない)。Date.parse が「1%」を日付に読むので、そこに任せない。
  // 台数(「1台」「2台」「4台」)は数の軸として間隔どおり(chartAxisKind の確かめを参照)
  for (const xs of [
    ["社内", "1%", "10%"],
    ["1%", "2%", "3%", "10%"],
  ]) {
    const [g] = parseDoc("```chart\n段階 | A\n" + xs.map((x, i) => `${x} | ${i}`).join("\n") + "\n```")
    if (g.type !== "chart") throw new Error("chart として読めない")
    if (chartTimes(g.chart)) fail(`時刻でない横軸 ${xs.join(" / ")} が時間の軸に読まれる(等間隔の文字の軸にならない)`)
  }
  // ID の重なりは、どの種類のどこと重なったかを両方とも言う(図・クラス図・注目点も同じ名前空間)
  const dupView = validate({ ...base, doc: "x", components: [{ id: "api", name: "API", kind: "worker" }], views: [{ id: "api", title: "v" }] }).errors.find(
    (e) => e.path === "views.0.id",
  )
  if (!dupView || !/コンポーネント\(components\.0\.id\)/.test(dupView.message) || !/図\(views\)\(views\.0\.id\)/.test(dupView.message))
    fail(`コンポーネントと図の ID の重なりで、重なった両方の場所を言わない(${dupView?.message})`)
  const dupFocus = validate({
    ...base,
    doc: "x",
    components: [{ id: "R-1", name: "R", kind: "worker" }],
    review: { focus: [{ id: "R-1", title: "t", aspect: "ux" }] },
  }).errors.find((e) => e.path === "review.focus.0.id")
  if (!dupFocus?.message.includes("components.0.id")) fail(`注目点と部品の ID の重なりで、相手の場所を言わない(${dupFocus?.message})`)
  // 状態遷移図に結んだ列(column:)の値と図の状態のずれ: 図にない値・列にない状態は注意、ない列はエラー、値のない列は values を書くよう注意
  const stTable = (values = undefined) => ({
    components: [{ id: "db", name: "DB", kind: "db" }],
    data: { tables: [{ store: "db", name: "orders", columns: [{ name: "status", type: "TEXT", ...(values ? { values } : {}) }] }] },
  })
  const stDoc = (col) => "```devview orders\n```\n\n```states\ncolumn: " + col + "\npending -> paid: 支払い\npaid -> shiped: 発送\n```"
  const [stBlock] = parseDoc(stDoc("orders.status")).filter((b) => b.type === "states")
  if (stBlock?.column !== "orders.status" || stBlock.bad.length || stBlock.edges.length !== 2)
    fail(`状態遷移図の column: の行が、遷移の行と分けて読まれない(${JSON.stringify(stBlock)})`)
  const stWarn = validate({ ...base, ...stTable(["pending", "paid", "shipped"]), doc: stDoc("orders.status") })
    .warnings.map((w) => w.message)
    .join(" / ")
  if (!/値 shipped が状態遷移図にありません/.test(stWarn) || !/状態 shiped が列 orders\.status の values にありません/.test(stWarn))
    fail(`列の値と状態遷移図の状態のずれを check が両方とも知らせない(${stWarn})`)
  if (validate({ ...base, ...stTable(["pending", "paid", "shiped"]), doc: stDoc("orders.status") }).warnings.some((w) => w.message.includes("状態遷移図")))
    fail("列の値と状態遷移図の状態が揃っているのに、check がずれを知らせる")
  // 始まり・終わりの印 [*] は状態として数えない(列の値と照らさない)。[*] -> [*] は書けない
  if (
    validate({
      ...base,
      ...stTable(["pending", "paid", "shiped"]),
      doc: stDoc("orders.status").replace("pending -> paid", "[*] -> pending\npending -> paid").replace("発送\n```", "発送\nshiped -> [*]\n```"),
    }).warnings.some((w) => w.message.includes("状態遷移図"))
  )
    fail("状態遷移図の始まり・終わりの印 [*] を、列の値と照らす状態として数える")
  if (!validate({ ...base, doc: "```states\n[*] -> [*]\n```" }).errors.some((e) => e.message.includes("[*] -> [*]"))) fail("「[*] -> [*]」を check がエラーにしない")
  if (!validate({ ...base, ...stTable(["pending"]), doc: stDoc("orders.nothing") }).errors.some((e) => e.message.includes("column: orders.nothing")))
    fail("状態遷移図の column: のない列を check がエラーにしない")
  if (!validate({ ...base, ...stTable(), doc: stDoc("orders.status") }).warnings.some((w) => w.message.includes("values")))
    fail("値(values)のない列を結んだ状態遷移図で、check が values を書くよう知らせない")
}

// check: 注目点の対象は「テーブル名.列名」も受ける。すべてのメソッドは ANY(* でも同じ)。エラーに change と headers を書ける。
// 索引の列はそのテーブルの列で、降順は「列名 DESC」
{
  const fail = (m) => failures.push(`[order-history] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/order-history.json"), "utf8"))
  const doc = splitTitle(readFileSync(join(root, "scripts/fixtures/order-history.md"), "utf8")).body
  const clean = validate({ ...spec, doc })
  if (!clean.ok || clean.warnings.length) fail(`見本が check を注意なしで通らない(${[...clean.errors, ...clean.warnings].map((w) => `${w.path} ${w.message}`).join(" / ")})`)
  if (clean.spec?.endpoints.find((e) => e.id === "E-2")?.method !== "ANY") fail("method の * が ANY に読まれない")
  if (clean.spec?.endpoints.find((e) => e.id === "E-2")?.errors[0].headers[0]?.name !== "Retry-After") fail("エラーの headers が読まれない")
  const bad = structuredClone(spec)
  bad.review.focus[0].targets.push("orders.nothing")
  if (!validate({ ...bad, doc }).errors.some((e) => e.path === "review.focus.0.targets.2")) fail("注目点の対象のない列を check が知らせない")
  const idx = structuredClone(spec)
  idx.data.tables[0].indexes[0].columns.push("nothing DESC")
  if (!validate({ ...idx, doc }).errors.some((e) => e.path === "data.tables.0.indexes.0.columns" && e.message.includes('"nothing"')))
    fail("索引のない列を check が知らせない(DESC を除いた列名で照らす)")
}

// check: 削除する部品をレビューで未実装(missing)にしたら注意する(構成図ではこの印を出さないので、書き手に直してもらう)
{
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/gateway.json"), "utf8"))
  const doc = `${readFileSync(join(root, "scripts/fixtures/gateway.md"), "utf8")}\n## レビュー\n\n\`\`\`devview review\n\`\`\`\n`
  const warned = (status) =>
    validate({ ...spec, doc, review: { items: [{ target: "legacy", status, note: "残っている" }] } }).warnings.some((w) => w.path === "review.items.0.status")
  if (!warned("missing")) failures.push("[gateway] 削除する部品をレビューで未実装にしても、check が注意しない")
  if (warned("diff")) failures.push("[gateway] 削除する部品のレビューが diff でも、check が未実装の注意を出す")
}

// check: 箱と線の図。図の中の id で線の両端・集約を照らす
{
  const fail = (m) => failures.push(`[box-diagrams] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/box-diagrams.json"), "utf8"))
  const doc = splitTitle(readFileSync(join(root, "scripts/fixtures/box-diagrams.md"), "utf8")).body
  const clean = validate({ ...spec, doc })
  if (!clean.ok || clean.warnings.length) fail(`見本が check を注意なしで通らない(${[...clean.errors, ...clean.warnings].map((w) => `${w.path} ${w.message}`).join(" / ")})`)
  const errs = (edit) => {
    const x = structuredClone(spec)
    edit(x)
    return validate({ ...x, doc }).errors.map((e) => e.path)
  }
  const cases: [string, (input: typeof spec) => void, string][] = [
    ["models.0.relations.0.to", (x) => (x.models[0].relations[0].to = "Nothing"), "関係の先にない箱"],
    ["models.0.boxes.1.in", (x) => (x.models[0].boxes[1].in = "PaymentGateway"), "集約ルートでない箱を指す in"],
  ]
  for (const [path, edit, what] of cases) if (!errs(edit).some((p) => p.startsWith(path.split(".").slice(0, 2).join(".")))) fail(`${what}を check が知らせない`)
}

// check の頑丈さ: 書き間違い・ふつうでない入力でも落ちず、誤りはその所の1件だけを、直し方と書いた行の番号つきで知らせる(独立レビューの指摘)
{
  const fail = (m) => failures.push(`[check-robust] ${m}`)
  const feature = { id: "x", title: "x" }
  const at = (doc, path) => doc.split("\n")[Number(/^文書 (\d+) 行目$/.exec(path)?.[1]) - 1] ?? ""
  const safe = (label, raw) => {
    try {
      return validate(raw)
    } catch (e) {
      fail(`${label} で check が落ちる(${e.message})`)
      return { ok: false, errors: [], warnings: [] }
    }
  }
  // スキーマの誤り1つ(前処理のある kind・method・attach も)は、その所の1件だけ。仮の値で埋めて続け、別の所に偽の参照切れを出さず、後ろの本物の誤りも消さない
  const typos = {
    "components.0.kind": (s) => (s.components[0].kind = "wrker"),
    "endpoints.0.method": (s) => (s.endpoints[0].method = "GTE"),
    "flows.0.steps.0.attach": (s) => (s.flows[0].steps[0].attach = 5),
    "components.1.kind": (s) => delete s.components[1].kind,
  }
  for (const [path, edit] of Object.entries(typos)) {
    const s = {
      feature,
      components: [
        { id: "a", name: "a", kind: "worker" },
        { id: "b", name: "b", kind: "db" },
      ],
      connections: [
        { from: "a", to: "b" },
        { from: "a", to: "zz" },
      ],
      endpoints: [{ id: "E-1", method: "GET", path: "/", component: "a", response: { status: "200" } }],
      flows: [{ id: "F-1", title: "f", participants: ["a", "b"], steps: [{ from: "a", to: "b", label: "x" }] }],
      decisions: [{ id: "D-1", title: "t", targets: ["E-1", "F-1", "b"] }],
    }
    edit(s)
    const got = safe(path, s)
      .errors.map((e) => e.path)
      .sort()
      .join()
    if (got !== [path, "connections.1.to"].sort().join()) fail(`${path} の書き間違いで、誤りがその所と本物の参照切れ(connections.1.to)だけにならない(${got})`)
  }
  if (!safe("kind なし", { feature, components: [{ id: "a", name: "a" }] }).errors.some((e) => e.path === "components.0.kind" && e.message.includes("がありません")))
    fail("kind を書き忘れた部品に「がありません」と言わない")
  // 書き手の語で引く表は、Object の持ち物の名前(toString など)を「ある」と読まない
  for (const w of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    const r = safe(w, {
      feature,
      zones: [{ id: "z", name: "z", service: w }],
      components: [
        { id: "a", name: "a", kind: "worker", service: w },
        { id: "b", name: "b", kind: "worker", service: `${w}/x` },
      ],
      doc: [
        "```devview " + w,
        "```",
        "```gantt",
        `A | 2026-12-01 | 3d | | ${w}`,
        "```",
        "```chart",
        "t | A",
        "1 | 1",
        "2 | 2",
        `= 1 | x | | ${w}`,
        "```",
        "![画面](a." + w + ")",
      ].join("\n"),
    })
    const said = [...r.errors, ...r.warnings].map((x) => `${x.path} ${x.message}`).join("\n")
    for (const [where, word] of [
      ["文書 1 行目", `"${w}"`],
      ["zones.0.service", "知りません"],
      ["components.0.service", "知りません"],
      ["components.1.service", "知りません"],
      ["文書 4 行目", "読めません"],
      ["文書 10 行目", "危険な側"],
      ["文書 12 行目", "貼れない形式"],
    ])
      if (!said.split("\n").some((l) => l.startsWith(`${where} `) && l.includes(word))) fail(`"${w}" を書いた ${where} を、check が知らない語として知らせない`)
    if (safe(`kind ${w}`, { feature, components: [{ id: "a", name: "a", kind: w }] }).ok) fail(`kind に "${w}" を書いても check が通る`)
  }
  // その場の構成図の中身がオブジェクトでなくても落ちず、その囲みの行で知らせる。綴りを誤った項目は注意する
  for (const body of ["null", "[]", "1", '{"components": 1}', '{"components": [null, 1]}'])
    if (!safe(`構成図 ${body}`, { feature, doc: "x\n```devview\n" + body + "\n```" }).errors.some((e) => e.path === "文書 2 行目"))
      fail(`その場の構成図の中身 ${body} を check がその囲みの行で知らせない`)
  if (
    !safe("構成図の綴り", { feature, doc: 'x\n```devview\n{"components": [{"id": "a", "name": "a", "kind": "worker", "zoen": "z"}]}\n```' }).warnings.some(
      (w) => w.path === "文書 2 行目" && w.message.includes("zoen"),
    )
  )
    fail("その場の構成図の綴りを誤った項目を check が知らせない")
  // 項目の重なりは置き場所(in)ごと。索引の変更前(before.columns)は改名前の列名でも書ける
  const fields = (request) =>
    safe("項目", {
      feature,
      components: [{ id: "a", name: "a", kind: "worker" }],
      endpoints: [{ id: "E-1", method: "PUT", path: "/:id", component: "a", request, response: { status: "200" } }],
    }).errors.filter((e) => e.path.startsWith("endpoints.0.request"))
  if (
    fields([
      { name: "id", in: "path", type: "string" },
      { name: "id", type: "string" },
    ]).length
  )
    fail("path の id と body の id を、check が重なりとして知らせる")
  if (
    !fields([
      { name: "id", type: "string" },
      { name: "id", in: "body", type: "string" },
    ]).length
  )
    fail("body の同じ名前の項目を、check が重なりとして知らせない")
  const idx = {
    feature,
    components: [{ id: "db", name: "db", kind: "db" }],
    data: {
      tables: [
        {
          store: "db",
          name: "t",
          columns: [{ name: "role", type: "TEXT", change: "modified", renamedFrom: "is_admin" }],
          indexes: [{ columns: ["role"], change: "modified", before: { columns: ["is_admin"] } }],
        },
      ],
    },
  }
  if (safe("索引", idx).errors.length)
    fail(
      `索引の変更前の列を改名前の名前で書くと、check が誤りにする(${safe("索引", idx)
        .errors.map((e) => e.message)
        .join(" / ")})`,
    )
  // 知らせる行は、その書き間違いのある行(空の行を挟んでも・長い段落の途中でも・囲みの中の表でも・比較の中でも)
  const doc = [
    "```stats",
    "",
    "12件 |",
    "",
    "3% | 失敗 | | great",
    "```",
    "段落の1行目",
    "2行目",
    "3行目 [[nope]] と [ここ](#nowhere)",
    "",
    "```timeline",
    "09:00|検知|鳴る",
    "| 時刻のない行",
    "```",
    "```chart",
    "t | A",
    "1 | 1 | 9",
    "2 | Infinity",
    "3 | 0x10",
    "4 | 1e3",
    "```",
    "> [!NOTE]",
    "> | 項目 | 件数 |",
    "> |---|---|",
    "> | a | 1 |",
    "> | b | 2 |",
    "> | 合計 | 4 |",
    "````compare 前 | 後",
    "[比較の中](#nowhere2)",
    "---",
    "手順 9 を見る",
    "````",
  ].join("\n")
  const r = safe("行の番号", {
    feature,
    components: [{ id: "a", name: "a", kind: "worker" }],
    flows: [{ id: "F-1", title: "f", participants: ["a"], steps: [{ from: "a", to: "a", label: "x" }] }],
    doc,
  })
  const said = [...r.errors, ...r.warnings]
  for (const [text, word] of [
    ["12件 |", "説明まで"],
    ["great", "great"],
    ["[[nope]]", "[[nope]]"],
    ["#nowhere)", '#nowhere"'],
    ["| 時刻のない行", "時刻がありません"],
    ["1 | 1 | 9", "系列"],
    ["2 | Infinity", "数として読めません"],
    ["3 | 0x10", "数として読めません"],
    ["4 | 1e3", "数として読めません"],
    ["> | 項目", "合計"],
    ["#nowhere2", "#nowhere2"],
    ["手順 9", "手順 9"],
  ])
    if (!said.some((x) => x.message.includes(word) && at(doc, x.path).includes(text)))
      fail(
        `「${text}」の書き間違いを、check がその行の番号で知らせない(${
          said
            .filter((x) => x.message.includes(word))
            .map((x) => x.path)
            .join(", ") || "知らせない"
        })`,
      )
  const [tl] = parseDoc("```timeline\n09:00|検知|鳴る\n```")
  if (tl.type !== "timeline") throw new Error("timeline として読めない")
  if (tl.items[0].at !== "09:00" || tl.items[0].phase !== "検知" || tl.items[0].text !== "鳴る") fail(`時系列の | の前後に空白がない行を読めない(${JSON.stringify(tl.items[0])})`)
  const [pipe] = parseDoc("```timeline\n09:10 `kubectl logs x|grep err` で確かめる\n09:20 | 対処 | `a|b` を戻す\n```")
  if (pipe.type !== "timeline") throw new Error("timeline として読めない")
  if (pipe.items[0].at !== "09:10" || pipe.items[0].text !== "`kubectl logs x|grep err` で確かめる" || pipe.items[1].phase !== "対処" || pipe.items[1].text !== "`a|b` を戻す")
    fail(`時系列の \`コード\` の中の | を区切りに読む(${JSON.stringify(pipe.items)})`)
  // 囲みの閉じは、開きと同じ数以上の ` だけの行。言語を書いた行は中身。閉じのない囲みは、どの言語でも知らせる
  const [md, after] = parseDoc("````md\n```ts\nx\n```\n````\n後ろ")
  if (md?.type !== "code" || md.text !== "```ts\nx\n```" || after?.type !== "md") fail("```md の見本の中の ```ts の行で、外の囲みが閉じる")
  for (const lang of ["ts", "md", "chart", "devview", "compare a | b", "replies", "gantt", ""])
    if (!safe(`閉じのない ${lang}`, { feature, doc: "前\n```" + lang + "\nx" }).errors.some((e) => e.path === "文書 2 行目" && e.message.includes("閉じの行がありません")))
      fail(`閉じのない \`\`\`${lang} を check が知らせない`)
  for (const f of [
    "catalog/parts.md",
    ...readdirSync(join(root, "examples"))
      .filter((x) => x.endsWith(".md"))
      .map((x) => `examples/${x}`),
  ])
    if (allBlocks(parseDoc(readFileSync(join(root, f), "utf8"))).some((b) => b.unclosed)) fail(`${f} に閉じのない囲みがある(囲みの閉じの読み方が変わった)`)
  // ガントの今日の行は、語の後ろに | か空白がある行だけ
  const [g] = parseDoc("```gantt\n今日のデプロイ | 2026-12-01 | 3d\n今日 | 2026-12-10\n```")
  if (g.type !== "gantt") throw new Error("gantt として読めない")
  if (g.gantt.today !== "2026-12-10" || g.gantt.tasks[0]?.name !== "今日のデプロイ") fail(`「今日のデプロイ」の作業を今日の行に読む(${JSON.stringify(g.gantt)})`)
  // 以前の外部キーの書き方(key: → 参照先)でつながったテーブルも、ER 図にまとめる
  const fk = {
    feature,
    components: [{ id: "db", name: "db", kind: "db" }],
    data: {
      tables: [
        { store: "db", name: "users", columns: [{ name: "id", type: "TEXT", key: "PK" }] },
        { store: "db", name: "orders", columns: [{ name: "user_id", type: "TEXT", key: "→ users.id" }] },
      ],
    },
  }
  const fkSpec = safe("外部キー", fk).spec
  if (fkSpec && embedGroups(fkSpec, ["users", "orders"])[0]?.kind !== "er") fail("key に「→ 参照先」と書いた外部キーのテーブルを ER 図にまとめない")
  // 参照切れは、何を・どこに書くかと、書ける ID の候補(似た名前から)を添える
  const ref = safe("参照切れ", {
    feature,
    components: [
      { id: "api", name: "api", kind: "worker" },
      { id: "db", name: "db", kind: "db" },
    ],
    connections: [{ from: "ap", to: "db" }],
  }).errors.find((e) => e.path === "connections.0.from")
  if (!ref?.message.includes('書けるのは "api"')) fail(`参照切れに書ける ID の候補を添えない(${ref?.message})`)
  // 本物の .env の差分に値が見えていたら、公開を止めるエラー(export の書き方も)。伏せた値は通す
  const env = (line) => safe(".env", { feature, doc: "```diff .env:1\n@@ -1 +1 @@\n" + line + "\n```" }).errors.filter((e) => e.message.includes("値が見えています")).length
  if (!env("+export TOKEN=abc123") || !env("+TOKEN=abc123")) fail("本物の .env の差分に見えている値を、check がエラーにしない")
  if (env("+TOKEN=xxx") || env("+export TOKEN=***")) fail("伏せた .env の値まで check がエラーにする")
  // エラーは秘密らしい名前の、変えた行の伏せていない値だけ。文脈の行や秘密でない名前(PORT など)は正しい文書を止めない
  if (env("+API_KEY=xxx") || env('+API_KEY="xxx"') || env("+API_KEY=<redacted>") || env("+API_KEY=${API_KEY}")) fail("伏せた形の .env の値まで check がエラーにする")
  if (!env("+API_KEY=sk-abc123")) fail("+API_KEY=sk-abc123 を check がエラーにしない")
  if (env(" PORT=3000") || env("+PORT=3000")) fail("秘密でない .env の値(PORT=3000)を check がエラーにする")
  const envPath = safe(".env", { feature, doc: "```diff .env:1\n@@ -1 +1 @@\n+PORT=3000\n```" }).warnings.find((w) => w.message.includes("値が見えています"))?.path
  if (!envPath || envPath.endsWith(".diff")) fail(`秘密でない .env の値の注意の場所が文書の行でない(${envPath})`)
  // レビューへの対応の > の引用はレビューした人の言葉で書き手が直せないので、文の確かめ(リンクの行き先)では見ない。対応の文は確かめる
  const replyLinks = safe("引用のリンク", {
    feature,
    doc: "```replies\n直した | alice\n> [ここ](#quoted-x) を直してください\n[直した所](#reply-x) を見てください\n```",
  }).warnings.map((w) => w.message)
  if (replyLinks.some((m) => m.includes('"#quoted-x"'))) fail("レビューへの対応の > の引用の中のリンクまで、行き先を check が確かめる")
  if (!replyLinks.some((m) => m.includes('"#reply-x"'))) fail("レビューへの対応の文のリンクの行き先を check が確かめない")
}

// 外へのリンクのアイコンを取る決まり(手元のアドレスへ行かない・種類と大きさ・キャッシュ・時間の上限)
await linkIconUnitChecks(failures, dir)

// 埋め込みの枠。claude.ai のアーティファクトがどちらで開くかは決まっていないので両方試す
const frames = {
  top: null,
  "frame(same-origin)": "allow-scripts allow-same-origin allow-popups",
  "frame(opaque)": "allow-scripts",
}
for (const [name, sandbox] of Object.entries(frames))
  if (sandbox)
    writeFileSync(
      join(dir, `${name}.html`),
      `<!doctype html><body style="margin:0"><iframe src="smoke.html" sandbox="${sandbox}" style="border:0;width:100vw;height:100vh"></iframe>`,
    )

// file:// ではサンドボックスの枠でハッシュの書き換えまで止められるので、アーティファクトと同じく http で配る
// 1ページ数 MB の HTML を要求のたびに JS に読み込まず、ファイルから直接送る。
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const name = decodeURIComponent(new URL(req.url).pathname.slice(1))
    const file = Bun.file(join(dir, name))
    if (!name.endsWith(".html") || basename(name) !== name || !(await file.exists())) return new Response(null, { status: 204 })
    return new Response(file)
  },
})
const base = server.url.href

// CLI は全材料を一度に書き出す。単独の文書は共有リンクと同じ ?doc= で開く。
const fixtureUrl = (file: string) => base + "smoke.html?doc=" + encodeURIComponent(docId(join(root, "scripts/fixtures", file.replace(/\.html$/, ".json"))))
const browser = await browserLaunch

// 広い画面と目次の開閉で列幅が変わる画面: 本文の列は画面の中央(目次の入る空きがなければ左へ寄る)、目次は列の左の縁のすぐ外。
// 文も部品も、左右の端を列の端に揃える(はみ出しも、中身の幅での縮みもない)。差分とコードだけは、列の外の空きへ広げてよい(wideOk)
const checkWidth = async (width: number) => {
  const tag = `[幅 ${width}]`
  const ctx = await browser.newContext({
    viewport: { width, height: Math.round(width * 0.5625) },
    reducedMotion: "reduce",
  })
  const page = await ctx.newPage()
  await page.goto(base + "smoke.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page
    .locator('main [data-block="arch"] .react-flow__node')
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const measure = () =>
    page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect()
      const col = box(document.querySelector("[data-column]"))
      const tocEl = document.querySelector('nav[aria-label="目次"]')
      const toc = tocEl && (tocEl as HTMLElement).offsetParent ? box(tocEl) : null
      const paras = [...document.querySelectorAll("main article > p")].map(box)
      // 部品の見える枠: 枠そのものの部品(コード・時系列)は自身、埋め込みはカード、ほかは包みの最初の子。囲みと表も
      const frames = [...document.querySelectorAll("main article > [data-block]")].flatMap((e) =>
        e.tagName === "PRE" || e.tagName === "OL"
          ? [e]
          : (e as HTMLElement).dataset.block === "embed"
            ? [...e.querySelectorAll(":scope > [data-ref]")]
            : e.firstElementChild
              ? [e.querySelector(":scope > [data-wide] > *") ?? e.firstElementChild]
              : [],
      )
      const parts = [...frames, ...document.querySelectorAll("main article > [data-alert], main article > [data-table]")].map((e) => {
        const r = box(e)
        const b = e.closest("[data-block]")
        return { name: (b as HTMLElement)?.dataset.block ?? ((e as HTMLElement).dataset.alert !== undefined ? "囲み" : "表"), l: r.left, r: r.right }
      })
      const grid = document.querySelector("[data-doc-grid]")
      const gs = getComputedStyle(grid)
      const g = box(grid)
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      return {
        parts,
        vw: innerWidth,
        rem,
        gap: parseFloat(gs.columnGap),
        area: { l: g.left + parseFloat(gs.paddingLeft), r: g.right - parseFloat(gs.paddingRight) },
        col: { l: col.left, r: col.right, w: col.width },
        toc: toc && { l: toc.left, r: toc.right },
        paras: paras.map((r) => r.left),
      }
    })
  const m = await measure()
  const center = (m.col.l + m.col.r) / 2
  if (m.toc && (m.toc.l < 0 || m.toc.r > m.area.l)) failures.push(`${tag} 目次が左のサイドバーに収まらない`)
  const wideOk = (m, p) => (p.name === "diff" || p.name === "code") && p.l >= m.area.l - 1 && p.r <= m.area.r + 1 && p.l <= m.col.l + 1 && p.r >= m.col.r - 1
  const aligned = (m, tag) => {
    if (m.parts.length < 10) failures.push(`${tag} 幅を確かめる部品が見つからない(${m.parts.length} 個)`)
    for (const p of m.parts)
      if ((Math.abs(p.l - m.col.l) > 1 || Math.abs(p.r - m.col.r) > 1) && !wideOk(m, p))
        failures.push(`${tag} ${p.name} の左右の端が列と揃っていない(左 ${Math.round(p.l - m.col.l)}px・右 ${Math.round(p.r - m.col.r)}px)`)
    if (m.paras.some((l) => Math.abs(l - m.col.l) > 1)) failures.push(`${tag} 文の始まりが列の左端に揃っていない`)
  }
  aligned(m, tag)
  // どの幅でも、本文の図は縮図(列からはみ出さず全体が見え、横長の枠に大きく入る配置)
  for (const f of await thumbFaults(page)) failures.push(`${tag} ${f}`)
  // 列の端をドラッグすると左右対称に幅が変わり、ダブルクリックで元の幅に戻る
  if (width === 1920) {
    const h = await page.locator('[data-col-handle="left"]').boundingBox()
    if (!h) failures.push(`${tag} 本文の幅を変える取っ手がない`)
    else {
      // 幅を変えても、画面の縦の真ん中にある内容が動かない(読んでいた所が画面の外へ飛ばない)
      const mid = () =>
        page.evaluate(() => {
          const m = document.querySelector("main").getBoundingClientRect()
          const cy = m.top + m.height / 2
          if (!window.__mid) {
            const col = document.querySelector("[data-column]").getBoundingClientRect()
            // 真ん中の高さにかかる、いちばん背の低い段落・部品(図は中の配置が幅で組み変わるので、図の枠を単位にする)。
            // 真ん中が部品の間の余白に当たったときは、いちばん近い段落・部品を使う(図の枠の高さが変わると、どこに当たるかが変わる)
            const cands = [...document.querySelectorAll("[data-column] article :is(p, li, h2, h3, pre, table, .react-flow, [data-block])")]
              .filter((e) => !e.parentElement.closest(".react-flow"))
              .filter((e) => {
                const r = e.getBoundingClientRect()
                return r.height > 0 && r.left >= col.left - 1
              })
            const dist = (e) => {
              const r = e.getBoundingClientRect()
              return r.top <= cy && cy < r.bottom ? 0 : Math.min(Math.abs(r.top - cy), Math.abs(r.bottom - cy))
            }
            const el = cands.sort((a, b) => dist(a) - dist(b) || a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
            if (!el) return null
            const r = el.getBoundingClientRect()
            // 余白に当たったときは、その部品の端からの距離で見る(部品の高さが変わっても、端から余白の分だけ離れた所が留まる)
            window.__mid = dist(el) === 0 ? { el, ratio: (cy - r.top) / r.height, off: 0 } : r.top > cy ? { el, ratio: 0, off: cy - r.top } : { el, ratio: 1, off: cy - r.bottom }
          }
          const r = window.__mid.el.getBoundingClientRect()
          return r.top + window.__mid.ratio * r.height + window.__mid.off - cy
        })
      // 上の拡大でページが送られていても、画面の中の高さで掴む
      const y = Math.max(h.y, 0) + 200
      await page.evaluate(() => {
        delete window.__mid
      })
      await page.locator("main").evaluate((e) => (e.scrollTop = e.scrollHeight / 3))
      await settled(page, 150)
      const mid0 = await mid()
      await page.mouse.move(h.x + h.width / 2, y)
      await page.mouse.down()
      await page.mouse.move(h.x + h.width / 2 - 100, y, { steps: 5 })
      await page.mouse.up()
      const after = await page.locator("[data-column]").boundingBox()
      await settled(page, 300)
      const mid1 = await mid()
      if (mid0 === null) failures.push(`${tag} 画面の真ん中に本文が見つからない(幅を変えたときの位置を確かめられない)`)
      else if (Math.abs(mid1 - mid0) > 4) failures.push(`${tag} 列の幅を変えると、画面の真ん中にあった段落が ${Math.round(mid1 - mid0)}px 動く`)
      if (Math.abs(after.width - m.col.w - 200) > 8) failures.push(`${tag} 取っ手を 100px 動かしても列の幅が左右に 100px ずつ広がらない(${Math.round(after.width - m.col.w)}px)`)
      if (Math.abs(after.x + after.width / 2 - center) > 2) failures.push(`${tag} 幅を変えると列が中央からずれる`)
      // 目次は列の左の縁と一緒に、取っ手を動かした分だけ動く
      const toc1 = await page.locator('nav[aria-label="目次"]').boundingBox()
      if (m.toc && toc1 && Math.abs(toc1.x - m.toc.l + 100) > 2) failures.push(`${tag} 取っ手を 100px 動かしても、目次が一緒に 100px 動かない(${Math.round(toc1.x - m.toc.l)}px)`)
      // 列を広げても、本文の図は縮図の性質を保つ(列の幅に合わせて縮め直す)
      for (const f of await thumbFaults(page)) failures.push(`${tag} 列を広げたあと: ${f}`)
      await page.locator('[data-col-handle="left"]').dblclick()
      const reset = await page.locator("[data-column]").boundingBox()
      if (Math.abs(reset.width - m.col.w) > 1) failures.push(`${tag} ダブルクリックで元の幅に戻らない`)
      await settled(page, 300)
      const mid2 = await mid()
      if (mid0 !== null && Math.abs(mid2 - mid0) > 4) failures.push(`${tag} ダブルクリックで元の幅に戻すと、画面の真ん中にあった段落が ${Math.round(mid2 - mid0)}px 動く`)
      // 下端の近くで読んでいて広げると、中身が縮んでブラウザが位置を下端まで詰める。詰めた位置を「送られた先」と取り違えず、真ん中の段落へ戻す
      // (取り違えると 50px ほど動く。下端の近くは段落の選び方が keepCenter と少し違うので、普段より広く 20px まで見る)
      await page.evaluate(() => {
        delete window.__mid
      })
      await page.locator("main").evaluate((e) => (e.scrollTop = e.scrollHeight - e.clientHeight - 60))
      await settled(page, 150)
      const low0 = await mid()
      await page.mouse.move(h.x + h.width / 2, y)
      await page.mouse.down()
      await page.mouse.move(h.x + h.width / 2 - 100, y, { steps: 5 })
      await page.mouse.up()
      await settled(page, 300)
      const low1 = await mid()
      if (low0 !== null && Math.abs(low1 - low0) > 20) failures.push(`${tag} 下端の近くで列の幅を広げると、画面の真ん中にあった段落が ${Math.round(low1 - low0)}px 動く`)
      await page.locator('[data-col-handle="left"]').dblclick()
      await settled(page, 300)
    }
    // ER図の変更前後: 列の変わった photos の箱だけが左右に分かれる。削除した列は左(変更前)だけにあり、右の同じ行は空き行。変更した列は両側に並び、変わった語だけを強調する
    const sd = page
      .locator('main [data-block="er"]')
      .filter({ has: page.locator("[data-cell]") })
      .first()
    if (await sd.locator('[data-copy="users"] [data-cell]').count()) failures.push(`${tag} ER図の変更前後で、変わっていない users の箱まで左右に分かれている`)
    const gone = await sd.locator('[data-cell="before:thumb_key"]').boundingBox()
    const hole = await sd.locator('[data-empty="after:thumb_key"]').boundingBox()
    if (!gone || !hole || (await sd.locator('[data-cell="after:thumb_key"]').count())) failures.push(`${tag} ER図の変更前後で、削除した列が変更前だけに出ていない`)
    else if (Math.abs(gone.y - hole.y) > 1) failures.push(`${tag} ER図の変更前後で、変更前後の同じ列が同じ行にない`)
    const marked = await sd.locator("[data-changed]").evaluateAll((es) => es.map((e) => e.dataset.changed))
    // user_id は索引を足しただけ(FK → IDX FK)なので、変更後の IDX だけが強調される
    if (marked.join(" ") !== "keys") failures.push(`${tag} ER図の変更前後で、変わった語だけが強調されていない(${marked.join(" ") || "なし"})`)
  }
  if (width === 1280) {
    const handle = page.locator("[data-col-handle]")
    if ((await handle.count()) !== 1 || !(await page.locator('aside nav[aria-label="目次"]').isVisible())) failures.push(`${tag} 目次と幅調整が左にまとまっていない`)
    await handle.press("ArrowRight")
    const narrow = await measure()
    if (narrow.col.w >= m.col.w || !narrow.toc) failures.push(`${tag} 本文を狭めると目次が消えるか、幅を変えられない`)
    await page.reload()
    await page.locator("[data-column]").waitFor()
    if (Math.abs((await measure()).col.w - narrow.col.w) > 1) failures.push(`${tag} 保存した幅が戻らない`)
    const grip = await handle.boundingBox()
    const x = grip.x + grip.width / 2
    const y = grip.y + 100
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(16 * m.rem, y)
    if (!(await handle.isVisible())) failures.push(`${tag} 最大幅に合わせただけで目次が閉じる`)
    await page.mouse.move(12 * m.rem, y)
    await page.mouse.up()
    const full = await measure()
    if ((await handle.isVisible()) || Math.abs(full.col.w - (full.area.r - full.area.l)) > 1) failures.push(`${tag} 左に引き切っても本文が全幅にならない`)
    await page.getByRole("button", { name: "サイドバーを開く" }).click()
    if (Math.abs((await measure()).col.w - narrow.col.w) > 1) failures.push(`${tag} サイドバーを開くとドラッグ前の幅に戻らない`)
    await handle.press("Enter")
    await page.evaluate(() => localStorage.removeItem("devview:column"))
  }
  await ctx.close()
}

/** part/parts: 文書を parts 組に分け、part 番目の組だけを確かめる(全部の確かめをする組は重いので、別のコンテキストで並べて走らせる) */
const checkFrame = async (name, sandbox, scheme, files: string[]) => {
  // 動きを減らす設定にして、見出しや要素へ送るときになめらかに動かさない(送った先が正しいかだけを見る)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: "reduce" })
  // 時計を差し替え、手順図の再生は時間を早送りして確かめる(場面は最長 8 秒あり、実時間で待つと遅い)
  await ctx.clock.install()
  // 画面が落ちて要素が出てこないときに、失敗として残して先へ進む(既定では待ち続けて止まる)
  ctx.setDefaultTimeout(15000)
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(base + encodeURIComponent(sandbox ? `${name}.html` : "smoke.html"))
  const app = sandbox ? page.frameLocator("iframe") : page
  const step = async (label, fn) => {
    if (process.env.SMOKE_TRACE) console.error(`[${name} ${scheme}] ${label}`)
    const before = errors.length
    const ts = performance.now()
    try {
      await fn()
    } catch (e) {
      // SMOKE_TRACE=1 なら、失敗の詳しい中身(Playwright の待ちの記録)まで出す
      errors.push(process.env.SMOKE_TRACE ? e.message : e.message.split("\n")[0])
      // 落ちた手順が開いたままにした画面(大きく見る画面・ダイアログ)を閉じる。残すと、後の手順のクリックやダイアログの確かめまで
      // 巻き込んで落ち、最初の失敗が埋もれる
      for (
        let k = 0;
        k < 3 &&
        (await page
          .getByRole("dialog")
          .count()
          .catch(() => 0));
        k++
      )
        await page.keyboard.press("Escape").catch(() => {})
    }
    if (process.env.SMOKE_TIME) console.error(`    ${((performance.now() - ts) / 1000).toFixed(1)}s [${name} ${scheme}] ${label}`)
    // textContent で見る(innerText は文書全体の配置を計算させるので、手順ごとに呼ぶと重い。落ちた画面は中身ごと消えるので textContent でも分かる)
    const blank = await app
      .locator("#root")
      .evaluate((el) => el.textContent.trim().length === 0 || !!el.querySelector('[role="alert"]'))
      .catch(() => true)
    if (errors.length > before || blank) failures.push(`[${name} ${scheme}] ${label}: ${blank ? "画面が空/エラー表示 " : ""}${errors.slice(before).join(" | ")}`)
  }
  await step("load", () => app.locator("main article").first().waitFor({ timeout: 10000 }))
  // 寸法・カード・手順の内容は通常表示で調べ、再生は制限が最も強い枠で一度通す。
  const full = !sandbox
  const moves = name !== "frame(same-origin)"
  const expandSeen = new Set()
  const frameSeen = new Set()
  const perDoc = (key) => !frameSeen.has(key)
  for (const file of files) {
    const s = docId(join(root, file + ".json"))
    await step(`spec ${s}`, () => switchDoc(app, s))
    {
      const v = "doc"
      // 文書: 埋め込んだブロックはどれも中身が描かれ、地の文の [[ID]] も参照先が見つかる
      const blocks = async () => {
        // 図は測ってから描くので、文書を開いた直後は空のことがある。描き終えるまで待ってから見る
        let bad = []
        await until(async () => {
          bad = await app.locator("main article").evaluate((a) => [
            ...[...a.querySelectorAll("[data-block]")].filter((b) => !b.textContent.trim() && !b.querySelector("svg, .react-flow")).map((b) => `${b.dataset.block} のブロックが空`),
            ...[...a.querySelectorAll('[title="参照先が見つかりません"]')].map((c) => `「${c.textContent}」の参照先がない`),
            // 貼った画像は、埋め込みの枠の中でも読み込める(data URI なので外を読まない)。fixtures の screenshot は本文と比較の右に1枚ずつ貼ってある
            ...(a.textContent.includes("送信中に、進み具合と中止のボタンを出すようにした。") &&
            [...a.querySelectorAll("[data-image] img")].filter((i) => i.complete && i.naturalWidth).length !== 2
              ? ["貼った画像が2枚とも読み込まれて描かれていない"]
              : []),
          ])
          return !bad.length
        }, 5000)
        if (!(await app.locator("main article [data-block]").count())) bad.push("ブロックが1つも描かれていない")
        // ER図は、外部キーの線が引けている
        for (const er of await app.locator('main [data-block="er"]').all())
          await er
            .locator("[data-rel]")
            .first()
            .waitFor({ timeout: 5000 })
            .catch(() => bad.push("ER図に関係の線がない"))
        if (bad.length) throw new Error(bad.slice(0, 3).join(" / "))
      }
      await step(`spec ${s} doc blocks`, blocks)
      // 目次: 左の目次の見出しを押すと、文書のその見出しまで送り、目次ではその見出しが光る
      if (moves && perDoc("outline"))
        await step(`spec ${s} outline`, async () => {
          const links = app.locator('nav[aria-label="目次"] a:not([data-page-link])')
          const k = await links.count()
          // 見出しが1つ以下の文書には目次を出さない
          if (!k) return
          // 目次の項目と本文の見出しは、同じ数・同じ並び・同じ文字で1つずつ対応する(ビューアが自動で足す節の見出しも本文に出る)。
          // 送り先の印(data-heading)は、目に見える見出しの要素に付いている
          const pair = await app.locator("main").evaluate((m) => ({
            // ページを分けた文書の目次のページの行(data-page-link)は、見出しではないので除く
            toc: [...document.querySelectorAll('nav[aria-label="目次"] a:not([data-page-link])')].map((a) => a.textContent.trim()),
            body: [...m.querySelectorAll("article [data-heading]")].map((h) =>
              /^H[1-6]$/.test(h.tagName) && h.getClientRects().length ? h.textContent.trim() : `(見出しでない ${h.tagName})`,
            ),
            hrefs: [...document.querySelectorAll('nav[aria-label="目次"] a:not([data-page-link])')].map((a) => a.getAttribute("href")),
            ids: [...m.querySelectorAll("article [data-heading]")].map((h) => h.id),
            refs: [...new Set([...m.querySelectorAll("[data-ref]")].map((e) => e.getAttribute("data-ref")))],
          }))
          if (pair.toc.join("\n") !== pair.body.join("\n")) throw new Error(`目次と本文の見出しが対応しない(目次: ${pair.toc.join(" / ")} | 本文: ${pair.body.join(" / ")})`)
          // 見出しの id: 一意で、目次の href がそれを指し、要素の ID と重ならない(# の行き先は要素を先に探すので、重なると見出しへ飛べない)
          if (pair.ids.some((id) => !id) || new Set(pair.ids).size !== pair.ids.length) throw new Error(`見出しの id がないか重なる(${pair.ids.join(" ")})`)
          if (pair.hrefs.join(" ") !== pair.ids.map((id) => `#${id}`).join(" ")) throw new Error(`目次の href が見出しの id を指さない(${pair.hrefs.join(" ")})`)
          const clash = pair.ids.filter((id) => pair.refs.includes(id))
          if (clash.length) throw new Error(`見出しの id が要素の ID と重なる(${clash.join(" ")})`)
          // 図の配置(高さが決まる)が終わってから押す。終わる前に送ると、上の図の枠が伸びて見出しが画面の外へずれる
          await until(() => app.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible")), 5000)
          await links.nth(k - 1).click()
          const seen = () =>
            app
              .locator("main article [data-heading]")
              .nth(k - 1)
              .evaluate((h) => {
                const r = h.getBoundingClientRect()
                return r.top >= 0 && r.top < innerHeight
              })
          const lit = async (i) => (await links.nth(i).getAttribute("aria-current")) === "location"
          if (!(await until(seen))) throw new Error("目次の最後の見出しを押しても、そこまで送られない")
          if (!(await until(() => lit(k - 1), 6000))) {
            const cur = await links.evaluateAll((ls) => ls.map((l, i) => `${i}:${l.textContent?.slice(0, 8)}${l.getAttribute("aria-current") ? "*" : ""}`).join(" "))
            const hs = await app
              .locator("main article [data-heading]")
              .evaluateAll((hs) => hs.map((h) => `${h.textContent?.slice(0, 8)}@${Math.round(h.getBoundingClientRect().top)}`).join(" "))
            throw new Error(`送った先の見出しが目次で光らない(${cur} / ${hs})`)
          }
          // 先頭に戻ると、光る見出しも先頭に戻る(スクロールに連動する)。本文が短く、送らなくても最後の見出しが見えていた(送っていない)ときは、
          // 押した見出しを指したままでよい(戻るスクロールがない)ので見ない
          // 送り終えてから戻す(送っている途中で戻すと、送り終わりの通知より先に戻ることになり、読み手が送った先で読み始めた所とは別の場面になる)
          await still(() => app.locator("main").evaluate((m) => m.scrollTop))
          const jumped = await app.locator("main").evaluate((m) => m.scrollTop > 4)
          await app.locator("main").evaluate((m) => m.scrollTo(0, 0))
          if (jumped && !(await until(() => lit(0)))) {
            const cur = await links.evaluateAll((ls) => ls.map((l, i) => `${i}:${l.textContent?.slice(0, 8)}${l.getAttribute("aria-current") ? "*" : ""}`).join(" "))
            const hs = await app
              .locator("main article [data-heading]")
              .evaluateAll((hs) => hs.map((h) => `${h.textContent?.slice(0, 8)}@${Math.round(h.getBoundingClientRect().top)}`).join(" "))
            const top = await app.locator("main").evaluate((m) => m.scrollTop)
            throw new Error(`先頭に戻っても、目次の光る見出しが戻らない(${cur} / ${hs} / scrollTop ${top})`)
          }
          // 目次は自分ではスクロールしない(本文のスクロールの中にもう1つスクロールを作らない)。高さに入らない目次は本文のスクロールに連動して送られ、
          // どこまで読み進めても光る項目が画面の中に見えている
          for (const f of [0.5, 1]) {
            await app.locator("main").evaluate((m, f) => m.scrollTo(0, f * (m.scrollHeight - m.clientHeight)), f)
            const ok = () =>
              app.locator('nav[aria-label="目次"]').evaluate((n) => {
                const a = n.querySelector("[aria-current=location]")
                if (!a) return true
                const r = a.getBoundingClientRect()
                return r.top >= 0 && r.bottom <= innerHeight
              })
            if (!(await until(ok))) throw new Error(`本文を ${f * 100}% まで送ると、目次の光る項目が画面の外に出る`)
          }
          const own = await app.locator('nav[aria-label="目次"]').evaluate((n) => getComputedStyle(n).overflowY)
          if (own !== "visible") throw new Error(`目次が自分のスクロールを持つ(overflow-y: ${own})`)
          await app.locator("main").evaluate((m) => m.scrollTo(0, 0))
          frameSeen.add("outline")
        })
      // 手順のラベル・自分自身への手順・障害の印(手順のラベルは再生する前に見る)。同じ仕組みなので通常の表示のライトだけで確かめ、どの文書にも出てこなければ最後に失敗にする
      if (full)
        await step(`spec ${s} steps loop status`, async () => {
          const bad = []
          // 描画前の本文にはまだラベルがないため、検査対象は入力で決める。
          if (file === "scripts/fixtures/incident") {
            // 再生していなくても、手順図の線のそばに手順の番号とラベルが出る(接続のラベルではなく、その手順で何をするか)。
            // 自分自身への手順は、その部品の箱の中にループの矢印・番号・ラベルで出る。図が描き終わるまで時計を進めて待つ
            // 見えること: 隠れていない・図の枠の中にある・線のラベルは部品の箱に重ならない・ループの行は部品の箱の中に収まる(折り返しで箱からはみ出さない)
            const shown = (label, loop) =>
              app.locator("main article").evaluate(
                (a, [label, loop]) => {
                  const el = [...a.querySelectorAll(loop ? ".react-flow [data-loop]" : ".react-flow__edgelabel-renderer > div")].find((e) => e.textContent.includes(label))
                  if (!el) return "ない"
                  if (!el.checkVisibility({ visibilityProperty: true })) return "隠れている"
                  const r = el.getBoundingClientRect()
                  const inside = (q, m = 0.5) => r.left >= q.left - m && r.right <= q.right + m && r.top >= q.top - m && r.bottom <= q.bottom + m
                  if (!inside(el.closest(".react-flow").getBoundingClientRect())) return "図の枠からはみ出している"
                  if (loop) return inside(el.closest("[data-ref]").getBoundingClientRect()) ? "" : "部品の箱からはみ出している"
                  const hit = [...el.closest(".react-flow").querySelectorAll(".react-flow__node-comp")]
                    .map((n) => n.getBoundingClientRect())
                    .find((q) => r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom)
                  return hit ? "部品の箱に重なっている" : ""
                },
                [label, loop],
              )
            // 番号は描くときに数字の太字にする(stepNumber)ので、図の字は「3 …」で探す
            for (const [label, loop] of [
              ["3 トークンのハッシュで招待を引き当て行ロック", false],
              ["2 状態・期限・宛先を確かめる", true],
            ]) {
              const f = app
                .locator("main section")
                .filter({ has: app.locator("[data-flow-steps]") })
                .first()
              await f.scrollIntoViewIfNeeded()
              let why = "ない"
              for (let t = 0; t < 30 && why; t++) {
                await ctx.clock.runFor(100)
                why = await shown(label, loop)
              }
              if (why) bad.push(`再生していない手順図の「${label}」が見えない(${why})`)
              else seen.add(loop ? "loop" : "steps")
            }
          }
          // 障害・劣化の部品は、構成図の箱に札が付く
          for (const [st, label] of [
            ["down", "障害"],
            ["degraded", "劣化"],
          ])
            for (const node of await app.locator(`main .react-flow [data-status="${st}"]`).all()) {
              if (!(await node.innerText()).includes(label)) bad.push(`${await node.getAttribute("data-ref")} に「${label}」の札がない`)
              else seen.add(st)
            }
          if (bad.length) throw new Error(bad.slice(0, 3).join(" / "))
        })
      // 再生する前の手順図: 数字は「N手順」と何の数か分かる書き方。must の注意は図より下にあり、番号は図の線のラベルと同じ丸数字。
      if (full)
        await step(`spec ${s} flow count must`, async () => {
          const bad = []
          for (const p of await app.locator("main article [data-pos]").all()) {
            const t = (await p.innerText()).trim()
            if (!/^\d+手順$/.test(t)) bad.push(`再生前の数字が「N手順」でない(${t})`)
            else seen.add("count")
          }
          // must の手順は、図の下の注意の箱ではなく、図のラベルの太字と文字の後ろの注意の色の地で出る(アイコンの ⚠ は付けない)。
          // 手順図に、流れに出てこない接続の線を描かない(線はどれも手順の番号を持つ)
          const flows = await app.locator("main article").evaluate((a) => {
            const out = { box: [], must: 0, unmarked: [], extra: [], framed: [] }
            for (const p of a.querySelectorAll("[data-flow-steps]")) {
              const f = p.closest("section, [data-ref]")
              for (const e of f.querySelectorAll("[data-must]")) {
                if (!e.closest(".react-flow")) out.box.push(e.textContent.slice(0, 20))
                else {
                  // 線のラベルは地を敷いた字(data-must-bg)、自分自身への手順は箱の中の行。どちらも太字で、アイコンの ⚠ はない
                  const t = e.querySelector("[data-must-bg]") ?? e.querySelector(".block")
                  const marked = !!t && Number(getComputedStyle(t).fontWeight) >= 600 && getComputedStyle(t).backgroundColor !== "rgba(0, 0, 0, 0)" && !e.textContent.includes("⚠")
                  if (marked) out.must++
                  else out.unmarked.push(e.textContent)
                }
              }
              for (const e of f.querySelectorAll(".react-flow__edge[aria-label]"))
                if (!/[\u2460-\u2473]|\(\d+\)/.test(e.getAttribute("aria-label"))) out.extra.push(e.getAttribute("aria-label"))
              // 手順のラベルは枠のない素の文字(手順ごとの札の枠が、同じ線で縦にくっついて並んでいた)
              for (const e of f.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]"))
                if (parseFloat(getComputedStyle(e).borderTopWidth) > 0) out.framed.push(e.textContent.slice(0, 20))
            }
            return out
          })
          // 再生していない手順図は、線もラベルも中立の色で描く(全部を光らせると、どこが今の手順か・何を強調したいのかが読めない)
          const litStill = await app.locator("main article").evaluate((a) => a.querySelectorAll("[data-flow-steps] .react-flow__edgelabel-renderer > [data-on]").length)
          if (litStill) bad.push(`再生していない手順図で、${litStill} 個のラベルが光っている`)
          if (flows.box.length) bad.push(`手順図の下に must の注意の箱がある(${flows.box[0]})`)
          if (flows.unmarked.length) bad.push(`must の手順のラベルに印がない(${flows.unmarked[0]})`)
          if (flows.extra.length) bad.push(`手順図に流れに出てこない線がある(${flows.extra[0]})`)
          if (flows.framed.length) bad.push(`手順図のラベルに枠がある(${flows.framed[0]})`)
          if (flows.must) seen.add("must")
          if (bad.length) throw new Error(bad.slice(0, 3).join(" / "))
        })
      // 手順図の再生: 本文の縮図には再生の操作がなく、「再生」で大きく見る画面を開いて再生を始める。再生すると時間で場面が進み、その手順が光る。スペースで止まる
      if (sandbox && moves && perDoc("play") && (await app.locator("main [data-flow-steps]").count()))
        await step(`spec ${s} flow play`, async () => {
          if (await app.locator("main [data-player]").count()) throw new Error("本文の手順図に再生の操作がある(本文は縮図で、再生は大きく見る画面でする)")
          const opener = app.locator("main [data-play-open]").first()
          if (!(await opener.count())) throw new Error("本文の手順図に、大きく見る画面で再生を始める「再生」がない")
          await opener.scrollIntoViewIfNeeded()
          await opener.click()
          const flow = app.locator("[data-overlay] [data-flow-steps]").first()
          const player = flow.locator("[data-player]")
          if (!(await until(() => player.isVisible(), 5000))) throw new Error("本文の手順図の「再生」を押しても、大きく見る画面に再生の操作が出ない")
          // 開いた直後のフォーカスは進みバーにある(スペースで止め、←→ で手順を動かせる。画像のボタンにあると、スペースで画像のダイアログが開く)
          if (!(await until(() => player.locator("[data-progress]").evaluate((e) => document.activeElement === e), 3000)))
            throw new Error(
              `「再生」で開いた直後のフォーカスが進みバーにない(${await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName)})`,
            )
          // 場面が変わっても、図の線がすべて消えたり、ゾーンが隠れたりしない。部品を作り直すたびに React Flow が測り直すまで線を描かず、
          // ゾーンを隠すと、遅い PC では線と場面の説明の吹き出しが数秒出なくなる。空いた機械でも、一瞬消えたことを DOM の変化で拾う。
          // 描き終わる前から見ると消えているので、線とゾーンが出てから見始める
          const shown = () =>
            flow.evaluate((f) => {
              const rf = f.querySelector("[data-stage][data-current] .react-flow") ?? f.querySelector(".react-flow")
              return !!rf?.querySelector(".react-flow__edge") && !rf.querySelector('.react-flow__node[style*="visibility: hidden"]')
            })
          if (!(await until(shown, 5000))) throw new Error("大きく見る画面の手順図に、線かゾーンが出ない")
          await flow.evaluate((f) => {
            const rf = f.querySelector("[data-stage][data-current] .react-flow") ?? f.querySelector(".react-flow")
            const gone = () => !rf.querySelector(".react-flow__edge") || !!rf.querySelector('.react-flow__node[style*="visibility: hidden"]')
            window.edgesWatch?.disconnect()
            window.edgesGone = ""
            window.edgesWatch = new MutationObserver(() => gone() && (window.edgesGone ||= f.querySelector("[data-pos]")?.textContent ?? "?"))
            window.edgesWatch.observe(rf, { childList: true, subtree: true, attributeFilter: ["style"] })
          })
          // 「再生」で開いたら、押さなくても再生が始まっている(止めるボタンが出ている)
          if (!(await until(() => player.locator('button[aria-label="止める"]').isVisible(), 3000))) throw new Error("本文の「再生」で開いた画面で、再生が始まっていない")
          // 場面の長さは説明の長さで変わる(最長 8 秒)ので、時計を進めながら 2 場面目に進むまで見る
          let at = ""
          for (let t = 0; t < 45 && !at.startsWith("2"); t++) {
            await ctx.clock.runFor(200)
            at = await player.locator("[data-pos]").innerText()
          }
          if (!at.startsWith("2")) throw new Error(`再生して 9 秒たっても 2 場面目に進まない(${at})`)
          if (!(await flow.locator('[aria-current="step"]').count())) throw new Error("再生中の手順が光らない")
          // バーは時間とともに伸びる(場面の区切りを待たずに動いて見える)
          const bar = player.locator("[data-progress-fill]")
          const w1 = await bar.evaluate((e) => e.getBoundingClientRect().width)
          await ctx.clock.runFor(400)
          const w2 = await bar.evaluate((e) => e.getBoundingClientRect().width)
          if (!(w2 > w1)) throw new Error(`再生中にバーが伸びない(${w1} → ${w2})`)
          // 先に止めてから、場面の説明と線を見る(説明を待つ間も時計は実時間で進むので、短い手順図は待つうちに最後まで再生し終え、
          // スペースで止める確かめが「最後まで再生した」で落ち、開いたままの画面がその後の確かめまで巻き込んでいた)
          // 止まったあとの手順と、時計を進めたあとの手順を比べる。押す前に読むと、押したキーが届くまでの間にも時計が進み、
          // 短い手順では次の手順に変わっていて、止まっているのに止まらないと見誤る。止まると再生のボタンに戻る
          // 最後まで再生し終えても再生のボタンに戻るので、バーが満ちきっていない(途中で止まった)ことも見る
          // フォーカスは開いたときの進みバーのまま(上で確かめた)。そこからスペースで止まる
          await page.keyboard.press(" ")
          if (!(await until(() => player.locator('button[aria-label="再生"]').isVisible(), 5000))) throw new Error("スペースで止まらない")
          const held = await player.locator("[data-pos]").innerText()
          if ((await bar.evaluate((e) => e.getBoundingClientRect().width / e.parentElement.getBoundingClientRect().width)) > 0.995)
            throw new Error("スペースで止まらず、最後まで再生した")
          // いまの場面の説明が、線(自分自身への手順はその部品)のそばの吹き出しに出る
          // 吹き出しは図の描き直しのあとに置かれるので、出るまで待つ(偽の時計は止めていないので、待つ間も実時間で進む)
          // 説明のない1つだけの手順の場面は吹き出しを出さず、再生の操作の読み上げ専用の文(data-step-live)で伝える
          // 場面の説明の吹き出しは中身に場面の番号(data-scene)を持つ(分岐の場面の見出しは「どれか1つだけが起きる」で、手順の「番号:」の形ではない)
          const told = await until(
            async () =>
              (await flow.locator("[data-bubble] [data-scene]").count()) > 0 ||
              !!(await flow
                .locator("[data-step-live]")
                .textContent()
                .catch(() => "")),
            5000,
          )
          // 吹き出しが出ないのは線が消えたままのときが多いので、先に線とゾーンを見て、原因に近いほうで落とす
          const gone = await flow.evaluate(() => (window.edgesWatch?.disconnect(), window.edgesGone))
          if (gone) throw new Error(`再生で場面が変わったときに、図の線がすべて消えたかゾーンが隠れた(${gone})`)
          if (!told) throw new Error("再生した場面の説明が出ない")
          await ctx.clock.runFor(2000)
          if ((await player.locator("[data-pos]").innerText()) !== held) throw new Error("スペースで止まらない")
          const off = await flow.evaluate(litCut)
          // 失敗を投げる前に閉じる(開いたままだと、この文書の後の確かめが全部オーバーレイに遮られる)
          await page.keyboard.press("Escape")
          await until(async () => !(await app.locator("[data-overlay]").count()), 3000)
          if (off) throw new Error(`光っている手順の部品が枠から切れる(${off})`)
          frameSeen.add("play")
        })
      // 同じ要素のカード(ストーリー・手順図・API・判断など)は、文書に1回だけ描く。2回目からは前のカードへのチップにする
      // (同じカードが2回出ると、読み手は前と何が違うのかを探す)。チップの行き先のカードは、文書でチップより前にある
      if (full)
        await step(`spec ${s} cards once`, async () => {
          const r = await app.locator("main article").evaluate((a) => {
            const cards = [...a.querySelectorAll("[data-ref]")].filter((e) => !e.closest(".react-flow"))
            const n = new Map()
            for (const c of cards) n.set(c.dataset.ref, (n.get(c.dataset.ref) ?? 0) + 1)
            const twice = [...n].filter(([, k]) => k > 1).map(([id, k]) => `${id} が ${k} 回`)
            const chips = [...a.querySelectorAll("[data-drawn-again] [data-copy]")]
            const lost = chips
              .filter((c) => !cards.some((e) => e.dataset.ref === c.dataset.copy && e.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING))
              .map((c) => c.dataset.copy)
            // ストーリーの見出しは文なので、図の操作のボタンを置かない(ボタンは手順図の見出しの行にだけ)
            const storyTools = a.querySelectorAll("[data-story-head] [data-expand]").length
            return { twice, lost, chips: chips.length, storyTools }
          })
          if (r.storyTools) throw new Error(`ストーリーの見出しに図の操作のボタンがある(${r.storyTools} 組)`)
          if (r.twice.length) throw new Error(`同じ要素のカードが文書に2回以上描かれる(${r.twice.slice(0, 4).join("・")})`)
          if (r.lost.length) throw new Error(`前に描いたカードへのチップの行き先が、文書でチップより前にない(${r.lost.slice(0, 4).join("・")})`)
          if (r.chips) seen.add("drawnAgain")
        })
      // 要素の ID のリンク(#I-1 など)で、文書の中のその要素まで送る(詳しい中身は最初から文書に出ている)
      // 要素のない文書もある。getAttribute は要素が出るまで既定の 15 秒待ち続けるので、いまある要素から探す
      // (ブロックが描き終わるのは blocks で待っている。要素のない文書で時間切れまで待たない)
      const lastRef = await app.locator("main article [data-ref]").evaluateAll((es) => es.at(-1)?.getAttribute("data-ref") ?? null)
      if (lastRef && perDoc("hash"))
        await step(`spec ${s} hash`, async () => {
          await app.locator("main").evaluate((m) => m.scrollTo(0, 0))
          await app.locator("#root").evaluate((_, h) => (location.hash = h), lastRef)
          const target = app.locator(`main article [data-ref="${lastRef}"]`).first()
          const seen = await until(() =>
            target.evaluate((e) => {
              const r = e.getBoundingClientRect()
              return r.bottom > 0 && r.top < innerHeight
            }),
          )
          if (!seen) throw new Error(`#${lastRef} で、文書のその要素まで送られない`)
          await app.locator("#root").evaluate(() => history.replaceState(null, "", location.pathname + location.search))
          frameSeen.add("hash")
        })
      // 図の操作のボタン(画像をコピー・画像で保存・大きく見る)と、大きく見る画面。
      // ボタンは図(配置を持つ図とグラフ)にだけあり、コード・差分・表には付けない。図の枠の内側の右上に、ホバーしなくても見え、図の中身や題に重ならない。
      // 指を置くと、待たずに(200ms 以内に)ツールチップが出て、文言は読み上げの名前とそろう(ツールチップはこの組で1回だけ見る)。
      // 開くのは、図の中身で結果が変わる構成図(中心に合わせる)はすべて、ほかは種類(と図を含むか)ごとに、この組で最初に出てきた1つだけ
      // (オーバーレイの仕組みは種類ごとに同じで、開くたびに部品を描き直すのが重い)。枠の中(サンドボックス)では、この組で最初の文書の最初の部品だけ開く
      if (moves && !frameSeen.has("expand"))
        await step(`spec ${s} expand`, async () => {
          // 構成図は配置を計算し終えるまで仮の枠(data-capture-busy)で、図の操作のボタンはまだない。枠の中(サンドボックス)では計算が遅れるので、終わるのを待ってから数える
          await until(
            () =>
              app
                .locator("main article [data-capture-busy]")
                .count()
                .then((n) => n === 0),
            10000,
          )
          const buttons = app.locator("main article [data-expand]")
          const placed = await app.locator("main article").evaluate((root) => {
            const out = []
            const rect = (e) => e.getBoundingClientRect()
            const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
            // 図でない部品(コード・差分・表)にはボタンがない
            for (const p of root.querySelectorAll('[data-block="code"], [data-block="diff"], [data-table]'))
              if (p.querySelector("[data-expand], [data-capture]")) out.push(`${p.dataset.block ?? "表"} に図の操作のボタンがある`)
            // 図の部品は、どれも図の操作のボタンを持つ部品(data-figure-part)の中にある
            const kinds = ["arch", "er", "states", "trace", "gantt", "journey", "gitgraph", "timeline", "chart", "pie", "sankey"]
            for (const p of root.querySelectorAll(kinds.map((k) => `[data-block="${k}"]`).join(",")))
              if (!p.closest("[data-figure-part]")) out.push(`${p.dataset.block} が図の操作のボタンを持つ部品になっていない`)
            const figures = [...root.querySelectorAll("[data-figure-part]")]
            for (const p of figures) {
              const kind = p.dataset.block
              const own = [...p.querySelectorAll("[data-part-tools]")].filter((t) => t.closest("[data-figure-part]") === p)
              if (own.length !== 1) {
                out.push(`${kind} の図の操作のボタンが ${own.length} 組`)
                continue
              }
              const tools = own[0]
              const t = rect(tools)
              const pr = rect(p)
              // 部品の枠の内側(枠の上の縁にまたがず、外に出ない)
              if (t.top < pr.top - 0.5 || t.right > pr.right + 0.5 || t.left < pr.left - 0.5 || t.bottom > pr.bottom + 0.5)
                out.push(`${kind} の図の操作のボタンが部品の枠の外にある`)
              // 線の枠(図の枠)があれば、その内側
              const frame = tools.closest(".rounded-xl")
              if (frame && p.contains(frame)) {
                const f = rect(frame)
                if (t.top < f.top || t.right > f.right) out.push(`${kind} の図の操作のボタンが図の枠の外にある`)
              }
              // ホバーしなくても見える
              for (let e = tools; e && e !== p; e = e.parentElement) {
                const cs = getComputedStyle(e)
                if (cs.opacity !== "1" || cs.visibility !== "visible") out.push(`${kind} の図の操作のボタンがホバーしないと見えない`)
              }
              // 図の中身(箱・線・ラベル)と題に重ならない: ボタンの外の、葉の要素と SVG の図形
              const around = new Set()
              for (let e = tools; e; e = e.parentElement) around.add(e)
              const leaves = [...p.querySelectorAll("*")].filter(
                (e) =>
                  !tools.contains(e) &&
                  !around.has(e) &&
                  !e.closest(".react-flow__background, [data-capture-stage], .sr-only") &&
                  (e instanceof SVGGeometryElement || e instanceof SVGTextElement || (!(e instanceof SVGElement) && e.children.length === 0 && e.textContent.trim())),
              )
              const over = leaves.find((e) => {
                const r = rect(e)
                return r.width > 0 && r.height > 0 && hit(r, t)
              })
              if (over) out.push(`${kind} の図の操作のボタンが「${(over.textContent || over.tagName).trim().slice(0, 16)}」に重なる`)
            }
            return { out, n: figures.length }
          })
          for (const m of placed.out) failures.push(`spec ${s} ${name} ${scheme} ${m}`)
          const all = await buttons.evaluateAll((bs) =>
            bs.map((b) => {
              const part = b.closest("[data-figure-part]")
              const kind = part.getAttribute("data-block")
              return { kind, key: `${kind} ${!!part.querySelector(".react-flow, [data-zoom-view], figure")}` }
            }),
          )
          // 図のない文書(コードや表だけ)には、ボタンがなくてよい
          if (!all.length) return
          // ツールチップ: 指を置いたら 200ms 以内に出て、文言は読み上げの名前の終わりとそろう(隣のボタンへ移ったときも同じ)
          if (!frameSeen.has("tip")) {
            frameSeen.add("tip")
            const group = app.locator("main article [data-part-tools]").first()
            if (!(await group.count())) throw new Error("図の操作のボタンのまとまり(data-part-tools)がない")
            await group.scrollIntoViewIfNeeded()
            for (const b of await group.locator("button").all()) {
              const label = await b.getAttribute("aria-label")
              // 指が載った時刻から、文言のそろう札が出るまでをページの中で測る(確かめの道具の待ちや、並べて走らせる負荷を含めない)
              // 操作前にリスナーの登録を完了させる。Promise を直接返すと hover より先に登録された保証がない。
              const timing = await b.evaluateHandle(
                (btn, label) => ({
                  result: new Promise((ok) => {
                    let t0 = 0
                    const tip = () =>
                      [...document.querySelectorAll("[data-tool-tip]")].find(
                        (t) => !t.hasAttribute("data-ending-style") && t.textContent.trim() && label.endsWith(t.textContent.trim()),
                      )
                    const done = (r) => (mo.disconnect(), clearTimeout(timer), ok(r))
                    const mo = new MutationObserver(() => t0 && tip() && done({ ms: performance.now() - t0 }))
                    const timer = setTimeout(() => done({ texts: [...document.querySelectorAll("[data-tool-tip]")].map((t) => t.textContent.trim()) }), 1500)
                    btn.addEventListener(
                      "pointerenter",
                      () => {
                        t0 = performance.now()
                        if (tip()) done({ ms: 0 })
                      },
                      { once: true },
                    )
                    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
                  }),
                }),
                label,
              )
              await b.hover()
              const r = await timing.evaluate((t) => t.result)
              await timing.dispose()
              if (r.ms === undefined)
                failures.push(
                  `spec ${s} ${name} ${scheme} 図の操作のボタン「${label}」のツールチップが出ないか、文言が読み上げの名前とそろわない(${r.texts.join("・") || "出ない"})`,
                )
              else if (r.ms > 200) failures.push(`spec ${s} ${name} ${scheme} 図の操作のボタン「${label}」のツールチップが 200ms 以内に出ない(${Math.round(r.ms)}ms)`)
            }
            await page.mouse.move(0, 0)
          }
          const open = full ? all.flatMap((b, k) => (!expandSeen.has(b.key) ? (expandSeen.add(b.key), [k]) : [])) : frameSeen.has("expand") ? [] : (frameSeen.add("expand"), [0])
          for (const [i, k] of open.entries()) {
            const btn = buttons.nth(k)
            const kind = all[k].kind
            await btn.click()
            const ov = app.locator("[data-overlay]")
            await ov.waitFor({ timeout: 3000 })
            const bad = await ov.evaluate((o, kind) => {
              const body = o.lastElementChild
              if (!body?.textContent?.trim() && !body?.querySelector("svg")) return `${kind} のオーバーレイが空`
              const box = o.getBoundingClientRect()
              if (box.width < innerWidth * 0.9 || box.height < innerHeight * 0.9) return `${kind} のオーバーレイが画面いっぱいでない`
              // 図は、オーバーレイの高さいっぱいの枠に描く
              const frame = o.querySelector(".react-flow, [data-zoom-view]")?.closest("[role=group], .react-flow")?.parentElement
              if (frame && frame.getBoundingClientRect().height < body.clientHeight * 0.8) return `${kind} の図がオーバーレイで大きくならない`
              // グラフは、線を描く所をダイアログの高さに合わせて伸ばす(文書の中の高さのままだと、下が大きく空く)
              const fig = kind === "chart" ? body.querySelector("figure") : null
              if (fig && fig.getBoundingClientRect().height < body.clientHeight * 0.8)
                return `グラフがオーバーレイで大きくならない(グラフ ${Math.round(fig.getBoundingClientRect().height)}px / 枠 ${body.clientHeight}px)`
              return ""
            }, kind)
            // 構成図は、開いた直後に図の全体の中心が枠の中心に来る(列での向きのまま測って、図が枠の外へずれていたことがある)。
            // 縦に入りきらない図は、横は真ん中のまま上端から見せる(縦も真ん中に合わせると、等倍の真ん中あたりしか出ず、上下の端の部品が見えない)。横に流す配置も、入れば上下の真ん中に置く
            const off = async () =>
              ov.evaluate((o) => {
                const f = o.querySelector(".react-flow")
                // 図の全体 = 部品の箱と線と線のラベル(部品の外側を回る戻りの線も図の一部として中心を合わせる)
                const ns = [...(f?.querySelectorAll(".react-flow__node, .react-flow__edge-path, .react-flow__edgelabel-renderer > div") ?? [])].map((n) =>
                  n.getBoundingClientRect(),
                )
                if (!f || !ns.length || f.classList.contains("invisible")) return null
                const fr = f.getBoundingClientRect()
                const top = Math.min(...ns.map((n) => n.top))
                const bottom = Math.max(...ns.map((n) => n.bottom))
                const left = Math.min(...ns.map((n) => n.left))
                const right = Math.max(...ns.map((n) => n.right))
                const cx = (left + right) / 2
                // 幅が入らず左端から見せる横に流す配置は、上に詰めて見せる
                const wideTop = o.querySelector("[data-layout]")?.dataset.layout === "RIGHT" && right - left > fr.width
                const dy =
                  bottom - top <= fr.height && !wideTop ? Math.abs((top + bottom) / 2 - (fr.top + fr.bottom) / 2) : top >= fr.top && top <= fr.top + 64 ? 0 : Math.abs(top - fr.top)
                // 自動で横に流す配置を選び、幅が枠に入らない図は、左端(入口の側)から見せる
                const wideLeft = o.querySelector("[data-layout]")?.dataset.layout === "RIGHT" && right - left > fr.width
                const dx = wideLeft ? (left >= fr.left - 1 && left - fr.left <= 80 ? 0 : Math.abs(left - fr.left)) : Math.abs(cx - (fr.left + fr.right) / 2)
                return Math.max(dx, dy)
              })
            let gap = null
            if (kind === "arch" && !(await until(async () => (gap = await off()) !== null && gap < 3, 4000)))
              failures.push(`spec ${s} ${name} ${scheme} 構成図を大きく見ると、図の中心が枠の中心から ${gap === null ? "?" : Math.round(gap)}px ずれる`)
            // 閉じる: 1つ目は Esc、ほかは閉じるボタン(どちらでも閉じる)
            if (i === 0) await page.keyboard.press("Escape")
            else await ov.getByRole("button", { name: "閉じる" }).click()
            if (!(await until(async () => !(await ov.count())))) throw new Error(`${kind} のオーバーレイが${i === 0 ? " Esc で" : "閉じるボタンで"}閉じない`)
            // 閉じると指はボタンの上に戻り、ボタンの名前の札が出る。札が開いたままだと、次の確かめで開くダイアログ(⌘K)の Esc が先に札を閉じるので、指を外す
            await page.mouse.move(0, 0)
            if (bad) throw new Error(bad)
          }
        })
      // 押して開く所を作らない: インスペクタや開閉の部品が残っていない
      if (full)
        await step(`spec ${s} no inspector`, async () => {
          // 拡大・画像の明るさは本文を隠さず、同じ内容の見え方だけを変える。
          const left = await app.locator('aside[aria-label="インスペクタ"], main [aria-expanded]:not([data-expand], [data-image-brightness])').count()
          if (left) throw new Error(`押して開く所が ${left} 個ある`)
        })
      // 文字は 1rem 以上。1rem 未満は text-fine(ピル・札・図の線の上の札・目盛り・ID など、styles.css に理由とともに書いた例外)だけに許す
      if (full)
        await step(`spec ${s} font size`, async () => {
          const small = await app.locator("#root").evaluate((root) => {
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
            const out = []
            for (const el of root.querySelectorAll("*")) {
              if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
              if (!el.getClientRects().length || el.closest(".text-fine")) continue
              if (parseFloat(getComputedStyle(el).fontSize) < rem - 0.01)
                out.push(`${el.tagName.toLowerCase()}「${el.textContent.trim().slice(0, 16)}」${getComputedStyle(el).fontSize}`)
            }
            return out
          })
          if (small.length) throw new Error(`1rem 未満の文字が ${small.length} 個(例外の text-fine でない): ${small.slice(0, 5).join(" / ")}`)
        })
      // 構成図・手順図の中の読む字は、どれも 1rem の1つの大きさ(区別は太さと地の色。新規・変更のピルなど text-fine の目印は除く)。
      // 線のラベル・ループの行の1行の中の字(番号・条件・時刻・終わり・本文)は同じベースラインに並び、行の中のアイコンは字の縦の真ん中に揃う
      // (札だけ行の高さや縦の位置をずらすと、字の大きさが違って見えた)
      if (full)
        await step(`spec ${s} diagram type`, async () => {
          const bad = await app.locator("#root").evaluate((root) => {
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
            const out = []
            const scaleOf = (el) => el.getBoundingClientRect().height / Math.max(1, el.offsetHeight)
            const lab = (el) => `「${el.textContent.trim().slice(0, 20)}」`
            const roots = root.querySelectorAll(".react-flow__edgelabel-renderer [data-edge], .react-flow__node-comp, [data-zone-title], [data-legend]")
            for (const r of roots)
              for (const el of [r, ...r.querySelectorAll("*")]) {
                if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !el.getClientRects().length || el.closest(".text-fine, .sr-only")) continue
                const fs = parseFloat(getComputedStyle(el).fontSize)
                if (Math.abs(fs - rem) > 0.01) out.push(`図の中の字${lab(el)}が ${fs}px(1rem でない)`)
              }
            // 1行: 線のラベルの行・ループの行(番号の行と、条件・時刻の行)
            const lines = root.querySelectorAll(".react-flow__edgelabel-renderer [data-edge] > div, [data-loop] > span > span.block, [data-loop] > span:first-child")
            for (const line of lines) {
              if (!line.getClientRects().length) continue
              const k = scaleOf(line.closest("[data-edge], [data-loop]") ?? line)
              const tops = []
              const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
              for (let t = walk.nextNode(); t; t = walk.nextNode()) {
                if (!t.textContent.trim() || t.parentElement.closest(".text-fine, .sr-only")) continue
                const range = document.createRange()
                range.selectNodeContents(t)
                const rect = range.getClientRects()[0]
                if (rect) tops.push({ y: rect.top, h: rect.height, text: t.textContent.trim().slice(0, 8) })
              }
              if (tops.length < 2) continue
              const ys = tops.map((t) => t.y)
              if ((Math.max(...ys) - Math.min(...ys)) / k > 1.5)
                out.push(`図の1行${lab(line)}の中で字の縦の位置がずれる(${tops.map((t) => `${t.text}:${((t.y - ys[0]) / k).toFixed(1)}`).join(" ")})`)
              const mid = tops[0].y + tops[0].h / 2
              for (const svg of line.querySelectorAll("svg")) {
                const b = svg.getBoundingClientRect()
                if (Math.abs(b.top + b.height / 2 - mid) / k > 2)
                  out.push(`図の1行${lab(line)}のアイコンが字の縦の真ん中から ${((b.top + b.height / 2 - mid) / k).toFixed(1)}px ずれる`)
              }
            }
            // ループの矢印は、番号の行の字の縦の真ん中に揃う
            for (const loop of root.querySelectorAll("[data-loop]")) {
              const icon = loop.querySelector(":scope > svg")
              const first = loop.querySelector("span.block")
              if (!icon || !first || !first.getClientRects().length) continue
              const k = scaleOf(loop)
              const a = icon.getBoundingClientRect()
              const b = first.getBoundingClientRect()
              const d = (a.top + a.height / 2 - (b.top + b.height / 2)) / k
              if (Math.abs(d) > 2) out.push(`ループの矢印${lab(loop)}が番号の行の縦の真ん中から ${d.toFixed(1)}px ずれる`)
            }
            return [...new Set(out)]
          })
          if (bad.length) throw new Error(`図の中の字の大きさ・高さが揃わない ${bad.length} 件: ${bad.slice(0, 5).join(" / ")}`)
        })
      // ⌘K: 出す要素はどれも、文書の中に移り先の部品がある(押しても何も起きない候補を出さない)。
      // 段階に添付した図(view)は文書に置かず、選ぶとモーダルで開くので、文書に図の印かチップがあればよい
      await step(`spec ${s} palette`, async () => {
        await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
        const dialog = app.getByRole("dialog")
        await dialog.waitFor({ timeout: 2000 })
        // 図の箱の中の印(クラス図の箱に添付した図など)は、図の配置が済んでから描かれるので、揃うまで見直す
        const deadNow = () =>
          app.locator("#root").evaluate(() => {
            const placed = new Set([...document.querySelectorAll("main [data-ref]")].map((e) => e.getAttribute("data-ref")))
            for (const e of document.querySelectorAll("main [data-attach], main [data-view-chip]")) placed.add(e.getAttribute("data-attach") ?? e.getAttribute("data-view-chip"))
            // ほかのページに置いた要素(候補にページの名前 data-hit-page が付く)は、そのページへ移ってから着くので除く
            return [...document.querySelectorAll('[cmdk-item][data-value^="ref:"]:not(:has([data-hit-page]))')]
              .map((e) => e.getAttribute("data-value").slice(4))
              .filter((id) => !placed.has(id))
          })
        let dead = await deadNow()
        if (dead.length) await until(async () => !(dead = await deadNow()).length, 5000)
        await page.keyboard.press("Escape")
        if (dead.length) throw new Error(`文書に部品のない要素が候補にある: ${dead.slice(0, 3).join(", ")}`)
      })
      // 列をそろえた一覧・表(data-cols): 同じ列の中身は、どの行でも同じ位置から始まる(行ごとに列を決めるとずれる)
      if (full)
        await step(`spec ${s} ${v} columns`, async () => {
          const bad = await app.locator("main").evaluate((m) => {
            const out = []
            for (const box of m.querySelectorAll("[data-cols]")) {
              const rows = [...box.querySelectorAll("[data-row], tr")].map((r) =>
                [...r.children].filter((c) => c.getClientRects().length).map((c) => Math.round(c.getBoundingClientRect().left)),
              )
              // 左右に並べた表は別の列の組なので、行の始まりごとに比べる
              const groups = Map.groupBy(
                rows.filter((r) => r.length),
                (r) => r[0],
              )
              for (const g of groups.values())
                for (const r of g)
                  r.forEach(
                    (x, i) =>
                      g[0][i] !== undefined && Math.abs(x - g[0][i]) > 1 && out.push(`${box.getAttribute("aria-label") ?? box.tagName} の ${i + 1} 列目が ${x} と ${g[0][i]}`),
                  )
            }
            return out
          })
          if (bad.length) throw new Error(`列がそろっていない: ${bad.slice(0, 3).join(" / ")}`)
        })
      // 文や識別子は … で省略しない(読めなくなる)。例外はない
      if (full)
        await step(`spec ${s} ${v} no ellipsis`, async () => {
          const cut = await app
            .locator("#root")
            .evaluate((root) =>
              [...root.querySelectorAll("*")]
                .filter((el) => !el.matches("nav [data-nav-label][title]") && getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1)
                .map((el) => el.textContent.trim().slice(0, 40)),
            )
          if (cut.length) throw new Error(`… で省略している: ${cut.slice(0, 3).join(" / ")}`)
        })
      // 左右に並べた差分: 最初は折り返さず、左右は同じ幅(境目が真ん中)で、行の頭から見せ、片側を横に動かすともう片側も同じ位置に動き、
      // 行番号は動かない。「折り返す」を1つ押すと画面の差分すべてが折り返し、そこでも境目が真ん中・行の頭から見え、はみ出さない
      if (file.startsWith("scripts/fixtures/diff") && (await app.locator("main [data-split-diff]").count()))
        await step(`spec ${s} ${v} split diff`, async () => {
          // 全幅で描かれたことだけでは、片側の消失と元から片側だけの変更を区別できない。
          const expected = parseDoc(readFileSync(join(root, file + ".md"), "utf8"))
            .filter((b) => b.type === "diff")
            .map((b) => diffSides(b.code.diff!).map((lines) => lines.length))
          const fit = await app.locator("main").evaluate(diffFit)
          if (JSON.stringify(fit.counts) !== JSON.stringify(expected)) throw new Error(`差分の行数が元の変更と違う(${fit.counts} / ${expected})`)
          fitSeen.doc += fit.plain
          fitSeen.oneSided += fit.oneSided
          if (fit.wrapped) throw new Error(`差分が最初から折り返している(${fit.wrapped} 個の見出し)`)
          if (fit.out.length) throw new Error(fit.out.slice(0, 3).join(" / "))
          const { bad, more } = await app.locator("main").evaluate(async (m) => {
            const out = []
            let more = 0
            const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
            // 枠からはみ出している側は、端で切れた行の字そのものが続きの印になる。端にぼかし(フェード)を重ねない(影に見え、グラデーションの地になる)。
            // 右端に重なる要素が、切れた行の字(コード)か行の地であることを、はみ出す枠ごとに確かめる
            for (const pane of m.querySelectorAll("[data-diff-pane]")) {
              if (pane.scrollWidth <= pane.clientWidth + 1) continue
              more++
              // 重なりは画面に見えている所でしか測れないので、枠を画面に入れてから測る
              pane.scrollIntoView({ block: "center" })
              await frame()
              const box = pane.getBoundingClientRect()
              for (const el of pane.closest("[data-diff-hunk]").querySelectorAll("*")) {
                if (getComputedStyle(el).backgroundImage.includes("gradient")) {
                  out.push("差分の枠の端にぼかし(グラデーション)が重なる")
                  break
                }
              }
              const line = [...pane.querySelectorAll("[data-line]")].find((l) => l.scrollWidth && l.getBoundingClientRect().right > box.right + 1)
              const r = line?.getBoundingClientRect()
              const top = r && document.elementFromPoint(box.right - 2, r.top + r.height / 2)
              if (!line) out.push("はみ出す差分の枠に、端で切れた行がない")
              // 差分の外のもの(ほかの確かめで開いたままのダイアログなど)が画面の上に重なっているときは、差分の中の重なりだけを見る
              else if (top && pane.closest("[data-diff-hunk]").contains(top) && !line.contains(top))
                out.push(`差分の枠の右端で、切れた行の上に別の要素が重なる(${top?.tagName ?? "なし"} ${top?.getAttribute?.("class")?.slice(0, 40) ?? ""})`)
            }
            for (const d of m.querySelectorAll("[data-split-diff]")) {
              // 横のスクロールは見出し(hunk)ごとに左右で連動する
              for (const h of d.querySelectorAll("[data-diff-hunk]")) {
                const [l, r] = h.querySelectorAll("[data-diff-pane]")
                if (!r) continue
                const lw = l.getBoundingClientRect().width
                const rw = r.getBoundingClientRect().width
                // 左右は同じ幅(境目が真ん中)
                if (Math.abs(lw - rw) > 1.5) out.push(`折り返さない表示で、左右の幅が違う(${lw.toFixed(0)}:${rw.toFixed(0)})`)
                // ER図の変更前後の箱も、左右の半分が同じ幅
                if (l.scrollWidth > l.clientWidth || r.scrollWidth > r.clientWidth) {
                  // はみ出しの大きい側を動かす(小さい側は端で止まるので、もう片側の位置は動かした側の位置までしか合わない)
                  const pane = l.scrollWidth - l.clientWidth >= r.scrollWidth - r.clientWidth ? l : r
                  const other = pane === l ? r : l
                  const num = pane.querySelector("span.sticky")
                  const before = num?.getBoundingClientRect().left
                  pane.scrollLeft = 40
                  pane.dispatchEvent(new Event("scroll"))
                  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
                  const want = Math.min(pane.scrollLeft, other.scrollWidth - other.clientWidth)
                  if (Math.abs(other.scrollLeft - want) > 1) out.push(`片側を横に動かしても、もう片側が ${other.scrollLeft} のまま(${want} になるはず)`)
                  if (num && Math.abs(num.getBoundingClientRect().left - before) > 1) out.push("横に動かすと行番号も動く")
                  pane.scrollLeft = 0
                  pane.dispatchEvent(new Event("scroll"))
                }
              }
            }
            for (const box of m.querySelectorAll("[data-split]")) {
              const b = [...box.querySelectorAll('[data-cell^="before:"], [data-empty^="before:"]')][0]
              const a = [...box.querySelectorAll('[data-cell^="after:"], [data-empty^="after:"]')][0]
              if (a && b && Math.abs(a.getBoundingClientRect().width - b.getBoundingClientRect().width) > 1) out.push("ER図の変更前と変更後の幅が違う")
            }
            return { bad: out, more }
          })
          diffSeen.more += more
          if (bad.length) throw new Error(bad.slice(0, 3).join(" / "))
          // 折り返す表示で確かめ、終わったら戻す(同じページで次に開く文書も、最初の表示で確かめるため)
          if (!(await app.locator("main").evaluate(flipDiffWrap, true))) throw new Error("「折り返す」を1つ押しても、画面の差分すべてが折り返す表示にならない")
          const wrapped = await app.locator("main").evaluate(diffFit)
          if (JSON.stringify(wrapped.counts) !== JSON.stringify(expected)) throw new Error("折り返すと差分の行が欠ける")
          const back = await app.locator("main").evaluate(flipDiffWrap, false)
          fitSeen.wrapped += wrapped.wrapped
          if (wrapped.plain) throw new Error(`「折り返す」を押しても、折り返さない見出しが残る(${wrapped.plain} 個)`)
          if (wrapped.out.length) throw new Error(`折り返す表示: ${wrapped.out.slice(0, 3).join(" / ")}`)
          if (!back) throw new Error("「折り返す」をもう一度押しても、折り返さない表示に戻らない")
        })
      // 図の中の文字は、箱からはみ出したり切れたりしない(箱の大きさは文字を測って決め、入らなければ折り返す)
      if (full)
        await step(`spec ${s} ${v} diagram text fits`, async () => {
          await until(async () => !(await app.locator("main .react-flow.invisible").count()), 5000)
          const cut = await app.locator("main").evaluate((m) =>
            [...m.querySelectorAll(".react-flow__node *, .react-flow__edgelabel-renderer *")]
              // 読み上げだけの文(sr-only)は、わざと 1px に切ってあるので除く(時刻の札の「時刻・時間の条件」)
              .filter(
                (el) =>
                  el.children.length === 0 &&
                  el.textContent.trim() &&
                  !el.matches(".sr-only") &&
                  (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) &&
                  getComputedStyle(el).overflow !== "visible",
              )
              .map((el) => el.textContent.trim().slice(0, 40))
              .concat(
                // 箱そのものから中身がはみ出していないか(部品の箱は高さが決まっているので、折り返した文字が下にはみ出しうる)
                [...m.querySelectorAll(".react-flow__node-comp > div")].flatMap((b) => {
                  const r = b.getBoundingClientRect()
                  // 名前と技術の行(説明の吹き出しは箱の外に出すものなので除く)
                  return [...b.querySelectorAll(":scope > span.flex-col > span")]
                    .filter((t) => {
                      const q = t.getBoundingClientRect()
                      return q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1
                    })
                    .map((t) => `箱 ${t.textContent.trim().slice(0, 30)}`)
                }),
              ),
          )
          if (cut.length) throw new Error(`図の文字が切れている: ${cut.slice(0, 3).join(" / ")}`)
        })
      // 構成図: 線のラベルが部品の下に隠れたり、ラベルどうしが重なったりしない(再生の説明の吹き出しは、図の上に重ねて出すものなので除く)
      if (full && (await app.locator("main .react-flow").count()))
        await step(`spec ${s} ${v} labels`, async () => {
          await app.locator("main .react-flow__node-comp").first().waitFor({ timeout: 5000 })
          // 配置の候補を全部計算し終え、最初の見え方を決めるまでは図を隠している。隠れている間の途中の配置は見ない
          await until(async () => !(await app.locator("main .react-flow.invisible").count()), 5000)
          // ラベルと部品の位置が落ち着いてから見る
          await still(() =>
            app.locator("main").evaluate((m) =>
              [...m.querySelectorAll(".react-flow__edgelabel-renderer > div, .react-flow__node-comp")].map((e) => {
                const r = e.getBoundingClientRect()
                return [Math.round(r.left), Math.round(r.top)]
              }),
            ),
          )
          const bad = await app.locator("main").evaluate((m) => {
            const ov = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
            const out = []
            // 図ごとに比べる。枠より大きい図は枠の外が切れて見えないが、要素の位置は枠の外にもあるので、
            // ページ全体で比べると、隣の図の部品と「重なる」と誤って数えてしまう
            for (const f of m.querySelectorAll(".react-flow")) {
              const labels = [...f.querySelectorAll(".react-flow__edgelabel-renderer > div:not([data-bubble])")].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
              const nodes = [...f.querySelectorAll(".react-flow__node-comp")].map((e) => e.getBoundingClientRect())
              // ラベルはゾーンの背景や線より前にある(入れ子のゾーンの下に入ると薄く見える)。枠と画面の中に見えているものだけ確かめる
              const fr = f.getBoundingClientRect()
              for (const e of f.querySelectorAll(".react-flow__edgelabel-renderer > div:not([data-bubble])")) {
                const r = e.getBoundingClientRect()
                const cx = r.left + r.width / 2
                const cy = r.top + r.height / 2
                if (cx < fr.left || cx > fr.right || cy < fr.top || cy > fr.bottom || cy < 0 || cy > innerHeight) continue
                const top = document.elementFromPoint(cx, cy)
                if (top && !e.contains(top) && top.closest(".react-flow__node-zone")) out.push(`「${e.textContent}」がゾーンの下に隠れる`)
              }
              labels.forEach((l, i) => {
                if (nodes.some((n) => ov(n, l.r))) out.push(`「${l.t}」が部品に重なる`)
                labels.slice(i + 1).forEach((o) => ov(o.r, l.r) && out.push(`「${l.t}」と「${o.t}」が重なる`))
              })
            }
            return out
          })
          if (bad.length) throw new Error(bad.join(", "))
        })
      // 右クリックで、要素の名前と会話の書き出しをコピーするメニューが出る(図の部品も)
      if (perDoc("menu"))
        await step(`spec ${s} ${v} context menu`, async () => {
          // 見えている最初の要素(図の部品は、前の手順で図を寄せて枠の外に出ていることがあるので、指で押せるものを選ぶ)。
          // 前の手順の送りや図の配置で本文が動いている間に選ぶと、押すまでに別の物の下に入るので、止まってから選ぶ
          await still(() =>
            app
              .locator("main")
              .evaluate((m) => [m.scrollTop, m.scrollHeight, ...[...m.querySelectorAll("[data-ref]")].slice(0, 20).map((e) => Math.round(e.getBoundingClientRect().top))].join()),
          )
          const at = await app.locator("main").evaluate((m) =>
            [...m.querySelectorAll("[data-ref]")].findIndex((e) => {
              // 画面に入っていて、真ん中を押すとその要素に届く(図の枠に隠れていない)もの
              const r = e.getBoundingClientRect()
              const y = r.top + r.height / 2
              return y > 0 && y < innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, y))
            }),
          )
          if (at < 0) return
          const first = app.locator("main [data-ref]").nth(at)
          await first.click({ button: "right" })
          await app.getByRole("menuitem", { name: "会話の書き出しをコピー" }).waitFor({ timeout: 5000 })
          await page.keyboard.press("Escape")
          // 要素でない所(見出し)では止めず、ブラウザのメニューのままにする
          const blocked = await app
            .locator("main h1")
            .first()
            .evaluate((h) => {
              const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
              h.dispatchEvent(e)
              return e.defaultPrevented
            })
          if (blocked) throw new Error("要素でない所の右クリックでブラウザのメニューを止めている")
          frameSeen.add("menu")
        })
      // 埋め込んだ文法でコードに色が付く(関数・文字列の色)
      if (await app.locator('main [data-block="diff"]').count())
        await step(`spec ${s} ${v} highlight`, async () => {
          const colored = await app.locator("#root").evaluate((r) => r.querySelectorAll('span[style*="--color-code-fn"], span[style*="--color-new"]').length)
          if (!colored) throw new Error("コードに色が付いていない")
        })
      // 推す案は未決事項の下の1文「案n を推す。」だけで示す。どの文書でも、案の名前の太さ・「推す案」の字・推す案の行の塗りと枠で重ねて示さない
      if (await app.locator("main [data-reason]").count())
        await step(`spec ${s} ${v} recommend once`, async () => {
          const bad = await app.locator("main").evaluate((m) =>
            [...m.querySelectorAll("[data-reason]")].flatMap((r) => {
              const card = r.closest("[data-ref]")
              const out = [...card.querySelectorAll("[data-recommend]")].map(() => `${card.dataset.ref}: 「推す案」の字`)
              if (new Set([...card.querySelectorAll("[data-option-name]")].map((e) => getComputedStyle(e).fontWeight)).size > 1)
                out.push(`${card.dataset.ref}: 案の名前の太さが違う`)
              for (const row of card.querySelectorAll('[data-option="recommend"]'))
                for (const x of [row, ...row.querySelectorAll("*")]) {
                  const cs = getComputedStyle(x)
                  if (!/rgba\(.*, 0\)$|transparent/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0) out.push(`${card.dataset.ref}: 推す案の行の塗り・枠`)
                }
              return out
            }),
          )
          if (bad.length) throw new Error(`推す案を未決事項の下の1文のほかでも示している(${[...new Set(bad)].slice(0, 3).join(" / ")})`)
        })
      // ピル(新規・変更・削除・障害)と手順図のラベルの字は、ライトでもダークでも、下に重なる地の色に対して 4.5:1 以上。
      // ピルの地は半透明(bg-new/14 など)なので、不透明な祖先の地から順に重ねて塗った色と比べる(地の色だけを読むと、下の白や灰を見落とす)。
      // 主の色(primary とその淡い段・輪)は墨と灰に寄せる(藍の色相を残さない。利用者が藍を AI っぽい配色と判断した)
      await step(`spec ${s} ${v} pill contrast`, async () => {
        const low = await app.locator("main").evaluate((m) => {
          const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
          const paint = (layers) => {
            cv.clearRect(0, 0, 1, 1)
            for (const c of layers) {
              cv.fillStyle = c
              cv.fillRect(0, 0, 1, 1)
            }
            return [...cv.getImageData(0, 0, 1, 1).data.slice(0, 3)]
          }
          const alpha = (c) => (cv.clearRect(0, 0, 1, 1), (cv.fillStyle = c), cv.fillRect(0, 0, 1, 1), cv.getImageData(0, 0, 1, 1).data[3])
          const lum = (c) => c.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0)
          const out = []
          for (const e of m.querySelectorAll("[data-slot=badge], .react-flow__edgelabel-renderer > [data-step]")) {
            if (!e.getClientRects().length || !e.textContent.trim()) continue
            const layers = []
            let faded = false
            for (let x = e; x; x = x.parentElement) {
              const cs = getComputedStyle(x)
              if (+cs.opacity < 1) faded = true
              layers.unshift(cs.backgroundColor)
              if (alpha(cs.backgroundColor) === 255) break
            }
            // 薄くした手順(再生中のほかの手順)は、わざと退かせているので数えない
            if (faded) continue
            const [a, b] = [lum(paint([getComputedStyle(e).color])), lum(paint(["#fff", ...layers]))].sort((x, y) => y - x)
            const r = (a + 0.05) / (b + 0.05)
            if (r < 4.5) out.push(`${e.textContent.trim().slice(0, 16)} ${r.toFixed(2)}:1`)
          }
          for (const t of ["--color-primary", "--color-primary-soft", "--color-primary-ring"]) {
            const probe = document.createElement("i")
            probe.style.color = `var(${t})`
            m.append(probe)
            const c = paint([getComputedStyle(probe).color])
            probe.remove()
            if (Math.max(...c) - Math.min(...c) > 12) out.push(`${t} が墨・灰でない(rgb(${c.join(", ")}))`)
          }
          return out
        })
        if (low.length) throw new Error(`ピル・ラベルの字が地の色に対して薄いか、主の色に色相が残る(${[...new Set(low)].slice(0, 6).join(" / ")})`)
      })
      // 枠の中のダーク: 同じページで OS の設定をダークに切り替える。ビューアが切り替えに従い(テーマのボタンが「ライトにする」になる)、
      // 描き直しても空にならずエラーも出ない
      if (sandbox && scheme === "light") {
        await page.emulateMedia({ colorScheme: "dark" })
        await step(`spec ${s} dark blocks`, async () => {
          await app.getByRole("button", { name: "ライトにする" }).first().waitFor({ timeout: 3000 })
          await blocks()
        })
        await page.emulateMedia({ colorScheme: "light" })
        await app
          .getByRole("button", { name: "ダークにする" })
          .first()
          .waitFor({ timeout: 3000 })
          .catch(() => failures.push(`[${name}] spec ${s}: OS の設定をライトに戻してもダークのまま`))
      }
    }
  }
  await ctx.close()
}
// serve: 編集中の保存(線や部品の追加・削除、壊れた JSON、id の変更)で、画面が落ちず、直せば戻るか
const checkServe = async () => {
  const live = join(dir, "live")
  mkdirSync(live)
  const src = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
  const put = (name, data) => writeFileSync(join(live, name), typeof data === "string" ? data : JSON.stringify(data))
  // 空いているポートを OS に選ばせる。決め打ちや乱数の番号だと、ほかの serve と重なったとき
  // 起動に失敗したうえ、待ち受けている別の serve に話しかけて、全部の確認が落ちる
  const port = await new Promise((r) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as import("node:net").AddressInfo
      s.close(() => r(port))
    })
  })
  const proc = spawn("bun", [join(root, "packages/cli/bin/devview.js"), "serve", live, "--port", String(port)], { stdio: "ignore" })
  // 途中で例外になっても serve を残さない
  process.on("exit", () => proc.kill())
  // 立ち上がるまで待つ(固定の時間で待つと、遅い機械では早すぎ、速い機械では無駄になる)
  let up = false
  for (let i = 0; i < 100 && !up; i++) {
    up = await fetch(`http://127.0.0.1:${port}/api/specs`).then(
      (r) => r.ok,
      () => false,
    )
    if (!up) await new Promise((r) => setTimeout(r, 100))
  }
  if (!up) failures.push("[serve] 10 秒たっても立ち上がらない(以下の serve の失敗はこれが原因)")
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  /** save でファイルを保存し(なければ今の画面のまま)、読み直して描き終えた画面を確かめる */
  const check = async (label, expect, save?: () => void) => {
    if (save) {
      // 保存の通知を受けたビューアは、開いている文書を API から読み直す。その応答を、描き直しの始まりの合図にする
      const reloaded = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/specs" && new URL(r.url()).searchParams.has("view"), { timeout: 5000 }).catch(() => null)
      save()
      if (!(await reloaded)) failures.push(`[serve] ${label}: 保存しても読み直さない`)
    }
    // 応答のあと描き終えるまで(出るはずの文言があればそれが出るまで、なければ2フレーム)
    if (expect) await until(async () => (await page.locator("#root").innerText()).includes(expect))
    else await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const text = await page
      .locator("#root")
      .innerText()
      .catch(() => "")
    const alert = (
      await page
        .locator('[role="alert"]')
        .allInnerTexts()
        .catch(() => [])
    )
      .join(" ")
      .slice(0, 200)
    const bad = !text.trim() || !!alert
    if (errors.length || bad || (expect && !text.includes(expect)))
      failures.push(
        `[serve] ${label}: ${bad ? `画面が空/エラー表示(${alert || "空"}) ` : ""}${expect && !text.includes(expect) ? `「${expect}」が出ない ` : ""}${errors.splice(0).join(" | ")}`,
      )
  }
  await page.goto(`http://127.0.0.1:${port}/`)
  // 空で開いたときも購読を維持し、最初の保存で本文に切り替える。
  await check("空のフォルダ", "文書がありません")
  put("a.json", src)
  put("b.json", { ...src, feature: { ...src.feature, id: "other", title: "別のスペック" } })
  await page
    .locator("main .react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page
    .locator("main .react-flow__node-comp")
    .first()
    .click({ timeout: 2000 })
    .catch(() => {})
  const s1 = structuredClone(src)
  s1.components.push({ id: "extra", name: "Extra", kind: "worker" })
  s1.connections.push({ from: "api", to: "extra", label: "new" })
  await check("線と部品を足す", "Extra", () => put("a.json", s1))
  const s2 = structuredClone(s1)
  s2.components = s2.components.filter((c) => c.id !== "extra")
  s2.zones = []
  await check("部品とゾーンを消す(参照エラーが残る)", undefined, () => put("a.json", s2))
  // 壊れた JSON を保存しても、最後に読めた描画とスクロールの位置を残し、直せば同じ位置のまま描き直す
  // 壊す前と直した後を同じ中身にして、位置が変わらないことを見る(中身が変われば、ブラウザのスクロールの錨で位置がずれてよい)
  await check("元に戻す", src.feature.title, () => put("a.json", src))

  const scrollMain = (y?: number) => page.evaluate((y?: number) => (y === undefined ? document.querySelector("main").scrollTop : (document.querySelector("main").scrollTop = y)), y)
  await scrollMain(1500)
  const kept = await scrollMain()
  if (kept < 500) failures.push(`[serve] 本文を送れない(scrollTop ${kept})`)
  const keepsLast = async (label) => {
    const [text, nodes, y] = await Promise.all([page.locator("#root").innerText(), page.locator("main .react-flow__node-comp").count(), scrollMain()])
    if (await page.locator('[aria-label="検証結果"],[aria-label="接続中"]').count()) failures.push("[serve] 閲覧画面に検査・接続の表示が残る")
    if (text.includes("読めません") || !text.includes(src.feature.title) || !nodes) failures.push(`[serve] ${label}: 最後に読めた描画が消える`)
    if (Math.abs(y - kept) > 2) failures.push(`[serve] ${label}: スクロールの位置が ${kept} → ${y} に変わる`)
  }
  for (const label of ["壊れた JSON", "壊れた JSON をもう一度保存"]) {
    await check(label, undefined, () => put("a.json", "{ broken"))
    await keepsLast(label)
  }
  await check("直す", src.feature.title, () => put("a.json", src))
  await keepsLast("直す")
  // 文書(.md)を保存しても読み直す
  await check("文書を足す", "文書の保存", () => put("a.md", "## 文書の保存\n\n```devview api\n```\n"))
  await check("文書を消す", src.feature.title, () => rmSync(join(live, "a.md")))
  await check("feature.id を変える", src.feature.title, () => put("a.json", { ...src, feature: { ...src.feature, id: "renamed" } }))
  // データのない、文書だけのスペック: 題は最初の # 見出しから。チェックリスト・囲み・表・時系列・状態遷移・ファイルツリー・数値・比較・グラフ・トレースが描かれる
  const ops = () =>
    put(
      "ops.md",
      [
        "# リリースの手順\n\n> [!WARNING]\n> 金曜は出さない。\n\n- [ ] main を確かめる\n\n| 状態 | すること |\n|---|---|\n| 失敗 | 切り戻す |\n| 監視 | ✓ |\n",
        "```timeline\n09:00 出す\n```\n",
        "```states\n待機 -> 配布中: 出す\n配布中 -> 完了: 全台に届く\n配布中 -> 待機: 切り戻す\n```\n",
        "```tree\nsrc/\n  deploy.ts ~ 切り戻しを足した\n  old.ts -\n```\n",
        "```stats\n0.4% | エラー率 | しきい値 1% | good\n```\n",
        "```compare 変更前 | 変更後\n手で出す\n---\nCI で出す\n```\n",
        "```chart\n時刻 | エラー率 | p95\n09:00 | 0.2 | 0.5\n09:10 | 2.1 | 0.9\n09:20 | 0.3 | 0.6\n= 1 | しきい値\n@ 09:10 | 出した\n```\n",
        "```trace\nPOST /photos | 0 | 420\n  DB | 15 | 380 | slow\n```\n",
      ].join("\n"),
    )
  await check("文書だけのスペックを足す", undefined, ops)
  await page
    .locator('[aria-label="文書を切り替える"]')
    .click({ timeout: 3000 })
    .then(() => page.getByRole("menuitem", { name: "リリースの手順" }).click({ timeout: 3000 }))
    .catch(() => failures.push("[serve] 文書だけのスペックが切り替えのメニューに出ない"))
  await check("文書だけのスペックを開く", "切り戻す")
  await page.goBack()
  await check("文書の切り替えから戻る", src.feature.title)
  await page.goForward()
  await check("文書の切り替えを進む", "切り戻す")
  // 選んだ文書は URL(?doc=)に出し、読み直しても同じ文書を開く。URL で文書を選んで開ける
  if (new URL(page.url()).searchParams.get("doc") !== "ops") failures.push(`[serve] 選んだ文書が URL に出ない(${page.url()})`)
  await page.reload()
  await check("読み直しても同じ文書", "切り戻す")
  for (const [sel, what] of [
    ["main table", "表"],
    ['main input[type="checkbox"]', "チェックリスト"],
    ['main [data-block="timeline"]', "時系列"],
    ['main [data-block="states"] svg text', "状態遷移図"],
    ['main [data-block="tree"] li', "ファイルツリー"],
    ['main [data-block="stats"]', "数値"],
    ['main [data-block="compare"] [data-side]', "比較"],
    ['main [data-block="chart"] svg path', "グラフ"],
    ['main [data-block="trace"] [data-span]', "トレース"],
    ['main td [data-cell-mark="あり"]', "表の記号"],
  ])
    // 図(状態遷移図など)は配置(ELK の Worker)を待って描かれるので、本文の文字が出た後も少し待つ
    await page
      .locator(sel)
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => failures.push(`[serve] 文書だけのスペックで${what}が描かれない`))
  // 画像: 文書の下のフォルダの画像を埋め込んで描き、画像だけを保存し直しても読み直す
  mkdirSync(join(live, "shots"))
  copyFileSync(join(root, "scripts/fixtures/screenshot@2x.png"), join(live, "shots/s@2x.png"))
  await check("画像を貼る", undefined, () => appendFileSync(join(live, "ops.md"), "\n![アップロード中の画面](shots/s@2x.png)\n"))
  const shot = () => page.locator("main [data-image] img").first().getAttribute("src", { timeout: 2000 })
  const before = (await until(async () => (await shot())?.startsWith("data:image/png;base64,"), 3000)) ? await shot() : null
  if (!before) failures.push("[serve] 文書に貼った画像が data URI で描かれない")
  await check("画像を保存し直す", undefined, () => copyFileSync(join(root, "catalog/upload-before@2x.png"), join(live, "shots/s@2x.png")))
  if (before && !(await until(async () => (await shot()) !== before, 3000))) failures.push("[serve] 画像を保存し直しても、描いた画像が変わらない")
  try {
    execFileSync("bun", [join(root, "packages/cli/bin/devview.js"), "check", join(live, "ops.md")], { stdio: "ignore" })
  } catch {
    failures.push("[serve] 文書だけのスペックが check を通らない")
  }
  // 初回取得の失敗後も URL で指定した文書とページを開き、別ファイルの ID が重なってもそのまま読み続ける。
  put("ops.detail.md", "# 作業の詳細\n\n先に確認すること")
  await page.route(
    (url) => url.pathname === "/api/specs" && url.searchParams.get("view") === "ops" && !url.searchParams.has("file"),
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  )
  await page.goto(`http://127.0.0.1:${port}/?doc=ops&page=detail`)
  await check("初回取得の再試行", "先に確認すること")
  await check("ID の重複", undefined, () => put("b.json", { feature: { id: "ops", title: "別の手順" } }))
  await check("重複した ID の文書を保存", "追記した手順", () => appendFileSync(join(live, "ops.detail.md"), "\n追記した手順\n"))
  const afterSave = new URL(page.url())
  if (afterSave.searchParams.get("page") !== "detail" || afterSave.searchParams.get("doc") !== "ops (ops.md)")
    failures.push("[serve] 同じ ID の別文書が加わると現在のページを見失う")
  // その場で書いた構成図(ScopedSpec)は、図の中身が変わらない限り配置をやり直さない。保存の4秒後に「変わった要素」の強調が消えても、
  // 接続の印が変わっても、大きく見る画面で拡大した見え方はそのまま残る(配置をやり直すと最初の見え方に戻り、見ていた所を見失う)
  {
    const inline = readFileSync(join(root, "catalog/parts.md"), "utf8").match(/```devview\n(\{\n  "zones"[\s\S]*?\n\})\n```/)[1]
    const scoped = (more = "") => put("scoped.md", `# その場の図の配置\n\n\`\`\`devview\n${inline}\n\`\`\`\n${more}`)
    scoped()
    await until(async () => (await fetch(`http://127.0.0.1:${port}/api/specs`).then((r) => r.text())).includes("scoped"), 5000)
    await page.goto(`http://127.0.0.1:${port}/?doc=scoped`)
    const arch = page.locator('main [data-block="arch"]').first()
    await arch
      .locator(".react-flow__node-comp")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await arch
      .locator("[data-expand]")
      .first()
      .click({ timeout: 3000 })
      .catch(() => {})
    const ov = page.locator("[data-overlay]")
    await ov
      .locator(".react-flow__node-comp")
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => {})
    const view = () =>
      ov
        .locator(".react-flow__viewport")
        .first()
        .evaluate((v) => v.style.transform)
        .catch(() => "")
    // 保存して読み直し(ここは中身が変わるので組み直してよい)、組み直しが止まってから拡大する
    await page.clock.install()
    await check("その場の構成図のある文書を保存し直す", undefined, () => scoped("\n本文を足した。\n"))
    await still(view, 3000)
    for (let i = 0; i < 2; i++)
      await ov
        .locator('[data-zoom-band] [aria-label="拡大"]')
        .first()
        .click({ timeout: 2000 })
        .catch(() => {})
    await still(view, 2000)
    const zoomed = await view()
    // 強調が消えるのは保存の4秒後。そこを越えるまで見る
    await page.clock.fastForward(4600)
    await still(view, 2000)
    const after = await view()
    if (!zoomed) failures.push("[serve] その場の構成図を大きく見る画面で開けない(配置のやり直しを確かめられない)")
    else if (after !== zoomed) failures.push(`[serve] 保存の後の強調が消えたとき、その場の構成図の配置がやり直され、拡大した見え方が戻る(${zoomed} → ${after})`)
  }
  await ctx.close()
  proc.kill()
}

// 構成図の箱と線: 箱の中の文字は語の途中で折れず箱からはみ出さない、線はゾーンの見出しやクラウドの札の上を通らない、⚡ の横に影響の ID が出る。
// 列の幅で配置の向きが変わるので、広い列と狭い列の両方で見る
// shared: 同じ材料を同じ画面の大きさ(幅 × 高さ 1000)で開いているページ(eachDoc・checkArchFit)。あればそれを使い、開き直さない
/** 構成図・手順図の1本の線の折れの上限(checkArch)。並んで回り込む線どうし・ほかの線のラベルの下をくぐる所では引き直さないので、2 までは保証できない。これより折れを重ねない */
const BENDS_MAX = 6
const checkArch = async ([file, width], shared = undefined) => {
  const tag = `[arch ${file} 幅 ${width}]`
  const ctx = shared ? null : await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  if (!shared) await page.goto(base + file)
  // 構成図の箱が出るか、箱のない文書(text など)は本文と図が描き終わるまで待つ。箱だけを待つと、箱のない文書で上限まで待つ
  await until(
    () => page.locator("main").evaluate((m) => !!m.querySelector(".react-flow__node-comp") || (!!m.querySelector("article") && !m.querySelector(".react-flow.invisible"))),
    10000,
  )
  // 図は順に出てくる(recsys では最初の箱から 2 秒ほど箱が増え続ける)ので、箱と図の数が落ち着くまで待つ
  await still(() => page.evaluate(() => [document.querySelectorAll("main .react-flow__node-comp").length, document.querySelectorAll("main .react-flow").length]))
  // 箱の文字の確かめは文書の最初の構成図で行う。構成図の部品(data-block=arch)のない文書(部品カタログのその場の構成図など)は、下の図ごとの確かめだけにする
  const arch = page.locator('main [data-block="arch"]').first()
  const hasArch = (await arch.count()) > 0
  if (hasArch) await until(() => arch.evaluate((a) => !a.querySelector(".react-flow.invisible")), 5000)
  const r = !hasArch
    ? { bad: [], lines: 0, titles: 0, impacts: [] }
    : await arch.evaluate((a) => {
        const bad = []
        const alnum = /[A-Za-z0-9]/
        const kana = /[ァ-ヺー]/
        let lines = 0
        for (const node of a.querySelectorAll(".react-flow__node-comp")) {
          const box = node.querySelector("[data-ref]").getBoundingClientRect()
          for (const el of node.querySelectorAll("[data-text]")) {
            // 1文字ずつの位置から行の切れ目を見つけ、切れ目の前後の文字が同じ語に続く文字(英数字どうし・カタカナどうし)なら語の途中で折れている
            const chars = []
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
            let space = false
            for (let t; (t = walk.nextNode());)
              for (let i = 0; i < t.data.length; i++) {
                if (/\s/.test(t.data[i])) {
                  space = true
                  continue
                }
                const range = document.createRange()
                range.setStart(t, i)
                range.setEnd(t, i + 1)
                const q = range.getBoundingClientRect()
                chars.push({ c: t.data[i], top: q.top, right: q.right, h: q.height, space })
                space = false
              }
            for (let i = 1; i < chars.length; i++) {
              const [p, n] = [chars[i - 1], chars[i]]
              if (n.top - p.top < p.h / 2) continue
              lines++
              if (!n.space && ((alnum.test(p.c) && alnum.test(n.c)) || (kana.test(p.c) && kana.test(n.c))))
                bad.push(`「${el.textContent}」が「${p.c}」と「${n.c}」の間(語の途中)で折れる`)
            }
            if (chars.some((c) => c.right > box.right - 2)) bad.push(`「${el.textContent}」が箱からはみ出す`)
          }
        }
        const titles = [...a.querySelectorAll(".react-flow__node-zone [data-zone-title]")]
        const impacts = [...a.querySelectorAll(".react-flow__node-comp [data-impacts]")].map((e) => ({ zap: !!e.querySelector("svg"), text: e.textContent.trim() }))
        return { bad, lines, titles: titles.length, impacts }
      })
  for (const b of r.bad) failures.push(`${tag} ${b}`)
  if (file === "arch-text.html") {
    if (!r.lines) failures.push(`${tag} 折り返した箱の文字が見つからず、語の途中で折れないかを確かめられなかった`)
    if (r.titles < 2) failures.push(`${tag} ゾーンの見出しが見つからない(${r.titles})`)
    const ids = r.impacts
      .map((x) => x.text)
      .sort()
      .join(",")
    if (ids !== "I-1,I-1 · I-2,I-2" || r.impacts.some((x) => !x.zap)) failures.push(`${tag} ⚡ の横に影響の ID が区切って出ていない(${ids})`)
  }
  // 線の端(矢じり)は、部品の箱の縁に載せた札(新規・変更・削除・クラウド・障害)に刺さらない。文書のどの図でも見る
  await until(() => page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible")), 5000)
  const stuck = await page.locator("main").evaluate((m) => {
    const out = []
    for (const f of m.querySelectorAll(".react-flow")) {
      const tags = [...f.querySelectorAll(".react-flow__node-comp :is([data-slot=badge], [data-provider])")].map((e) => ({
        t: e.textContent,
        ref: e.closest("[data-ref]")?.getAttribute("data-ref"),
        r: e.getBoundingClientRect(),
      }))
      // 本文の図は縮図なので、矢じりも画面の上の縮め具合(k)で小さくなる。矢じりの長さと幅は k を掛けて見る
      const one = f.querySelector(".react-flow__node-comp")
      const k = one ? one.getBoundingClientRect().width / one.offsetWidth : 1
      for (const path of f.querySelectorAll(".react-flow__edge-path")) {
        const mx = path.getScreenCTM()
        const len = path.getTotalLength()
        // 矢じりの長さ(線の端から 12px)の間の点が、札の矩形に入るか。矢じりは線より幅があるので、札の周り 4px までを札とみる。
        // getTotalLength と点は図の中の座標なので長さはそのまま、札の周りは画面の上なので k を掛ける
        for (const d of [0, 3, 6, 9, 12].flatMap((x) => [x, len - x]).filter((x) => x >= 0 && x <= len)) {
          const p = path.getPointAtLength(d).matrixTransform(mx)
          const hit = tags.find(({ r }) => p.x > r.left - 4 * k && p.x < r.right + 4 * k && p.y > r.top - 4 * k && p.y < r.bottom + 4 * k)
          if (hit) {
            out.push(`${hit.ref} の「${hit.t}」の札に線の端が刺さる`)
            break
          }
        }
      }
    }
    return [...new Set(out)]
  })
  for (const b of stuck) failures.push(`${tag} ${b}`)
  // 文書のどの図(構成図・手順図・API の手順図)でも見る:
  // - 線を細かくたどり、ゾーンの見出し(題とクラウドの札)の矩形に入る点があれば、線が見出しの上を通っている
  // - 見出しから中の最初の部品(内側のゾーン)までは、通常の余白ほど(曲がる所のために 150px ほど空いていた)
  // - 線の読み上げは「部品の名前 → 部品の名前: ラベル」の日本語(React Flow の既定は英語の「Edge from a to b」)
  const frameBad = await page.locator("main").evaluate((m) => {
    const out = []
    for (const f of m.querySelectorAll(".react-flow")) {
      const where = f.closest("[data-ref]")?.getAttribute("data-ref") ?? "構成図"
      const titles = [...f.querySelectorAll(".react-flow__node-zone [data-zone-title]")].map((e) => ({
        name: e.textContent,
        r: e.getBoundingClientRect(),
        zone: e.closest(".react-flow__node-zone"),
      }))
      for (const path of f.querySelectorAll(".react-flow__edge-path")) {
        const mx = path.getScreenCTM()
        const len = path.getTotalLength()
        for (let d = 0; d <= len; d += 2) {
          const p = path.getPointAtLength(d).matrixTransform(mx)
          const hit = titles.find(({ r }) => p.x > r.left + 1 && p.x < r.right - 1 && p.y > r.top + 1 && p.y < r.bottom - 1)
          if (hit) {
            out.push(`${where}: 線がゾーンの見出し「${hit.name}」の上を通る`)
            break
          }
        }
      }
      for (const t of titles) {
        const z = t.zone.getBoundingClientRect()
        const inner = [...f.querySelectorAll(".react-flow__node-comp, .react-flow__node-zone")]
          .filter((n) => n !== t.zone)
          .map((n) => n.getBoundingClientRect())
          .filter((q) => q.left >= z.left && q.right <= z.right && q.top >= z.top && q.bottom <= z.bottom)
        const gap = Math.min(...inner.map((q) => q.top)) - t.r.bottom
        // 見出しの下の余白(ゾーンの上の余白から見出しの高さを引いた分)は 6px ほど。倍率を掛けても 24px を超えるなら空きすぎ
        if (inner.length && gap > 24) out.push(`${where}: ゾーンの見出し「${t.name}」から中の部品まで ${Math.round(gap)}px 空く`)
      }
      for (const e of f.querySelectorAll(".react-flow__edge")) {
        const l = e.getAttribute("aria-label") ?? ""
        if (!/^.+ [→↔] .+/.test(l) || /Edge from/.test(l)) {
          out.push(`${where}: 線の読み上げが「部品 → 部品: ラベル」の日本語でない(${l})`)
          break
        }
      }
    }
    return [...new Set(out)]
  })
  for (const b of frameBad) failures.push(`${tag} ${b}`)
  // 線は素直に引く(文書のどの構成図・手順図でも見る。持ち主のコメント「無駄に折れ曲がっている」):
  // - つながる2つの箱が同じ高さ(横に並ぶ)か同じ横の位置(縦に並ぶ)にあり、間をほかの箱がふさがないなら、線は1本の直線
  // - 1本の線の折れは BENDS_MAX まで(折れを何度も重ねて回り込む線にしない)
  const bendBad = await page.locator("main").evaluate((m, max) => {
    const out = []
    for (const f of m.querySelectorAll(".react-flow")) {
      const where = f.closest("[data-ref]")?.getAttribute("data-ref") ?? "構成図"
      const boxes = [...f.querySelectorAll(".react-flow__node-comp [data-ref]")].map((e) => ({ name: e.getAttribute("aria-label"), r: e.getBoundingClientRect() }))
      for (const path of f.querySelectorAll("path.react-flow__edge-path")) {
        // 角を丸めた線(roundedPath)の Q の制御点が曲がり角。始点(M)・曲がり角・終点(最後の L)を画面の座標にする
        const d = path.getAttribute("d") ?? ""
        const num = (s) => s.trim().split(/[ ,]+/).map(Number)
        const raw = [...d.matchAll(/([MQ])([^MLQ]*)/g)].map((x) => num(x[2]))
        const end = [...d.matchAll(/L([^MLQ]*)/g)].pop()
        if (end) raw.push(num(end[1]))
        const mx = path.getScreenCTM()
        const pts = raw.map(([x, y]) => new DOMPoint(x, y).matrixTransform(mx))
        let bends = 0
        for (let k = 1; k + 1 < pts.length; k++) {
          const [a, b, c] = [pts[k - 1], pts[k], pts[k + 1]]
          if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1) bends++
        }
        const name = path.closest(".react-flow__edge")?.getAttribute("aria-label") ?? ""
        if (bends > max) out.push(`${where}: 線「${name}」が ${bends} 回折れる`)
        if (!bends || pts.length < 2) continue
        const at = (p) => boxes.find(({ r }) => p.x >= r.left - 2 && p.x <= r.right + 2 && p.y >= r.top - 2 && p.y <= r.bottom + 2)
        const [a, b] = [at(pts[0]), at(pts[pts.length - 1])]
        if (!a || !b || a === b) continue
        for (const y of [true, false]) {
          const [ca, cb] = y ? [a.r.top + a.r.height / 2, b.r.top + b.r.height / 2] : [a.r.left + a.r.width / 2, b.r.left + b.r.width / 2]
          if (Math.abs(ca - cb) > 1) continue
          // 2つの箱の間の帯(向かい合う辺の間で、2つの箱の重なる高さ・幅)
          const [lo, hi] = y ? [Math.min(a.r.right, b.r.right), Math.max(a.r.left, b.r.left)] : [Math.min(a.r.bottom, b.r.bottom), Math.max(a.r.top, b.r.top)]
          if (hi <= lo) continue
          const [s0, s1] = y ? [Math.max(a.r.top, b.r.top), Math.min(a.r.bottom, b.r.bottom)] : [Math.max(a.r.left, b.r.left), Math.min(a.r.right, b.r.right)]
          const blocked = boxes.some(
            ({ r }) => (y ? r.right > lo && r.left < hi && r.bottom > s0 && r.top < s1 : r.bottom > lo && r.top < hi && r.right > s0 && r.left < s1) && r !== a.r && r !== b.r,
          )
          if (!blocked) out.push(`${where}: ${y ? "同じ高さ" : "同じ横の位置"}に並ぶ ${a.name} と ${b.name} の線「${name}」が直線でない(${bends} 回折れる)`)
        }
      }
    }
    return [...new Set(out)]
  }, BENDS_MAX)
  for (const b of bendBad) failures.push(`${tag} ${b}`)
  // 構成図の箱の印は、1つの事実を1か所で言う(本文の構成図。手順図は除く):
  // - 障害の図(どれかの箱に障害・劣化がある)では、変更をピルにも縁の色にもしない(劣化の琥珀と変更の琥珀が同じ箱に重なり、琥珀が2つの意味を持っていた)
  // - 「設計どおり」の印は出さない(当たり前の状態がほぼ全部の箱に付き、「設計と違う」を埋もれさせていた)
  // - 3つ以上の箱の図で、同じ区分のピルが半分を超える箱に付かない(全部が新規なら「新規」は何も見分けない。その区分は縁の色と凡例で言う)
  // - 凡例は文字で読めない印だけ: 障害・劣化と、ピルの付いた区分を並べない。ピルを付けずに縁の色だけにした区分は凡例に出す
  // - 凡例は縮図と一緒に縮めない(縮めると 5px ほどの文字になり読めない)。文字はどれも同じ灰
  // - 薄くした箱(強調の図で話題でない箱)には札・印を見せない
  const marks = await page.locator("main").evaluate((m) => {
    const out = []
    const seen = []
    for (const [i, f] of [...m.querySelectorAll('[data-block="arch"] .react-flow')].entries()) {
      if (f.closest("[data-flow-steps]")) continue
      const block = f.closest("[data-block]")
      const where = `${i + 1}枚目の構成図`
      const boxes = [...f.querySelectorAll(".react-flow__node-comp [data-ref]")]
      const status = boxes.some((b) => b.dataset.status)
      if (status && boxes.some((b) => b.dataset.change || b.dataset.pill)) out.push(`${where}: 障害の図で、変更をピルか縁の色で出している`)
      if (f.querySelector('.react-flow__node-comp [data-review="ok"]')) out.push(`${where}: 「設計どおり」の印が箱に出る`)
      // 箱の実装レビューの印は、図で使っている状態だけが凡例にも並ぶ(印の意味が title でしか読めないままにしない)
      const used = [...new Set([...f.querySelectorAll(".react-flow__node-comp [data-review]")].map((e) => e.dataset.review))].sort().join(" ")
      const listed = [...new Set([...block.querySelectorAll("[data-legend] [data-review]")].map((e) => e.dataset.review))].sort().join(" ")
      if (used !== listed) out.push(`${where}: 実装レビューの印が凡例と合わない(箱 ${used || "なし"}・凡例 ${listed || "なし"})`)
      if (used) seen.push("review-legend")
      const n = boxes.length
      for (const k of ["new", "modified", "removed"])
        if (n >= 3 && 2 * boxes.filter((b) => b.dataset.pill === k).length > n) out.push(`${where}: 「${k}」のピルが箱の半分を超えて付く`)
      const legend = block.querySelector("[data-legend]")
      const items = legend ? [...legend.querySelectorAll("[data-legend-item]")].map((e) => e.dataset.legendItem) : []
      const plain = [...new Set(boxes.filter((b) => b.dataset.change && !b.dataset.pill).map((b) => b.dataset.change))].sort().join()
      if (items.some((k) => k === "down" || k === "degraded")) out.push(`${where}: 凡例に障害・劣化が並ぶ(箱の札で読める)`)
      if (
        items
          .filter((k) => ["new", "modified", "removed"].includes(k))
          .sort()
          .join() !== plain
      )
        out.push(`${where}: 凡例の区分(${items.join("・")})が、ピルを付けずに縁の色だけにした区分(${plain})と合わない`)
      if (legend) {
        if (legend.closest("[data-thumb-scale]")) out.push(`${where}: 凡例が縮図と一緒に縮む`)
        const fs = Math.min(
          ...[...legend.querySelectorAll("[data-legend-item]")].map(
            (e) => (parseFloat(getComputedStyle(e).fontSize) * e.getBoundingClientRect().height) / Math.max(1, e.offsetHeight),
          ),
        )
        if (fs < 11) out.push(`${where}: 凡例の文字が ${fs.toFixed(1)}px に縮む`)
        const colors = new Set([...legend.querySelectorAll("[data-legend-item]")].map((e) => getComputedStyle(e).color))
        if (colors.size > 1) out.push(`${where}: 凡例の文字の色がそろわない`)
      }
      // 本文の縮図では説明の吹き出しを出さないので、名前に点線の下線(指を置くと説明が出る印)も付けない
      if (!f.closest("[data-overlay]") && boxes.some((b) => getComputedStyle(b.querySelector("[data-has-tip]") ?? b).textDecorationLine.includes("underline")))
        out.push(`${where}: 本文の縮図で、出ない吹き出しの点線の下線が名前に付く`)
      for (const b of boxes.filter((b) => b.className.includes("opacity-45")))
        for (const t of b.querySelectorAll("[data-slot=badge], [data-provider], [data-review], [data-impacts]"))
          if (t.checkVisibility({ visibilityProperty: true })) {
            out.push(`${where}: 薄くした箱 ${b.dataset.ref} に「${t.textContent || t.dataset.review}」の印が見える`)
            break
          }
    }
    return { out: [...new Set(out)], seen }
  })
  for (const b of marks.out) failures.push(`${tag} ${b}`)
  for (const k of marks.seen) seen.add(k)
  await ctx?.close()
}

// 構成図の最初の見え方。文書のすべての構成図(data-block=arch)で見る:
// - ゾーン・部品・線のラベルが、枠の中に余白付きで入る(最初の表示は縮めないので、配置そのものを列の幅に収める)
// - 線が図(ゾーンと部品の範囲)の中を通る(図の外を大回りしない)
// - 線のラベルがゾーンの枠線・見出しに重ならない
// - 図の操作のボタン(画像・大きく見る)が図の枠の内側にある
// - 中身が枠の左右の真ん中にある
// - 部品の札(新規・変更・削除・クラウド・障害・劣化)が箱の枠線にかからない
// - 状態や変更の区分を使う図には、使っている区分だけの凡例が出て、部品に重ならない
// - 削除した部品の replacedBy に「→ 〇〇 に置き換え」の札が出て、押すと置き換え先の部品が見える所に来る
// - 部品の説明の吹き出しが、ほかの部品に重ならない(広い列のときに見る)
// 画面の低いときも見る(枠の高さを画面の何倍かで止めると、上下の端の部品が枠の外に出ていた)
// page は、その材料の文書を開いた(切り替えた)直後のページ(eachDoc)
const checkArchFit = async ([file, width, height], page) => {
  const tag = `[arch-fit ${file.split("/").pop()} ${width}x${height}]`
  const spec = JSON.parse(readFileSync(file, "utf8"))
  const replaced = Object.fromEntries(
    spec.components.filter((c) => c.change === "removed" && c.replacedBy && spec.components.some((x) => x.id === c.replacedBy)).map((c) => [c.id, c.replacedBy]),
  )
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const archs = page.locator('main [data-block="arch"]')
  // 構成図を置いていない文書(手順図や ER 図だけの文書)は待たずに飛ばす
  const n = await archs.count()
  if (n) {
    await archs
      .first()
      .locator(".react-flow__node-comp")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await until(() => page.locator("main").evaluate((m) => !m.querySelector('[data-block="arch"] .react-flow.invisible')), 5000)
  }
  // 実装レビューの照合の印は構成図だけに出し、手順図の箱には出さない(手順を読むのに使わず、ガントの「済み」と同じ緑のチェックに読める)
  if (spec.review?.items?.length) {
    const inFlow = await page.locator("main").evaluate((m) => m.querySelectorAll("[data-flow-steps] .react-flow__node-comp [data-review]").length)
    if (inFlow) failures.push(`${tag} 手順図の箱に実装レビューの照合の印が出る(${inFlow} 個)`)
  }
  // checkArch は読み取るだけなので、最初の見え方の確かめ(置き換えの札を押す・説明に指を置く)より先に行う
  const same = `${file
    .split("/")
    .pop()
    .replace(/\.json$/, "")}.html`
  await checkArch([same, width], page)
  // hub は札にまとめた後も、列の幅の2列の配置で長い線が3本、右の部品の脇の通り道を走る(図の枠の外は回らない)。線の引き方の課題として、外を回る線の確かめだけ外す
  const around = !file.endsWith("/hub.json")
  for (let i = 0; i < n; i++) {
    const arch = archs.nth(i)
    const r = await arch.evaluate((a, around) => {
      const bad = []
      const frame = a.querySelector(".react-flow").getBoundingClientRect()
      const rect = (e) => e.getBoundingClientRect()
      // 本文の図は縮図なので、余白や離れ具合は画面の上の縮め具合(k)を掛けて見る
      const one = a.querySelector(".react-flow__node-comp")
      const k = one ? rect(one).width / one.offsetWidth : 1
      const nodes = [...a.querySelectorAll(".react-flow__node-comp, .react-flow__node-zone")].map((e) => ({ name: e.textContent.slice(0, 20), r: rect(e) }))
      const labels = [...a.querySelectorAll(".react-flow__edgelabel-renderer > div")].map((e) => ({
        name: `線のラベル「${e.textContent}」`,
        r: rect(e),
        head: e.hasAttribute("data-head"),
      }))
      const paths = [...a.querySelectorAll(".react-flow__edge-path")].map((e) => ({ r: rect(e) }))
      const all = [...nodes, ...labels, ...paths]
      const left = Math.min(...all.map((x) => x.r.left)) - frame.left
      const right = frame.right - Math.max(...all.map((x) => x.r.right))
      const M = 8 * k
      for (const x of [...nodes, ...labels]) if (x.r.top < frame.top + M || x.r.bottom > frame.bottom - M) bad.push(`${x.name} が最初の表示の枠の外(上下)にある`)
      for (const x of [...nodes, ...labels]) if (x.r.left < frame.left + 2 * k || x.r.right > frame.right - 2 * k) bad.push(`${x.name} が最初の表示の枠の外(左右)にある`)
      // 線は、ゾーンと部品を囲む範囲から、線の通り道1〜2本分(40px)ほどしか出ない(図の外を回る線は、どこへ行くのか追えない)。
      // 一番外の部品の脇を回る線は、ELK が部品から線の間隔ぶん離した通り道に引くので、その分は外に出てよい
      const box = {
        l: Math.min(...nodes.map((x) => x.r.left)),
        r: Math.max(...nodes.map((x) => x.r.right)),
        t: Math.min(...nodes.map((x) => x.r.top)),
        b: Math.max(...nodes.map((x) => x.r.bottom)),
      }
      for (const e of around ? a.querySelectorAll(".react-flow__edge") : []) {
        const q = rect(e.querySelector(".react-flow__edge-path"))
        if (q.left < box.l - 40 * k || q.right > box.r + 40 * k || q.top < box.t - 40 * k || q.bottom > box.b + 40 * k)
          bad.push(`線「${e.getAttribute("aria-label")}」が図の外を回る`)
      }
      // 線のラベルは、ゾーンの枠線をまたがず、見出しに重ならない
      for (const z of a.querySelectorAll(".react-flow__node-zone")) {
        const q = rect(z)
        const t = z.querySelector("[data-zone-title]")
        const tr = t && rect(t)
        for (const l of labels) {
          const r = l.r
          const crossV = [q.left, q.right].some((x) => x > r.left + 1 && x < r.right - 1) && r.bottom > q.top && r.top < q.bottom
          const crossH = [q.top, q.bottom].some((y) => y > r.top + 1 && y < r.bottom - 1) && r.right > q.left && r.left < q.right
          const onTitle = tr && r.left < tr.right && tr.left < r.right && r.top < tr.bottom && tr.top < r.bottom
          // 長い線の出発点の写し(data-head)は、ゾーンの間の狭い隙間を通る線では枠に重ねてでも置く(写しがないと出発点で線を見分けられない)
          if ((crossV || crossH) && !l.head) bad.push(`${l.name} がゾーン「${t?.textContent}」の枠線に重なる`)
          if (onTitle) bad.push(`${l.name} がゾーンの見出し「${t.textContent}」に重なる`)
        }
      }
      const tools = a.querySelector("[data-part-tools]")
      if (tools && rect(tools).top < rect(a).top) bad.push("図の操作のボタンが部品の枠の外にある")
      if (Math.abs(left - right) > 4) bad.push(`中身が左右の真ん中にない(左 ${Math.round(left)}px・右 ${Math.round(right)}px)`)
      for (const t of a.querySelectorAll(".react-flow__node-comp :is([data-slot=badge], [data-provider], [data-hub-tag], [data-hub-from])")) {
        const box = rect(t.closest("[data-ref]"))
        const q = rect(t)
        if (q.top < box.top + 2 * k || q.bottom > box.bottom - 2 * k || q.left < box.left + 2 * k || q.right > box.right - 2 * k)
          bad.push(`${t.closest("[data-ref]").dataset.ref} の「${t.textContent}」の札が箱の枠線にかかる`)
      }
      const comps = [...a.querySelectorAll(".react-flow__node-comp [data-ref]")]
      const legend = a.querySelector("[data-legend]")
      const items = legend ? [...legend.querySelectorAll("[data-legend-item]")].map((e) => e.dataset.legendItem) : []
      // 凡例は文字で読めない印だけ: 障害・劣化(札で読める)とピルの付いた区分は並べず、ピルを付けずに縁の色だけにした区分を並べる
      const plain = [...new Set(comps.filter((c) => c.dataset.change && !c.dataset.pill).map((c) => c.dataset.change))].sort()
      if (items.some((k) => k === "down" || k === "degraded")) bad.push(`凡例に障害・劣化が並ぶ(${items.join("・")})`)
      if (
        plain.join() !==
        items
          .filter((k) => !k.startsWith("line-") && !k.startsWith("review-"))
          .sort()
          .join()
      )
        bad.push(`凡例の変更の区分(${items.join("・")})が、ピルを付けずに縁の色だけにした区分(${plain.join("・")})と合わない`)
      // 線の種類(非同期の破線・削除する線の細かい破線・戻りの白抜きの矢じり)も、図で使っているものだけが凡例に出る
      const edgePaths = [...a.querySelectorAll(".react-flow__edge-path")]
      const dash = (d) => edgePaths.some((e) => e.style.strokeDasharray.replace(/px|,/g, "").replace(/\s+/g, " ").trim() === d)
      const used = [dash("5 4") && "line-async", dash("2 3") && "line-removed", edgePaths.some((e) => /arrow(?!closed)/i.test(e.getAttribute("marker-end") ?? "")) && "line-back"]
        .filter(Boolean)
        .sort()
      if (
        used.join() !==
        items
          .filter((k) => k.startsWith("line-"))
          .sort()
          .join()
      )
        bad.push(`凡例の線の種類(${items.join("・")})が図で使っている線(${used.join("・")})と合わない`)
      // 本文の縮図では、凡例は縮める層の外の枠の下の行に置き、部品の配置で角を跳ばない。枠の中の枠にしない(凡例の箱に縁を付けない)
      if (legend && legend.dataset.legend !== "foot") bad.push(`凡例が枠の下の行でなく ${legend.dataset.legend} に置かれる`)
      if (legend && [legend, ...legend.querySelectorAll("div")].some((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0))
        bad.push("凡例が縁のある箱になっている(図の枠の中の枠)")
      // 凡例の枠(div)は左右に広いので、中の文字の並びの矩形で見る
      for (const q of legend ? [...legend.children].map(rect) : [])
        for (const x of nodes) if (q.left < x.r.right && x.r.left < q.right && q.top < x.r.bottom && x.r.top < q.bottom) bad.push(`凡例が ${x.name} に重なる`)
      return {
        bad,
        legend: !!legend,
        replacedTags: Object.fromEntries([...a.querySelectorAll("[data-replaced]")].map((e) => [e.closest("[data-ref]").dataset.ref, e.dataset.replaced])),
        texts: [...a.querySelectorAll("[data-replaced]")].map((e) => e.textContent),
      }
    }, around)
    for (const b of r.bad) failures.push(`${tag} ${b}`)
    // 線の読みやすさ(9周目のレビュー: cost・saga):
    // - 別々の線の平行な区間は、読める間隔を空けて並ぶ。配置は 24px を空け、線の束の中で両隣とも近く空けられない所だけ真ん中に置く(密な wide・recsys で 16〜20px)。
    //   隣の線と1本に見える 15px 未満(9周目の cost の 13px)と、重なって1本になる線は失敗にする。同じ部品へ入る線どうしは、行き先が同じなので取り違えても困らない
    // - 線は、線の端でない部品の辺に沿って近く(16px 未満)を長く(300px より。部品1つ分を越えて)走らない(部品の枠の一部に見え、どこへ行く線か追えない)
    // - 長い線(900px より)には、出発点の近く(320px 以内)にもラベルがある(行き先の手前のラベルまで、線を目で追わなくてよい)
    // 線の集まる部品(ハブ。6本以上)から出る長い線は、出発点の近くに写しを置かない(ハブの周りに写しが並ぶと線が倍に見える)
    const degree = {}
    for (const k of spec.connections ?? []) for (const id of new Set([k.from, k.to])) degree[id] = (degree[id] ?? 0) + 1
    const hubNames = (spec.components ?? []).filter((c) => (degree[c.id] ?? 0) >= 6).map((c) => c.name)
    const lines = await arch.evaluate((a, hubNames) => {
      const bad = []
      // 画面の上の倍率(本文の縮図の縮め具合)。部品の箱の描いた幅と元の幅の比
      const one = a.querySelector(".react-flow__node-comp")
      const zoom = one ? one.getBoundingClientRect().width / one.offsetWidth : 1
      const comps = [...a.querySelectorAll(".react-flow__node-comp")].map((n) => n.getBoundingClientRect())
      const edges = [...a.querySelectorAll(".react-flow__edge")].map((e) => {
        const p = e.querySelector(".react-flow__edge-path")
        const m = p.getScreenCTM()
        const len = p.getTotalLength()
        const pts = []
        for (let d = 0; d <= len; d += 2) pts.push(p.getPointAtLength(d).matrixTransform(m))
        return { id: e.getAttribute("data-id"), name: e.getAttribute("aria-label"), len: len * zoom, pts }
      })
      // 点の列を、縦横の区間にまとめる(角の丸みの所は短い区間になり、20px 未満は数えない)
      const segs = []
      edges.forEach((e, i) => {
        const P = e.pts
        let s = 0
        for (let k = 1; k <= P.length; k++) {
          const h = (u, v) => Math.abs(P[v].y - P[u].y) < 0.6
          const v = (u, w) => Math.abs(P[w].x - P[u].x) < 0.6
          if (k < P.length && ((h(s, k) && h(k - 1, k)) || (v(s, k) && v(k - 1, k)))) continue
          const A = P[s],
            B = P[k - 1]
          if (Math.hypot(A.x - B.x, A.y - B.y) > 20)
            segs.push({
              i,
              h: Math.abs(A.y - B.y) < 1,
              at: Math.abs(A.y - B.y) < 1 ? A.y : A.x,
              lo: Math.abs(A.y - B.y) < 1 ? Math.min(A.x, B.x) : Math.min(A.y, B.y),
              hi: Math.abs(A.y - B.y) < 1 ? Math.max(A.x, B.x) : Math.max(A.y, B.y),
            })
          s = k - 1
        }
      })
      const run = (p, q) => Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo)
      const at = (pt) => comps.findIndex((r) => pt.x >= r.left - 2 && pt.x <= r.right + 2 && pt.y >= r.top - 2 && pt.y <= r.bottom + 2)
      const sameEnd = (e, f) => at(e.pts[e.pts.length - 1]) >= 0 && at(e.pts[e.pts.length - 1]) === at(f.pts[f.pts.length - 1])
      // 同じ部品から出る線が1本の幹に重なるのはよい(部品が1列に並ぶ配置で、縁に並ぶ線の束を幹にまとめる)。少しずれて並ぶのは線が二重に見えるので数える
      const sameStart = (e, f) => at(e.pts[0]) >= 0 && at(e.pts[0]) === at(f.pts[0])
      for (let x = 0; x < segs.length; x++)
        for (let y = x + 1; y < segs.length; y++) {
          const [p, q] = [segs[x], segs[y]]
          const gap = Math.abs(p.at - q.at)
          if (p.i !== q.i && p.h === q.h && gap < 15 * zoom && run(p, q) > 40 && !sameEnd(edges[p.i], edges[q.i]) && !(gap < 0.5 && sameStart(edges[p.i], edges[q.i])))
            bad.push(`線「${edges[p.i].name}」と「${edges[q.i].name}」が ${Math.round(gap / zoom)}px の間隔で並ぶ`)
        }
      for (const s of segs) {
        const e = edges[s.i]
        const [A, B] = [e.pts[0], e.pts[e.pts.length - 1]]
        const inside = (p, r) => p.x >= r.left - 2 && p.x <= r.right + 2 && p.y >= r.top - 2 && p.y <= r.bottom + 2
        for (const r of comps) {
          if (inside(A, r) || inside(B, r)) continue
          const sides = s.h ? [r.top, r.bottom] : [r.left, r.right]
          const d = Math.min(...sides.map((v) => Math.abs(v - s.at)))
          const along = s.h ? run(s, { lo: r.left, hi: r.right }) : run(s, { lo: r.top, hi: r.bottom })
          if (d > 0.5 && d < 16 * zoom && along > 300 * zoom) bad.push(`線「${e.name}」が部品の辺から ${Math.round(d / zoom)}px の所を沿って走る`)
        }
      }
      const labels = [...a.querySelectorAll(".react-flow__edgelabel-renderer [data-edge]")].map((l) => ({ edge: l.dataset.edge, r: l.getBoundingClientRect() }))
      for (const e of edges) {
        // 手順のラベル(番号つき)は手順ごとの箱なので写さない(手順図は手順の番号で線を追える)
        if (e.len <= 900 || !/: /.test(e.name) || /: (?:[①-⑳]|\(\d+\))/.test(e.name) || hubNames.some((n) => e.name.startsWith(`${n} → `))) continue
        const s = e.pts[0]
        const near = labels.some((l) => l.edge === e.id && Math.hypot(l.r.left + l.r.width / 2 - s.x, l.r.top + l.r.height / 2 - s.y) < 320 * zoom)
        if (!near) bad.push(`長い線「${e.name}」(${Math.round(e.len)}px)の出発点の近くにラベルがない`)
      }
      return [...new Set(bad)]
    }, hubNames)
    for (const b of lines) failures.push(`${tag} ${b}`)
    // ハブを中心にした図(saga-bus: 9周目の saga。注文イベントに4つのサービスが発行・購読する)の高さの上限。箱は 256px 以上なので列には2つずつしか並ばず、
    // 部品9つのゾーンと上下の外部の帯で7段が下限になる。段の間を線の束で広げすぎていないか(1段が 270px を超えないか)を見る
    const cap = { "saga-bus.json": 1950 }[file.split("/").pop()]
    if (cap && width >= 1400) {
      const h = await arch.evaluate((a) => a.querySelector(".react-flow").getBoundingClientRect().height)
      if (h > cap) failures.push(`${tag} ハブを中心にした図が縦に長すぎる(${Math.round(h)}px)`)
    }
    // 共通の行き先(ハブ)へ入る線は札にまとめる(hub に部品15・線35。地図と正本に8本ずつ入る):
    // 入る線は描かず、出る側の部品に行き先の札、ハブに入ってくる部品の札が並ぶ。札を押すとハブへ移る
    if (file.endsWith("/hub.json") && width >= 1400 && i === 0) {
      const from = {}
      for (const k of spec.connections) if (k.from !== k.to) (from[k.to] ??= new Set()).add(k.from)
      const hubs = Object.keys(from).filter((id) => from[id].size >= 5)
      const nameOf = (id) => spec.components.find((c) => c.id === id).name
      const got = await arch.evaluate((a) => ({
        edges: [...a.querySelectorAll(".react-flow__edge")].map((e) => e.getAttribute("aria-label")),
        out: [...a.querySelectorAll("[data-hub-tag]")].map((t) => `${t.closest("[data-ref]").dataset.ref}>${t.dataset.hubTag}`),
        into: [...a.querySelectorAll("[data-hub-from]")].map((t) => `${t.dataset.hubFrom}>${t.closest("[data-ref]").dataset.ref}`),
      }))
      const want = spec.connections.filter((k) => hubs.includes(k.to) && k.from !== k.to).map((k) => `${k.from}>${k.to}`)
      if (hubs.length !== 2) failures.push(`${tag} 5つ以上の部品から線が入るハブが地図と正本の2つでない(${hubs.join("・")})`)
      if (want.sort().join() !== got.out.sort().join()) failures.push(`${tag} ハブへの行き先の札がまとめた線と合わない(札 ${got.out.length}・線 ${want.length})`)
      if (want.sort().join() !== got.into.sort().join()) failures.push(`${tag} ハブに入ってくる部品の札がまとめた線と合わない(札 ${got.into.length}・線 ${want.length})`)
      const drawn = got.edges.filter((l) => hubs.some((h) => (l ?? "").includes(` → ${nameOf(h)}`)))
      if (drawn.length) failures.push(`${tag} ハブへ入る線が札にまとめられず描かれている(${drawn.slice(0, 2).join(" / ")})`)
      // 一番上の部品の行き先の札を押すと、下の端のハブが画面に入る
      const k = want.find((x) => x.endsWith(">maps"))
      const [src, hub] = k.split(">")
      await arch.locator(`.react-flow__node[data-id="${src}"] [data-hub-tag="${hub}"]`).click()
      const inView = () =>
        arch.evaluate((a, hub) => {
          const r = a.querySelector(`.react-flow__node[data-id="${hub}"] [data-ref]`).getBoundingClientRect()
          return r.top >= 0 && r.bottom <= innerHeight
        }, hub)
      if (!(await until(inView, 3000))) failures.push(`${tag} 行き先の札「→ ${nameOf(hub)}」を押しても、${nameOf(hub)} が画面に入らない`)
    }
    if (r.legend) seen.add("legend")
    for (const [id, to] of Object.entries(replaced)) {
      if (!(await arch.locator(`.react-flow__node[data-id="${id}"]`).count())) continue
      const toName = spec.components.find((x) => x.id === to).name
      if (r.replacedTags[id] !== to || !r.texts.some((t) => t.replace(/\s+/g, "") === `→${toName}に置き換え`.replace(/\s+/g, "")))
        failures.push(`${tag} 削除した ${id} に「→ ${toName} に置き換え」の札が出ない`)
      else {
        seen.add("replaced")
        // 置き換え先の行は押せる案内なので、削除の赤ではなく墨の字と下線(ほかのリンクと同じ)
        const look = await arch.locator(`.react-flow__node[data-id="${id}"] [data-replaced]`).evaluate((e) => {
          const p = document.createElement("i")
          p.style.color = "var(--color-err)"
          document.body.append(p)
          const err = getComputedStyle(p).color
          p.remove()
          const s = getComputedStyle(e)
          return { red: s.color === err, line: s.textDecorationLine.includes("underline") }
        })
        if (look.red || !look.line) failures.push(`${tag} 置き換え先の行(${id})が、下線のある墨のリンクでない(赤 ${look.red}・下線 ${look.line})`)
        await arch.locator(`.react-flow__node[data-id="${id}"] [data-replaced]`).click()
        const ok = await until(() =>
          arch.evaluate((a, to) => {
            const f = a.querySelector(".react-flow").getBoundingClientRect()
            const q = a.querySelector(`.react-flow__node[data-id="${to}"]`).getBoundingClientRect()
            return q.left >= f.left && q.right <= f.right && q.top >= f.top && q.bottom <= f.bottom && q.top >= 0 && q.bottom <= innerHeight
          }, to),
        )
        if (!ok) failures.push(`${tag} 置き換えの札を押しても、置き換え先の ${to} が見える所に来ない`)
      }
    }
    if (seen.has("tip")) continue
    // 説明の吹き出し: 大きく見る画面で説明のある部品に指を置き、吹き出しがほかの部品に重ならないか(本文の縮図では吹き出しを出さない)
    if (!(await arch.locator(".react-flow__node-comp [data-has-tip]").count())) continue
    await arch
      .locator("[data-thumb]")
      .first()
      .click({ position: { x: 4, y: 4 } })
    const big = page.locator("[data-overlay]")
    await until(() => big.evaluate((o) => !!o.querySelector(".react-flow__node-comp") && !o.querySelector(".react-flow.invisible")).catch(() => false), 8000)
    const tips = big.locator(".react-flow__node-comp:has([data-has-tip])")
    for (let k = 0; k < (await tips.count()); k++) {
      const node = tips.nth(k)
      // 指を置く所は箱の真ん中。画面の中なら送らずにそのまま動かす(hover は押せるかの確かめと送りが毎回入り、部品の多い図で重い)
      // 大きく見る画面で見えている部品だけを見る(図の一部を見せるので、枠の外の部品には指を置けない)
      const at = await node.evaluate((nd) => {
        const r = nd.getBoundingClientRect()
        const f = nd.closest(".react-flow").getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        return r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom && nd.contains(document.elementFromPoint(x, y)) ? [x, y] : null
      })
      if (!at) continue
      await page.mouse.move(at[0], at[1])
      // 吹き出しが出てから測る(出ない部品は null のまま)
      await until(() => node.evaluate((nd) => !!nd.querySelector("[data-tip] > div")), 500)
      const hit = await node.evaluate((nd) => {
        const tip = nd.querySelector("[data-tip] > div")
        if (!tip) return null
        const t = tip.getBoundingClientRect()
        const self = nd.getAttribute("data-id")
        // 隠さないのは、指を置いて光るつながる部品(ほかは薄くなる)。大きく見る画面は図の一部を見せることが多く、見えている範囲に空きがなければ薄い部品には重ねる
        const others = [...nd.closest(".react-flow").querySelectorAll(".react-flow__node-comp")].filter(
          (o) => o.getAttribute("data-id") !== self && !o.querySelector("[data-ref]")?.className.includes("opacity-45"),
        )
        const o = others.find((x) => {
          const q = x.getBoundingClientRect()
          return t.left < q.right - 1 && q.left + 1 < t.right && t.top < q.bottom - 1 && q.top + 1 < t.bottom
        })
        // 吹き出しは指を置いた箱のそばに出し、尾はその箱の辺を指す(離れて出すと、間に入った別の部品の説明に読めた)。
        // 接する所がどこも図の文字に被るときだけ、離した所(尾は付けたまま)か、尾のない空き地(free)・図の枠の下(dock-below)に出る(文字を隠さないことは bubbleHides で見る)
        const b = nd.querySelector("[data-ref]").getBoundingClientRect()
        const side = tip.parentElement.dataset.side
        const gap = { top: b.top - t.bottom, bottom: t.top - b.bottom, left: b.left - t.right, right: t.left - b.right }[side]
        const tail = tip.querySelector(":scope > span[aria-hidden]")?.getBoundingClientRect()
        const along = tail && (side === "top" || side === "bottom" ? [tail.left + tail.width / 2, b.left, b.right] : [tail.top + tail.height / 2, b.top, b.bottom])
        if (side !== "free" && (!(gap >= -1) || !along || along[0] < along[1] || along[0] > along[2]))
          return `${self} の説明の吹き出しが箱に重なるか、尾が箱を指さない(${side}・間 ${Math.round(gap)}px)`
        if (o) return `${self} の説明の吹き出しが ${o.getAttribute("data-id")} に重なる`
        // ゾーンの見出しも覆わない(図のどの範囲の話かが読めなくなる)
        const z = [...nd.closest(".react-flow").querySelectorAll("[data-zone-title]")].find((x) => {
          const q = x.getBoundingClientRect()
          return t.left < q.right - 1 && q.left + 1 < t.right && t.top < q.bottom - 1 && q.top + 1 < t.bottom
        })
        return z ? `${self} の説明の吹き出しがゾーンの見出し「${z.textContent}」に重なる` : ""
      })
      // 図の中のどの文字(光っていない線のラベル・薄い部品の名前も)も隠さず、読める所に出る(図の上か下の帯に出たときも)
      const hides = (await big.evaluate(bubbleHides, ["[data-tip]", false])) ?? ""
      if (hides) failures.push(`${tag} ${await node.getAttribute("data-id")} の説明の吹き出しが隠す: ${hides}`)
      if (hit) failures.push(`${tag} ${hit}`)
      else if (hit === "") {
        seen.add("tip")
        break
      }
    }
    await page.mouse.move(0, 0)
    await page.keyboard.press("Escape")
    await until(() => big.count().then((n) => n === 0), 3000)
  }
}

// 線が集まる構成図で、自動の縦配置から横に切り替え、右端への移動と縮小を同じ画面で確かめる。
const checkOrient = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[orient] ${m}`)
  const ov = page.locator("[data-overlay]")
  const read = () =>
    ov.evaluate((o) => {
      const w = o.querySelector("[data-layout]")
      const f = w.getBoundingClientRect()
      const s = Number(/scale\(([\d.]+)\)/.exec(w.querySelector(".react-flow__viewport").style.transform)?.[1] ?? 1)
      const rs = [...w.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect())
      const r = { l: Math.min(...rs.map((x) => x.left)), r: Math.max(...rs.map((x) => x.right)), t: Math.min(...rs.map((x) => x.top)), b: Math.max(...rs.map((x) => x.bottom)) }
      // 線の長さの合計(図の単位)。横にすると線の束が短くなるかを見る
      const wires = [...w.querySelectorAll(".react-flow__edge-path")].reduce((a, p) => a + p.getTotalLength(), 0)
      return {
        layout: w.dataset.layout,
        s,
        f: { l: f.left, r: f.right, t: f.top, b: f.bottom },
        r,
        aspect: (r.r - r.l) / (r.b - r.t),
        wires,
        pressed: o.querySelector('[data-orient][aria-pressed="true"]')?.dataset.orient,
      }
    })
  const settle = async () => {
    await until(() => ov.evaluate((o) => !!o.querySelector(".react-flow__node-comp") && !o.querySelector(".react-flow.invisible")), 8000)
    await still(() => ov.evaluate((o) => o.querySelector(".react-flow__viewport")?.style.transform), 3000)
  }
  await page.goto(base + "hub.html")
  const arch = page.locator('main [data-block="arch"]').first()
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  // 文書の中の図(縮図)の配置。大きく見る画面で向きを選んでも変わらない
  await until(() => arch.evaluate((a) => !a.querySelector(".react-flow.invisible")), 5000)
  const inline0 = await arch.evaluate((a) => a.querySelector("[data-layout]").dataset.layout)
  const cross = await arch.locator("[data-thumb-cross]").first().getAttribute("data-thumb-cross", { timeout: 5000 })
  const [chosen, plain] = cross.split(" ").map(Number)
  if (!(chosen < plain)) fail(`構成図の縮図で線の交わりが減らない(選んだ配置 ${chosen}・ふつうの並び ${plain})`)
  // 長い線のラベルの写し(data-head)は、線の集まる部品(6本以上)のそばには置かない(写しが並ぶと線の本数が倍に見える)
  const hubSpec = JSON.parse(readFileSync(join(dir, "hub-lines.json"), "utf8"))
  const degree = {}
  for (const k of hubSpec.connections) for (const id of new Set([k.from, k.to])) degree[id] = (degree[id] ?? 0) + 1
  const nearHub = await arch.evaluate((a, degree) => {
    const boxes = [...a.querySelectorAll(".react-flow__node-comp [data-ref]")].map((n) => ({ id: n.getAttribute("data-ref"), r: n.getBoundingClientRect() }))
    const gap = (r, q) => Math.hypot(Math.max(0, q.left - r.right, r.left - q.right), Math.max(0, q.top - r.bottom, r.top - q.bottom))
    return [...a.querySelectorAll("[data-head]")].flatMap((h) => {
      const r = h.getBoundingClientRect()
      const near = boxes.reduce((b, x) => (gap(r, x.r) < gap(r, b.r) ? x : b))
      return (degree[near.id] ?? 0) >= 6 ? [`${h.textContent}(${near.id})`] : []
    })
  }, degree)
  if (nearHub.length) fail(`線の集まる部品のそばに、長い線のラベルの写しが出る(${nearHub.join(" / ")})`)
  await arch.hover()
  await arch.locator("[data-expand]").first().click()
  await settle()
  // 自動: hub は文書の中の配置でも横に流す配置でも、全体は読める大きさで入らない。横を左端から見せると図の左の一部しか見えず、
  // 背の高い右の部分に合わせた上の空きが残るので、文書の中の配置のまま、等倍(画面の幅に入らなければ幅に入るまで、0.8 倍まで縮めて)で上端から見せる
  // (細部を読む画面なので等倍より縮めない。画面の幅に入り、縦に送るだけで全体を読める)
  const auto = await read()
  if (auto.pressed !== "auto" || auto.layout === "RIGHT") fail(`大きく見る画面の自動が、横でも全体の入らない hub で横を選ぶ(${auto.pressed ?? "切り替えがない"}・${auto.layout})`)
  if (auto.s < 0.79 || auto.s > 1.01) fail(`自動の最初の表示が、等倍か、幅に入れるために縮めた大きさ(0.8 まで)でない(倍率 ${auto.s})`)
  if (auto.r.l < auto.f.l - 1 || auto.r.r > auto.f.r + 1 || auto.r.t - auto.f.t > 40)
    fail(`自動の図が枠の幅に入らないか、上端から始まらない(左 ${Math.round(auto.r.l - auto.f.l)}・右 ${Math.round(auto.f.r - auto.r.r)}・上 ${Math.round(auto.r.t - auto.f.t)}px)`)
  // 大きく見る画面: 拡大縮小のボタンは図の枠の内側の一番上の行(文書で図の操作のボタンを置く行)にあり、図を動かす所に重ならない。画像のボタンもある。
  const band = await ov.evaluate((o) => {
    const f = o.querySelector("[data-layout]").getBoundingClientRect()
    const frame = o.querySelector("[data-zoom-frame]")?.getBoundingClientRect()
    const b = o.querySelector('[data-zoom-band] [aria-label="縮小"]')?.getBoundingClientRect()
    return {
      top: !!b && !!frame && b.bottom <= f.top + 0.5 && b.top >= frame.top && b.right <= frame.right,
      capture: !!o.querySelector('[data-capture="copy"]') && !!o.querySelector('[data-capture="save"]'),
    }
  })
  if (!band.top) fail("大きく見る画面の拡大縮小のボタンが、図の枠の内側の一番上の行(図を動かす所の上)にない")
  if (!band.capture) fail("大きく見る画面に、画像をコピー・画像で保存のボタンがない")
  await ov.locator('[data-orient="right"]').click()
  await until(async () => (await read()).layout === "RIGHT", 5000)
  await settle()
  const right = await read()
  if (right.layout !== "RIGHT") fail(`横を選んでも横に流す配置にならない(${right.layout})`)
  if (right.s < 0.79 || right.s > 1.01) fail(`横の最初の表示が、等倍か、幅に入れるために縮めた大きさ(0.8 まで)でない(倍率 ${right.s})`)
  if (!(right.aspect > auto.aspect)) fail(`横の図が縦の図より横長でない(横 ${right.aspect.toFixed(2)}・縦 ${auto.aspect.toFixed(2)})`)
  // 縦は文書の中の配置(本文の縮図と同じ、横長の枠に向けて組んだ上から下の配置)で、列の幅に詰めた配置ではないので線はもう短い。
  // 横は線を遠回りさせない(縦より線の合計が3割以上長いと、横を選ぶと線を追いにくくなる)
  if (!(right.wires < auto.wires * 1.3)) fail(`横にすると線の長さの合計が縦よりはっきり長くなる(横 ${Math.round(right.wires)}・縦 ${Math.round(auto.wires)})`)
  if (right.r.t < right.f.t - 1 || right.r.b > right.f.b + 1) fail("横の図の高さが枠に入らない")
  if (right.r.r <= right.f.r) fail("横の図が枠の幅に入ってしまい、横に送る確かめができない")
  if (right.r.l < right.f.l || right.r.l - right.f.l > 80) fail(`横の図が左端から始まらない(枠の左から ${Math.round(right.r.l - right.f.l)}px)`)
  // 線が部品の箱を貫かない(端は箱の縁に載るので、両端の少しを除いて見る)
  const pierce = await ov.evaluate((o) => {
    const boxes = [...o.querySelectorAll(".react-flow__node-comp [data-ref]")].map((n) => ({ id: n.getAttribute("data-ref"), r: n.getBoundingClientRect() }))
    const out = []
    for (const path of o.querySelectorAll(".react-flow__edge-path")) {
      const mx = path.getScreenCTM()
      const len = path.getTotalLength()
      for (let d = 8; d <= len - 8; d += 3) {
        const p = path.getPointAtLength(d).matrixTransform(mx)
        const hit = boxes.find(({ r }) => p.x > r.left + 2 && p.x < r.right - 2 && p.y > r.top + 2 && p.y < r.bottom - 2)
        if (hit) {
          out.push(hit.id)
          break
        }
      }
    }
    return [...new Set(out)]
  })
  if (pierce.length) fail(`横の図で線が部品を貫く: ${pierce.slice(0, 3).join(", ")}`)
  // 横のホイールで右端まで送れる
  const fr = right.f
  await page.mouse.move((fr.l + fr.r) / 2, (fr.t + fr.b) / 2)
  await page.mouse.wheel(right.r.r - right.r.l, 0)
  const reached = await until(async () => {
    const end = await read()
    return end.r.r <= end.f.r + 1 && end.r.r > end.f.l
  })
  if (!reached) fail("横に送っても右端の部品が枠に入らない")
  await ov.locator('[data-zoom-band] [aria-label="縮小"]').click()
  if (!(await until(async () => (await read()).s < right.s))) fail("縮小しても倍率が下がらない")
  await page.keyboard.press("Escape")
  // 文書の中の図は、向きを選ぶ前の配置のまま
  const inline = await arch.evaluate((a) => a.querySelector("[data-layout]").dataset.layout)
  if (inline !== inline0) fail(`横を選んだあと、文書の中の図の配置が変わる(${inline0} → ${inline})`)
  await ctx.close()
}

/**
 * 本文の縮図(data-thumb)の性質。どれも列からはみ出さず、図の全体が枠に入り、等倍より大きくせず、高さの上限(列の幅の 7割か画面の高さの 6割)を超えない。
 * 配置は、横長の枠(1600×1000)に全体を入れたときに、選ばなかった配置(data-thumb-alts)より小さくならないものを選んでいる。
 * 押せる形(ボタンの役割・フォーカスできる・拡大のカーソル)で、本文には再生の操作・拡大縮小のボタン・横送りの端のぼかしがない。見つけたことの文の一覧を返す
 */
/** 部品カタログで、中身がはっきり縦長(縦横の比 0.75 未満)でよい縮図(data-part-id か「部品 ID」)と理由。今はない */
const CATALOG_TALL = []
const thumbFaults = (page, opts: { landscape?: boolean; allow?: string[] } = {}) =>
  page.evaluate(
    ({ landscape, allow }) => {
      const out = []
      const score = (w, h) => Math.min(1600 / Math.max(1, w), 1000 / Math.max(1, h))
      // 選ぶ形の縦横の比の下限(lib/fit の LANDSCAPE_RATIO): はっきり縦長でない
      const wideEnough = (w, h) => w >= h * 0.75
      const ts = [...document.querySelectorAll("main [data-thumb]")].filter((t) => (t as HTMLElement).offsetWidth)
      if (!ts.length) out.push("本文に図の縮図がない")
      for (const t of ts) {
        const name = `${(t.closest("[data-block]") as HTMLElement)?.dataset.block ?? "?"} ${(t.closest("[data-part-id]") as HTMLElement)?.dataset.partId ?? ""}`.trim()
        // 縮める枠は、一番上の行(見出しと図の操作のボタン)を除いた所
        const f = t.querySelector("[data-thumb-box]").getBoundingClientRect()
        const art = t.closest("article").getBoundingClientRect()
        if (f.left < art.left - 1 || f.right > art.right + 1) out.push(`${name}: 縮図が列からはみ出す`)
        const layer = t.querySelector("[data-thumb-scale]")
        const v = layer.getBoundingClientRect()
        if (v.left < f.left - 1 || v.right > f.right + 1 || v.top < f.top - 1 || v.bottom > f.bottom + 1) out.push(`${name}: 図の全体が縮図の枠に入っていない`)
        if (v.width / (layer as HTMLElement).offsetWidth > 1.001) out.push(`${name}: 縮図が等倍より大きい`)
        if (f.height > Math.min(f.width * 0.7, innerHeight * 0.6) + 2) out.push(`${name}: 縮図が高さの上限を超える(${Math.round(f.height)}px)`)
        const [, , w, h] = (t.querySelector("[data-capture-box]") as HTMLElement).dataset.captureBox.split(" ").map(Number)
        const alts = ((t as HTMLElement).dataset.thumbAlts ?? "")
          .split(";")
          .filter(Boolean)
          .map((a) => a.split(" ").map(Number))
        // 線のたどりやすさで選ぶ図(data-thumb-cost): はっきり縦長でない配置のうち、横長の枠にいちばん大きく入る配置の 0.85 倍以上で入るものの中で、
        // 線がいちばんたどりやすい(交わり・曲がり・長さの目安がいちばん小さい)もの(lib/fit の landscapeRead)
        if ((t as HTMLElement).dataset.thumbCost !== undefined) {
          // 構成図の範囲(data-capture-box)は端数のある大きさなので、候補(data-thumb-alts。丸めてある)と同じく丸めて比べる
          const all = [[Math.round(w), Math.round(h), Number((t as HTMLElement).dataset.thumbCost)], ...alts]
          const pool = all.some(([aw, ah]) => wideEnough(aw, ah)) ? all.filter(([aw, ah]) => wideEnough(aw, ah)) : all
          const top = Math.max(...pool.map(([aw, ah]) => score(aw, ah)))
          const near = pool.filter(([aw, ah]) => score(aw, ah) >= top * 0.85 - 0.001)
          if (!near.some(([aw, ah]) => aw === Math.round(w) && ah === Math.round(h)))
            out.push(`${name}: 縦長でなく大きく入る配置の 0.85 倍より小さく入る ${Math.round(w)}×${Math.round(h)} を選んだ`)
          const better = near.find(([, , c]) => c < Number((t as HTMLElement).dataset.thumbCost) - 1)
          if (better)
            out.push(
              `${name}: 同じくらいの大きさで線がたどりやすい配置(${better[0]}×${better[1]}、${better[2]})があるのに ${Math.round(w)}×${Math.round(h)}(${(t as HTMLElement).dataset.thumbCost})を選んだ`,
            )
        }
        // 並びの候補を足して線で選んだ配置(data-thumb-cross の1つ目)は、ふつうの並びだけから大きさで選んでいた配置(2つ目)より線の交わりが増えない
        if ((t as HTMLElement).dataset.thumbCross) {
          const [now, plain] = (t as HTMLElement).dataset.thumbCross.split(" ").map(Number)
          if (now > plain) out.push(`${name}: 線で選んだ配置の交わり(${now})が、ふつうの並びから選んでいた配置(${plain})より多い`)
        }
        // はっきり縦長でない(縦横の比 0.75 以上の)配置があればそれを選び、そのうちで横長の枠にいちばん大きく入るもの
        if ((t as HTMLElement).dataset.thumbCost === undefined)
          for (const a of ((t as HTMLElement).dataset.thumbAlts ?? "").split(";").filter(Boolean)) {
            const [aw, ah] = a.split(" ").map(Number)
            if (wideEnough(aw, ah) && !wideEnough(w, h)) out.push(`${name}: 縦横の比 0.75 以上の配置(${aw}×${ah})があるのに縦長の ${Math.round(w)}×${Math.round(h)} を選んだ`)
            else if (wideEnough(aw, ah) === wideEnough(w, h) && score(aw, ah) > score(w, h) * 1.001)
              out.push(`${name}: 横長の枠により大きく入る配置(${aw}×${ah})があるのに ${Math.round(w)}×${Math.round(h)} を選んだ`)
          }
        // 部品カタログでは、線でつながる図はどれも中身が横長(許可リストの図を除く)
        const key = (t.closest("[data-part-id]") as HTMLElement)?.dataset.partId ?? name
        if (landscape && !wideEnough(w, h) && !allow.includes(key)) out.push(`${name}: 縮図の中身が縦長(${Math.round(w)}×${Math.round(h)})`)
        if (!t.matches('[role="button"][tabindex="0"]') || getComputedStyle(t).cursor !== "zoom-in") out.push(`${name}: 縮図が押せる形になっていない`)
        // 縮図の中で選べるのは、それぞれの動きを持つリンク・ボタン・影響の札だけ(ほかは選んでも Enter で開かない)。説明の「?」の形も出さない(吹き出しは大きく見る画面だけ)
        const stops = [...t.querySelectorAll('[tabindex]:not([tabindex^="-"])')].filter((e) => !e.matches("a, button, [data-impacts], [data-impacts] *"))
        if (stops.length) out.push(`${name}: 縮図の中に開けない選べる所がある(${stops[0].getAttribute("aria-label") ?? stops[0].tagName})`)
        if ([...t.querySelectorAll("[data-has-tip]")].some((e) => getComputedStyle(e).cursor === "help")) out.push(`${name}: 縮図の中に説明の「?」の形が出る`)
        if ([...t.querySelectorAll("[data-has-tip]")].some((e) => getComputedStyle(e).textDecorationLine.includes("underline")))
          out.push(`${name}: 縮図の中に説明の印(点線の下線)が出る(縮図では吹き出しが出ない)`)
      }
      if (document.querySelector("main [data-player]")) out.push("本文に手順図の再生の操作がある")
      if (document.querySelector('main [aria-label="キャンバス操作"]')) out.push("本文に図の拡大縮小のボタンがある")
      if (document.querySelector('main [data-edge="left"], main [data-edge="right"]')) out.push("本文の図に横送りの端のぼかしがある")
      return out
    },
    { landscape: !!opts.landscape, allow: opts.allow ?? [] },
  )

const checkLayout = async (page) => {
  // 本文の部品は、片側だけの色の縁取り(左右どちらかの縁だけ太い色の線)と影で飾らない。どちらも生成 AI の UI に典型的な形で、利用者が禁じた。
  // 区切りは細い枠線と地の濃さで付ける。影は本文の上に重なって出るもの(ツールチップ・ポップオーバー・メニュー・ダイアログ・全画面の表示)にも使わない(下で確かめる)。
  // 線の色(line)・地の色(panel)・透明の縁は、列の区切りなどの構造の線なので数えない。ずらさず・ぼかさない影(0 0 0 Npx)は輪郭の輪(障害の部品の輪・フォーカスの輪)なので数えない。
  const decorated = await page.evaluate(() => {
    const probe = document.createElement("i")
    document.body.append(probe)
    const tone = (v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color)
    const plain = new Set([tone("--color-line"), tone("--color-panel")])
    probe.remove()
    const out = []
    for (const e of document.querySelectorAll("main *, nav[aria-label='目次'] *")) {
      const s = getComputedStyle(e)
      const l = parseFloat(s.borderLeftWidth),
        r = parseFloat(s.borderRightWidth)
      const c = l > r ? s.borderLeftColor : s.borderRightColor
      // 太い側が上下の縁より太いときだけ数える(吹き出しの尾のような、回した四角の2辺の縁は数えない)
      const bar = l !== r && Math.max(l, r) > Math.max(parseFloat(s.borderTopWidth), parseFloat(s.borderBottomWidth)) && !plain.has(c) && !/rgba\(.*, 0\)$/.test(c)
      // 計算された影は「色 x y ぼかし 広がり [inset]」。ずらすかぼかす影はすべて数える(内側の影で引いた片側の縦帯も含む)
      const shadow = s.boxShadow.split(/,(?![^(]*\))/).some((x) => {
        const m = x.replace(/^.*\)\s*/, "").match(/^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/)
        return m && !/rgba\(.*, 0\)/.test(x) && (+m[1] !== 0 || +m[2] !== 0 || +m[3] !== 0)
      })
      if (bar || shadow) out.push(`${bar ? "縁" : "影"} ${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 3).join(".")}`)
    }
    return out
  })
  if (decorated.length) failures.push(`[layout] 本文の部品に片側だけの色の縁取りか影が ${decorated.length} 個ある(${[...new Set(decorated)].slice(0, 6).join(" / ")})`)
  // 重なって出るもの(ツールチップ・全画面の表示)にも影がない。利用者が「影はない方がいい」と重ねて指摘した。大きく見る画面を開き、ボタンのツールチップを出して、画面の全部の要素を見る
  {
    const btn = page.locator("main [data-expand]").first()
    await btn.hover()
    await btn.click()
    await page
      .locator("[data-overlay]")
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => {})
    await page
      .locator("[data-overlay] [data-slot=button]")
      .first()
      .hover()
      .catch(() => {})
    await settled(page, 300)
    const shadowed = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((e) => {
          const s = getComputedStyle(e)
          const box = s.boxShadow.split(/,(?![^(]*\))/).some((x) => {
            const m = x.replace(/^.*\)\s*/, "").match(/^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/)
            return m && !/rgba\(.*, 0\)/.test(x) && (+m[1] !== 0 || +m[2] !== 0 || +m[3] !== 0)
          })
          return box || s.filter.includes("drop-shadow") || s.textShadow !== "none"
        })
        .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 3).join(".")}`),
    )
    const opened = await page.locator("[data-overlay]").count()
    await page.keyboard.press("Escape")
    if (!opened) failures.push("[layout] 影の確かめで、大きく見る画面が開かない")
    if (shadowed.length) failures.push(`[layout] 重なって出るもの(ツールチップ・全画面の表示など)に影がある(${[...new Set(shadowed)].slice(0, 6).join(" / ")})`)
  }
  // 判断・確認すること系(判断・未決事項・案の比較・影響・レビューの注目点・前提・囲み・表)は飾りを削って整える。
  // 枠の中に枠を入れない(チップと、レビューの注目点のコードの抜き出しは除く)。置いた所の前提は枠なしの小見出しと箇条書き。
  // 決めてほしいこと(見出しなしの IMPORTANT)は、オレンジの字だけ(塗り・枠・アイコンなし)。
  // 表の見出しは塗らない。○×表の ✓ は目立たせず(緑は新規の意味)、記号の列は中央にそろえる
  const plainness = await page.evaluate(() => {
    const probe = document.createElement("i")
    document.body.append(probe)
    const tone = (v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color)
    const mod = tone("--color-mod"),
      green = tone("--color-new")
    probe.remove()
    const clear = (c) => /rgba\(.*, 0\)$|transparent/.test(c)
    const framed = (e) => {
      const cs = getComputedStyle(e)
      return ["Top", "Right", "Bottom", "Left"].every((k) => parseFloat(cs[`border${k}Width`]) > 0 && !clear(cs[`border${k}Color`]))
    }
    const out = []
    const roots = [...document.querySelectorAll("main article [data-slot=card][data-ref]")].filter((c) => /^[DQIR]-\d+$/.test((c as HTMLElement).dataset.ref))
    for (const root of roots)
      for (const e of root.querySelectorAll("*"))
        if (framed(e) && !e.closest("[data-copy], [data-code-block], button, a, code, input"))
          out.push(`${(root as HTMLElement).dataset.ref} の中の枠 ${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 3).join(".")}`)
    for (const a of document.querySelectorAll("main article section[data-assumptions]")) if (framed(a) && !a.querySelector("h2")) out.push("置いた所の前提に枠がある")
    const ask = [...document.querySelectorAll("main article [data-alert]")].find((a) => a.textContent.includes("原本を即時に消すか"))
    if (!ask) out.push("見出しなしの IMPORTANT の囲みが見つからない")
    else {
      const cs = getComputedStyle(ask)
      const label = ask.querySelector("[data-alert-label]")
      if (!clear(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0 || ask.querySelector("svg") || !label || getComputedStyle(label).color !== mod)
        out.push("決めてほしいこと(IMPORTANT)が、オレンジの字だけになっていない(塗り・枠・アイコンが残る)")
    }
    for (const th of document.querySelectorAll("main article [data-table] thead, main article [data-table] th"))
      if (!clear(getComputedStyle(th).backgroundColor)) {
        out.push("表の見出しの行が塗られている")
        break
      }
    const matrix = [...document.querySelectorAll("main article [data-table]")].find((t) => t.textContent.includes("閲覧者"))
    const mark = matrix && [...matrix.querySelectorAll("td")].find((td) => td.querySelector("[data-cell-mark]")?.textContent.trim() === "✓")
    if (!mark) out.push("○×表が見つからない")
    else if (getComputedStyle(mark.querySelector("[data-cell-mark]")).color === green || getComputedStyle(mark).textAlign !== "center")
      out.push("○×表の ✓ が緑か、記号の列が中央にそろわない")
    return out
  })
  failures.push(...plainness.map((f) => `[layout] ${f}`))
  // 表のセルの画像(カタログのスクリーンショットの節): 埋め込んだ画像として描かれ、画像の列は中央に揃い、画像の列どうしは同じ幅で、
  // 区切りの行の :--- / :---: が列の揃えを変える(指定のない ○×表の中央揃えは上で見ている)。押すと大きく見る画面が開く
  const cellImages = await page.evaluate(() => {
    const out = []
    const tables = [...document.querySelectorAll("main article [data-table]")].filter((t) => t.querySelector("[data-cell-image]"))
    const auto = tables.find((t) => t.querySelector("th")?.textContent === "変更前")
    const given = tables.find((t) => t.querySelector("th")?.textContent === "状態")
    if (!auto || !given) return ["表のセルの画像の見本(変更前・変更後の表と、揃えを指定した表)が見つからない"]
    const imgs = [...auto.querySelectorAll("td [data-cell-image] img")]
    if (imgs.length !== 2 || imgs.some((i) => !(i as HTMLImageElement).src.startsWith("data:image/") || !(i as HTMLImageElement).complete || !(i as HTMLImageElement).naturalWidth))
      out.push("表のセルの画像が、埋め込んだ画像として2枚とも描かれていない")
    if (auto.querySelector("td")?.textContent.includes("![")) out.push("表のセルの ![説明](パス) が文字のまま出ている")
    for (const img of imgs) {
      const td = img.closest("td").getBoundingClientRect(),
        r = img.getBoundingClientRect()
      if (Math.abs(r.left - td.left - (td.right - r.right)) > 1.5)
        out.push(`表の画像がセルの横の中央にない(左 ${Math.round(r.left - td.left)}px・右 ${Math.round(td.right - r.right)}px)`)
      if (r.width > td.width) out.push("表の画像が列の幅に収まっていない")
    }
    const [a, b] = [...auto.querySelectorAll("col")].map((c) => c.getBoundingClientRect().width)
    if (Math.abs(a - b) > 1) out.push(`画像の列どうしが同じ幅に配られない(${Math.round(a)}px・${Math.round(b)}px)`)
    if ([...auto.querySelectorAll("th")].some((th) => getComputedStyle(th).textAlign !== "center")) out.push("画像の列の見出しが中央に揃わない")
    if ([...auto.querySelectorAll("td")].some((td) => getComputedStyle(td).verticalAlign !== "middle")) out.push("画像のある行のセルが縦の中央に揃わない")
    // 揃えの指定: 画像の列に :---(左)、文の列に :---:(中央)
    const row = given.querySelector("tbody tr")
    const [, shot, text] = row.querySelectorAll("td")
    const img = shot.querySelector("img")?.getBoundingClientRect()
    // 左に寄せた画像の左の空きは、セルの左の余白(px-3 の 12px)と画像の枠(1px)だけ
    if (!img || Math.abs(img.left - shot.getBoundingClientRect().left - 13) > 2) out.push(":--- を書いた画像の列が左に寄らない")
    if (getComputedStyle(text).textAlign !== "center" || getComputedStyle(given.querySelectorAll("th")[2]).textAlign !== "center") out.push(":---: を書いた列が中央に揃わない")
    if (img && getComputedStyle(row.querySelector("td")).verticalAlign !== "middle") out.push("画像のある行の、行の頭のセルが縦の中央に揃わない")
    // 揃えを指定しない表は今までどおり: 数の列は右、文の列は左(start)、文だけの行は上に揃う
    const plain = [...document.querySelectorAll("main article [data-table]")].find((t) => t.querySelector("th")?.textContent === "値")
    const cells = plain?.querySelector("tbody tr")?.querySelectorAll("td")
    if (!cells) out.push("揃えを指定しない比較表(値・意味・しきい値)が見つからない")
    else {
      const [, mean, limit] = [...cells].map((c) => getComputedStyle(c))
      if (limit.textAlign !== "right" || ["center", "right"].includes(mean.textAlign) || mean.verticalAlign !== "top")
        out.push(`揃えを指定しない表の揃えが変わった(しきい値 ${limit.textAlign}・意味 ${mean.textAlign} ${mean.verticalAlign})`)
    }
    return out
  })
  failures.push(...cellImages.map((f) => `[表の画像] ${f}`))
  {
    const shot = page.locator("main article [data-table] [data-cell-image] button").first()
    if (await shot.count()) {
      await shot.scrollIntoViewIfNeeded()
      await shot.click()
      if (
        !(await until(
          () =>
            page
              .locator("[data-overlay] img")
              .count()
              .then((n) => n > 0),
          3000,
        ))
      )
        failures.push("[表の画像] 表の画像を押しても、大きく見る画面が開かない")
      await page.keyboard.press("Escape")
      await until(
        () =>
          page
            .locator("[data-overlay]")
            .count()
            .then((n) => n === 0),
        3000,
      )
    }
  }
  // 本文の図は縮図: 列からはみ出さず全体が見え、横長の枠に大きく入る配置で、押すと(Enter でも)大きく見る画面で開く
  await until(
    () => page.evaluate(() => document.querySelectorAll("main [data-thumb]").length > 0 && !document.querySelector("main [data-capture-busy], main .react-flow.invisible")),
    8000,
  )
  // 部品カタログの線でつながる図(構成図・手順図・ストーリー・状態遷移図・クラス図・ER 図)は、どれも中身がはっきり縦長でない(縦横の比 0.75 以上)形に組まれる。
  // そう組めない図は理由を添えて CATALOG_TALL に足す(今はない)
  failures.push(...(await thumbFaults(page, { landscape: true, allow: CATALOG_TALL })).map((f) => `[layout] ${f}`))
  const thumb = page.locator('main [data-block="arch"] [data-thumb]').first()
  if (await thumb.count()) {
    await thumb.scrollIntoViewIfNeeded()
    await thumb.click({ position: { x: 20, y: 20 } })
    if (
      !(await until(
        () =>
          page
            .locator("[data-overlay] .react-flow")
            .count()
            .then((n) => n > 0),
        4000,
      ))
    )
      failures.push("[layout] 構成図の縮図を押しても、大きく見る画面が開かない")
    await page.keyboard.press("Escape")
    await until(
      () =>
        page
          .locator("[data-overlay]")
          .count()
          .then((n) => n === 0),
      3000,
    )
    await thumb.focus()
    await page.keyboard.press("Enter")
    if (
      !(await until(
        () =>
          page
            .locator("[data-overlay] .react-flow")
            .count()
            .then((n) => n > 0),
        4000,
      ))
    )
      failures.push("[layout] 構成図の縮図で Enter を押しても、大きく見る画面が開かない")
    await page.keyboard.press("Escape")
    await until(
      () =>
        page
          .locator("[data-overlay]")
          .count()
          .then((n) => n === 0),
      3000,
    )
  }
}

const checkErLayout = async (page) => {
  const fail = (m) => failures.push(`[er] ${m}`)
  const er = page
    .locator('main [data-block="er"]')
    .filter({ has: page.locator('[data-copy="audit_logs"]') })
    .filter({ has: page.locator('[data-copy="plans"]') })
    .first()
  await er.scrollIntoViewIfNeeded().catch(() => {})
  if (!(await until(async () => (await er.locator("[data-copy]").count()) >= 10 && (await er.locator("[data-rel]").count()) > 0, 8000))) {
    fail("テーブルの多い ER 図が見つからない")
    return
  }
  await settled(page, 300)
  // 線から離れてよい量。線を引くときに、両端の箱を囲む矩形の外へ出てよい量(4rem)と、升の丸めの分
  const slack = 72
  const g = await er.evaluate((e, slack) => {
    const view = e.querySelector("[data-capture-view]")
    const boxes = new Map([...view.querySelectorAll("[data-copy]")].map((b) => [b.dataset.copy, { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }]))
    const list = [...boxes.values()]
    const side = list.some((a) => list.some((b) => a !== b && a.y < b.y + b.h && b.y < a.y + a.h && (a.x + a.w <= b.x || b.x + b.w <= a.x)))
    const sum = list.reduce((s, b) => s + b.h, 0)
    const far = []
    const ends = new Map()
    for (const r of view.querySelectorAll("g[data-rel]")) {
      const d = r.querySelector("path").getAttribute("d")
      const n = (d.match(/-?[\d.]+/g) ?? []).map(Number)
      const pts = n.reduce((a, v, i) => (i % 2 ? ((a[a.length - 1].y = v), a) : [...a, { x: v, y: 0 }]), [])
      const a = boxes.get(r.dataset.from),
        b = boxes.get(r.dataset.to)
      if (!a || !b || !pts.length) continue
      const u = { l: Math.min(a.x, b.x) - slack, r: Math.max(a.x + a.w, b.x + b.w) + slack, t: Math.min(a.y, b.y) - slack, b: Math.max(a.y + a.h, b.y + b.h) + slack }
      if (pts.some((p) => p.x < u.l || p.x > u.r || p.y < u.t || p.y > u.b)) far.push(r.dataset.rel)
      // 子の側(外部キーの列)の端の点。同じテーブルに入る線は、どれも違う点に入る
      const p = pts[pts.length - 1]
      const key = `${r.dataset.to}@${Math.round(p.x)},${Math.round(p.y)}`
      ends.set(key, [...(ends.get(key) ?? []), r.dataset.rel])
    }
    return { side, sum, height: view.offsetHeight, far, same: [...ends.values()].filter((v) => v.length > 1).map((v) => v.join(" と ")) }
  }, slack)
  if (!g.side) fail("1280px の幅で、テーブルの箱が横に並んでいない(縦1列)")
  if (g.height > g.sum * 0.9) fail(`図の高さ(${g.height}px)が、箱の高さの合計(${g.sum}px)よりはっきり低くない`)
  if (g.far.length) fail(`両端のテーブルから離れて大回りする線がある: ${g.far.slice(0, 3).join(", ")}`)
  if (g.same.length) fail(`同じテーブルの同じ点に入る線がある: ${g.same.slice(0, 3).join(" / ")}`)
  // 全部のテーブルが同じ置き場所なら、どの箱の見出しにも置き場所を出さない。列を変えたテーブル(改名だけの tags も)には「変更」のピル
  const head = await er.evaluate((e) => ({
    store: e.querySelectorAll("[data-store]").length,
    tags:
      !!e.querySelector('[data-copy="tags"] [data-slot="badge"], [data-copy="tags"] [data-change-pill]') ||
      /変更/.test(e.querySelector('[data-copy="tags"] > div')?.textContent ?? ""),
  }))
  if (head.store) fail(`置き場所が1つの ER 図で、箱の見出しに置き場所が ${head.store} 個出る`)
  // ER 図とクラス図の説明は、最後の行に 1〜2 字だけを落とさない(「つな / ぐ。」)。箱の幅の側で、1行少なく収まる所まで広げる
  const orphans = await page.evaluate(() =>
    [...document.querySelectorAll("main [data-col-desc], main [data-table-desc], main [data-box-desc]")].flatMap((el) => {
      const rg = document.createRange()
      rg.selectNodeContents(el)
      const rs = [...rg.getClientRects()].filter((r) => r.width > 0)
      const tops = [...new Set(rs.map((r) => Math.round(r.top)))]
      if (tops.length < 2) return []
      const last = rs.filter((r) => Math.round(r.top) === Math.max(...tops)).reduce((a, r) => a + r.width, 0)
      // 本文の図は縮図なので、測った幅を図の倍率で割り戻してから字の大きさと比べる
      const scale = el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth || 1
      return last / scale < 2.5 * parseFloat(getComputedStyle(el).fontSize) ? [el.textContent.slice(-8)] : []
    }),
  )
  if (orphans.length) fail(`説明の最後の行に1〜2字だけが落ちる(${orphans.slice(0, 4).join(" / ")})`)
  // ER 図の線の色は、線の端の印(1対1か・NULL を許すか)が変わるときだけ。索引を足しただけの外部キー(photos.user_id)の線は灰のまま
  const tinted = await page.evaluate(() =>
    [...document.querySelectorAll('main [data-block="er"] g[data-rel="photos.user_id"]')].map((g) => (g as HTMLElement).dataset.change ?? ""),
  )
  if (!tinted.length) fail("索引を足した外部キー photos.user_id の線がカタログの ER 図に見つからない")
  if (tinted.some(Boolean)) fail(`索引を足しただけの外部キーの線に変更の色が付く(${tinted.join(" ")})`)
  // 構成図の箱の実装レビューの印と凡例が合うかは、構成図の確かめ(checkArch)が図ごとに見る(カタログの構成図には「設計と違う」「未実装」の印が出ないため)
  // クラス図の変えた多重度は、前の値を取り消し線で添える(「* → 0..1」と矢印で並べると、両端の多重度が1か所に並んだように読める)
  const multArrow = await page.evaluate(() =>
    [...document.querySelectorAll("main [data-label='tail'], main [data-label='head']")].map((t) => t.textContent).filter((t) => t.includes("→")),
  )
  if (multArrow.length) fail(`クラス図の多重度の変更が矢印で並ぶ(${multArrow.join(" / ")})`)
  if (!head.tags) fail("列を改名しただけのテーブル(tags)に「変更」のピルが出ない")
  // 端の札(「1」「N」「0..1」)は、ほかの線に切られない(箱の脇の通り道が線の本数に足りないと、札の上を線が走って読めない)
  const cut = await er.evaluate((e) => {
    const view = e.querySelector("[data-capture-view]")
    const segs = [...view.querySelectorAll("g[data-rel]")].map((g) => {
      const n = (
        g
          .querySelector("path")
          .getAttribute("d")
          .match(/-?[\d.]+/g) ?? []
      ).map(Number)
      const pts = []
      for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i], y: n[i + 1] })
      return { id: g.dataset.rel, pts }
    })
    const out = []
    for (const g of view.querySelectorAll("g[data-rel]"))
      for (const t of g.querySelectorAll("text")) {
        const b = t.getBBox()
        for (const s of segs) {
          if (s.id === g.dataset.rel) continue
          // 角丸の線は点が細かいので、隣り合う点の間を線分として見る
          const hit = s.pts.some((p, i) => {
            const q = s.pts[i + 1]
            if (!q) return false
            const l = Math.min(p.x, q.x),
              r = Math.max(p.x, q.x),
              tp = Math.min(p.y, q.y),
              bt = Math.max(p.y, q.y)
            return l < b.x + b.width - 1 && r > b.x + 1 && tp < b.y + b.height - 1 && bt > b.y + 1
          })
          if (hit) out.push(`${g.dataset.rel} の「${t.textContent}」を ${s.id} が切る`)
        }
      }
    return out
  })
  if (cut.length) fail(`端の札がほかの線に切られる: ${cut.slice(0, 4).join(" / ")}${cut.length > 4 ? ` ほか ${cut.length - 4} 件` : ""}`)
}

// 印刷(A4 の PDF)。本文が内側の箱でスクロールしたままだと1ページで切れ、上のバー・目次・図の操作のボタンまで刷られる。
// E-3 も1行の経路なので、配置が必要なのは全体図と手順図。両方の箱が表示されてから印刷・計測する。
async function openGateway(page: import("playwright-core").Page) {
  await page.goto(fixtureUrl("gateway.html"))
  await page.locator('main [data-ref="E-3"]').first().waitFor()
  await page.waitForFunction(
    () =>
      document.querySelectorAll("main .react-flow:not(.invisible) .react-flow__node-comp").length > 0 && document.querySelectorAll("main .react-flow:not(.invisible)").length === 2,
    undefined,
    { timeout: 8000 },
  )
}

// 画面の幅で縮めた縮図は紙の右で切れるので、刷る前(beforeprint)に紙の列の幅(700px 以下)で組み直す。ブラウザは知らせの直後に刷るので、知らせた直後の幅を見る
const checkPrint = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[印刷] ${m}`)
  await openGateway(page)
  const pdf = await page.pdf({ format: "A4", margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" } })
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0
  if (pages < 2) fail(`A4 で ${pages} ページしか刷られない(本文が内側の箱でスクロールしたまま)`)
  const controls = () =>
    page.evaluate(
      () => [...document.querySelectorAll('header:not(main header), nav[aria-label="目次"], main [data-figure-bar] button')].filter((e) => e.getClientRects().length).length,
    )
  if (!(await controls())) fail("画面で上のバー・目次・図の操作のボタンが見つからない(印刷で消えるかを確かめられない)")
  await page.emulateMedia({ media: "print" })
  const r = await page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"))
    const thumbs = [...document.querySelectorAll("main [data-thumb-scale]")].map((e) => Math.round(e.getBoundingClientRect().width))
    dispatchEvent(new Event("afterprint"))
    return { thumbs }
  })
  const left = await controls()
  if (left) fail(`印刷で上のバー・目次・図の操作のボタンが ${left} 個出る`)
  if (!r.thumbs.length) fail("縮図が見つからない")
  const wide = r.thumbs.filter((w) => w > 701)
  if (wide.length) fail(`刷る前に縮図を紙の幅で組み直していない(幅 ${wide.join("・")}px)`)
  await ctx.close()
}

// API の変更前と変更後: 項目の前の型が取り消し線で今の型と並び、改名が1行で出て、見出しに前のパスが出る。
// 運用手順書: コードのコピー・見出しへのリンク・IMPORTANT の囲み・表のセルの識別子の折れ方・比較の行・チェックリストを確かめる。
// runbook-frame.html はクリップボードを使えない枠(同一オリジンを許さないサンドボックス)で開く
const checkRunbook = async () => {
  const fail = (m) => failures.push(`[runbook] ${m}`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.slice(0, -1) })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(base + "runbook.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await settled(page, 300)
  const current = () =>
    page
      .locator('nav[aria-label="目次"] [aria-current]')
      .textContent()
      .catch(() => "")
  const headingTop = (id) =>
    page.evaluate((id) => {
      const h = document.getElementById(id)
      const main = document.querySelector("main")
      return h && main ? h.getBoundingClientRect().top - main.getBoundingClientRect().top : null
    }, id)

  // コードの枠: どの枠にもコピーのボタンがあり、押すと知らせが出て、コードがそのまま入る。シェルはコマンドごと(行継続の \ を含めて1つ)にもコピーできる
  const codes = await page.locator('main [data-block="code"]').count()
  const buttons = await page.locator('main [data-block="code"] [data-copy-code]').count()
  if (!codes) fail("コードの枠が見つからない")
  if (buttons !== codes) fail(`コピーのボタンのないコードの枠がある(${buttons} / ${codes})`)
  const visible = await page
    .locator('main [data-block="code"] [data-copy-code]')
    .first()
    .evaluate((b) => getComputedStyle(b).opacity === "1" && getComputedStyle(b).visibility === "visible")
    .catch(() => false)
  if (!visible) fail("コピーのボタンが、指を載せる前から見えていない")
  await page.locator('main [data-block="code"] [data-copy-code]').first().click()
  // 知らせはクリップボードへ書けてから出る
  let status = ""
  await until(async () => (status = await page.locator('main [data-block="code"] [data-copy-status]').first().textContent()) === "コピーしました")
  if (status !== "コピーしました") fail(`コピーのボタンを押しても「コピーしました」と出ない(${status})`)
  const whole = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "")
  if (!whole.startsWith("# 今の版を確かめる") || !whole.includes("--attribute-names All")) fail(`コピーのボタンでコードがそのまま入らない(${whole.slice(0, 40)})`)
  await page.locator("main [data-copy-line]").first().click()
  const line = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "")
  // 1行だけコピーした知らせは、押したコマンドの最後の行の後ろに出し、上の欄(全部をコピーしたときの知らせ)には出さない
  const lineNote = await until(() =>
    page.evaluate(() => {
      const btn = document.querySelector("main [data-copy-line]")
      const block = btn.closest('[data-block="code"]')
      const note = block.querySelector("[data-copy-line-status]")
      const rows = [...block.querySelectorAll("[data-code-line]")]
      const last = rows.find((r) => r.nextElementSibling === note)
      return (
        !!note &&
        note.textContent === "コピーしました" &&
        !!last &&
        !block.querySelector("[data-copy-status]").textContent &&
        Math.abs(last.getBoundingClientRect().top - note.getBoundingClientRect().top) < 6
      )
    }),
  )
  if (!lineNote) fail("1行だけコピーした知らせが、そのコマンドの行の後ろに出ないか、上の欄に出る")
  if (line !== "kubectl -n orders get deploy order-worker \\\n  -o jsonpath='{.spec.template.spec.containers[0].image}'")
    fail(`行継続のコマンドが1つのコマンドとしてコピーされない(${JSON.stringify(line)})`)
  // ヒアドキュメントは終わりの行までが1つのコマンド(本文の行に印を付けて1行目だけを貼ると、端末が続きを待って止まる)
  const heredoc = page.locator('main [data-block="code"]', { hasText: "<<EOF" })
  if ((await heredoc.locator("[data-copy-line]").count()) !== 2) fail(`ヒアドキュメントの本文の行にもコピーの印が付く(${await heredoc.locator("[data-copy-line]").count()} 個)`)
  await heredoc.locator("[data-copy-line]").first().click()
  const doc = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "")
  if (doc !== "kubectl -n orders apply -f - <<EOF\napiVersion: v1\nkind: ConfigMap\nEOF")
    fail(`ヒアドキュメントが終わりの行まで1つのコマンドとしてコピーされない(${JSON.stringify(doc)})`)
  const consoleLine = await page.locator('main [data-block="code"]').nth(1).locator("[data-copy-line]").count()
  if (consoleLine !== 1) fail(`console のコードで、プロンプトの行だけがコマンドにならない(${consoleLine} 個)`)
  const ph = await page.evaluate(() => {
    const p = [...document.querySelectorAll("main [data-placeholder]")]
    const code = p[0]?.closest("[data-code-line]")
    const other = code && [...code.querySelectorAll("span:not([data-placeholder])")].find((s) => s.textContent.trim())
    return { texts: p.map((e) => e.textContent), differs: !!(p[0] && other && getComputedStyle(p[0]).backgroundColor !== getComputedStyle(other).backgroundColor) }
  })
  if (!ph.texts.includes("<1つ前の版>") || !ph.texts.includes("<キューの URL>")) fail(`<…> の差し替える所に印がない(${ph.texts.join(" ")})`)
  if (!ph.differs) fail("<…> の差し替える所が、まわりのコードと色で区別されない")

  // 見出しの id と目次の href は checkFrame で確かめる
  // 表のセルの中の、見出しの文字のまま書いたリンク(#手順B前の版に戻す)で飛び、目次の現在地もそこになる
  await page.locator("main td a", { hasText: "手順 B" }).click()
  // 飛んだ先に着く(スクロールが始まる前の止まった位置で見誤らない)まで待ち、止まってから測る
  await until(async () => {
    const t = await headingTop("手順-b-前の版に戻す")
    return t !== null && t >= -2 && t <= 80
  }, 3000)
  await still(() => headingTop("手順-b-前の版に戻す"))
  // 目次の現在地はスクロールが止まってから決まる
  await until(async () => (await current()) === "手順 B: 前の版に戻す", 2000)
  const topB = await headingTop("手順-b-前の版に戻す")
  if (topB === null || topB < -2 || topB > 80) fail(`表のセルの (#見出しの文字) のリンクで見出しへ飛ばない(上端から ${topB}px)`)
  if ((await current()) !== "手順 B: 前の版に戻す") fail(`表のリンクで飛んだ後の目次の現在地が合わない(${await current()})`)
  // 文書の終わりの短い節(画面の上端まで届かない)へ飛んでも、目次の現在地はその節
  await page.locator("main article p a", { hasText: "連絡先" }).click()
  await until(async () => (await current()) === "連絡先")
  if ((await current()) !== "連絡先") fail(`文書の終わりの短い節へのリンクで、目次の現在地が合わない(${await current()})`)
  // id で書いたリンク(#手順-a-キューを止める)と、その id の URL を開いたとき
  await page.locator("main article p a", { hasText: "手順 A" }).click()
  // 飛んだ先に着く(スクロールが始まる前の止まった位置で見誤らない)まで待ち、止まってから測る
  await until(async () => {
    const t = await headingTop("手順-a-キューを止める")
    return t !== null && t >= -2 && t <= 80
  }, 3000)
  await still(() => headingTop("手順-a-キューを止める"))
  const topA = await headingTop("手順-a-キューを止める")
  if (topA === null || topA < -2 || topA > 80) fail(`(#id) のリンクで見出しへ飛ばない(上端から ${topA}px)`)
  const hash = await page.evaluate(() => decodeURIComponent(location.hash))
  if (hash !== "#手順-a-キューを止める") fail(`見出しへ飛んだ後の URL の # が見出しの id にならない(${hash})`)

  // IMPORTANT の囲み: WARNING・CAUTION と見分けがつき、墨の濃い枠で WARNING より弱く見えない(色相のある主色は使わない。片側だけの太い罫では目印にしない。罫の有無は checkLayout が見る)
  const alerts = await page.evaluate(() => {
    const find = (w) => [...document.querySelectorAll("main [data-alert]")].find((a) => a.textContent.includes(w))
    const look = (a) => a && { bg: getComputedStyle(a).backgroundColor, rule: getComputedStyle(a).borderLeftColor, icon: !!a.querySelector("svg") }
    return { important: look(find("エスカレーションの基準")), warning: look(find("注意")), caution: look(find("危険")) }
  })
  const chroma = (c) => {
    const [r, g, b, a = 1] = (c?.match(/[\d.]+/g) ?? []).map(Number)
    return a === 0 ? 0 : Math.max(r, g, b) - Math.min(r, g, b)
  }
  const im = alerts.important
  if (!im) fail("IMPORTANT の囲みが見つからない")
  else {
    // 見出しを書いた IMPORTANT(決まり・基準)は、全周の枠と題の太字だけ。題で分かるのでアイコンは付けない
    if (im.icon || chroma(im.bg) >= 8) fail(`見出しを書いた IMPORTANT の囲みに、アイコンか色の地が残る(地 ${im.bg})`)
    if (chroma(im.rule) > 12 || chroma(im.bg) > 12) fail(`IMPORTANT の囲みが墨・灰でない(枠 ${im.rule} / 地 ${im.bg})`)
    for (const [name, o] of [
      ["WARNING", alerts.warning],
      ["CAUTION", alerts.caution],
    ])
      if (o && o.bg === im.bg && o.rule === im.rule) fail(`IMPORTANT の囲みが ${name} と同じ見た目`)
  }

  // 表のセルのコード・識別子: 列の幅が足りていれば折れない。足りない列(data-tight)でだけ、小文字の後の大文字の前か、_ - . / の後で折れる
  const breaks = await page.evaluate(() => {
    const out = { broke: 0, bad: [] }
    const range = document.createRange()
    for (const el of document.querySelectorAll("main td [data-cell-code], main td")) {
      if (el.matches("td") && el.querySelector("[data-cell-code]")) continue
      const chars = []
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let t; (t = walk.nextNode());)
        for (let i = 0; i < t.length; i++) {
          range.setStart(t, i)
          range.setEnd(t, i + 1)
          const r = range.getBoundingClientRect()
          if (r.height) chars.push({ c: t.data[i], top: r.top, h: r.height })
        }
      for (let i = 1; i < chars.length; i++) {
        if (chars[i].top - chars[i - 1].top < chars[i].h / 2) continue
        const a = chars[i - 1].c
        const b = chars[i].c
        if (!/[A-Za-z0-9_\-./]/.test(a) || !/[A-Za-z0-9_\-./]/.test(b)) continue
        out.broke++
        if (!el.closest("td")?.hasAttribute("data-tight")) out.bad.push(`${el.textContent}(${a}|${b}、列の幅は足りている)`)
        else if (!(/[_\-./]/.test(a) || (/[a-z]/.test(a) && /[A-Z]/.test(b)))) out.bad.push(`${el.textContent}(${a}|${b})`)
      }
    }
    return out
  })
  if (breaks.bad.length) fail(`表のセルの識別子が語の途中で折れる: ${breaks.bad.join(" / ")}`)

  // 比較: 左右の項目の数が同じなら、行ごとに上端と高さがそろう
  const rows = await page.evaluate(() => {
    const box = document.querySelector('main [data-block="compare"] [data-compare-rows]')
    if (!box) return null
    return [...box.querySelectorAll('[data-side="0"]')].map((l) => {
      const r = box.querySelector(`[data-side="1"][data-row="${(l as HTMLElement).dataset.row}"]`)
      const a = l.getBoundingClientRect()
      const b = r?.getBoundingClientRect()
      return { top: b ? Math.abs(a.top - b.top) : 99, h: b ? Math.abs(a.height - b.height) : 99, lh: a.height, rh: b?.height }
    })
  })
  if (!rows) fail("左右の項目の数が同じ比較が、行に並ばない")
  else {
    if (rows.some((r) => r.top > 1 || r.h > 1)) fail(`比較の左右の行の上端か高さがそろわない(${JSON.stringify(rows)})`)
    // 左右の長さが違うので、行が揃っていなければ高さに差が出る(確かめが空回りしていないか)
    if (!rows.some((r) => r.lh > 40)) fail("比較の行が高さを持たず、行がそろっているかを確かめられない")
  }

  // チェックリスト: input の checkbox で、押すとチェックできる。印は保存せず、開き直すと書いたとおり([ ] / [x])に戻る
  // (前の訓練の印が残ると、本番で手順を飛ばす)
  const boxes = page.locator('main article li input[type="checkbox"]')
  const n = await boxes.count()
  if (n < 3) fail(`チェックリストが checkbox になっていない(${n} 個)`)
  else {
    if (
      await boxes
        .nth(2)
        .isChecked()
        .then((v) => !v)
    )
      fail("[x] の項目がチェック済みで出ない")
    await page.getByRole("checkbox", { name: "ワーカーを止める" }).click()
    if (!(await boxes.nth(1).isChecked())) fail("チェックリストの項目を押してもチェックされない")
    await page.reload()
    await page
      .locator('main article li input[type="checkbox"]')
      .nth(1)
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    const after = page.locator('main article li input[type="checkbox"]')
    if (
      await after
        .nth(1)
        .isChecked()
        .catch(() => true)
    )
      fail("チェックした項目の印が、開き直しても残る(保存しない)")
    if (
      !(await after
        .nth(2)
        .isChecked()
        .catch(() => false))
    )
      fail("開き直した後、[x] の項目がチェック済みに戻らない")
  }
  if (errors.length) fail(`画面のエラー: ${errors.join(" | ")}`)
  await ctx.close()

  // クリップボードもコピーの命令も使えないとき: 押すと、コピーする所を選択して写し方を知らせる
  const nctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await nctx.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")), readText: () => Promise.reject(new Error("denied")) } })
    document.execCommand = () => false
  })
  const npage = await nctx.newPage()
  await npage.goto(base + "runbook.html")
  await npage
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const first = npage.locator('main [data-block="code"]').first()
  await first
    .locator("[data-copy-code]")
    .click()
    .catch(() => {})
  const nstatus = await first
    .locator("[data-copy-status]")
    .textContent()
    .catch(() => "")
  if (!nstatus.includes("選択しました")) fail(`コピーできないときに、選択したと知らせない(${nstatus})`)
  const sel = await npage.evaluate(() => getSelection().toString())
  if (sel.replace(/\n+$/, "") !== (await first.locator("[data-code-line]").allTextContents()).join("\n"))
    fail(`コピーできないときに、コードがそのまま選択されない(${JSON.stringify(sel.slice(0, 80))})`)
  await first
    .locator("[data-copy-line]")
    .nth(1)
    .click()
    .catch(() => {})
  const lsel = await npage.evaluate(() => getSelection().toString())
  if (lsel.replace(/\n+$/, "") !== "kubectl -n orders scale deploy order-worker --replicas=0") fail(`コピーできないときに、そのコマンドだけが選択されない(${JSON.stringify(lsel)})`)
  await nctx.close()

  // クリップボードを使えない枠: 押すと、選択して写し方を知らせる(か、コピーできたと知らせる)。チェックリストも押せる
  const fctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const fpage = await fctx.newPage()
  await fpage.goto(base + "runbook-frame.html")
  const app = fpage.frameLocator("iframe")
  await app
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await app
    .locator('main [data-block="code"] [data-copy-code]')
    .first()
    .click()
    .catch(() => {})
  // 知らせはコピー(か選択)を終えてから出るので、出るまで待つ
  let fstatus = ""
  await until(async () => /コピーしました|選択しました/.test((fstatus = await app.locator('main [data-block="code"] [data-copy-status]').first().textContent())))
  if (!/コピーしました|選択しました/.test(fstatus)) fail(`サンドボックスの枠でコピーのボタンを押しても知らせが出ない(${fstatus})`)
  await app
    .getByRole("checkbox", { name: "ワーカーを止める" })
    .click()
    .catch(() => {})
  if (
    !(await app
      .getByRole("checkbox", { name: "ワーカーを止める" })
      .isChecked()
      .catch(() => false))
  )
    fail("サンドボックスの枠でチェックリストを押してもチェックされない")
  await fctx.close()
}

// API ゲートウェイの手順図・構成図では、呼び出し元(加盟店)が先(縦に流す配置では上、横に流す配置では左)に来る(戻る向きの Webhook に引っぱられない)
const checkGateway = async (width) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[gateway 幅 ${width}] ${m}`)
  await openGateway(page)
  const r = await page.evaluate(() => {
    const first = [...document.querySelectorAll("main .react-flow")].map((f) => {
      const where = f.closest("[data-ref]")?.getAttribute("data-ref") ?? "構成図"
      const dir = f.closest("[data-layout]")?.getAttribute("data-layout")
      const at = (id) => f.querySelector(`.react-flow__node-comp [data-ref="${id}"]`)?.getBoundingClientRect()
      const [m, g] = [at("merchant"), at("gateway")]
      // COLS(ゾーンごとの塊を縦に組んで横に並べる)では、前の塊は左、同じ塊の中では上
      return { where, dir, ok: !!m && !!g && (dir === "RIGHT" ? m.left < g.left : dir === "COLS" ? m.right <= g.left || m.top < g.top : m.top < g.top) }
    })
    return {
      first,
    }
  })
  const wheres = r.first
    .map((x) => x.where)
    .sort()
    .join(" ")
  if (wheres !== "F-1 構成図") fail(`構成図・手順図の図がそろわない(${wheres})`)
  for (const x of r.first) if (!x.ok) fail(`${x.where} の図(${x.dir})で、呼び出し元の加盟店が API ゲートウェイより先に来ない`)
  await ctx.close()
}

// 同じ2つの部品の間に接続が2本ある手順図(移行計画のモノリス → 共有 DB): 手順は1本の線にだけ出て、線の見た目は手順の change で決まる
// (change のない手順に取り消し線がない)。戻りの手順は行きと別の、戻りの線のラベルに出る。再生中の吹き出しは、光っている線のラベルを隠さない
// 吹き出しは、図の中のどの文字も隠さない(光っているかどうかによらず、線のラベル・箱の文字)。置ける所がなければ図の枠の下に出す。
// 再生の各場面の吹き出しと、再生していないときに手順のラベル・コンポーネントに指を置いたときの吹き出しを、いくつかの幅で見る。
// 吹き出しの矩形と、ラベルの矩形・箱の中の文字の矩形(文字ごとの Range)が重ならないこと(1px 未満の接しは数えない)
// seen: 読める所に出るかも見る(再生の場面の説明。画面を吹き出しの所まで送る)。指を置いたときの説明は画面を送れず、図の中に置けなければ図の枠の下(画面の外のこともある)に出るので見ない
const bubbleHides = (f, [sel, seen]) => {
  const b = [...f.querySelectorAll(sel)].find((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
  if (!b) return null
  const r = b.getBoundingClientRect()
  // 図の文字は、図の枠(はみ出しを切る .react-flow)の中に見えている分だけ数える(枠の外へ切れた所の上に、枠の下に出した吹き出しが来ても隠していない)
  const clip = (q, e) => {
    const c = e.closest(".react-flow").getBoundingClientRect()
    return { left: Math.max(q.left, c.left), right: Math.min(q.right, c.right), top: Math.max(q.top, c.top), bottom: Math.min(q.bottom, c.bottom) }
  }
  const hit = (q) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1
  const out = []
  for (const l of f.querySelectorAll(".react-flow__edgelabel-renderer > div:not([data-bubble])"))
    if (hit(clip(l.getBoundingClientRect(), l))) out.push(`ラベル「${l.textContent.slice(0, 14)}」`)
  for (const n of f.querySelectorAll(".react-flow__node-comp")) {
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
    for (let t; (t = w.nextNode());) {
      // 箱の中に描く吹き出し(自分自身への手順の場面・コンポーネントの説明)の文字は、箱の文字ではない
      // 見えない写し(図の外に出したときの測るための吹き出し・指を置いていない説明)の文字も数えない
      if (!t.data.trim() || t.parentElement.closest("[data-bubble],[data-tip]") || !t.parentElement.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
      const rg = document.createRange()
      rg.selectNodeContents(t)
      if ([...rg.getClientRects()].some((q) => hit(clip(q, n)))) {
        out.push(`箱の文字「${t.data.trim().slice(0, 10)}」`)
        break
      }
    }
  }
  // 隠さなくても、見えなければ読めない: 吹き出しは画面の中にあり、四隅の少し内側がほかのもの(再生の操作・ダイアログの外)の下にない
  if (!seen) return out.join(" ")
  if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth)
    out.push(`吹き出しが画面の外にかかる(${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`)
  else {
    // 図の中の吹き出しは指を通す(pointer-events: none)ので、測る間だけ指を受けるようにして、隅にいちばん上にあるものを見る
    const was = b.style.pointerEvents
    b.style.pointerEvents = "auto"
    const under = [
      [r.left + 6, r.top + 6],
      [r.right - 6, r.top + 6],
      [r.left + 6, r.bottom - 6],
      [r.right - 6, r.bottom - 6],
    ].some(([x, y]) => !b.contains(document.elementFromPoint(x, y)))
    b.style.pointerEvents = was
    if (under) out.push("吹き出しの隅がほかのものの下に入る")
  }
  return out.join(" ")
}
const checkFlowRoom = async ([file, width, height]: readonly [string, number, number]) => {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[flow-room ${file} ${width}x${height}] ${m}`)
  await page.goto(fixtureUrl(file))
  const card = page
    .locator("main section")
    .filter({ has: page.locator("[data-flow-steps]") })
    .first()
  const flow = await openFlow(page, card)
  const where = (sel) =>
    flow.evaluate(
      (f, s) =>
        [...f.querySelectorAll(s)]
          .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
          .map((e) => {
            const r = e.firstElementChild.getBoundingClientRect()
            return `${Math.round(r.left)},${Math.round(r.top)}`
          })
          .join(" "),
      sel,
    )
  // 再生していないとき: 枠の中に見えている手順のラベル(説明のあるもの)と、説明のあるコンポーネントに指を置く
  const stage = flow.locator("[data-stage]").first()
  const hover = async (loc, what) => {
    await loc.hover({ timeout: 2000 }).catch(() => {})
    if (!(await until(async () => !!(await where("[data-tip]")), 1500))) return
    await still(() => where("[data-tip]"), 1500)
    const bad = await flow.evaluate(bubbleHides, ["[data-tip]", false])
    if (bad) fail(`${what}に指を置いたときの吹き出しが隠す: ${bad}`)
  }
  const reachable = (sel) =>
    stage.evaluate(
      (st, s) =>
        [...st.querySelectorAll(s)].flatMap((e, i) => {
          const b = e.getBoundingClientRect()
          return document.elementFromPoint(b.x + Math.min(b.width / 2, 24), b.y + b.height / 2)?.closest(s) === e ? [i] : []
        }),
      sel,
    )
  const tips = ".react-flow__edgelabel-renderer > [data-tip-text]"
  for (const i of (await reachable(tips)).slice(0, 1)) await hover(stage.locator(tips).nth(i), `手順のラベル ${i + 1}`)
  const comps = ".react-flow__node-comp"
  for (const i of (await reachable(comps)).slice(0, 1)) await hover(stage.locator(comps).nth(i), `コンポーネント ${i + 1}`)
  await page.mouse.move(0, 0)
  // 再生の各場面
  const player = flow.locator("[data-player]")
  const scenes = await player.locator("[data-progress] button").count()
  if (!scenes) fail("手順図の再生の区切りがない")
  let docked = 0
  for (let k = 0; k < scenes; k++) {
    await player.locator("[data-progress] button").nth(k).click()
    // 止めたままの指の下に部品が来ると、その部品の説明が再生の吹き出しより先に立つので、指を図の外へ逃がす
    await page.mouse.move(0, 0)
    // ラベルだけの場面は読み上げに切り替わる。選択した場面のどちらかの表示が必要。
    if (
      !(await until(
        async () =>
          (await player.locator("[data-progress]").getAttribute("aria-valuenow")) === String(k + 1) &&
          (!!(await player.locator("[data-step-live]").textContent()) || (await flow.locator(`[data-bubble] [data-scene="${k}"]`).count()) > 0),
        1500,
      ))
    ) {
      fail(`手順 ${k + 1} の説明も読み上げも出ない`)
      continue
    }
    if (await player.locator("[data-step-live]").textContent()) continue
    // FlowSteps は位置が決まってから、操作バーの下にある吹き出しを見える所まで送る。移動前の静止を完了とみなさない。
    const bubble = `[data-bubble][data-side]:has([data-scene="${k}"])`
    let prev = ""
    let bad = ""
    const visible = await until(async () => {
      const at = await where(bubble)
      const stable = at && at === prev
      prev = at
      if (!stable) return false
      bad = await flow.evaluate(bubbleHides, [bubble, true])
      return bad === ""
    }, 2000)
    if (!visible) fail(`再生中の手順 ${k + 1} の吹き出し: ${bad || "見える位置に落ち着かない"}`)
    docked += await flow.locator('[data-bubble][data-side^="dock"]').count()
  }
  await ctx.close()
  // 狭い幅の分岐の場面は、図の中のどこに置いても文字を隠すので、図の上か下の帯に出る(帯に出す道を通っているか)
  if (file === "flow-room.html" && width < 800 && !docked) fail("図の中に置けない場面でも、吹き出しが図の上か下の帯に出ない")
}

// 分岐の枝の続き・終わり・新規の手順・説明のホバー・並列(請求書の IDOR の材料):
// - 枝の条件の札は枝の頭(⑥a・⑥b)にだけあり、枝の続き(⑦a)にはない。枝の終わり(⑥b)には「終わり」の札がある
// - 数(count)のある部品の名前の「×N」は、手順図でも1回だけ出る
// - 並列の手順(F-2)は同じ番号の -1・-2 で、ラベルに「並列」の札を重ねず、再生では1つの場面で同時に光り、吹き出しは並列と分かる
// - 枝・並列を並べる吹き出しの番号の丸は、どれも同じ見た目(1つだけ塗ると、それだけがいまの手順に見える)
// - 新規の手順のラベルには新規のピルがある
// - 枝の続きの場面の吹き出しは、枝の続きと分かる
// - must でない手順の説明(say)は、ラベルに指を置くと吹き出しで出る
const checkFlowContinue = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  await ctx.clock.install()
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[flow-continue] ${m}`)
  await page.goto(fixtureUrl("authz.html"))
  const flow = page.locator('main section[data-ref="F-1"]')
  await until(async () => {
    await ctx.clock.runFor(100)
    return page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible") && !!m.querySelector(".react-flow__edgelabel-renderer > div"))
  }, 8000)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/authz.json"), "utf8"))
  const steps = spec.flows[0].steps
  const { nums } = flowScenes(steps)
  const labels = await flow.evaluate((f) =>
    Object.fromEntries(
      [...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]")].map((b) => [
        b.getAttribute("data-step"),
        {
          cond: b.querySelector("[data-cond-tag]")?.textContent ?? "",
          end: !!b.querySelector("[data-end-tag]"),
          pill: b.querySelector("[data-slot=badge]")?.textContent ?? "",
          tip: b.getAttribute("data-tip-text") ?? "",
        },
      ]),
    ),
  )
  const loops = await flow.evaluate((f) =>
    Object.fromEntries(
      [...f.querySelectorAll(".react-flow [data-loop]")].map((l) => [
        l.getAttribute("data-loop"),
        { cond: l.querySelector("[data-cond-tag]")?.textContent ?? "", end: !!l.querySelector("[data-end-tag]"), pill: l.querySelector("[data-slot=badge]")?.textContent ?? "" },
      ]),
    ),
  )
  let cont = false
  const { cont: conts } = flowScenes(steps)
  steps.forEach((s, i) => {
    const l = labels[nums[i]] ?? loops[nums[i]]
    if (!l) return fail(`手順 ${nums[i]} のラベルがない`)
    if (s.when && !conts[i] && l.cond !== s.when) fail(`枝の頭 ${nums[i]} のラベルに条件の札「${s.when}」がない(${l.cond})`)
    if (conts[i] && l.cond) fail(`枝の続き ${nums[i]} のラベルに条件の札「${l.cond}」が出る(札は枝の頭にだけ)`)
    if (!!s.end !== l.end) fail(`手順 ${nums[i]} の「終わり」の札が end と合わない`)
    if (s.change && !l.pill) fail(`${s.change} の手順 ${nums[i]} のラベルに区分のピルがない`)
    if (s.when && steps.slice(0, i).some((x) => x.when === s.when)) cont = true
  })
  if (!cont) fail("材料に枝の続きがなく、確かめられない")
  // 枝の続きの場面: 吹き出しが枝の続きと分かる
  const { scenes } = flowScenes(steps)
  const k = scenes.findIndex((sc) => sc.length === 1 && steps[sc[0]].when)
  const ov = await openFlow(page, flow, ctx.clock)
  const player = ov.locator("[data-player]")
  await player.locator("[data-progress] button").nth(k).click()
  const said = await until(async () => {
    await ctx.clock.runFor(100)
    return (await ov.locator("[data-bubble] [data-branch-cont]").count()) > 0
  }, 5000)
  if (!said) fail(`枝の続きの手順 ${k + 1} の吹き出しに、枝の続きと出ない`)
  // 数のある部品の名前の「×N」は1回だけ(手順図は組み立てたスペックをもう一度組み立てるので、2回付きやすい)
  const counted = spec.components.filter((c) => c.count)
  const names = await page.locator("main").evaluate((m) => [...m.querySelectorAll(".react-flow__node-comp")].map((n) => n.textContent))
  for (const c of counted) if (names.some((t) => t.split(`×${c.count}`).length > 2)) fail(`部品「${c.name}」の名前に ×${c.count} が2回付く`)
  if (!counted.length || !names.some((t) => t.includes(`×${counted[0].count}`))) fail("材料に数のある部品がなく、×N を確かめられない")
  // 枝を並べる場面の吹き出し: 番号の丸の見た目がそろう(戻りの手順と頼む手順が混ざっても)
  const head = scenes.findIndex((sc) => sc.length > 1)
  await player.locator("[data-progress] button").nth(head).click()
  const badges = async (f) => {
    let out = []
    await until(async () => {
      await ctx.clock.runFor(100)
      out = await f.evaluate((x) => [...x.querySelectorAll("[data-bubble] [data-step-badge]")].map((b) => getComputedStyle(b).backgroundColor))
      return out.length > 1
    }, 5000)
    return out
  }
  const bb = await badges(ov)
  if (bb.length < 2 || new Set(bb).size > 1) fail(`枝を並べる吹き出しの番号の丸の見た目がそろわない(${bb.join(" / ")})`)
  // 並列の手順(F-2)
  const par = page.locator('main section[data-ref="F-2"]')
  const psteps = spec.flows[1].steps
  const pf = flowScenes(psteps)
  const plabels = await par.evaluate((f) =>
    Object.fromEntries([...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]")].map((b) => [b.getAttribute("data-step"), b.textContent.includes("並列")])),
  )
  psteps.forEach((s, i) => {
    // 並列は番号の -1・-2 と吹き出しの見出しで示し、線のラベルに「並列」の札を重ねない(同じことを3か所で言わない)
    if (plabels[pf.nums[i]]) fail(`手順 ${pf.nums[i]} のラベルに「並列」の札がある`)
  })
  const pk = pf.scenes.findIndex((sc) => sc.length > 1)
  if (pk < 0) fail("並列の手順が1つの場面にならない")
  else {
    if ((await par.locator("[data-pos]").innerText()).trim() !== `${pf.scenes.length}手順`)
      fail(`並列を1つと数えた手順の数が出ない(${await par.locator("[data-pos]").innerText()})`)
    const pov = await openFlow(page, par, ctx.clock)
    await pov.locator("[data-player] [data-progress] button").nth(pk).click()
    const lit = await until(async () => {
      await ctx.clock.runFor(100)
      return (await pov.locator("[data-bubble] [data-par-head]").count()) > 0
    }, 5000)
    if (!lit) fail("並列の場面の吹き出しに、同時に進むと出ない")
    const on = await pov.evaluate((f) =>
      [...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-on]")]
        .map((e) => e.getAttribute("data-step"))
        .sort()
        .join(),
    )
    const want = pf.scenes[pk]
      .map((i) => pf.nums[i])
      .sort()
      .join()
    if (on !== want) fail(`並列の場面で光る手順が場面と合わない(${on} / ${want})`)
  }
  // must でない手順の説明: 大きく見る画面でラベルに指を置くと出る(本文の縮図では出さない)
  await page.keyboard.press("Escape")
  await until(async () => (await ctx.clock.runFor(100), !(await page.locator("[data-overlay]").count())), 3000)
  const cands = steps.flatMap((s, j) => (!s.must && s.say && s.from !== s.to && labels[nums[j]] ? [j] : []))
  await flow.locator(`.react-flow__edgelabel-renderer > [data-step="${nums[cands[0]]}"]`).first().hover()
  await ctx.clock.runFor(300)
  if (await flow.locator("[data-step-tip]").count()) fail("本文の縮図で手順の説明の吹き出しが出る")
  const sov = await openFlow(page, flow, ctx.clock)
  // 大きく見る画面は読める大きさで開くので、下のほうのラベルは枠の外にあり指を置けない。枠の中に見えているラベルで確かめる
  const shown = await sov.evaluate(
    (f, ns) =>
      ns.filter((n) => {
        const b = f.querySelector(`.react-flow__edgelabel-renderer > [data-step="${n}"]`)?.getBoundingClientRect()
        return (
          b &&
          document
            .elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
            ?.closest("[data-step]")
            ?.getAttribute("data-step") === n
        )
      }),
    cands.map((j) => nums[j]),
  )
  const i = cands.find((j) => shown.includes(nums[j])) ?? cands[0]
  const box = sov.locator(`.react-flow__edgelabel-renderer > [data-step="${nums[i]}"]`).first()
  await box.hover()
  await ctx.clock.runFor(300)
  const tip = await sov
    .locator("[data-step-tip]")
    .first()
    .innerText({ timeout: 2000 })
    .catch(() => "")
  if (!tip.includes(steps[i].say.replace(/[`*]/g, "").slice(0, 10))) fail(`手順 ${nums[i]} のラベルに指を置いても、説明が出ない(${tip.slice(0, 20)})`)
  await ctx.close()
}

// テーブル: カードの見出しに置き場所が出る。PART・CLUSTER の札、複合主キーの印、テーブルの説明と保持期限がカードと ER 図に出る。
// 同じ文書のカードどうしで、型・札・説明の列の左端がそろう。左右に分けた ER 図の箱では、列の説明が変更後の側に出る(列の説明が常に出ることは layout が見る)
// どの手順図のどの手順でも、吹き出しは光っている線・部品・ラベルを隠さない(部品の間が狭い図・枠の端のラベルで隠していた。
// 同じ文書・幅では縮図を先に測り、そのまま開いて再生中の重なりを測る。
const checkFlowLayout = async () => {
  const width = 1280
  const file = "saga-bus.html"
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  try {
    const page = await ctx.newPage()
    await page.goto(fixtureUrl(file))
    await checkFlowAlign(page, file, width)
    await checkFlowCover(page, file, width)
  } finally {
    await ctx.close()
  }
}
const checkFlowCover = async (page, file, w) => {
  const fail = (m) => failures.push(`[flow-cover ${file}] ${m}`)
  await until(() => page.locator("main").evaluate((m) => m.querySelectorAll(".react-flow").length > 0 && !m.querySelector(".react-flow.invisible")), 8000)
  // 線が密な場所で説明が出る場面を各図から1つずつ選ぶ。再生順や枝の組み合わせは Bun で検証する。
  for (const [id, step] of [
    ["F-1", 8],
    ["F-2", 7],
  ] as const) {
    const card = page.locator(`main section[data-ref="${id}"]`)
    const sec = await openFlow(page, card)
    await sec
      .locator("[data-progress] button")
      .nth(step - 1)
      .click({ timeout: 3000 })
    await page.mouse.move(0, 0)
    const note = sec.locator(`[data-bubble] [data-scene="${step - 1}"]`)
    await note.waitFor({ timeout: 3000 })
    await still(() => note.boundingBox())
    const bad = await sec.evaluate(bubbleCovers)
    if (bad) fail(`幅 ${w} の ${id} 手順 ${step} で吹き出しが経路を隠す(${bad})`)
  }
}

// 続きの手順図(長い流れを区切った図)どうしで、共通の部品の相対的な並びが一致する(9周目のレビュー: 図ごとに配置し直していたので、
// sso の社内 IdP が1枚目は2段目・2枚目は一番下に、saga-bus の注文 DB と注文イベントが図ごとに左右・上下入れ替わって出ていた)。
// 部品の組ごとに、上下(箱の縦の範囲が重ならない)か、同じ段なら左右かを比べる。続きの図のない流れ(saga)は比べる組がなく、通るだけ
// 狭い列では続きの図ごとに1段に並べる数を絞った配置を選ぶことがあるので、広い列と狭い列の両方で見る
const checkFlowAlign = async (page, file, width) => {
  const fail = (m) => failures.push(`[flow-align ${file} ${width}] ${m}`)
  const flows = page.locator("main section[data-ref]").filter({ has: page.locator("[data-stage]") })
  await until(
    () =>
      page
        .locator("main")
        .evaluate((m) => [...m.querySelectorAll("[data-stage] [data-canvas]")].every((c) => c.querySelector("[data-layout]") && c.querySelector(".react-flow__node-comp"))),
    10000,
  )
  let many = 0
  for (const sec of await flows.all()) {
    const read = () =>
      sec.evaluate((f) =>
        [...f.querySelectorAll("[data-stage]")].map((s) => ({
          stage: s.getAttribute("data-stage"),
          nodes: Object.fromEntries(
            [...s.querySelectorAll(".react-flow__node-comp")].map((n) => {
              const r = n.getBoundingClientRect()
              return [n.getAttribute("data-id"), [r.left, r.top, r.bottom]]
            }),
          ),
        })),
      )
    await still(async () => JSON.stringify(await read()), 3000)
    const stages = await read()
    // 手順図の部品とラベルは図の枠の中に収まる(列に入らない図は手順の行を折って収める。枠の外は切れて読めない)
    const clipped = await sec.evaluate((f) =>
      [...f.querySelectorAll(".react-flow")].flatMap((rf) => {
        const fr = rf.getBoundingClientRect()
        return [...rf.querySelectorAll(".react-flow__node-comp, .react-flow__edgelabel-renderer > [data-step]")].flatMap((n) => {
          const q = n.getBoundingClientRect()
          return q.left < fr.left - 1 || q.right > fr.right + 1 ? [n.getAttribute("data-step") ?? n.getAttribute("data-id")] : []
        })
      }),
    )
    if (clipped.length) fail(`${await sec.getAttribute("data-ref")} の手順図で、図の枠の左右からはみ出して切れる(${clipped.join(" ")})`)
    if (stages.length < 2) continue
    many++
    // 続きの図の縮図は、どれも同じ倍率(いちばん小さく縮める図に揃える)。図ごとに縮めると、同じ箱が図ごとに大きさ違いで並ぶ
    const scales = await sec.evaluate((f) => [...f.querySelectorAll("[data-stage] [data-thumb-scale]")].map((t) => /scale\(([\d.]+)\)/.exec(t.style.transform)?.[1]))
    if (new Set(scales).size !== 1) fail(`${await sec.getAttribute("data-ref")} の続きの図の縮図の倍率が揃わない(${scales.join(" / ")})`)
    // 続きの図の見出しの範囲: 1つの手順だけの図は「手順 3」、複数なら「手順 3〜5」(同じ番号を「3〜3」と並べない)
    const caps = await sec.evaluate((f) => [...f.querySelectorAll("[data-stage-caption]")].map((c) => c.textContent.trim()))
    for (const c of caps) {
      if (!/^手順 \d+(〜\d+)?$/.test(c)) fail(`${await sec.getAttribute("data-ref")} の続きの図の見出しが「手順 3〜5」の形でない(${c})`)
      const [a, b] = c.replace(/^手順 /, "").split("〜")
      if (b !== undefined && a === b) fail(`${await sec.getAttribute("data-ref")} の続きの図の見出しが同じ番号の範囲(${c})`)
    }
    if (caps.length !== stages.length) fail(`${await sec.getAttribute("data-ref")} の続きの図に、見出しの範囲のない図がある(${caps.length} / ${stages.length})`)
    const rel = ([al, at, ab], [bl, bt, bb]) => (ab <= bt + 1 ? "上" : bb <= at + 1 ? "下" : al < bl ? "左" : "右")
    for (let i = 0; i < stages.length; i++)
      for (let j = i + 1; j < stages.length; j++) {
        const [a, b] = [stages[i].nodes, stages[j].nodes]
        const common = Object.keys(a).filter((id) => b[id])
        for (const x of common)
          for (const y of common)
            if (x < y && rel(a[x], a[y]) !== rel(b[x], b[y]))
              fail(`${await sec.getAttribute("data-ref")} の図 ${stages[i].stage} と ${stages[j].stage} で、${x} が ${y} の${rel(a[x], a[y])}と${rel(b[x], b[y])}に分かれる`)
      }
  }
  if (!many) fail("続きの手順図に区切った流れが見つからない")
}

// 注文のサーガ(scripts/fixtures/saga): イベントのカード・本文の検索・図の影響の札・改名した列・表の識別子・目次・見出しの余白・チップ・差分の行番号
const checkSaga = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[saga] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/saga.json"), "utf8"))
  await page.goto(fixtureUrl("saga.html"))
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  // 図(いまは2つ)が描き終わるまで待つ。図の数を決め打ちにすると、文書が変わったとき毎回時間切れまで待つ
  await until(() => page.locator("main").evaluate((m) => m.querySelectorAll(".react-flow").length > 0 && !m.querySelector(".react-flow.invisible")), 8000)
  await still(() => page.locator("main").evaluate((m) => m.querySelectorAll(".react-flow").length))
  const r = await page.evaluate((spec) => {
    const card = (id) => document.querySelector(`main article [data-ref="${id}"]`)
    const events = spec.endpoints
      .filter((e) => e.method === "event")
      .map((e) => {
        const c = card(e.id)
        const route = c?.querySelector("[data-event-route]")
        const pub = route?.querySelector("[data-publisher]")
        const sub = route?.querySelector("[data-consumers]")
        return {
          id: e.id,
          // 発行する部品 → トピック → 受ける部品の順に並ぶ(逆に読めると、発行する側が購読しているように見える)
          order:
            !!pub &&
            !!sub &&
            (pub as HTMLElement).dataset.publisher === e.component &&
            route.querySelector("[data-topic]")?.textContent === e.path &&
            (sub as HTMLElement).dataset.consumers === e.consumers.join(" ") &&
            !!(pub.compareDocumentPosition(sub) & Node.DOCUMENT_POSITION_FOLLOWING),
          returns: !!c && [...c.querySelectorAll("div")].some((d) => d.textContent.startsWith("返す")),
          payload: c?.querySelectorAll("tbody tr").length ?? 0,
        }
      })
    // 本文の [[ ]] なしの ID(囲みの中の Q-1)も、データの文と同じくチップになる
    const alertChips = [...document.querySelectorAll("main article [data-alert] [data-inline-ref]")].map((e) => e.textContent)
    // 文の中のチップは行より高くならない(公式アイコンの入ったチップが行をずらさない)
    const tall = [...document.querySelectorAll("main article [data-inline-ref] button")]
      .filter((b) => b.getBoundingClientRect().height > parseFloat(getComputedStyle(b.closest("p, li, td, div")).lineHeight))
      .map((b) => b.textContent)
    // 表のセルの識別子・コードは1行のまま、セルからはみ出さない
    const broken = []
    for (const el of document.querySelectorAll("main article td [data-ident], main article td [data-cell-code]")) {
      if (el.querySelector(".wrap-anywhere") || el.closest("td").hasAttribute("data-tight")) continue
      const rg = document.createRange()
      rg.selectNodeContents(el)
      const lines = new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)))
      if (lines.size > 1 || el.getBoundingClientRect().right > el.closest("td").getBoundingClientRect().right + 1) broken.push(el.textContent)
    }
    // 節の見出し(##)の上の余白は、文書の終わりに足す「前提」もほかと同じ
    const tops = [...document.querySelectorAll("main article [data-heading][data-level='2']")].slice(1).map((h) => `${h.textContent}:${getComputedStyle(h).marginTop}`)
    const renamed = document.querySelector("main [data-block='er'] [data-renamed='after']")?.textContent.match(/←.*/)?.[0]
    const atLine = [...document.querySelectorAll("main article [data-ref='R-1'] figure")].map(
      (f) => `${f.querySelectorAll("[data-at-line]").length}:${!!f.querySelector("[data-line-outside]")}`,
    )
    return { events, alertChips, tall, broken, tops, renamed: renamed ?? "", atLine }
  }, spec)
  if (!r.events.length) fail("イベントのカードがない")
  for (const e of r.events) {
    if (!e.order) fail(`${e.id} のカードが「発行 → トピック → 受ける」の順で読めない`)
    if (e.returns) fail(`${e.id} はイベントなのに「返す」がある`)
    if (!e.payload) fail(`${e.id} のペイロードの表がない`)
  }
  if (!r.alertChips.includes("Q-1")) fail(`囲みの中の (Q-1) がチップにならない(${r.alertChips.join(", ")})`)
  if (r.tall.length) fail(`文の中のチップが行より高い(${r.tall.join(", ")})`)
  if (r.broken.length) fail(`表の識別子が途中で折れるか、セルからはみ出す(${r.broken.join(", ")})`)
  if (new Set(r.tops.map((t) => t.split(":").pop())).size > 1) fail(`節の見出しの上の余白がそろわない(${r.tops.join(" / ")})`)
  // 改名は同じ行の左右の名前と ~ で読めるので、今の側に「← 前の名前」を重ねて添えない(1つの改名に印が5つ付いていた)
  if (r.renamed) fail(`ER図で名前を変えた列の今の側に、前の名前を重ねて添えている(${r.renamed})`)
  if (r.atLine.join() !== "1:false,0:true") fail(`差分の見出しの行番号の行が強調されないか、外なのに知らせない(${r.atLine.join()})`)

  // 構成図と手順図の部品の影響の札を押すと、その影響のカードへ移る(実際のマウスで、最初の ID の文字の上を押す。要素の click() だと、押せない札でも通る)
  for (const [where, sel] of [
    ["構成図", 'main [data-block="arch"] .react-flow [data-impacts]'],
    ["手順図", 'main article [data-ref="F-1"] .react-flow [data-impacts]'],
  ]) {
    const tag = page.locator(sel).first()
    if (!(await tag.count())) {
      fail(`${where}に影響の札がない`)
      continue
    }
    await tag.scrollIntoViewIfNeeded()
    const at = await tag.evaluate((el) => {
      const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())
      const rg = document.createRange()
      rg.setStart(t, 0)
      rg.setEnd(t, 1)
      const b = rg.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, id: t.textContent.split("·")[0].trim() }
    })
    await page.mouse.click(at.x, at.y)
    const shown = await until(() =>
      page.evaluate((id) => {
        const c = [...document.querySelectorAll(`main article [data-ref="${id}"]`)].find((e) => !e.closest(".react-flow"))
        const b = c?.getBoundingClientRect()
        return !!b && b.top < innerHeight && b.bottom > 0
      }, at.id),
    )
    if (!shown) fail(`${where}の影響の札 ${at.id} を押しても、影響のカードへ移らない`)
  }

  // 文書に出る文字は検索で引ける: 手順のラベル・表のセル・イベントの項目の説明・監視の値の名前
  const key = process.platform === "darwin" ? "Meta+k" : "Control+k"
  // 状態遷移図のきっかけ(文書にだけ書く図の中の文字)も
  const words = [
    spec.flows[0].steps[1].label,
    "受け手が処理中に落ちる",
    "予約の期限切れ",
    spec.endpoints.find((e) => e.method === "event").fields.find((f) => f.desc).desc,
    "orders_past_deadline",
  ]
  for (const w of words) {
    await page.keyboard.press(key)
    await page.locator("[cmdk-input]").fill(w)
    const found = await until(() => page.evaluate(() => document.querySelectorAll("[cmdk-item]:not([data-value='act:copy'])").length > 0), 2000)
    if (!found) fail(`「${w}」を検索しても見つからない`)
    await page.keyboard.press("Escape")
  }
  // 本文の候補を選ぶと、その文の所へ送る
  await page.keyboard.press(key)
  await page.locator("[cmdk-input]").fill("ｏｒｄｅｒｓ＿ｐａｓｔ＿ｄｅａｄｌｉｎｅ")
  await page
    .locator("[cmdk-item][data-value^='txt:']")
    .first()
    .click()
    .catch(() => {})
  const reached = await until(() =>
    page.evaluate(() => {
      const td = [...document.querySelectorAll("main article td")].find((e) => e.textContent === "orders_past_deadline")
      const b = td?.getBoundingClientRect()
      return !!b && b.top >= 0 && b.bottom <= innerHeight
    }),
  )
  if (!reached) fail("検索の本文の候補を選んでも、その表のセルへ送らない")

  // 目次の現在位置: 見出しが画面の上の方(160px)に来たら、その節を指す
  const heads = await page.locator("main article [data-heading]").all()
  for (const h of heads.slice(2, 5)) {
    await h.evaluate((el) => document.querySelector("main").scrollBy(0, el.getBoundingClientRect().top - 160))
    const text = await h.textContent()
    const ok = await until(() => page.evaluate((t) => document.querySelector('nav[aria-label="目次"] [aria-current]')?.textContent === t, text), 2000)
    if (!ok) fail(`見出し「${text}」が画面の上の方にあるのに、目次が別の節を指す`)
  }
  await checkLandingSaga(page, fail)
  await ctx.close()
}

// 描いた後の文字: グラフのラベルどうし・ラベルと目盛りが重ならず枠に入る、しきい値のラベルを折れ線が横切らない、
// トレースの長さの数字が枠に入る、表のセルに1〜2文字だけの行ができない、数値の値が1行、チップの直後の行頭に閉じ括弧・句読点が来ない
const checkText = async (file, [width, zoom]: readonly [number, number]) => {
  const tag = `[文字 ${file} 幅 ${width}${zoom > 1 ? ` 倍率 ${zoom * 100}%` : ""}]`
  const ctx = await browser.newContext({
    viewport: { width: Math.round(width / zoom), height: Math.round((width * 0.5625) / zoom) },
    deviceScaleFactor: zoom,
    reducedMotion: "reduce",
  })
  const page = await ctx.newPage()
  await page.goto(fixtureUrl(file))
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await settled(page, 300)
  const bad = await page.evaluate(async () => {
    const bad = []
    const box = (e) => e.getBoundingClientRect()
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
    const counts = {
      chart: 0,
      trace: 0,
      table: 0,
      stat: 0,
      chip: 0,
      h2: 0,
      inlineChip: 0,
      statRow: 0,
      statMark: 0,
      statNote: 0,
      toc: 0,
      tableFit: 0,
      stateLabel: 0,
      compareTrace: 0,
      paraEdge: 0,
    }
    // 文字ごとの行に分ける(行の高さの半分より縦に離れていれば別の行)
    const lines = (root) => {
      const out = []
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let t; (t = walk.nextNode());)
        for (let i = 0; i < t.length; i++) {
          if (/\s/.test(t.data[i])) continue
          range.setStart(t, i)
          range.setEnd(t, i + 1)
          const r = range.getBoundingClientRect()
          if (!r.height) continue
          const cy = (r.top + r.bottom) / 2
          const line = out.find((l) => Math.abs(l.cy - cy) < r.height / 2)
          if (line) line.n++
          else out.push({ cy, n: 1 })
        }
      return out.sort((a, b) => a.cy - b.cy)
    }
    for (const svg of document.querySelectorAll('main article [data-block="chart"] svg')) {
      counts.chart++
      const s = box(svg)
      const items = [
        ...[...svg.querySelectorAll("text")].filter((t) => !t.closest("[data-limit-label]")).map((t) => ({ name: t.textContent, r: box(t) })),
        ...[...svg.querySelectorAll("[data-limit-label]")].map((g) => ({ name: g.textContent, r: box(g.querySelector("rect")), limit: g.querySelector("rect") })),
      ]
      for (const it of items)
        if (it.r.left < s.left - 0.5 || it.r.right > s.right + 0.5 || it.r.top < s.top - 0.5 || it.r.bottom > s.bottom + 0.5) bad.push(`グラフの「${it.name}」が枠からはみ出す`)
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) if (hit(items[i].r, items[j].r)) bad.push(`グラフの「${items[i].name}」と「${items[j].name}」が重なる`)
      // しきい値のラベルの上を折れ線が通らない(背景で隠れていても、置き場所が線にかぶっている)
      for (const it of items) {
        if (!("limit" in it)) continue
        const b = (it.limit as SVGRectElement).getBBox()
        // 積み上げの面は線ではない(面の縁の下側がしきい値のラベルの下を通るのは、面の中にラベルを置いただけ)
        for (const path of svg.querySelectorAll("path:not([data-chart-area])")) {
          const len = (path as SVGPathElement).getTotalLength()
          for (let d = 0; d <= len; d += 2) {
            const p = (path as SVGPathElement).getPointAtLength(d)
            if (p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height) {
              bad.push(`グラフのしきい値のラベル「${it.name}」の上を折れ線が通る`)
              break
            }
          }
        }
      }
    }
    // グラフの系列は、桁で分けても色が尽きても全部描かれる(黙って描かないと、凡例にも吹き出しにも出ず、なくなったことに気づけない)
    for (const fig of document.querySelectorAll('main article [data-block="chart"] figure[data-chart-series]')) {
      const want = +(fig as HTMLElement).dataset.chartSeries
      const drawn = new Set(
        [...fig.querySelectorAll("[data-chart-line], [data-chart-area]")].map((e) => (e as HTMLElement).dataset.chartLine ?? (e as HTMLElement).dataset.chartArea),
      )
      if (drawn.size !== want) bad.push(`グラフの系列 ${want} 本のうち ${drawn.size} 本しか描かれない(${fig.querySelector("[data-chart-legend]")?.textContent ?? ""})`)
    }
    // 出来事の名前は、ほかの出来事の縦線に重ならない(2px 以上離す。線が名前を横切ると、どの名前の線か読めない)
    for (const svg of document.querySelectorAll('main article [data-block="chart"] svg')) {
      const lines = [...svg.querySelectorAll("[data-chart-event]")].map((l) => ({ name: (l as HTMLElement).dataset.chartEvent, r: box(l) }))
      for (const t of svg.querySelectorAll("[data-chart-note]")) {
        const r = box(t)
        for (const l of lines)
          if (l.name !== t.textContent && l.r.left > r.left - 2 && l.r.left < r.right + 2 && l.r.top < r.bottom + 2 && l.r.bottom > r.top - 2)
            bad.push(`グラフの出来事の名前「${t.textContent}」に、「${l.name}」の縦線が重なる`)
      }
    }
    for (const fig of document.querySelectorAll('main article [data-block="trace"] figure')) {
      counts.trace++
      const grid = box(fig.querySelector(":scope > :not([data-figure-bar])"))
      for (const v of fig.querySelectorAll("[data-span-ms]"))
        if (box(v).right > grid.right + 0.5) bad.push(`トレースの長さ「${v.textContent}」が枠の右で切れる(${Math.round(box(v).right - grid.right)}px)`)
    }
    for (const cell of document.querySelectorAll("main article [data-table] table :is(th, td)")) {
      counts.table++
      const ls = lines(cell)
      const text = cell.textContent.replace(/\s/g, "")
      if (ls.length > 1 && text.length <= 8) bad.push(`表の短いセル「${cell.textContent.trim()}」が ${ls.length} 行に折れる`)
      else if (ls.slice(0, -1).some((l) => l.n <= 2)) bad.push(`表のセル「${cell.textContent.trim().slice(0, 20)}」に1〜2文字だけの行がある`)
    }
    // 数値は、今の幅と、カードを狭めた幅(1列で 13rem)の両方で、値が1行でカードの中に収まる
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const statsOk = (narrow) => {
      for (const v of document.querySelectorAll("main article [data-stat-value]")) {
        counts.stat++
        const card = v.parentElement
        const range = document.createRange()
        range.selectNodeContents(v)
        const inner = box(card).right - parseFloat(getComputedStyle(card).paddingRight)
        if (lines(v).length > 1 || range.getBoundingClientRect().right > inner + 1) bad.push(`数値「${v.textContent}」が1行でカードに収まらない${narrow ? "(狭いカード)" : ""}`)
      }
    }
    const grids = [...document.querySelectorAll('main article [data-block="stats"] > div')]
    statsOk(false)
    for (const g of grids) (g as HTMLElement).style.width = "13rem"
    await frame()
    statsOk(true)
    for (const g of grids) (g as HTMLElement).style.width = ""
    await frame()
    // 数値のカードの短い1文の注記(48字以内)は、折れても最後の行に1〜2文字だけを落とさない。注記の幅を 8px ずつ狭めて、2行になる幅ごとに見る。
    // 10字に満たない注記は、どこで2行に折っても片方の行が短くなるので見ない
    for (const note of document.querySelectorAll("main article [data-stat-note] > span:last-child")) {
      const text = note.textContent.trim()
      if (text.replace(/\s/g, "").length < 10 || text.length > 48 || /[。！？!?]./.test(text)) continue
      const full = box(note).width
      for (let w = full; w > full / 2; w -= 8) {
        ;(note as HTMLElement).style.maxWidth = `${w}px`
        await frame()
        const ls = lines(note)
        if (ls.length !== 2) continue
        counts.statNote++
        if (ls[1].n <= 2) {
          bad.push(`数値のカードの注記「${text}」が幅 ${Math.round(w)}px で、最後の行に${ls[1].n}文字だけ落ちる`)
          break
        }
      }
      ;(note as HTMLElement).style.maxWidth = ""
    }
    await frame()
    // ## の見出しは本文の1.3倍以上の大きさ(本文とほぼ同じ大きさだと、長い文書で節の区切りが目立たない)
    const bodySize = parseFloat(getComputedStyle(document.querySelector("main article")).fontSize)
    for (const h of document.querySelectorAll('main article [data-level="2"]')) {
      counts.h2++
      const size = parseFloat(getComputedStyle(h).fontSize)
      if (size < bodySize * 1.3) bad.push(`## の見出し「${h.textContent.slice(0, 12)}」が本文の1.3倍より小さい(${size}px・本文 ${bodySize}px)`)
    }
    // 見出しの記号(# 〜 ######)がそのまま段落の文字として出ていない(対応しない段の見出しは、書いた # ごと本文に出てしまう)
    for (const p of document.querySelectorAll("main article p"))
      if (/^#{1,6}\s/.test(p.textContent)) bad.push(`見出しの # がそのまま文字で出ている「${p.textContent.slice(0, 16)}」`)
    // 文や表の中のチップは、置かれた行の高さの中に収まる(はみ出すと、チップのある行だけ行間が広がる)。
    // 行の位置は、同じ行の隣の文字の中心から行の高さの半分ずつで測る
    for (const c of document.querySelectorAll("main article [data-inline-ref]")) {
      const chip = c.matches("button") ? c : c.querySelector("button, span")
      const block = c.closest("p, li, td, th, h2, h3, h4")
      if (!chip || !block || !chip.getClientRects().length) continue
      const cr = box(chip)
      const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      let near = null
      for (let t; (t = walk.nextNode());) {
        if (c.contains(t) || !t.data.trim()) continue
        const range = document.createRange()
        const i = t.data.search(/\S/)
        range.setStart(t, i)
        range.setEnd(t, i + 1)
        const r = range.getBoundingClientRect()
        if (r.height && r.bottom > cr.top && r.top < cr.bottom) near = r
      }
      if (!near) continue
      counts.inlineChip++
      const lh = parseFloat(getComputedStyle(block).lineHeight)
      const cy = (near.top + near.bottom) / 2
      if (cr.height >= lh || cr.top < cy - lh / 2 - 0.5 || cr.bottom > cy + lh / 2 + 0.5)
        bad.push(`文の中のチップ「${c.textContent}」(高さ ${Math.round(cr.height)}px)が行の高さ(${lh}px)からはみ出す`)
    }
    // 数値のカードは行に均等に割り、1枚だけの行と2枚以上の行を混ぜない。大きく見るボタンは付けない(開いても同じカードが並ぶだけ)
    for (const g of document.querySelectorAll('main article [data-block="stats"]')) {
      const sizes = [...g.querySelectorAll("[data-stat-row]")].map((r) => r.children.length)
      counts.statRow += sizes.length
      if (sizes.includes(1) && sizes.some((n) => n > 1)) bad.push(`数値のカードの行に1枚だけの行がある(${sizes.join("+")})`)
      if (g.querySelector("[data-expand]")) bad.push("数値のカードに大きく見るボタンがある")
      // 悪い・注意の数は、色だけでなく形の印でも分かる(色の見分けにくい読み手にも届く)
      counts.statMark += g.querySelectorAll('[data-stat-tone="bad"] [data-stat-mark="bad"], [data-stat-tone="warn"] [data-stat-mark="warn"]').length
      for (const c of g.querySelectorAll('[data-stat-tone="bad"], [data-stat-tone="warn"]'))
        if (!c.querySelector(`[data-stat-mark="${(c as HTMLElement).dataset.statTone}"]`))
          bad.push(`数値のカード「${c.querySelector("[data-stat-value]")?.textContent}」の${(c as HTMLElement).dataset.statTone === "bad" ? "悪い" : "注意"}に形の印がない`)
      // 枚数の少ない行のカードも、ほかの行と同じ幅
      const widths = new Set([...g.querySelectorAll("[data-stat-row] > *")].map((c) => Math.round(box(c).width)))
      if (widths.size > 1) bad.push(`数値のカードの幅が行によって違う(${[...widths].join(", ")}px)`)
    }
    // 目次は1項目1行に揃え、長い項目も全文を保つ
    const toc = document.querySelector('nav[aria-label="目次"]')
    const tocShown = !!(toc as HTMLElement)?.offsetParent
    if (tocShown)
      for (const a of toc.querySelectorAll("a")) {
        counts.toc++
        const ls = lines(a)
        if (ls.length > 1 || a.scrollWidth > a.clientWidth + 1 || a.querySelector("[data-nav-label]")?.getAttribute("title") !== a.textContent)
          bad.push(`目次「${a.textContent}」が1行に収まらないか全文がない`)
      }
    // チップの直後の閉じ括弧・句読点は、チップと同じ行にある。段落の幅を少しずつ変えて、行の終わりにチップが来る所を作って確かめる
    const CLOSE = /^[)）\]］」』】〕〉》、。，．,.!！?？:：;；]/
    const after = (chip) => {
      const walk = document.createTreeWalker(chip.closest("p, li, td, th") ?? document.body, NodeFilter.SHOW_TEXT)
      for (let t; (t = walk.nextNode());) if (chip.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING && !chip.contains(t)) return t
      return null
    }
    const chips = [...document.querySelectorAll("main article p [data-inline-ref]")].filter((c) => CLOSE.test(after(c)?.data ?? ""))
    for (const p of new Set(chips.map((c) => c.closest("p")))) {
      const full = box(p).width
      const seen = new Set()
      for (let w = 120; w <= full; w += 3) {
        p.style.maxWidth = `${w}px`
        for (const c of chips.filter((c) => p.contains(c))) {
          counts.chip++
          const t = after(c)
          const range = document.createRange()
          range.setStart(t, 0)
          range.setEnd(t, 1)
          const r = range.getBoundingClientRect()
          const cr = box(c)
          const cy = (r.top + r.bottom) / 2
          const key = c.textContent + t.data[0]
          if ((cy < cr.top || cy > cr.bottom) && !seen.has(key)) {
            seen.add(key)
            bad.push(`チップ「${c.textContent}」の直後の「${t.data[0]}」が次の行の頭に来る(段落の幅 ${w}px)`)
          }
        }
      }
      p.style.maxWidth = ""
    }
    // 表は本文の列の幅に収まる(横にスクロールしない)。列の幅は固定で配るので、セルの中身が隣のセルへはみ出していないかも見る
    for (const t of document.querySelectorAll("main article [data-table]")) {
      const scroller = t.firstElementChild?.firstElementChild
      if (!scroller?.querySelector("table")) continue
      counts.tableFit++
      if (scroller.scrollWidth > scroller.clientWidth + 0.5)
        bad.push(`表(列「${scroller.querySelector("th")?.textContent}」から始まる)が本文の列から ${Math.round(scroller.scrollWidth - scroller.clientWidth)}px はみ出す`)
      for (const cell of scroller.querySelectorAll("th, td")) {
        // 読み上げだけの文字(sr-only)は見えないので除く(1px の箱からはみ出して並ぶ文字の位置は、見える中身のはみ出しではない)
        const rects = []
        for (const w = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT); w.nextNode();) {
          if (w.currentNode.parentElement.closest(".sr-only")) continue
          const range = document.createRange()
          range.selectNodeContents(w.currentNode)
          rects.push(...range.getClientRects())
        }
        const right = Math.max(...rects.map((r) => r.right))
        if (right > box(cell).right + 0.5) bad.push(`表のセル「${cell.textContent.trim().slice(0, 20)}」の中身がセルの右から ${Math.round(right - box(cell).right)}px はみ出す`)
      }
    }
    /** 線の path が、縦横の直線(L)と角の丸め(Q。制御点が前後の点と縦か横に揃い、丸みが 6px 以上)だけでできているか。違えばその理由 */
    const orthoRounded = (d) => {
      let p
      const al = (u, v) => Math.abs(u.x - v.x) < 0.5 || Math.abs(u.y - v.y) < 0.5
      for (const [, c, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
        const a = (args.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
        if (c === "M") p = { x: a[0], y: a[1] }
        else if (c === "L") {
          const q = { x: a[0], y: a[1] }
          if (!al(p, q)) return `斜めの直線 L${a.join(",")}`
          p = q
        } else if (c === "Q") {
          const [k, q] = [
            { x: a[0], y: a[1] },
            { x: a[2], y: a[3] },
          ]
          if (!al(p, k) || !al(k, q)) return `縦横に揃わない角の丸め Q${a.join(",")}`
          // 区間が短いと丸みが縮み、そこだけ急に折れて見える(自分自身への輪の角など)
          if (Math.max(Math.hypot(k.x - p.x, k.y - p.y), Math.hypot(q.x - k.x, q.y - k.y)) < 6) return `角の丸みが 6px 未満 Q${a.join(",")}`
          p = q
        } else return `直線と角の丸めのほかの命令 ${c}`
      }
      return null
    }
    // 状態遷移図のラベルは自分の矢印の中ほどに乗り、ほかの矢印やラベルに重ならない(どの矢印のきっかけかを位置で読めるように)
    for (const svg of document.querySelectorAll('main article [data-block="states"] svg[role="group"]')) {
      const paths = [...svg.querySelectorAll("[data-state-edge]")].map((p) => {
        const m = (p as SVGGraphicsElement).getScreenCTM()
        const out = []
        for (let d = 0, len = (p as SVGPathElement).getTotalLength(); d <= len; d += 1) {
          const q = (p as SVGPathElement).getPointAtLength(d)
          out.push({ x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f })
        }
        return out
      })
      // 線は構成図・手順図と同じく、縦横の直線(L)と、前後の点と縦か横に揃う角の丸め(Q)だけでできる(自由な曲線 C や斜めの線を使わない)
      for (const p of svg.querySelectorAll("[data-state-edge]")) {
        const why = orthoRounded(p.getAttribute("d") ?? "")
        if (why) bad.push(`状態遷移図の ${(p as HTMLElement).dataset.from} から ${(p as HTMLElement).dataset.to} への線が、縦横の直線と角の丸めだけでできていない(${why})`)
      }
      const labels = [...svg.querySelectorAll("[data-state-label]")].map((g) => ({
        i: +(g as HTMLElement).dataset.stateLabel,
        name: g.textContent,
        r: box(g.querySelector("rect")),
      }))
      // 本文の図は縮図なので、離れ具合は図の座標(縮める前)の px で見る。k は画面の上の縮め具合
      const k = svg.getBoundingClientRect().width / (svg.clientWidth || svg.getBoundingClientRect().width)
      // ラベルどうし・ラベルとほかの線・矢じりは、接して見えないよう 2px 以上離れる(描く側は 4px 空ける)
      const GAP = 2 * k
      const grow = (r) => ({ left: r.left - GAP, right: r.right + GAP, top: r.top - GAP, bottom: r.bottom + GAP })
      const ends = [...svg.querySelectorAll("[data-state-edge]")].map((p) => ({ from: (p as HTMLElement).dataset.from, to: (p as HTMLElement).dataset.to }))
      const nodes = [...svg.querySelectorAll("g > rect.fill-raised")].map((r) => ({ id: r.parentElement.textContent, r: box(r) }))
      // 線は、つながっていない状態の箱の中や脇(4px 以内)を通らない(箱の脇をすり抜ける線は、その状態に入る線に見える)
      paths.forEach((ps, j) => {
        for (const n of nodes) {
          if (n.id === ends[j]?.from || n.id === ends[j]?.to) continue
          const near = ps.find((p) => p.x > n.r.left - 4 * k && p.x < n.r.right + 4 * k && p.y > n.r.top - 4 * k && p.y < n.r.bottom + 4 * k)
          if (near) bad.push(`状態遷移図の ${ends[j]?.from} から ${ends[j]?.to} への線が、つながっていない状態「${n.id}」の箱の脇を通る`)
        }
      })
      for (const l of labels) {
        counts.stateLabel++
        const c = { x: (l.r.left + l.r.right) / 2, y: (l.r.top + l.r.bottom) / 2 }
        // 自分自身への遷移のラベルは、箱の横の輪の外に輪と接するほど近くに置く(輪の上に乗せると、輪の中の箱の縁に重なる)
        const loop = ends[l.i]?.from === ends[l.i]?.to
        const edge = (p) => Math.hypot(Math.max(l.r.left - p.x, 0, p.x - l.r.right), Math.max(l.r.top - p.y, 0, p.y - l.r.bottom))
        const own = Math.min(...(paths[l.i] ?? []).map((p) => (loop ? edge(p) : Math.hypot(p.x - c.x, p.y - c.y))))
        if (!(own <= (loop ? 12 : 3) * k)) bad.push(`状態遷移図のラベル「${l.name}」が自分の${loop ? "輪のそば" : "矢印の上"}にない(${Math.round(own / k)}px 離れる)`)
        const g = grow(l.r)
        const inside = (p) => p.x > g.left && p.x < g.right && p.y > g.top && p.y < g.bottom
        paths.forEach((ps, j) => j !== l.i && ps.some(inside) && bad.push(`状態遷移図のラベル「${l.name}」の上か脇(2px 以内)を別の矢印(${j + 1}本目)が通る`))
        // 矢じり(線の終わり)を、自分のものも含めてラベルで隠さない
        paths.forEach((ps, j) => ps.length && inside(ps.at(-1)) && bad.push(`状態遷移図のラベル「${l.name}」が ${j + 1}本目の矢じりを隠す`))
      }
      for (let a = 0; a < labels.length; a++)
        for (let b = a + 1; b < labels.length; b++)
          if (hit(grow(labels[a].r), labels[b].r)) bad.push(`状態遷移図のラベル「${labels[a].name}」と「${labels[b].name}」が接する(2px 未満)`)
    }
    // ストーリーの受け入れ条件には見出しが付く(見出しがないと、上の「なぜ」の続きの文に読める)
    for (const ul of document.querySelectorAll("main [data-story-head] ul"))
      if (ul.closest("[data-acceptance]")?.firstElementChild?.textContent !== "受け入れ条件") bad.push(`ストーリーの受け入れ条件に見出しがない(${ul.textContent.slice(0, 20)})`)
    // トレースの名前の列は枠の 45% まで(長い名前に合わせて広げると、棒の場所が押しつぶされて子の棒が点になる)。長い名前は列の中で折れ、列からはみ出さない
    for (const n of document.querySelectorAll('main [data-block="trace"] [data-span-name]')) {
      const grid = n.parentElement.parentElement
      const g = box(grid)
      const bar = box(n.parentElement.querySelector("[data-span-bar]"))
      if (bar.top >= box(n).bottom - 0.5) {
        // 名前の右に時間や割合の列があっても、棒が下の段なら名前に幅を使える。
        if (g.width > 35 * parseFloat(getComputedStyle(document.documentElement).fontSize) + 1) bad.push(`広い枠(${Math.round(g.width)}px)のトレースで、名前と棒が横に並ばない`)
        continue
      }
      if (bar.left < box(n).right - 0.5) bad.push("トレースの棒が区間名に重なる")
      if (box(n).width > Math.max(g.width * 0.45, 160) + 1)
        bad.push(`トレースの名前の列が枠の 45% より広く、棒の場所を押しつぶす(${Math.round(box(n).width)}px / ${Math.round(g.width)}px)`)
      if (n.scrollWidth > n.clientWidth + 1) bad.push(`トレースの名前「${n.textContent.slice(0, 20)}」が列からはみ出す`)
    }
    // 比較の左右に置いたトレースは、生の文字ではなくトレースの部品で描かれ、片側の幅に収まる(横にスクロールしない)。目盛りの数字は重ならない
    for (const c of document.querySelectorAll('main article [data-block="compare"]')) {
      if (c.textContent.includes("```")) bad.push(`比較の中の囲みが、部品ではなく文字のまま出る(${c.textContent.slice(0, 30)})`)
      for (const fig of c.querySelectorAll('[data-side] [data-block="trace"] figure')) {
        if (!fig.querySelector("[data-span]")) continue
        counts.compareTrace++
        if (fig.scrollWidth > fig.clientWidth + 0.5) bad.push(`比較の中のトレースが片側の幅に収まらず、横にスクロールする(${fig.scrollWidth - fig.clientWidth}px)`)
        const ticks = [...fig.querySelector("[data-trace-axis]").children].map(box)
        for (let i = 1; i < ticks.length; i++) if (ticks[i].left < ticks[i - 1].right) bad.push("比較の中のトレースの目盛りの数字が重なる")
      }
    }
    // 本文の段落は行末まで流し込む(文節で折ると、行の右端が揃わない)。最後の行を除く各行の右端と段落の右端との隙間は、
    // 次の行の頭の折れない塊(英数字の語・チップ・禁則で行頭に置けない句読点と、その前の文字)が入らなかった分まで
    const LATIN = /[\x21-\x7e]/
    const NO_START = /[、。，．,.)）\]］」』】〕〉》！？!?:：;；ーぁぃぅぇぉっゃゅょァィゥェォッャュョ々…]/
    const NO_END = /[(（[［「『【〔〈《]/
    // 2つの文字の間で折れないか(行の折り方の規則を、ここで要る分だけ簡単にしたもの)
    const glued = (a, b) => !b.sp && ((a.glue && a.glue === b.glue) || (LATIN.test(a.c) && LATIN.test(b.c)) || NO_START.test(b.c) || NO_END.test(a.c) || /["']/.test(a.c + b.c))
    const paras = [...document.querySelectorAll("main article p")].filter(
      (e) => !e.closest("td, th, li, [data-block], [data-ref], [data-assumptions]") && e.textContent.trim().length > 40,
    )
    for (const e of paras) {
      const chars = []
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let t; (t = walk.nextNode());)
        for (let i = 0; i < t.length; i++) {
          if (/\s/.test(t.data[i])) continue
          range.setStart(t, i)
          range.setEnd(t, i + 1)
          const r = range.getBoundingClientRect()
          if (r.height) chars.push({ c: t.data[i], r, glue: t.parentElement.closest(".whitespace-nowrap, [data-inline-ref]"), sp: i > 0 && /\s/.test(t.data[i - 1]) })
        }
      const ls = []
      for (const ch of chars) {
        const cy = (ch.r.top + ch.r.bottom) / 2
        const l = ls.at(-1)
        if (l && Math.abs(l.cy - cy) < ch.r.height / 2) l.cs.push(ch)
        else ls.push({ cy, cs: [ch] })
      }
      if (ls.length < 2) continue
      counts.paraEdge++
      const right = e.getBoundingClientRect().right - parseFloat(getComputedStyle(e).paddingRight)
      const em = parseFloat(getComputedStyle(e).fontSize)
      for (let k = 0; k < ls.length - 1; k++) {
        const end = Math.max(...ls[k].cs.map((c) => c.r.right))
        const next = ls[k + 1].cs
        let n = 1
        while (n < next.length && glued(next[n - 1], next[n])) n++
        const unit = next[n - 1].r.right - next[0].r.left
        if (right - end > unit + em) bad.push(`段落「${e.textContent.trim().slice(0, 20)}」の${k + 1}行目が右端まで流し込まれていない(右に ${Math.round(right - end)}px 空く)`)
      }
    }
    // 文の中の部品のチップは、部品の ID ではなく、種類のアイコンと名前で出る
    const comp = document.querySelector('main article p [data-inline-ref] [data-copy="search"]')
    const compChip = comp && { text: comp.textContent, icon: !!comp.querySelector("svg") }
    // 「段階 | すること」の表: 短い「段階」の列は狭く、長い「すること」の列に幅を回す
    const steps = [...document.querySelectorAll("main article [data-table] table")].find((t) => t.querySelector("th")?.textContent === "段階")
    const stepCols = steps && [...steps.querySelectorAll("th")].map((th) => Math.round(box(th).width))
    // データの文(判断の理由など)の中の、[[ ]] で囲まない ID: 文書にある要素ならチップに、ない ID や語の一部(COVID-19)は文字のまま
    const d2 = document.querySelector('main article [data-ref="D-2"]')
    const data = d2 && {
      chips: [...d2.querySelectorAll("p [data-inline-ref]")].map((c) => c.textContent),
      text: d2.querySelector("p")?.textContent ?? "",
    }
    return { bad, counts, tocShown, data, compChip, stepCols }
  })
  for (const b of bad.bad) failures.push(`${tag} ${b}`)
  if (file === "text.html") {
    for (const [k, n] of Object.entries(bad.counts)) if (!n && !(k === "toc" && !bad.tocShown)) failures.push(`${tag} 確かめる ${k} が見つからない`)
    if (bad.compChip?.text !== "全文検索" || !bad.compChip.icon)
      failures.push(`${tag} 文の中の [[search]] が部品の名前とアイコンのチップにならない(${JSON.stringify(bad.compChip)})`)
    if (!bad.stepCols || !(bad.stepCols[0] * 3 < bad.stepCols[1]))
      failures.push(`${tag} 「段階 | すること」の表で、短い「段階」の列が狭く、「すること」の列が広くならない(${bad.stepCols?.join(" / ")}px)`)
    const d = bad.data
    if (!d) failures.push(`${tag} 判断 D-2 のカードが見つからない`)
    else {
      if (!d.chips.includes("D-1")) failures.push(`${tag} データの文の中の D-1 がチップにならない(${d.text})`)
      if (d.chips.some((c) => c !== "D-1")) failures.push(`${tag} 文書にない ID か語の一部がチップになる(${d.chips.join(", ")})`)
      if (!d.text.includes("D-9") || !d.text.includes("COVID-19")) failures.push(`${tag} 文書にない ID か語の一部が文から消える(${d.text})`)
    }
    // チップのホバーで出る概要は、本文の列の中に収まり、左の目次に重ならない。列の右端にいちばん近いチップで確かめる
    if (bad.tocShown) {
      const hovered = await page.evaluate(() => {
        const chips = [...document.querySelectorAll("main article p [data-inline-ref] button")]
        const c = chips.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]
        c?.setAttribute("data-smoke-hover", "")
        return !!c
      })
      if (!hovered) failures.push(`${tag} ホバーを確かめる文の中のチップがない`)
      else {
        await page.locator("[data-smoke-hover]").scrollIntoViewIfNeeded()
        await page.locator("[data-smoke-hover]").hover()
        const pop = page.locator('[data-slot="hover-card-content"]')
        await pop.waitFor({ timeout: 3000 }).catch(() => {})
        await still(() => pop.boundingBox().catch(() => null))
        const r = await page.evaluate(() => {
          const pop = document.querySelector('[data-slot="hover-card-content"]')?.getBoundingClientRect()
          const toc = document.querySelector('nav[aria-label="目次"]').getBoundingClientRect()
          const col = document.querySelector("main [data-column]").getBoundingClientRect()
          return pop && { pop: [pop.left, pop.right], toc: toc.right, col: [col.left, col.right] }
        })
        if (!r) failures.push(`${tag} 文の中のチップにホバーしても概要が出ない`)
        else if (r.pop[0] < r.toc || r.pop[1] > r.col[1] + 1 || r.pop[0] < r.col[0] - 1)
          failures.push(
            `${tag} チップの概要(x ${Math.round(r.pop[0])}〜${Math.round(r.pop[1])})が本文の列(〜${Math.round(r.col[1])})からはみ出し、目次(${Math.round(r.toc)}〜)に重なる`,
          )
      }
    }
  }
  await ctx.close()
}

// 桁の違う系列のグラフ(費用の合計と、その1割に満たない費用): 別のグラフに分かれて小さい費用の線の動きが見える、横軸がそろう、しきい値は桁の合うグラフにだけ出る、
// 横軸の目盛りが枠に入る、吹き出しがしきい値のラベル・凡例を隠さない、共通の単位が凡例で繰り返されず軸に1回出る
const checkChart = async ([width, zoom]: readonly [number, number]) => {
  const tag = `[グラフ 幅 ${width}${zoom > 1 ? ` 倍率 ${zoom * 100}%` : ""}]`
  const ctx = await browser.newContext({
    viewport: { width: Math.round(width / zoom), height: Math.round((width * 0.5625) / zoom) },
    deviceScaleFactor: zoom,
    reducedMotion: "reduce",
  })
  const page = await ctx.newPage()
  await page.goto(fixtureUrl("text.html"))
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await settled(page, 300)
  const chart = page.locator('main article [data-block="chart"]').filter({ hasText: "CloudWatch" }).first()
  if (!(await chart.count())) {
    failures.push(`${tag} 費用の合計と内訳のグラフが見つからない`)
    return void (await ctx.close())
  }
  const r = await chart.evaluate((el) => {
    const box = (e) => e.getBoundingClientRect()
    const panels = [...el.querySelectorAll("[data-chart-panel]")].map((p) => {
      const svg = p.querySelector("svg")
      const s = box(svg)
      const grid = [...svg.querySelectorAll("line.stroke-grid")].map((l) => box(l).top)
      const plot = Math.max(...grid) - Math.min(...grid)
      const paths = [...svg.querySelectorAll("path")].map((path) => {
        const ys = []
        for (let d = 0, len = path.getTotalLength(); d <= len; d += 2) ys.push(path.getPointAtLength(d).y)
        const m = path.getScreenCTM()
        const a = path.getPointAtLength(0)
        const b = path.getPointAtLength(path.getTotalLength())
        return { share: ((Math.max(...ys) - Math.min(...ys)) * m.d) / plot, x0: a.x * m.a + m.e, x1: b.x * m.a + m.e }
      })
      return {
        legend: p.querySelector("[data-chart-legend]").textContent,
        title: p.querySelector("[data-chart-title]")?.textContent ?? "",
        names: [...p.querySelectorAll("[data-chart-legend] > span:not([data-chart-unit])")].map((e) => e.textContent),
        // 範囲の網の左右と、行の時刻の位置(マウスの当たり判定の帯の data-x。帯は隣の点との中点で区切るので、帯の中心は点の位置と限らない)
        ranges: [...svg.querySelectorAll("[data-chart-range]")].map((e) => ({ at: e.getAttribute("data-chart-range"), l: box(e).left, r: box(e).right })),
        rows: [...svg.querySelectorAll("[data-chart-hit]")].map((b) => s.left + Number(b.dataset.x)),
        units: [...p.querySelectorAll("[data-chart-unit]")].map((u) => u.textContent),
        paths,
        ticksOut: [...svg.querySelectorAll("[data-chart-tick]")].filter((t) => box(t).left < s.left - 0.5 || box(t).right > s.right + 0.5).map((t) => t.textContent),
        ticks: svg.querySelectorAll("[data-chart-tick]").length,
      }
    })
    // 分けたグラフの間: 下のグラフの凡例の上端と、上のグラフの一番下の文字(縦軸の目盛り)の下端の間
    const ps = [...el.querySelectorAll("[data-chart-panel]")]
    const gaps = ps.slice(1).map((p, k) => box(p.querySelector("[data-chart-legend]")).top - Math.max(...[...ps[k].querySelectorAll("svg text")].map((t) => box(t).bottom)))
    return { svgs: el.querySelectorAll("[data-chart-panel] > div > svg").length, panels, gaps }
  })
  for (const g of r.gaps) if (g < 24) failures.push(`${tag} 分けたグラフの凡例が上のグラフの縦軸の目盛りに近い(${Math.round(g)}px。上のグラフの続きに読める)`)
  const total = r.panels.find((p) => p.legend.includes("合計"))
  const parts = r.panels.filter((p) => p !== total)
  if (r.svgs < 2 || !total || !parts.length) failures.push(`${tag} 合計と内訳(桁の違う系列)が別のグラフに分かれない(グラフ ${r.svgs} 枚)`)
  else {
    if (["CloudWatch", "NAT"].some((s) => total.legend.includes(s))) failures.push(`${tag} 桁の小さい系列が合計と同じグラフに入る(${total.legend})`)
    // 小さい費用の線(CloudWatch +70%・NAT +53%)は、縦軸の15%以上動いて見える(1つの軸に合計と描くと3〜4%ほどでほぼ水平になる)
    for (const p of parts)
      for (const [i, path] of p.paths.entries())
        if (["CloudWatch", "NAT"].includes(p.names[i]) && path.share < 0.15)
          failures.push(`${tag} 小さい費用のグラフの「${p.names[i]}」の線の動きが縦軸の ${Math.round(path.share * 100)}% しかなく、ほぼ水平に見える`)
    if (!parts.some((p) => p.names.includes("CloudWatch") && p.names.includes("NAT")))
      failures.push(`${tag} 小さい費用のグラフの凡例に CloudWatch・NAT が出ない(${parts.map((p) => p.names.join("・")).join(" / ")})`)
  }
  const xs = r.panels.flatMap((p) => p.paths.flatMap((q) => [q.x0, q.x1]))
  const x0 = r.panels.flatMap((p) => p.paths.map((q) => q.x0))
  const x1 = r.panels.flatMap((p) => p.paths.map((q) => q.x1))
  if (xs.length && (Math.max(...x0) - Math.min(...x0) > 0.5 || Math.max(...x1) - Math.min(...x1) > 0.5))
    failures.push(`${tag} 分けたグラフどうしで横軸の範囲がそろわない(始まり ${x0.map(Math.round).join(", ")}px / 終わり ${x1.map(Math.round).join(", ")}px)`)
  if (!r.panels.some((p) => p.ticks)) failures.push(`${tag} 横軸の目盛りが出ない`)
  for (const p of r.panels) {
    if (p.ticksOut.length) failures.push(`${tag} 横軸の目盛り「${p.ticksOut.join("・")}」が枠からはみ出す`)
    // 分かれたグラフには、それぞれ系列名と単位の見出しがある(共通の単位は見出しの最後に1回だけ。縦軸の上と二重に出さない)
    if (!p.title || !p.names.length || p.names.some((n) => !p.title.includes(n))) failures.push(`${tag} 分かれたグラフに系列名の見出しがない(${p.title || "なし"})`)
    if (p.title.split("万円").length !== 2 || p.units.length !== 1)
      failures.push(`${tag} 分かれたグラフの見出しに共通の単位が1回だけ出ていない(見出し ${p.title || "なし"}・単位 ${p.units.join(" / ") || "なし"})`)
    // 範囲の網は、分かれたすべてのグラフに、書いた範囲の時刻の位置(2026-02 から 2026-04 = 2〜4行目)に出る
    const g = p.ranges.find((x) => x.at === "2026-02..2026-04")
    if (!g) failures.push(`${tag} 「${p.title}」のグラフに範囲の網が出ない`)
    else if (Math.abs(g.l - p.rows[1]) > 1 || Math.abs(g.r - p.rows[3]) > 1)
      failures.push(`${tag} 範囲の網が範囲の位置に出ない(網 ${Math.round(g.l)}〜${Math.round(g.r)}px、時刻 ${Math.round(p.rows[1])}〜${Math.round(p.rows[3])}px)`)
  }
  // しきい値との差は、しきい値の対象の値(書いていなければ値の範囲が一番近い系列)にだけ出す。合計の目標との差を内訳の系列に出さない
  {
    const cost = page.locator('main article [data-block="chart"] figure').filter({ hasText: "RDS" }).first()
    await cost.scrollIntoViewIfNeeded()
    const hb = await cost.locator("[data-chart-hit]").nth(2).boundingBox()
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
    await until(() => cost.evaluate((el) => !!el.querySelector('[role="tooltip"]')))
    const rows = await cost.evaluate((el) => [...el.querySelectorAll('[role="tooltip"] > div')].filter((d) => d.querySelector("[data-chart-margin]")).map((d) => d.textContent))
    if (rows.length !== 1 || !rows[0].startsWith("合計")) failures.push(`${tag} 吹き出しで、合計の目標との差が合計以外の系列にも出る(${rows.join(" / ") || "どこにも出ない"})`)
    await page.mouse.move(0, 0)
  }
  // どのグラフでも: 出来事・範囲の名前はグラフの枠の中に収まる(右端・左端でも切れない)。
  // しきい値のラベルが系列の線(2pxおきの点)を隠さないことは、全部の部品の文字の確かめ(「の上を折れ線が通る」)が見る
  const marks = await page.evaluate(() =>
    [...document.querySelectorAll('main article [data-block="chart"] [data-chart-panel]')].flatMap((p) => {
      const svg = p.querySelector("svg")
      const s = svg.getBoundingClientRect()
      const out = [...svg.querySelectorAll("[data-chart-note]")]
        .filter((t) => {
          const b = t.getBoundingClientRect()
          return b.left < s.left - 0.5 || b.right > s.right + 0.5
        })
        .map((t) => `名前「${t.textContent}」が枠からはみ出す`)
      return out
    }),
  )
  for (const m of new Set(marks)) failures.push(`${tag} ${m}`)
  // 吹き出し: どの時刻にマウスを乗せても、しきい値のラベル・凡例と重ならず、自分のグラフの枠に入り、右に入るなら指を置いた点の右に出る
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
  const panels = chart.locator("[data-chart-panel]")
  let rightSeen = 0
  for (let k = 0; k < (await panels.count()); k++) {
    const panel = panels.nth(k)
    await panel.scrollIntoViewIfNeeded()
    const bands = await panel.evaluate((p) =>
      [...p.querySelectorAll('svg rect[fill="transparent"]')].map((b) => {
        const r = b.getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2, p.querySelector("svg").getBoundingClientRect().left + Number(b.dataset.x)]
      }),
    )
    for (const [i, [bx, by, px]] of bands.entries()) {
      await page.mouse.move(bx, by)
      // 描き直しを待ってから測る(1つ前の時刻の吹き出しを測らないように)。fixture の行は 2026-01 から月ごと
      const month = `${i + 1}月`
      if (!(await until(() => chart.evaluate((el, m) => el.querySelector('[role="tooltip"] > div')?.textContent === m, month))))
        failures.push(`${tag} 吹き出しが${month}に更新されない`)
      const t = await chart.evaluate((el) => {
        const tip = el.querySelector('[role="tooltip"]')
        if (!tip) return null
        const rect = (e) => {
          const r = e.getBoundingClientRect()
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        }
        return {
          tip: rect(tip),
          frame: rect(tip.parentElement),
          // 吹き出しは、グラフの枠(figure)の左右の余白までは使ってよい
          figure: rect(tip.closest("figure")),
          limits: [...el.querySelectorAll("[data-limit-label] rect")].map((e) => ({ name: e.parentElement.textContent, r: rect(e) })),
          legends: [...el.querySelectorAll("[data-chart-legend]")].map((e) => ({ name: e.textContent, r: rect(e) })),
        }
      })
      if (!t) {
        failures.push(`${tag} ${k + 1}枚目のグラフの${i + 1}番目の時刻にマウスを乗せても吹き出しが出ない`)
        continue
      }
      for (const o of [...t.limits, ...t.legends]) if (hit(t.tip, o.r)) failures.push(`${tag} ${k + 1}枚目のグラフの${i + 1}番目の時刻の吹き出しが「${o.name}」を隠す`)
      if (t.tip.left < t.figure.left || t.tip.right > t.figure.right || t.tip.top < t.frame.top - 0.5 || t.tip.bottom > t.frame.bottom + 0.5)
        failures.push(`${tag} ${k + 1}枚目のグラフの${i + 1}番目の時刻の吹き出しがグラフの枠からはみ出す`)
      // 指を置いた点より左の値(前の時刻)を隠さない: 吹き出しの左端は点より右。左に出してよいのは、右に吹き出しの幅が入らないときだけ
      const room = t.figure.right - 1 - px
      if (t.tip.left < px && room >= t.tip.right - t.tip.left + 12)
        failures.push(`${tag} ${k + 1}枚目のグラフの${i + 1}番目の時刻の吹き出しが、右に入るのに点の左に出て前の時刻を隠す`)
      if (t.tip.left >= px) rightSeen++
    }
  }
  if (!rightSeen) failures.push(`${tag} 点の右に出た吹き出しがない(吹き出しの向きを確かめられない)`)
  await ctx.close()
}

// 時間とレーンの図の描かれ方(部品カタログの見本で): 横軸が日付・時刻の間隔どおり、依存の矢印の向き、重ならない・枠からはみ出さない、
// 長いものは縮めずに枠の中で横にスクロールする。大きく見る画面でも同じ図が描かれる
const checkLanes = async (width, page) => {
  const fail = (m) => failures.push(`[レーン ${width}] ${m}`)
  // 依存(after)は、カタログの書き方から読む(画面の矢印の数だけでは、どれとどれがつながるべきか分からない)
  const blocks = allBlocks(parseDoc(readFileSync(join(root, "catalog/parts.md"), "utf8")))
  const colors = (row) => SERIES_COLORS.indexOf(row.color) + 1
  const deps = blocks.filter((b) => b.type === "gantt").map((b) => b.gantt.tasks.flatMap((t) => t.after.map((a) => [a, t.name])))
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  await settled(page, 300)
  const expectedLanes = {
    deps,
    gantt: blocks.filter((b) => b.type === "gantt").map((b) => b.gantt.tasks.map(colors)),
    trace: blocks.filter((b) => b.type === "trace").map((b) => b.spans.map(colors)),
  }
  const r = await page.evaluate(({ deps, gantt, trace }) => {
    const bad = []
    const seen = { gantt: 0, scroll: 0, journey: 0, git: 0, today: 0 }
    const box = (e) => e.getBoundingClientRect()
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
    const overlapAll = (what, els) => {
      const bs = els.map((e) => ({ t: e.textContent.trim(), r: box(e) }))
      for (let i = 0; i < bs.length; i++) for (let k = i + 1; k < bs.length; k++) if (hit(bs[i].r, bs[k].r)) bad.push(`${what}「${bs[i].t}」と「${bs[k].t}」が重なる`)
    }
    /** 枠の中身が、枠(横はスクロールの幅まで)からはみ出さない */
    const inside = (what, fig) => {
      const f = box(fig)
      // 横に送る枠(中の [data-hscroll])なら、その送れる幅まで
      const sc = fig.querySelector("[data-hscroll]")
      // ガントは今日の線の所まで送って開くので、左も送った分まで
      const start = sc ? box(sc).left - sc.scrollLeft : f.left
      const right = (sc ? Math.max(f.right, start + sc.scrollWidth) : f.left + fig.scrollWidth) + 0.5
      for (const e of fig.querySelectorAll("span, text, circle, polygon, article")) {
        const b = box(e)
        if (!b.width && !b.height) continue
        if (b.left < Math.min(f.left, start) - 0.5 || b.right > right || b.top < f.top - 0.5 || b.bottom > f.bottom + 0.5) {
          bad.push(`${what}の「${(e.textContent || e.tagName).trim().slice(0, 20)}」が枠からはみ出す`)
          break
        }
      }
    }
    const figs = (name) => [...document.querySelectorAll(`main article [data-block="${name}"] figure`)].filter((f) => !f.closest("[data-overlay]"))
    // 図の中の要素の文字・地・枠・塗り・線の色に、意味の違う色(names)がないか
    const tokenRgb = (v) => {
      const p = document.createElement("span")
      p.style.color = `var(--color-${v})`
      document.body.append(p)
      const c = getComputedStyle(p).color
      p.remove()
      return c
    }
    // 系列色を使えるのは指定のある棒だけ。未着手は枠線、作業中は塗りと枠で同じ色を使う。
    const colored = new Map()
    for (const [kind, expected, selector, property] of [
      ["gantt", gantt, "[data-gantt-bar]", "borderTopColor"],
      ["trace", trace, "[data-span-bar]", "backgroundColor"],
    ])
      figs(kind).forEach((fig, i) => {
        const bars = fig.querySelectorAll(selector)
        expected[i]?.forEach((index, j) => {
          if (!index) return
          const bar = bars[j]
          const token = `series-${index}`
          const rgb = tokenRgb(token)
          const status = bar?.dataset.ganttStatus
          const fill = status === "active" ? bar.firstElementChild : bar
          const painted = status === "todo" || (fill && getComputedStyle(fill).backgroundColor === rgb)
          if (!bar || getComputedStyle(bar)[property] !== rgb || !painted) bad.push(`${kind} の ${i + 1} 図目の ${j + 1} 本目が指定の色になりません`)
          if (bar) colored.set(bar, token)
        })
      })
    const usesColor = (what, fig, names) => {
      const want = new Map(names.map((n) => [tokenRgb(n), n]))
      for (const e of fig.querySelectorAll("*")) {
        const cs = getComputedStyle(e)
        // 文字の色は自分の字があるときだけ、枠の色は枠があるときだけ見る(どちらも見えない要素では currentColor を受け継いでいるだけ)
        const ownText = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())
        const seen = [
          ownText && cs.color,
          cs.backgroundColor,
          parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor,
          e instanceof SVGElement && cs.fill,
          e instanceof SVGElement && cs.stroke,
        ]
        const allowed = colored.get(e.closest("[data-gantt-bar],[data-span-bar]"))
        const hit = seen.map((c) => c && want.get(c)).find((token) => token && token !== allowed)
        if (hit) {
          bad.push(`${what}に ${hit} の色が使われる(${(e.textContent || e.tagName).trim().slice(0, 16)})`)
          return
        }
      }
    }
    const series = [1, 2, 3, 4, 5, 6].map((k) => `series-${k}`)
    for (const fig of figs("gantt")) {
      usesColor("ガント", fig, ["new", "mod", ...series])
      const today = fig.querySelector("[data-gantt-today]")
      if (today) usesColor("ガントの今日の線", today, ["err"])
    }
    for (const fig of figs("journey")) usesColor("ジャーニー", fig, ["new", "mod", ...series])
    for (const fig of figs("trace")) usesColor("トレース", fig, ["new", "mod", ...series])
    // トレースの遅い区間は、棒と長さだけ赤にし、名前は墨のまま(名前が赤いと失敗した区間に読める)
    for (const fig of figs("trace"))
      for (const n of fig.querySelectorAll("[data-span-name]")) if (getComputedStyle(n).color === tokenRgb("err")) bad.push(`トレースの区間の名前「${n.textContent.trim()}」が赤い`)
    figs("gantt").forEach((fig, n) => {
      seen.gantt++
      inside("ガント", fig)
      const sc = fig.querySelector("[data-hscroll]") ?? fig
      if (sc.scrollWidth > sc.clientWidth + 1) seen.scroll++
      // 横に送れるときは、送れることと送り方を枠の下の送るボタンで示す(端をぼかさず、macOS ではスクロールバーも隠れるため)。送れないときは出さない
      const nudge = sc.parentElement.querySelector(":scope > [data-hscroll-nudge]")
      if (sc.scrollWidth > sc.clientWidth + 1 !== !!nudge)
        bad.push(`ガントの横に送るボタンが、送れるかどうかと合わない(送れる ${sc.scrollWidth > sc.clientWidth + 1}・ボタン ${!!nudge})`)
      const bars = [...fig.querySelectorAll("[data-gantt-bar]")].map((e) => ({
        name: (e as HTMLElement).dataset.ganttBar,
        from: +(e as HTMLElement).dataset.from,
        to: +(e as HTMLElement).dataset.to,
        r: box(e),
        ms: (e as HTMLElement).dataset.from === (e as HTMLElement).dataset.to,
      }))
      // 横軸は日付の間隔どおり: 棒の左端(マイルストーンは中心)の位置は、始まりの日に比例する
      const pos = (b) => (b.ms ? (b.r.left + b.r.right) / 2 : b.r.left - 1)
      const a = bars.find((b) => !b.ms)
      const z = bars.filter((b) => b.from !== a.from).sort((p, q) => q.from - p.from)[0]
      const perDay = (pos(z) - pos(a)) / ((z.from - a.from) / 86400000)
      for (const b of bars) {
        const want = pos(a) + ((b.from - a.from) / 86400000) * perDay
        if (Math.abs(pos(b) - want) > 1.5) bad.push(`ガントの「${b.name}」の位置が日付の間隔どおりでない(${Math.round(pos(b) - want)}px ずれる)`)
        if (!b.ms && Math.abs(b.r.width + 2 - ((b.to - b.from) / 86400000) * perDay) > 1.5) bad.push(`ガントの「${b.name}」の長さが期間どおりでない`)
      }
      // 最初の表示で縮めない: 1日の幅は下限(0.5rem)より狭くならない
      if (perDay < parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.5 - 0.01) bad.push(`ガントの1日の幅が ${perDay.toFixed(1)}px に縮んでいる`)
      const today = fig.querySelector("[data-gantt-today]")
      if (today) {
        seen.today++
        const x = box(today).left
        const want = pos(a) + ((+(today as HTMLElement).dataset.ganttToday - a.from) / 86400000) * perDay
        if (Math.abs(x - want) > 1.5) bad.push(`ガントの今日の線が日付の位置にない(${Math.round(x - want)}px ずれる)`)
      }
      // 後の作業は前の作業が終わってから始まる(棒の左端が前の棒の右端より左に来ない)
      for (const [p, c] of deps[n] ?? []) {
        const pb = bars.find((b) => b.name === p)
        const cb = bars.find((b) => b.name === c)
        if (pb && cb && pos(cb) < (pb.ms ? pos(pb) : pb.r.right + 1) - 1) bad.push(`ガントの「${c}」が「${p}」の終わりより前に始まる`)
      }
      if (fig.querySelectorAll("[data-gantt-dep]").length !== (deps[n] ?? []).length)
        bad.push(`ガントの依存の矢印が ${fig.querySelectorAll("[data-gantt-dep]").length} 本(after は ${(deps[n] ?? []).length} 本)`)
      overlapAll("ガントの目盛り", [...fig.querySelectorAll("[data-gantt-axis] span")])
      if (n === 0 && fig.querySelectorAll("[data-gantt-task] [data-attach]").length !== 3)
        bad.push(`ガントの作業に添付した図の印が ${fig.querySelectorAll("[data-gantt-task] [data-attach]").length} 個(attach は3つ)`)
      // 名前の列は、横にスクロールしても左に残る(棒の行と重ならない)
      for (const row of fig.querySelectorAll("[data-gantt-task]")) if (getComputedStyle(row).position !== "sticky") bad.push("ガントの名前の列が左に留まらない")
      // 横に送るガントは、開いたときに今日の線(なければ作業中の棒)が、名前の列の右の見える所にある(左端から始めると長い計画で今日が隠れる)
      const names = box(fig.querySelector("[data-gantt-task]"))
      const view = box(sc)
      const mark = today ?? fig.querySelector('[data-gantt-status="active"]')
      if (sc !== fig && sc.scrollWidth > sc.clientWidth + 1 && mark && (box(mark).left < names.right || box(mark).left > view.right))
        bad.push(`横に送るガントを開いたとき、${today ? "今日の線" : "作業中の棒"}が見える所にない`)
      // 月の名前は、隣の月の名前と 6px 以上あけ、軸の右の端で切れない(くっつくと「2026年5月2026年6月」と1つに読める)
      const monthGap = (when, under = true) => {
        const ms = [...fig.querySelectorAll("[data-gantt-month]")]
          .filter((m) => getComputedStyle(m).visibility !== "hidden")
          .map((m) => ({ t: m.textContent, r: box(m) }))
          .sort((a, b) => a.r.left - b.r.left)
        // 送って押された月の名前は、名前の列の下に潜って頭が欠けたまま見せない
        for (const m of ms) if (under && m.r.left < names.right - 0.5) bad.push(`${when}ガントの月の名前「${m.t}」が名前の列の下に潜って欠ける`)
        for (let i = 1; i < ms.length; i++)
          if (ms[i].r.left - ms[i - 1].r.right < 6)
            bad.push(`${when}ガントの月の名前「${ms[i - 1].t}」と「${ms[i].t}」がくっつく(${Math.round(ms[i].r.left - ms[i - 1].r.right)}px)`)
        const axis = box(fig.querySelector("[data-gantt-axis]"))
        for (const m of ms) if (m.r.right > axis.right + 0.5) bad.push(`ガントの月の名前「${m.t}」が軸の右の端で切れる`)
        // 見えている枠の右の端でも切れない(送る前の右の端にかかる月の名前が「20」と欠けて見えない)
        for (const m of ms) if (m.r.right > view.right + 0.5) bad.push(`${when}ガントの月の名前「${m.t}」が枠の右の端で切れる`)
        // 目盛りの日付も、名前の列の下に潜ったり枠の右の端で切れたりして欠けたまま見せない(隠す・出すは描き直しで決まるので、開いたときの位置で見る)
        if (under)
          for (const k of fig.querySelectorAll("[data-gantt-tick]"))
            if (getComputedStyle(k).visibility !== "hidden" && (box(k).left < names.right - 0.5 || box(k).right > view.right + 0.5))
              bad.push(`${when}ガントの目盛り「${k.textContent}」が名前の列の下か枠の右の端で欠ける`)
      }
      monthGap("")
      // 右の端まで送っても、名前の列は枠の左に留まる(行の包みが枠の幅しかないと、留める範囲が尽きて名前の列が外へ出る)
      if (sc !== fig && sc.scrollWidth > sc.clientWidth + 1) {
        const keep = sc.scrollLeft
        sc.scrollLeft = sc.scrollWidth
        const gone = [...fig.querySelectorAll("[data-gantt-row]")].filter((row) => box(row).left < view.left - 0.5).length
        if (gone) bad.push(`横に送ったガントで、名前の列が ${gone} 行、枠の左の外へ出る`)
        // 送った先でも、月の名前どうしはくっつかない(範囲の終わりまで押された名前と、次の月の名前の間をあける)
        // 隠す・出すは送った後の描き直しで決まるので、名前の列の下に潜るかは、開いたときの位置(今日まで送った所)で見る
        monthGap("右の端まで送ったとき", false)
        sc.scrollLeft = keep
      }
      // 月の名前は、横に送っても左の端に残る
      if (!fig.querySelector("[data-gantt-month]") || !fig.querySelector("[data-gantt-line]"))
        bad.push("ガントの月の名前・目盛りの線が見つからない(端に残るか・線が並ばないかを確かめられない)")
      for (const m of fig.querySelectorAll("[data-gantt-month]")) if (getComputedStyle(m).position !== "sticky") bad.push(`ガントの月の名前「${m.textContent}」が端に残らない`)
      // 依存の線は、つないだ2つの作業のほかの棒を横切らない(線の上の点を拾って、ほかの棒の中に入らないか見る)
      for (const dep of fig.querySelectorAll("[data-gantt-dep]")) {
        const m = (dep as SVGGraphicsElement).getScreenCTM()
        const len = (dep as SVGPathElement).getTotalLength()
        const others = bars.filter((b) => b.name !== (dep as HTMLElement).dataset.from && b.name !== (dep as HTMLElement).dataset.to)
        for (let l = 0; l <= len; l += 2) {
          const p = (dep as SVGPathElement).getPointAtLength(l)
          const x = m.a * p.x + m.c * p.y + m.e
          const y = m.b * p.x + m.d * p.y + m.f
          const hitBar = others.find((b) => x > b.r.left + 0.5 && x < b.r.right - 0.5 && y > b.r.top + 0.5 && y < b.r.bottom - 0.5)
          if (hitBar) {
            bad.push(`ガントの「${(dep as HTMLElement).dataset.from}」→「${(dep as HTMLElement).dataset.to}」の依存の線が「${hitBar.name}」の棒を横切る`)
            break
          }
        }
      }
      // 週の目盛りは、月の境目の線と2日以内に並ばない(線が2本並んで見える)
      const lines = [...fig.querySelectorAll("[data-gantt-line]")].map((e) => box(e).left).sort((p, q) => p - q)
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      if (lines.length > 2 && perDay * 7 >= 3.5 * rem - 0.01 && perDay < 1.5 * rem)
        lines.forEach((x, i) => i && x - lines[i - 1] < perDay * 2.5 && bad.push(`ガントの目盛りの線が ${((x - lines[i - 1]) / perDay).toFixed(1)} 日の間で2本並ぶ`))
      // 担当と添付のピルは、どの行でも名前の次の行に出る(行によって同じ行・次の行と変わると、行の高さがそろわない)
      for (const row of fig.querySelectorAll("[data-gantt-task]")) {
        const meta = row.querySelector("[data-gantt-meta]")
        const name = row.querySelector("[data-gantt-name]")
        if ((row.textContent.includes("田中") || row.querySelector("[data-attach]")) && (!meta || !name || box(meta).top < box(name).bottom - 1))
          bad.push(`ガントの「${(row as HTMLElement).dataset.ganttTask}」の担当・添付が名前の次の行にない`)
      }
    })
    for (const fig of figs("journey")) {
      seen.journey++
      inside("ジャーニー", fig)
      const faces = [...fig.querySelectorAll("[data-journey-face]")]
      overlapAll("ジャーニーの顔", faces)
      // 満足度の高い顔ほど上にある
      for (const f of faces)
        for (const g of faces)
          if (+(f as HTMLElement).dataset.journeyFace > +(g as HTMLElement).dataset.journeyFace && box(f).top >= box(g).top)
            bad.push(`ジャーニーの満足度 ${(f as HTMLElement).dataset.journeyFace} の顔が ${(g as HTMLElement).dataset.journeyFace} より上にない`)
      overlapAll("ジャーニーの行動", [...fig.querySelectorAll("[data-journey-step]")])
      // 関わる人は枠の札にしない(全部の行動に同じ札が並んで重い)。どの行動も同じ人なら、列ごとに並べず枠の上に1度だけ書く
      if (fig.querySelector("[data-journey-step] [data-slot=badge]")) bad.push("ジャーニーの関わる人が枠の札で描かれる")
      const per = [...fig.querySelectorAll("[data-journey-step]")].map((st) =>
        [...st.querySelectorAll("[data-journey-actor]")]
          .map((a) => a.textContent)
          .sort()
          .join(),
      )
      if (per.length > 1 && per[0] && per.every((x) => x === per[0])) bad.push("ジャーニーのどの行動も同じ人なのに、列ごとに同じ人が並ぶ")
      // 行動の文は、最後の行に1字だけ残さない(列の幅は文の長さとチップの幅から決めている)
      for (const st of fig.querySelectorAll("[data-journey-text]")) {
        const tops = []
        const walk = document.createTreeWalker(st, NodeFilter.SHOW_TEXT)
        const range = document.createRange()
        for (let t; (t = walk.nextNode());) {
          // チップは折れない1つの塊なので、チップの中の字は1つに数える
          const chip = t.parentElement.closest("button, [data-copy]")
          for (let i = 0; i < t.length; i++) {
            if (/\s/.test(t.data[i])) continue
            range.setStart(t, i)
            range.setEnd(t, i + 1)
            const r = range.getBoundingClientRect()
            if (r.width) tops.push({ top: Math.round(r.top), chip })
            if (chip) break
          }
        }
        // 行は上端の近さでまとめる(チップの中の字は小さく、ベースラインに揃うので、同じ行でも上端が数 px 下がる)
        const lines = []
        for (const t of [...new Set(tops.map((x) => x.top))].sort((a, b) => a - b)) if (!lines.length || t - lines.at(-1) > 8) lines.push(t)
        if (lines.length > 1 && tops.filter((x) => x.top >= lines.at(-1)).length === 1) bad.push(`ジャーニーの行動「${st.textContent.trim().slice(0, 20)}」の最後の行に1字だけ残る`)
      }
    }
    for (const fig of figs("gitgraph")) {
      seen.git++
      inside("ブランチ図", fig)
      const rows = [...fig.querySelectorAll("[data-git-commit]")]
      const xs = new Map()
      for (const row of rows) {
        const dot = fig.querySelector(`[data-git-dot="${(row as HTMLElement).dataset.gitCommit}"]`)
        if (!dot) {
          bad.push(`ブランチ図のコミット ${(row as HTMLElement).dataset.gitCommit} の丸がない`)
          continue
        }
        const d = box(dot)
        const r = box(row)
        // 丸はコミットの行の高さの真ん中、同じブランチのコミットは同じ縦のレーン
        if (Math.abs((d.top + d.bottom) / 2 - (r.top + r.bottom) / 2) > 1.5) bad.push(`ブランチ図のコミット「${row.textContent.trim().slice(0, 16)}」の丸が行の高さにない`)
        const cx = (d.left + d.right) / 2
        const want = xs.get((row as HTMLElement).dataset.gitBranch)
        if (want === undefined) xs.set((row as HTMLElement).dataset.gitBranch, cx)
        else if (Math.abs(want - cx) > 0.5) bad.push(`ブランチ図の「${(row as HTMLElement).dataset.gitBranch}」のコミットが同じレーンにない`)
      }
      if (new Set([...xs.values()].map(Math.round)).size !== xs.size) bad.push("ブランチ図の別のブランチが同じレーンに重なる")
      if (!fig.querySelector('[data-git-kind="merge"]') || !fig.querySelector('[data-git-kind="cherry-pick"]') || !fig.querySelector("[data-git-tag]"))
        bad.push("ブランチ図の見本にマージ・cherry-pick・タグが描かれない")
      // ブランチの名前は色の縁の箱にしない(レーンの色はアイコンと線が言う。縁の箱がブランチの数だけ並ぶと札ばかりが目に付く)
      for (const t of fig.querySelectorAll("[data-git-commit] [data-git-branch-tag], [data-git-commit] > span > [data-slot=badge]:not([data-git-tag])"))
        if (parseFloat(getComputedStyle(t).borderTopWidth) > 0) bad.push(`ブランチ図のブランチ名「${t.textContent}」が縁のある箱になっている`)
      if (!fig.querySelector("[data-git-branch-tag]")) bad.push("ブランチ図のブランチ名が見つからない")
      // マージ・cherry-pick の行のアイコンは、持ってきた元のブランチの色(cherry-pick だけ墨だった)
      for (const k of ["merge", "cherry-pick"]) {
        const svg = fig.querySelector(`[data-git-kind="${k}"] svg`)
        if (svg && getComputedStyle(svg).color === getComputedStyle(svg.parentElement).color) bad.push(`ブランチ図の ${k} の行のアイコンが元のブランチの色でない(文の色のまま)`)
      }
    }
    return { bad, seen }
  }, expectedLanes)
  r.bad.forEach(fail)
  for (const [k, n] of Object.entries(r.seen)) if (!n) fail(`カタログに ${k} の図が見つからず、確かめられなかった`)
  // 大きく見る画面でも描かれる(図の id が二重にならず、矢印も出る)
  // 送るボタンを押すと横に送られ、端に着いた向きのボタンは押せない
  const nudged = page.locator("main article [data-hscroll-nudge]").first()
  if (await nudged.count()) {
    const sc = nudged.locator("xpath=preceding-sibling::*[@data-hscroll][1]")
    const left0 = await sc.evaluate((e) => (e.scrollTo(0, 0), e.scrollLeft))
    if (!(await until(() => nudged.locator('[aria-label="左へ送る"]').isDisabled(), 2000))) fail("横に送る枠の左端で、左へ送るボタンが押せる")
    await nudged.locator('[aria-label="右へ送る"]').click()
    if (!(await until(() => sc.evaluate((e) => e.scrollLeft).then((x) => x > left0 + 20), 2000))) fail("横に送る枠の右へ送るボタンを押しても送られない")
    await sc.evaluate((e) => e.scrollTo(0, 0))
  }
  const gantt = page.locator('main article [data-block="gantt"]').first()
  // ボタンはいつも見えているので、ホバーしなくても押せる
  await gantt
    .locator("[data-expand]")
    .click({ timeout: 3000 })
    .catch(() => fail("ガントの大きく見るボタンが押せない"))
  // 大きく見る画面は枠の高さを測ってから中身を描くので、出るのを待つ
  await page
    .locator("[data-overlay] [data-gantt-dep]")
    .first()
    .waitFor({ timeout: 3000 })
    .catch(() => fail("大きく見たガントに依存の矢印が描かれない"))
}

// 書き手が手引きだけで書く書き方の描かれ方(部品カタログの見本で): 時系列の段階の札、対応の状態のピル、しきい値が書いた系列のグラフに付く、
// トレースの長さが ms・s・min で出る、同じ形の部品の「×N」、見出しへのリンクで見出しへ移る
// ウォーターフォールと表の合計の行(catalog の見本): 開始・合計の棒は 0 の線から立ち、増減の棒は宙に浮いて増減で色が分かれ、
// 棒の間は前の棒の頂の高さの線でつながり、どの棒にも値のラベルがあり、縦軸は 0 から。合計の行は太字で上に太い線。明暗どちらの配色でも
// しきい値と実測・時刻でない横軸・時系列の間隔(catalog の「決済成功率」「ワーカー数」と日付の時系列)。場合ごとではなく性質で確かめる:
// しきい値の線も値もすべて線を描く所の内側(端に貼り付かない)、しきい値の線の種類は系列のどの線とも違う、危険な側の網は書いた側にある、
// 危険な側を書けば近い点・超えた点の値が出て、すべての点には出ない、吹き出しにしきい値までの余裕が出る、数の軸は値に比例・段階の軸は等間隔、
// 時刻でない軸には軸の名前が軸の下に出る(大きく見ても欠けない)、時系列の点の間は空きが長いほど狭くならず、縮めた空きには印がある
const checkThreshold = async (page) => {
  const fail = (m) => failures.push(`[しきい値] ${m}`)
  await page
    .locator('main article [data-block="chart"]')
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await settled(page, 300)
  const r = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect()
    return [...document.querySelectorAll('main article [data-block="chart"] figure[data-chart-series]')].map((fig) => {
      const panels = [...fig.querySelectorAll("[data-chart-panel]")].map((p) => {
        const svg = p.querySelector("svg")
        const grid = [...svg.querySelectorAll("line.stroke-grid")].map((l) => box(l).top)
        const ys = [...svg.querySelectorAll("[data-chart-line], [data-chart-total]")].flatMap((path) => {
          const m = (path as SVGGraphicsElement).getScreenCTM()
          const out = []
          for (let d = 0, len = (path as SVGPathElement).getTotalLength(); d <= len; d += 2) out.push((path as SVGPathElement).getPointAtLength(d).y * m.d + m.f)
          return out
        })
        return {
          top: Math.min(...grid),
          bottom: Math.max(...grid),
          ys,
          limits: [...svg.querySelectorAll("[data-limit-line]")].map((l) => ({
            y: box(l).top + box(l).height / 2,
            dash: l.getAttribute("stroke-dasharray"),
            side: (l as HTMLElement).dataset.limitLine,
            stroke: getComputedStyle(l).stroke,
          })),
          limitLabels: [...svg.querySelectorAll("[data-limit-label] text")].map((t) => ({
            y: box(t).top + box(t).height / 2,
            fill: getComputedStyle(t).fill,
            text: t.textContent,
          })),
          // 同じ点の同じ値のラベルは1つ(見込みの線の始まりのように、2本の系列が同じ点を通っても2つ重ねない)
          valueKeys: [...svg.querySelectorAll("[data-chart-value]")].map((v) => `${Math.round(box(v).left + box(v).width / 2)}:${v.textContent}`),
          dashes: [...svg.querySelectorAll("[data-chart-line]")].map((l) => l.getAttribute("stroke-dasharray") ?? ""),
          danger: [...svg.querySelectorAll("[data-limit-danger]")].map((d) => ({ side: (d as HTMLElement).dataset.limitDanger, top: box(d).top, bottom: box(d).bottom })),
          values: svg.querySelectorAll("[data-chart-value]").length,
          points: svg.querySelectorAll("[data-chart-hit]").length * Math.max(1, svg.querySelectorAll("[data-chart-line]").length),
          hits: [...svg.querySelectorAll("[data-chart-hit]")].map((h) => box(svg).left + Number((h as HTMLElement).dataset.x)),
          svgBottom: box(svg).bottom,
        }
      })
      const name = fig.querySelector("[data-chart-axis-name]")
      const legend = fig.querySelector("[data-chart-legend]")
      return {
        unitHead: legend ? [!!legend.querySelector("[data-chart-unit]"), legend.firstElementChild?.matches("[data-chart-unit]") ?? false] : [false, false],
        // 値はキーボードと読み上げでも届くよう、視覚的に隠した表にもある
        valueTable: !!fig.closest('[data-block="chart"]')?.querySelector("table[data-value-table]"),
        legend: legend?.textContent ?? "",
        ticks: [...fig.querySelectorAll("[data-chart-tick]")].map((t) => t.textContent),
        axisName: name && { text: name.textContent, top: box(name).top },
        panels,
      }
    })
  })
  const charts = r.filter((c) => c.panels.some((p) => p.limits.length))
  if (!charts.length) fail("しきい値のあるグラフが見つからない")
  const err = await page.evaluate(() => {
    const e = document.createElement("span")
    e.style.color = "var(--color-err)"
    document.body.append(e)
    const c = getComputedStyle(e).color
    e.remove()
    return c
  })
  for (const c of r) {
    if (!c.valueTable) fail(`「${c.legend}」のグラフに、値を読み上げで届ける隠した表がない`)
    // 単位は図に1回、凡例の頭に「単位 万円」で出す
    if (c.unitHead[0] && !c.unitHead[1]) fail(`「${c.legend}」の単位が凡例の頭にない`)
    for (const p of c.panels) {
      const dup = p.valueKeys.filter((k, i) => p.valueKeys.indexOf(k) !== i)
      if (dup.length) fail(`「${c.legend}」で同じ点の同じ値のラベルが重なる(${dup.join(", ")})`)
      // 赤は危険な側を書いたしきい値だけ(側のないしきい値は目安なので、赤で警告しない)。側があるかは、線に接する危険な側の網があるかで見る
      const sided = (y) => p.danger.some((d) => Math.abs((d.side === "above" ? d.bottom : d.top) - y) <= 1.5)
      for (const l of p.limits) if (!sided(l.y) && l.stroke === err) fail(`「${c.legend}」の危険な側のないしきい値の線が赤い`)
      for (const t of p.limitLabels) {
        const near = p.limits.reduce((a, l) => (!a || Math.abs(l.y - t.y) < Math.abs(a.y - t.y) ? l : a), null)
        if (near && !sided(near.y) && t.fill === err) fail(`「${c.legend}」の危険な側のないしきい値のラベル「${t.text}」が赤い`)
      }
    }
  }
  if (!r.some((c) => c.unitHead[1])) fail("凡例の頭に単位が出るグラフが見つからない")
  // 年月の横軸は「7月」と月で書く(「2026-07」のまま出さない)
  if (!r.some((c) => c.ticks.includes("7月")) || r.some((c) => c.ticks.some((t) => /^\d{4}-\d{2}$/.test(t))))
    fail(`年月の横軸が「7月」の形で出ない(${r.map((c) => c.ticks.slice(0, 2).join(",")).join(" / ")})`)
  for (const c of charts)
    for (const p of c.panels) {
      for (const l of p.limits) {
        if (!(l.y > p.top + 1 && l.y < p.bottom - 1))
          fail(`「${c.legend}」のしきい値の線が縦軸の端にある(線 ${Math.round(l.y)} / 枠 ${Math.round(p.top)}〜${Math.round(p.bottom)})`)
        if (p.dashes.includes(l.dash ?? "")) fail(`「${c.legend}」のしきい値の線が系列の線と同じ線の種類(${l.dash})`)
      }
      if (p.ys.some((y) => y < p.top - 0.5 || y > p.bottom + 0.5)) fail(`「${c.legend}」の値が縦軸の範囲の外に出る`)
      for (const d of p.danger) {
        const edge = d.side === "above" ? d.bottom : d.top
        const beyond = d.side === "above" ? d.top < edge - 1 : d.bottom > edge + 1
        if (!p.limits.some((l) => Math.abs(l.y - edge) <= 1.5) || !beyond) fail(`「${c.legend}」の危険な側の網が${d.side === "above" ? "線の上" : "線の下"}にない`)
      }
      if (p.danger.length && !p.values) fail(`「${c.legend}」の危険な側を書いたしきい値で、近い点・超えた点の値が出ない`)
      if (p.values >= p.points) fail(`「${c.legend}」のすべての点に値が出る(${p.values} / ${p.points})`)
    }
  const stage = r.find((c) => c.legend.includes("決済成功率"))
  const workers = r.find((c) => c.ticks.includes("16台"))
  if (!stage || !workers) fail(`段階の軸・数の軸の見本が見つからない(${r.map((c) => c.legend).join(" / ")})`)
  else {
    const pos = (c) => c.panels[0].hits
    const xs = pos(stage)
    if (xs.some((x, i) => i > 1 && Math.abs(x - xs[i - 1] - (xs[1] - xs[0])) > 1.5)) fail(`段階の名前の横軸が等間隔でない(${xs.map(Math.round).join(", ")})`)
    const ws = pos(workers)
    const want = [1, 2, 4, 8, 16]
    const span = ws.at(-1) - ws[0]
    if (ws.length !== want.length || ws.some((x, i) => Math.abs(x - ws[0] - ((want[i] - 1) / 15) * span) > 1.5))
      fail(`単位の付いた数の横軸が間隔どおりでない(${ws.map(Math.round).join(", ")})`)
    for (const [c, name] of [
      [stage, "段階"],
      [workers, "ワーカー数"],
    ])
      if (c.axisName?.text !== name || c.axisName.top < c.panels.at(-1).svgBottom - 1) fail(`「${name}」の軸の名前が軸の下に出ない(${c.axisName?.text ?? "なし"})`)
  }
  if (r.some((c) => c.ticks.some((t) => /^\d{1,2}:\d{2}$/.test(t)) && c.axisName)) fail("時刻の横軸に軸の名前が出る(目盛りで分かるので出さない)")
  // 吹き出しに、しきい値までの余裕(危険な側を書いたので「余裕」)が出る。差は書いた桁で丸める(98.7 − 98.5 = 0.2)
  if (stage) {
    const fig = page.locator('main article [data-block="chart"] figure').filter({ hasText: "決済成功率" }).first()
    await fig.scrollIntoViewIfNeeded()
    const b = await fig.locator("[data-chart-hit]").nth(3).boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await until(() => fig.evaluate((el) => !!el.querySelector('[role="tooltip"]')))
    const tip = await fig.evaluate((el) => el.querySelector('[role="tooltip"] [data-chart-margin]')?.textContent ?? "")
    // % どうしの差は「ポイント」と書く(0.2% の差と読み違えないように)
    if (tip !== "余裕 0.2 ポイント") fail(`吹き出しにしきい値までの余裕が「余裕 0.2 ポイント」と出ない(${tip || "なし"})`)
  }
  // 大きく見ても、凡例・軸の名前・横軸の目盛りがダイアログの中に入る(長い凡例が折り返しても下が切れない)
  if (workers) {
    const part = page.locator('main article [data-block="chart"]').filter({ hasText: "16台" }).first()
    await part.scrollIntoViewIfNeeded()
    await part.hover()
    await part.locator("[data-expand]").first().click()
    const ov = page.locator("[data-overlay]")
    await ov.waitFor({ timeout: 3000 })
    await settled(page, 300)
    const out = await ov.evaluate((o) => {
      const box = o.getBoundingClientRect()
      const bottom = Math.min(box.bottom, innerHeight)
      return [...o.querySelectorAll("[data-chart-legend], [data-chart-axis-name], [data-chart-tick]")]
        .filter((e) => {
          const r = e.getBoundingClientRect()
          return !r.height || r.top < box.top || r.bottom > bottom + 0.5
        })
        .map((e) => e.textContent)
    })
    if (out.length) fail(`大きく見たグラフで「${out.join("・")}」がダイアログの外で切れる`)
    if (!(await ov.locator("[data-chart-axis-name]").count())) fail("大きく見たグラフに軸の名前が出ない")
    await page.keyboard.press("Escape")
  }
  // 時系列: 日付の行の点の間は、日付の空きが長いほど狭くならない。一番短い空きの4倍を超える空きは縮めて印を付ける
  const tl = await page.evaluate(() => {
    const ol = [...document.querySelectorAll('main article [data-block="timeline"] ol')].find((o) => o.textContent.includes("旧画面の削除"))
    if (!ol) return null
    return {
      dots: [...ol.querySelectorAll("[data-timeline-dot]")].map((d) => d.getBoundingClientRect().top),
      at: [...ol.querySelectorAll("[data-timeline-item] > span:first-child")].map((s) => Date.parse(s.textContent.trim())),
      cuts: ol.querySelectorAll("[data-timeline-cut]").length,
      ellipsis: ol.textContent.includes("…"),
    }
  })
  // 時系列: 段階の札のある行とない行、日付付きの時刻の行とない行が混ざっても、時刻の列と本文の始まりがそろう
  const tlCols = await page.evaluate(() => {
    const ol = [...document.querySelectorAll('main article [data-block="timeline"] ol')].find((o) => o.querySelector("[data-phase]") && o.textContent.includes("2026-12-09"))
    if (!ol) return null
    // 時刻の列の1行目の字の左端(日付を添えた行も、時刻だけの行と同じ所から)
    const at = [...ol.querySelectorAll("[data-timeline-item] > span:first-child")].map((s) => {
      const r = document.createRange()
      r.selectNodeContents(s.firstChild ?? s)
      return Math.round(r.getClientRects()[0]?.left ?? 0)
    })
    const text = [...ol.querySelectorAll("[data-timeline-item]")].map((li) => {
      const r = document.createRange()
      r.selectNodeContents(li.querySelector("[data-timeline-text]"))
      return Math.round(r.getClientRects()[0]?.left ?? 0)
    })
    // 日付を添えた行(その日の最初の行にだけ添える)
    const dates = [...ol.querySelectorAll("[data-timeline-item]")].map((li, i) => (li.querySelector("[data-timeline-date]") ? i : -1)).filter((i) => i >= 0)
    return { at: [...new Set(at)], text: [...new Set(text)], dates }
  })
  if (!tlCols) fail("段階の札と日付の混ざる時系列の見本が見つからない")
  else {
    if (tlCols.dates.join() !== "0") fail(`時系列の日付が、その日の最初の行に1度だけ添えられない(日付のある行 ${tlCols.dates.join(" ") || "なし"})`)
    if (tlCols.at.length > 1) fail(`時系列の時刻の列で、日付付きの行だけ字の始まりがずれる(${tlCols.at.join(" ")})`)
    if (tlCols.text.length !== 1 || !tlCols.text[0]) fail(`時系列で、段階の札のない行の本文の始まりがそろわない(${tlCols.text.join(" ")})`)
  }
  if (!tl) fail("日付の時系列の見本が見つからない")
  else {
    const pairs = tl.dots
      .slice(1)
      .map((y, i) => ({ d: y - tl.dots[i], g: tl.at[i + 1] - tl.at[i] }))
      .sort((a, b) => a.g - b.g)
    if (pairs.some((p, i) => i && p.d < pairs[i - 1].d - 1))
      fail(`時系列の点の間が、日付の空きの長さの順に広がらない(${pairs.map((p) => `${p.g / 86400000}日:${Math.round(p.d)}px`).join(" ")})`)
    if (pairs.length && pairs.at(-1).d - pairs[0].d < 8) fail("時系列の点の間が、1日の空きと長い空きで同じ")
    if (!tl.cuts) fail("時系列の長い空き(11日)に省略の印がない")
    if (tl.ellipsis) fail("時系列に「…」が出る")
  }
}

const checkWaterfall = async (page) => {
  const fail = (m) => failures.push(`[ウォーターフォール] ${m}`)
  await page
    .locator("main article [data-waterfall]")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const r = await page.evaluate(() => {
    const fig = document.querySelector("main article [data-waterfall]")
    if (!fig) return null
    const box = (e) => e.getBoundingClientRect()
    const zero = [...fig.querySelectorAll("svg line")].find((l) => l.nextElementSibling?.textContent === "0")
    const bars = [...fig.querySelectorAll("[data-wf-bar]")].map((b) => ({
      kind: (b as HTMLElement).dataset.wfBar,
      dir: (b as HTMLElement).dataset.wfDir,
      top: box(b).top,
      bottom: box(b).bottom,
      left: box(b).left,
      right: box(b).right,
      fill: getComputedStyle(b).fill,
    }))
    const lines = [...fig.querySelectorAll("[data-wf-connector]")].map((l) => ({ y: box(l).top, left: box(l).left, right: box(l).right }))
    const tr = document.querySelector("main article [data-total-row]")
    const td = tr?.querySelector("td")
    return {
      zero: zero && box(zero).top,
      low: Math.min(...[...fig.querySelectorAll("svg line + text")].map((t) => Number(t.textContent.replace(/,/g, "")))),
      bars,
      lines,
      values: fig.querySelectorAll("[data-wf-value]").length,
      labels: [...fig.querySelectorAll("[data-wf-label]")].map((l) => l.textContent),
      // 8本の内訳が 1280px の本文の列に横に送らずに入り、項目の名前が取り分からはみ出さない
      scroll: [fig.scrollWidth, fig.clientWidth],
      spilled: [...fig.querySelectorAll("[data-wf-label]")].filter((l) => l.scrollWidth > l.clientWidth + 0.5).map((l) => l.textContent),
      // 項目の名前は語の切れ目でだけ折る(「予約インス/タンス」と語の中で折らない)。折れた所の前後の文字が同じ語に入っていれば語の中で折れている
      midWord: [...fig.querySelectorAll("[data-wf-label]")].flatMap((l) => {
        const tops = []
        const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT)
        for (let t; (t = walk.nextNode());)
          for (let i = 0; i < t.length; i++) {
            const rg = document.createRange()
            rg.setStart(t, i)
            rg.setEnd(t, i + 1)
            tops.push(Math.round(rg.getBoundingClientRect().top))
          }
        const text = l.textContent
        const ends = new Set([...new Intl.Segmenter("ja", { granularity: "word" }).segment(text)].map((x) => x.index))
        return tops.flatMap((y, i) => (i > 0 && y > tops[i - 1] + 2 && !ends.has(i) ? [`${text.slice(0, i)}/${text.slice(i)}`] : []))
      }),
      // 減少の棒は、折れ線の1つ目の系列の色(青)と別の色(同じ文書で「青 = 減少」と「青 = 系列1」が混ざらない)
      series1: (() => {
        const e = document.createElement("span")
        e.style.color = "var(--color-series-1)"
        fig.append(e)
        const c = getComputedStyle(e).color
        e.remove()
        return c
      })(),
      panel: getComputedStyle(fig).backgroundColor,
      total: tr && {
        weight: Number(getComputedStyle(td).fontWeight),
        top: parseFloat(getComputedStyle(tr).borderTopWidth),
        // 短い内訳表は、表も枠も中身の幅に縮める(本文の列いっぱいに広げると、数が名前から遠く離れ、右に空いた箱が残る)
        frame: (() => {
          const t = tr.closest("table"),
            f = t.parentElement,
            col = tr.closest("[data-table]")
          return [box(t).width, box(f).width, box(col).width].map(Math.round)
        })(),
      },
    }
  })
  if (!r) return fail("```chart waterfall が描かれない")
  if (r.low !== 0) fail(`縦軸が 0 から始まらない(一番下の目盛り ${r.low})`)
  if (r.scroll[0] > r.scroll[1] + 1) fail(`${r.bars.length}本の棒が枠に収まらず、最後の棒が切れる(scrollWidth ${r.scroll[0]}・clientWidth ${r.scroll[1]})`)
  if (r.spilled.length) fail(`項目の名前が棒の取り分からはみ出す: ${r.spilled.join("・")}`)
  if (r.midWord.length) fail(`項目の名前が語の途中で折れる: ${r.midWord.join("・")}`)
  if (r.bars.some((b) => b.dir === "down" && b.fill === r.series1)) fail("減少の棒が折れ線の1つ目の系列と同じ色(青)")
  const near = (a, b) => Math.abs(a - b) <= 1.5
  r.bars.forEach((b, i) => {
    if (b.kind === "level" && !near(b.bottom, r.zero)) fail(`${r.labels[i]} の棒(開始・合計)が 0 の線から立たない`)
    if (b.kind === "delta" && near(b.bottom, r.zero)) fail(`${r.labels[i]} の棒(増減)が宙に浮かない`)
  })
  const fills = (k) => new Set(r.bars.filter((b) => (b.dir ?? b.kind) === k).map((b) => b.fill))
  const [up, down, level] = ["up", "down", "level"].map(fills)
  if (up.size !== 1 || down.size !== 1 || level.size !== 1 || new Set([...up, ...down, ...level]).size !== 3)
    fail(`増加・減少・開始と合計の棒の色が分かれない(${[...up]} / ${[...down]} / ${[...level]})`)
  if (r.bars.some((b) => b.fill === r.panel)) fail("棒の色が枠の背景と同じで見えない")
  if (r.lines.length !== r.bars.length - 1) fail(`棒の間のつなぐ線が ${r.lines.length} 本(棒は ${r.bars.length} 本)`)
  r.lines.forEach((l, j) => {
    const [a, b] = [r.bars[j], r.bars[j + 1]]
    // 前の棒の頂(増減の後の値): 増える棒・合計の棒は上の端、減る棒は下の端
    const after = a.dir === "down" ? a.bottom : a.top
    if (!near(l.y, after) || !near(l.left, a.right) || !near(l.right, b.left)) fail(`${r.labels[j]} から ${r.labels[j + 1]} へのつなぐ線が、前の棒の頂から次の棒へ引かれない`)
  })
  if (r.values !== r.bars.length) fail(`値のラベルが ${r.values} 個(棒は ${r.bars.length} 本)`)
  // 棒に指を置くと、ほかのグラフと同じ吹き出しで「名前 増減(前 → 後)」が出る
  {
    const bar = page.locator('main article [data-waterfall] [data-wf-bar="delta"]').first()
    await bar.scrollIntoViewIfNeeded()
    await bar.hover({ force: true })
    const read = () => page.evaluate(() => document.querySelector('main article [data-waterfall] [role="tooltip"]')?.textContent ?? "")
    await until(async () => !!(await read()))
    const tip = await read()
    if (!/NAT 削減.*−18.*120 → 102/.test(tip)) fail(`増減の棒に指を置いても、吹き出しに「NAT 削減 −18(120 → 102)」が出ない(${tip || "なし"})`)
    await page.mouse.move(0, 0)
  }
  if (!r.total) fail("合計の行のある表に、合計の行の印(data-total-row)がない")
  else {
    if (r.total.weight < 600 || r.total.top < 2) fail(`合計の行が太字でないか、上の線が引かれない(太さ ${r.total.weight}・上の線 ${r.total.top}px)`)
    const [table, frame, col] = r.total.frame
    if (!(table < col * 0.7) || Math.abs(frame - table) > 3) fail(`短い内訳表が中身の幅に縮まないか、枠が表の幅に縮まない(表 ${table}・枠 ${frame}・本文の列 ${col}px)`)
  }
}

/**
 * 注釈付きの画像の吹き出しの形が、文の箱と同じ大きさか(文書のすべての注釈付きの画像で見る)。開いた直後の幅でも、幅を変えた後でも見る
 *(文字の形を読み終える前の大きさで形を描いたまま残ると、形だけが文より大きい)。口は出す向き(data-side)にだけ伸びるので、その向きと直交する辺の長さは箱と同じ
 */
const bubbleShapeFaults = (page) =>
  page.evaluate(() => {
    const out = []
    for (const [k, b] of [...document.querySelectorAll('main [data-image-notes] [data-image-notes-box="bubbles"]')].entries())
      for (const n of b.querySelectorAll("[data-image-notes-note]")) {
        const r = n.getBoundingClientRect()
        const shape = n.querySelector("[data-image-notes-shape] path")?.getBoundingClientRect()
        const across = (n as HTMLElement).dataset.side === "left" || (n as HTMLElement).dataset.side === "right" ? ["height", "top", "bottom"] : ["width", "left", "right"]
        if (
          !shape ||
          shape.left > r.left + 1 ||
          shape.right < r.right - 1 ||
          shape.top > r.top + 1 ||
          shape.bottom < r.bottom - 1 ||
          across.some((p) => Math.abs(shape[p] - r[p]) > 1)
        )
          out.push(
            `${k + 1} 枚目の画像の注釈 ${(n as HTMLElement).dataset.imageNotesNote} の吹き出しの形が文の箱と合わない(形 ${Math.round(shape?.width)}×${Math.round(shape?.height)}・箱 ${Math.round(r.width)}×${Math.round(r.height)}・向き ${(n as HTMLElement).dataset.side})`,
          )
      }
    return out
  })

const checkWriter = async (page) => {
  const fail = (m) => failures.push(`[書き方] ${m}`)
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page
    .locator("main article .react-flow__node-comp")
    .filter({ hasText: "業務システム" })
    .first()
    .waitFor({ timeout: 8000 })
    .catch(() => {})
  // レビューへの対応: 指摘ごとに状態のピル・指摘した人の名前つきの指摘の文・対応が並び、直した差分は行の中に左右で出る
  const replies = await page.evaluate(() => {
    const box = document.querySelector('main [data-block="replies"]')
    if (!box) return null
    const rows = [...box.querySelectorAll("[data-reply]")]
    return {
      n: rows.length,
      pills: rows.map((r) => r.querySelector("[data-reply-status]")?.textContent ?? "").join(","),
      // 誰の指摘かは、アイコンの画像(名前は画像の代わりの文字)か、画像のない人は名前で分かる。画像のある人の名前は重ねて出さない
      who: rows.every((r) => (r.querySelector("[data-reply-avatar]") as HTMLImageElement)?.alt || r.querySelector("[data-reply-who]")),
      twice: rows.some((r) => r.querySelector("[data-reply-avatar]") && r.querySelector("[data-reply-who]")),
      // 画像で書いた人はアイコンの画像、書かない人(carol)は頭文字
      faces: rows.map((r) => ((r.querySelector("[data-reply-avatar]") as HTMLImageElement)?.naturalWidth ? "img" : "-")).join(","),
      diff: !!rows[0]?.querySelector('[data-reply-body] [data-block="diff"]'),
      // 指摘(人の言葉)は地の色の付いた吹き出しに入り、自分の答えはその外に出る
      muted:
        !!rows[0]?.querySelector("[data-reply-bubble]") &&
        getComputedStyle(rows[0].querySelector("[data-reply-bubble]")).backgroundColor !== "rgba(0, 0, 0, 0)" &&
        !rows[0].querySelector("[data-reply-quote] [data-reply-body]"),
    }
  })
  if (!replies) fail("レビューへの対応が描かれない")
  else {
    if (replies.n !== 4 || replies.pills !== "直した,直さない,別で対応,答えた") fail(`レビューへの対応の指摘か状態のピルが違う(${JSON.stringify(replies)})`)
    if (!replies.who) fail("レビューへの対応の指摘の文に、指摘した人の名前が付かない")
    if (replies.twice) fail("レビューへの対応で、アイコンの画像のある人の名前も出ている")
    if (replies.faces !== "img,img,img,-") fail(`レビューへの対応の人のアイコンの画像が出ない(${replies.faces})`)
    if (!replies.diff) fail("レビューへの対応の、直した差分が行の中に出ない")
    if (!replies.muted) fail("レビューへの対応の指摘が地の色の吹き出しに入らず、答えと見分けられない")
  }

  // 画像(注釈): 文書のすべての注釈付きの画像で、吹き出しは図の中に収まり、吹き出しどうしも、どの指す所(範囲の枠・点)にも重ならず、文が切れず、文字は 16px。
  // 吹き出しの形(体と口)は1本の path で塗りと縁を持ち(口の付け根に縁の切れ目や重ねた形の継ぎ目がない)、口の先は、画像の位置と注釈の %(data-at)から求めた指す所
  //(点ならその点、範囲なら吹き出しの側の枠の辺の真ん中)に届く(置き場所の計算の数は使わない)。
  // 吹き出しを置けない幅なら、注釈の数だけ番号と一覧が出る。狭い幅でも同じ性質を確かめる
  const shotFaults = () =>
    page.evaluate(() => {
      const figs = [...document.querySelectorAll("main [data-image-notes] [data-image-notes-box]")]
      if (!figs.length) return { faults: ["画像(注釈)が描かれない"], sides: [] }
      const out = []
      const sides = new Set()
      const hit = (a, b, pad = 0) => a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad
      for (const [k, f] of figs.entries()) {
        const at = `${k + 1} 枚目の画像の`
        const box = f.getBoundingClientRect()
        const notes = [...f.querySelectorAll("[data-image-notes-note]")]
        if ((f as HTMLElement).dataset.imageNotesBox === "list") {
          const marks = f.querySelectorAll("[data-image-notes-mark]").length
          const items = [...f.parentElement.querySelectorAll("[data-image-notes-list] li")]
          if (marks !== notes.length || items.length !== notes.length)
            out.push(`${at}注釈を一覧にしたのに、番号(${marks})か一覧(${items.length})の数が注釈(${notes.length})と合わない`)
          for (const li of items) if (getComputedStyle(li).fontSize !== "16px") out.push(`${at}一覧の注釈の文字が 16px でない(${getComputedStyle(li).fontSize})`)
          continue
        }
        if ((f as HTMLElement).dataset.imageNotesBox !== "bubbles") {
          out.push(`${at}注釈の吹き出しが置かれない`)
          continue
        }
        const frame = f.querySelector("img").parentElement.getBoundingClientRect()
        const rs = notes.map((n) => n.getBoundingClientRect())
        rs.forEach((r, i) => {
          const n = notes[i]
          const it = `${at}注釈 ${i + 1} `
          sides.add((n as HTMLElement).dataset.side)
          if (getComputedStyle(n).fontSize !== "16px") out.push(`${it}の文字が 16px でない(${getComputedStyle(n).fontSize})`)
          if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5) out.push(`${it}の吹き出しが図の外に出る`)
          const text = n.querySelector("[data-image-notes-text]")?.getBoundingClientRect()
          if (!text || text.left < r.left || text.right > r.right + 0.5 || text.top < r.top || text.bottom > r.bottom + 0.5) out.push(`${it}の文が吹き出しからはみ出す`)
          rs.forEach((q, j) => j > i && hit(r, q) && out.push(`${it}と ${j + 1} の吹き出しが重なる`))
          for (const a of f.querySelectorAll("[data-image-notes-area]")) if (hit(r, a.getBoundingClientRect())) out.push(`${it}の吹き出しが指す範囲を隠す`)
          // 形は1本の path(1つの M と Z)で、塗りと縁の両方を持つ。注釈の箱そのものは地も枠も持たない(箱の四角が口の付け根に重なって継ぎ目にならない)
          const paths = n.querySelectorAll("[data-image-notes-shape] path")
          const path = paths[0]
          const d = path?.getAttribute("d") ?? ""
          const cs = path && getComputedStyle(path)
          const ns = getComputedStyle(n)
          if (
            paths.length !== 1 ||
            (d.match(/M/g) ?? []).length !== 1 ||
            (d.match(/Z/g) ?? []).length !== 1 ||
            cs.fill === "none" ||
            cs.stroke === "none" ||
            !(parseFloat(cs.strokeWidth) > 0)
          )
            out.push(`${it}の吹き出しの体と口が、塗りと縁を持つ1本の path でない(path ${paths.length}・${d.slice(0, 40)})`)
          if (ns.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(ns.borderTopWidth) || parseFloat(ns.borderLeftWidth) || ns.boxShadow !== "none")
            out.push(`${it}の箱に地か枠がある(口の付け根に継ぎ目が出る)`)
          if (!path) return
          // 口の先: 形の線の上で、吹き出しから指す所へいちばん出た点
          const m = (path as SVGGraphicsElement).getScreenCTM()
          const len = (path as SVGPathElement).getTotalLength()
          const pts = Array.from({ length: 401 }, (_, s) =>
            new DOMPoint((path as SVGPathElement).getPointAtLength((len * s) / 400).x, (path as SVGPathElement).getPointAtLength((len * s) / 400).y).matrixTransform(m),
          )
          const side = (n as HTMLElement).dataset.side
          const key = side === "right" ? (p) => p.x : side === "left" ? (p) => -p.x : side === "below" ? (p) => p.y : (p) => -p.y
          const tip = pts.reduce((a, b) => (key(b) < key(a) ? b : a))
          const [x, y, w = 0, h = 0] = (n as HTMLElement).dataset.at.split(" ").map(Number)
          const t = {
            x0: frame.left + (x / 100) * frame.width,
            y0: frame.top + (y / 100) * frame.height,
            x1: frame.left + ((x + w) / 100) * frame.width,
            y1: frame.top + ((y + h) / 100) * frame.height,
          }
          const want =
            side === "right" ? [t.x1, (t.y0 + t.y1) / 2] : side === "left" ? [t.x0, (t.y0 + t.y1) / 2] : side === "below" ? [(t.x0 + t.x1) / 2, t.y1] : [(t.x0 + t.x1) / 2, t.y0]
          if (Math.hypot(tip.x - want[0], tip.y - want[1]) > 2.5)
            out.push(`${it}の口の先(${Math.round(tip.x)},${Math.round(tip.y)})が指す所(${Math.round(want[0])},${Math.round(want[1])})に届かない(向き ${side})`)
        })
      }
      return { faults: out.slice(0, 5), sides: [...sides] }
    })
  {
    const first = await shotFaults()
    for (const m of first.faults) fail(m)
    // カタログの見本(上下左右)で、吹き出しが右・左・下・上のどれにも出て、どの向きでも口の向きと届く所を確かめている
    const missing = ["right", "left", "below", "above"].filter((x) => !first.sides.includes(x))
    if (missing.length) fail(`画像の注釈の吹き出しが ${missing.join("・")} に置かれる見本がない(上下左右の口の向きを確かめられない)`)
  }

  const r = await page.evaluate(() => {
    const art = document.querySelector("main article")
    const chart = [...art.querySelectorAll('[data-block="chart"]')].find((c) => c.textContent.includes("5xx のアラート"))
    const panelOf = (label) =>
      [...(chart?.querySelectorAll("[data-chart-panel]") ?? [])].find((p) => [...p.querySelectorAll("[data-limit-label]")].some((l) => l.textContent.includes(label)))
    const pills = [...art.querySelectorAll("[data-task-status]")]
    const ab = [...art.querySelectorAll('[data-block="chart"]')].find((c) => c.textContent.includes("目標 66分"))
    const abSvg = ab?.querySelector("svg:not([data-figure-bar] *)")
    const abRows = [...(abSvg?.querySelectorAll("[data-chart-hit]") ?? [])].map((b) => abSvg.getBoundingClientRect().left + Number((b as HTMLElement).dataset.x))
    const order = [...(abSvg?.querySelectorAll("path:not([data-chart-band]), [data-limit-line]") ?? [])].map((e) => (e.hasAttribute("data-limit-line") ? "limit" : "line"))
    return {
      // 1月1日・4日・7日・10日・14日の行の間隔(3,3,3,4日)
      abGaps: abRows.slice(1).map((v, i) => v - abRows[i]),
      abBands: abSvg?.querySelectorAll("[data-chart-band]").length ?? 0,
      // 縦軸の一番下の目盛り(値は 60〜71 なので、0 から始めなければ 0 より上)
      abLow: Math.min(...[...(abSvg?.querySelectorAll("line.stroke-grid + text") ?? [])].map((t) => Number(t.textContent.replace(/,/g, "")))),
      abOrder: order.join(","),
      phases: [...art.querySelectorAll('[data-block="timeline"] [data-phase]')].map((e) => e.textContent),
      pills: pills.map((e) => e.textContent),
      pillColors: new Set(pills.map((e) => getComputedStyle(e).color)).size,
      alarm: panelOf("5xx のアラート")?.querySelector("[data-chart-legend]")?.textContent ?? "",
      rate: panelOf("失敗率のしきい値")?.querySelector("[data-chart-legend]")?.textContent ?? "",
      many: [...art.querySelectorAll(".react-flow__node-comp")].some((n) => n.textContent.includes("業務システム ×5")),
      // 実績と見込み: 見込みは破線で実績と同じ色。実績の線は空のセルで終わり、見込みは実績の最後の点から始まる
      forecast: (() => {
        const c = [...art.querySelectorAll('[data-block="chart"]')].find((x) => x.textContent.includes("目標 460 万円"))
        const actual = c?.querySelector('path[data-chart-line="売上(万円)"]')
        const plan = c?.querySelector("path[data-chart-forecast]")
        const pts = (p) => [...(p?.getAttribute("d") ?? "").matchAll(/[ML]([\d.]+),([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
        return {
          dashed: !!plan?.getAttribute("stroke-dasharray") && !actual?.getAttribute("stroke-dasharray"),
          sameColor: !!plan && plan.getAttribute("stroke") === actual?.getAttribute("stroke"),
          actualPts: pts(actual).length,
          planPts: pts(plan).length,
          joined: JSON.stringify(pts(actual).at(-1)) === JSON.stringify(pts(plan)[0]),
          legendDashed: [...(c?.querySelectorAll("[data-chart-legend] span.border-dashed") ?? [])].length,
        }
      })(),
      // 表の「—」(当てはまらない)は、「✗」(なし)と違う色
      marks: (() => {
        const color = (t) => {
          const e = [...art.querySelectorAll("td [data-cell-mark]")].find((x) => x.textContent === t)
          return e ? getComputedStyle(e).color : ""
        }
        return { na: color("—"), no: color("✗"), label: [...art.querySelectorAll("td [data-cell-mark]")].find((x) => x.textContent === "—")?.getAttribute("data-cell-mark") ?? "" }
      })(),
    }
  })
  const f = r.forecast
  if (!f.dashed || !f.sameColor || f.legendDashed !== 1) fail(`見込みの系列が実績と同じ色の破線にならない(${JSON.stringify(f)})`)
  if (f.actualPts !== 4 || f.planPts !== 3 || !f.joined) fail(`空のセルで線が切れない・見込みが実績の最後の点から続かない(${JSON.stringify(f)})`)
  if (!r.marks.na || r.marks.na === r.marks.no || r.marks.label !== "当てはまらない") fail(`表の「—」が「✗」と違う色の「当てはまらない」にならない(${JSON.stringify(r.marks)})`)
  if (r.phases.join() !== "検知,判断,復旧") fail(`時系列の段階の札が出ない(${r.phases.join(", ")})`)
  if (r.pills.join() !== "作業中,済み,決定待ち,未着手" || r.pillColors < 4) fail(`表の状態が色の違うピルにならない(${r.pills.join(", ")}・${r.pillColors} 色)`)
  if (!r.alarm.includes("5xx") || r.alarm.includes("失敗率")) fail(`「5xx のアラート」のしきい値が 5xx のグラフに付かない(凡例 ${r.alarm || "なし"})`)
  if (!r.rate.includes("失敗率") || r.rate.includes("5xx")) fail(`「失敗率のしきい値」が失敗率のグラフに付かない(凡例 ${r.rate || "なし"})`)
  if (!r.many) fail("count を書いた部品の箱に「×5」が出ない")
  // 日付の横軸は間隔どおり(3日・3日・3日・4日の間が 3:3:3:4 の幅)
  const unit = r.abGaps[0] / 3
  if (r.abGaps.length !== 4 || r.abGaps.some((g, i) => Math.abs(g - unit * [3, 3, 3, 4][i]) > 1))
    fail(`「1月1日」からの日付の横軸が間隔どおりに描かれない(間 ${r.abGaps.map(Math.round).join(", ")}px)`)
  if (r.abBands !== 2) fail(`信頼区間「[下限..上限]」の帯が系列ごとに出ない(${r.abBands} 本)`)
  if (!(r.abLow > 0)) fail(`折れ線の縦軸が値の範囲に合わず 0 から始まる(一番下の目盛り ${r.abLow})`)
  // しきい値の線は系列の線の後に描く(同じ値のとき、系列の線に隠れて見分けられなくならないように)
  if (!/^(line,)+limit$/.test(r.abOrder)) fail(`しきい値の線が系列の線より先に描かれ、同じ値のとき隠れる(${r.abOrder})`)
  // 部品カタログは描かれ方だけを並べる: 書き出した文書に書き方の囲み(markdown のコード)がなく、描かれたコードにも囲みの行(```)がない。
  // parts.md のどの項目(新しく足された部品も)も、見出しの下に描かれた部品がある
  const catalogDoc = JSON.parse(readFileSync(join(dir, "catalog.html"), "utf8").match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]).specs[0].spec.doc
  if (typeof catalogDoc !== "string" || /^`{3,}\s*markdown/m.test(catalogDoc)) fail("部品カタログの書き出しに、書き方の囲み(markdown のコード)が出ている")
  const items = catalogItems(readFileSync(join(root, "catalog/parts.md"), "utf8"))
  // 頭の一覧に、すべてのキーと名前の組がその節へのリンクで並ぶ
  const tocLost = items.filter((x) => !catalogDoc.includes(`[${itemLink(x)}](${headHref(x)})`)).map((x) => x.key)
  if (tocLost.length) fail(`部品カタログの頭の一覧にないキー: ${tocLost.join("・")}`)
  const shown = await page.evaluate(
    (items) => {
      const art = document.querySelector("main article")
      const fences = [...art.querySelectorAll("pre, code")].filter((e) => /^`{3,}/m.test(e.textContent)).length
      const heads = [...art.querySelectorAll("[data-heading]")]
      const empty = items.filter(({ title, summary }) => {
        const h = heads.find((e) => e.getAttribute("data-level") === "3" && (e as HTMLElement).dataset.headingText === title)
        if (!h) return true
        // 次の項目かまとまりの見出しまで(描かれ方の中の見出し、見本の「### 決めてほしいこと」などは中身として数える)
        const next = heads.slice(heads.indexOf(h) + 1).find((e) => e.getAttribute("data-level") === "2" || items.some((x) => x.title === (e as HTMLElement).dataset.headingText))
        // 見出しと次の見出しの間にある、描かれた部品(data-block)か地の文の塊。1行の説明の段落は数えない
        const between = [...art.querySelectorAll("[data-block], p, ul, ol, table, blockquote, pre")].filter(
          (e) =>
            h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING &&
            (!next || e.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING) &&
            !(e.tagName === "P" && e.textContent === summary.replace(/`/g, "")),
        )
        return between.length === 0
      })
      // 頭の一覧(最初の表)のリンクは、押すとそのキーの節の見出しへ移り(同じ名前の要素の部品へ行かない。キーの api と部品の api など)、キーと名前の組は途中で折れない。
      // 行き先の探し方はビューアのリンクと同じ: 要素の ID を先に、次に見出しの id、見出しの id の規則にした文字、空白・記号を外した見出しの文字
      const slug = (t) =>
        t
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, "")
          .replace(/\s+/g, "-")
      const loose = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
      const toc = [...(art.querySelector("table")?.querySelectorAll('a[href^="#"]') ?? [])].flatMap((a) => {
        const target = decodeURIComponent(a.getAttribute("href").slice(1))
        const name = a.textContent
        if (document.querySelector(`main [data-ref="${CSS.escape(target)}"]`)) return [`${name}(要素 ${target} へ移る)`]
        const h =
          heads.find((e) => e.id === target) ?? heads.find((e) => e.id === slug(target)) ?? heads.find((e) => loose((e as HTMLElement).dataset.headingText ?? "") === loose(target))
        const want = items.find((x) => x.link === name)?.title
        if (!want || (h as HTMLElement)?.dataset.headingText !== want) return [`${name}(見出し「${(h as HTMLElement)?.dataset.headingText ?? "なし"}」へ移る)`]
        return a.getClientRects().length === 1 ? [] : [`${name}(語の途中で折れる)`]
      })
      return { fences, empty: empty.map((x) => x.title), toc, links: art.querySelector("table")?.querySelectorAll('a[href^="#"]').length ?? 0 }
    },
    items.map((x) => ({ title: x.key, summary: `${x.name} ${x.use}`, link: itemLink(x) })),
  )
  if (shown.links !== items.length) fail(`部品カタログの頭の一覧のリンクがキーの数(${items.length})と合わない(${shown.links})`)
  if (shown.toc.length) fail(`部品カタログの頭の一覧のリンクがその節へ移らないか折れる: ${shown.toc.join(", ")}`)
  if (items.length < 30) fail(`部品カタログの項目が parts.md から読めていない(${items.length} 項目)`)
  if (shown.fences) fail(`部品カタログに、書き方の囲みの行(\`\`\`)が描かれている(${shown.fences} か所)`)
  // 1文の短い項目(チェックリストの1項目・表のセル)は文節の切れ目で長さを揃えて折り、段落は行末まで流し込む(文節で折らない)
  const wrap = await page.evaluate(() => {
    const art = document.querySelector("main article")
    const st = (e) => (e ? `${getComputedStyle(e).textWrap ?? getComputedStyle(e).textWrapStyle}|${getComputedStyle(e).wordBreak}` : "なし")
    const task = [...art.querySelectorAll("li label span")].find((e) => e.textContent.includes("エラー率が 1% を超えないか見る"))
    const cell = [...art.querySelectorAll("td")].find((e) => e.textContent.trim() === "様子を見て、翌朝に調べる")
    const para = [...art.querySelectorAll("p")].find((e) => e.textContent.length > 120)
    return { task: st(task), cell: st(cell), para: st(para) }
  })
  for (const k of ["task", "cell"])
    if (!/balance/.test(wrap[k]) || !/auto-phrase/.test(wrap[k]))
      fail(`部品カタログの短い${k === "task" ? "チェックリストの項目" : "表のセル"}が、文節の切れ目で揃えて折る指定になっていない(${wrap[k]})`)
  if (/balance|pretty/.test(wrap.para) || /auto-phrase/.test(wrap.para)) fail(`部品カタログの段落が文節で折られる(${wrap.para})。段落は行末まで流し込む`)
  if (shown.empty.length) fail(`部品カタログの項目に、描かれた部品がない: ${shown.empty.join(", ")}`)
  // 描かれ方の中の節へのリンク(parts.md の [注記の書き方](#注記))は、書き出しの見出し(キーの callout)へ付け替えられ、押すとそこへ移る
  const callout = items.find((x) => x.name === "注記")
  await page
    .locator(`main article a[href="${headHref(callout)}"]:not(table a)`)
    .first()
    .click()
  const moved = await until(() =>
    page.evaluate((key) => {
      const h = [...document.querySelectorAll("main article [data-level]")].find((e) => e.textContent === key)
      const b = h?.getBoundingClientRect()
      return !!b && b.top >= 0 && b.bottom <= innerHeight
    }, callout.key),
  )
  if (!moved) fail("見出しへのリンク [注記の書き方](#注記) を押しても、その見出しへ移らない")
}

// 段階に添付した図(scripts/fixtures/staged-er): 手順図のラベル・部品の箱・表のチップに印が出て、押すと全画面のモーダルでその段階の ER 図が出る。
// 前 / 次(ボタンと ←→)で同じ流れの段階を順に移れ、Esc で閉じる。検索で図の中だけにある列名が当たり、選ぶとその図が開く
const checkViews = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[views] ${m}`)
  await page.goto(fixtureUrl("staged-er.html"))
  const modal = page.locator("[data-view-modal]")
  const at = (id) => until(async () => (await modal.getAttribute("data-view-modal").catch(() => null)) === id)
  // DB の箱にも V-1 があるが、そこからは V-2 を飛ばす。描画順に依存せず手順のラベルから開く。
  const mark = page.locator('main [data-stage] [data-step] [data-attach="V-1"]')
  if (
    !(await mark.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    ))
  ) {
    fail("手順図のラベルに添付した図の印がない")
    return ctx.close()
  }
  if (!(await page.locator('main [data-ref="db"] [data-attach="V-3"]').count())) fail("部品の箱に添付した図の印がない")
  await mark.click()
  if (!(await at("V-1"))) fail("手順の印を押しても、その図のモーダルが開かない")
  if (
    !(await modal
      .locator('[data-block="er"] [data-copy="users"] [data-col="display_name"]')
      .first()
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      ))
  )
    fail("モーダルにその段階の ER 図が描かれない")
  // 左右に分けた箱の新しい列(users.team_id)の外部キーの線は、変更後(右)の辺から出る(変更前の側の空き行から出さない)
  let fkEnd = null
  await until(
    async () =>
      (fkEnd = await modal.evaluate((m) => {
        const box = m.querySelector('[data-copy="users"]')
        const d = m.querySelector('g[data-rel="users.team_id"] path')?.getAttribute("d")
        if (!box || !d) return null
        const n = d.match(/-?[\d.]+/g).map(Number)
        return { x: n[n.length - 2], left: box.offsetLeft, right: box.offsetLeft + box.offsetWidth }
      })),
  )
  if (!fkEnd) fail("段階の ER 図に新しい外部キー(users.team_id)の線がない")
  else if (Math.abs(fkEnd.x - fkEnd.right) > 2) fail(`新しい列の外部キーの線が変更後の側の辺から出ない(線の端 ${Math.round(fkEnd.x)}・箱の左 ${fkEnd.left}・右 ${fkEnd.right})`)
  await modal.locator("[data-view-next]").click()
  if (!(await at("V-2"))) fail("次の図へ移れない")
  // V-2 は V-1 を元に差だけを書いた図(base)。引き継いだテーブル(teams)も描き、NULL → NOT NULL の列は両側を変更の行(~)にして、変わった語だけを強調する
  let mod = null
  await until(
    async () =>
      (mod = await modal.evaluate((m) => {
        const cell = (s) => m.querySelector(`[data-copy="users"] [data-cell="${s}:display_name"]`)
        const [b, a] = [cell("before"), cell("after")]
        if (!b || !a) return null
        return {
          kinds: `${b.dataset.kind}${a.dataset.kind}`,
          mark: b.textContent.trim()[0],
          words: [...b.querySelectorAll("[data-changed]")].map((e) => e.textContent).join(" "),
          teams: !!m.querySelector('[data-copy="teams"]'),
        }
      })),
  )
  if (!mod) fail("base で書いた図(V-2)の ER 図に、変更した列 display_name が左右に出ない")
  else {
    if (mod.kinds !== "~~" || mod.mark !== "~") fail(`変更した列が両側とも変更の行(~)にならない(${mod.kinds}・印 ${mod.mark})`)
    if (mod.words !== "NULL") fail(`変更した列で、変わった語だけが強調されない(${mod.words || "なし"})`)
    if (!mod.teams) fail("base で書いた図に、元の図から引き継いだテーブル(teams)が出ない")
  }
  await page.keyboard.press("ArrowRight")
  if (!(await at("V-3"))) fail("→ で次の図へ移れない")
  if (!(await modal.locator("[data-view-next]").isDisabled())) fail("最後の段階で次の図のボタンが押せる")
  await modal.locator("[data-view-prev]").click()
  if (!(await at("V-2"))) fail("前の図へ戻れない")
  await page.keyboard.press("Escape")
  if (!(await until(async () => (await modal.count()) === 0))) fail("Esc でモーダルが閉じない")
  // 表のセルの図のチップ(題を出す)は、列の中に収まり(はみ出して隣の列の字と重ならない)、上に何も重ならずに押せる
  // 閉じたモーダルの消える動きや送りが残る間は上に重なって見えるので、止まるまで待って見る
  const spillNow = () =>
    page.evaluate(() => {
      document.querySelector("main table [data-view-chip]")?.closest("table").scrollIntoView({ block: "center" })
      return [...document.querySelectorAll("main table [data-view-chip]")].flatMap((c) => {
        const r = c.getBoundingClientRect()
        const td = c.closest("td").getBoundingClientRect()
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return r.right > td.right + 0.5 || !c.contains(top) ? [`${(c as HTMLElement).dataset.viewChip}(右 ${Math.round(r.right)} / 列 ${Math.round(td.right)})`] : []
      })
    })
  let spill = []
  await until(async () => !(spill = await spillNow()).length)
  if (spill.length) fail(`表の図のチップが列からはみ出すか、上に字が重なる: ${spill.join("・")}`)
  // 表の行のチップからも開け、同じ表のチップの順に移れる
  await page.locator('main table [data-view-chip="V-2"]').first().click()
  if (!(await at("V-2"))) fail("表のチップを押しても図のモーダルが開かない")
  else if (!(await modal.textContent()).includes("2 / 3")) fail("表のチップから開いた図の前後の並びが、表の段階の順にならない")
  await page.keyboard.press("Escape")
  await until(async () => (await modal.count()) === 0)
  // 手順の文の中で当たった検索の候補を選ぶと、その手順が選ばれ、吹き出しが出て光る(何も選ばれていない図に着かない)
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
  await page.locator("[cmdk-input]").fill("両方に書き")
  const stepHit = page.locator('[cmdk-item][data-value="ref:F-1"]')
  if (
    !(await stepHit.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    ))
  )
    fail("手順の文で検索しても、そのフローが見つからない")
  else {
    await page.keyboard.press("Enter")
    // 本文の手順図は縮図なので、大きく見る画面が開いてその手順が選ばれる
    const flow = page.locator("[data-overlay] [data-flow-steps]").first()
    const picked = await until(
      async () =>
        (await flow
          .locator("[data-player] [data-pos]")
          .textContent({ timeout: 500 })
          .catch(() => "")) === "2 / 3",
      4000,
    )
    if (!picked)
      fail(
        `手順の文の検索で選んでも、大きく見る画面が開いてその手順が選ばれない(${await flow
          .locator("[data-player] [data-pos]")
          .textContent({ timeout: 500 })
          .catch(() => "開かない")})`,
      )
    const lit = await until(() => flow.evaluate((f) => [...f.querySelectorAll("[data-bubble] [data-landed]")].some((b) => b.textContent.includes("両方に書き"))), 3000)
    if (!lit) fail("手順の文の検索で選んでも、その手順の吹き出しが出て光らない")
    // フォーカスは再生の進みバー(スライダー)に行き、選んだ手順を読み上げる
    const seg = await until(() => page.evaluate(() => !!document.activeElement?.matches("[data-progress]") && document.activeElement.getAttribute("aria-valuenow") === "2"), 2000)
    if (!seg)
      fail(
        `手順の文の検索で選んだ後、フォーカスが選んだ手順に行かない(${await page.evaluate(() => document.activeElement?.getAttribute("aria-valuetext") ?? document.activeElement?.tagName)})`,
      )
    await page.keyboard.press("Escape")
    await until(async () => (await page.locator("[data-overlay]").count()) === 0)
    await page.evaluate(() => document.querySelector("main").scrollTo(0, 0))
  }
  // 本文の「再生」で開いた大きく見る画面の再生中は、添付のある手順の吹き出しに印が出る(自動では開かない)
  await page.locator("main [data-play-open]").first().scrollIntoViewIfNeeded()
  await page.locator("main [data-play-open]").first().click()
  if (!(await until(async () => (await page.locator("[data-overlay] [data-bubble-attach] [data-attach]").count()) > 0, 5000))) fail("再生中の吹き出しに、添付した図の印が出ない")
  if (await modal.count()) fail("再生で添付のある手順に来ると、図が自動で開く")
  await page.keyboard.press("Escape")
  await until(async () => (await page.locator("[data-overlay]").count()) === 0)
  await checkPlayAttach(page, fail)
  // 検索: 図(スナップショット)の中だけにある列名で、その図が当たる
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
  await page.locator("[cmdk-input]").fill("legacy_nickname_backup")
  const hit = page.locator('[cmdk-item][data-value="ref:V-3"]')
  if (
    !(await hit.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    ))
  )
    fail("図の中の列名を検索しても、その図が見つからない")
  else {
    await hit.click()
    if (!(await at("V-3"))) fail("検索で図を選んでも、その図のモーダルが開かない")
  }
  await ctx.close()
}

// 大きく見る画面の手順図の再生中に添付の図のモーダルを開くと止まり、閉じても止まったまま(勝手に続けない)
const checkPlayAttach = async (page, fail) => {
  const flow = await openFlow(
    page,
    page
      .locator("main section")
      .filter({ has: page.locator("[data-flow-steps] [data-attach]") })
      .first(),
  )
  const playing = async () => (await flow.locator('button[aria-label="止める"]').count()) > 0
  await flow.locator("[data-progress] button").first().click()
  await flow.locator('button[aria-label="再生"]').click()
  await flow.locator("[data-attach]").first().click()
  const modal = page.locator("[data-view-modal]")
  await modal.waitFor({ timeout: 3000 })
  if (!(await until(async () => !(await playing()), 2000))) fail("添付の図のモーダルを開いても、裏で手順図の再生が続く")
  // 吹き出しが残ると Esc はそちらが受け取る。ここでは図を閉じた後の再生状態を調べる。
  await modal.locator('[data-slot="dialog-close"]').click()
  await modal.waitFor({ state: "detached" })
  if (await playing()) fail("添付の図のモーダルを閉じると、止まっていた再生が勝手に続く")
  await page.keyboard.press("Escape")
  await page.locator("[data-overlay]").first().waitFor({ state: "detached" })
}

const checkMetrics = async (page) => {
  const fail = (m) => failures.push(`[metric] ${m}`)
  const table = page.locator('main article [data-ref="Q-9"] [data-option-table]').first()
  if (
    !(await table.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    ))
  )
    fail("metrics を書いた未決事項(Q-9)のカードに、案を比べる表が出ない")
  else {
    const t = await table.evaluate((e) => {
      // 行が案、列が項目。セルは右揃えの数だけ(大きさの棒は置かない)
      const col = (n) => [...e.querySelectorAll(`[data-metric-cell="${n}"]`)]
      const probe = document.createElement("i")
      e.append(probe)
      const tone = (v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color)
      const ink = tone("--color-ink")
      const green = tone("--color-new")
      probe.remove()
      const card = e.closest('[data-ref="Q-9"]')
      const rec = e.querySelector('[data-option-row="2"]')
      const filled = (x) => {
        const c = getComputedStyle(x).backgroundColor
        return c !== "rgba(0, 0, 0, 0)" && c !== "transparent"
      }
      return {
        rows: e.querySelectorAll("[data-option-row]").length,
        heads: [...e.querySelectorAll("[data-metric-head]")].map((h) => h.textContent),
        // 案の名前は語の切れ目で折る(狭い列で「オンデマンドのま/ま」と語の途中で折れないように)
        phrase: [...e.querySelectorAll("[data-option-name]")].map((x) => getComputedStyle(x).wordBreak),
        cost: col("月額").map((c) => c.querySelector("[data-num]")?.textContent),
        align: col("月額").map((c) => getComputedStyle(c.querySelector("[data-num]")).textAlign),
        bestCost: col("月額").map((c) => c.dataset.best !== undefined),
        bestRate: col("処理量").map((c) => c.dataset.best !== undefined),
        bestWork: col("工数").map((c) => c.dataset.best !== undefined),
        // いちばん良い値は数の太さだけで示す(緑は新規の意味なので使わない)
        bestLook: [...e.querySelectorAll("[data-best] [data-num]")].map((n) => ({ weight: +getComputedStyle(n).fontWeight, color: getComputedStyle(n).color })),
        ink,
        green,
        // 推す案はピル・塗り・枠・太さ・「推す案」の字で示さない(未決事項の下の1文だけ。表の太字は「いちばん良い値」の意味だけ)
        recFilled: !!rec && [rec, ...rec.querySelectorAll("*")].some(filled),
        recLabel: rec?.querySelector("[data-recommend]")?.textContent ?? "",
        recWeight: rec ? +getComputedStyle(rec.querySelector("[data-option-name]")).fontWeight : 0,
        reason: card?.querySelector("[data-reason]")?.textContent ?? "",
        listed: card ? card.querySelectorAll("li[data-option]").length : -1,
        // 列に入るときは横に送らない。入らないときだけ横に送り、続きのある端をフェードさせる枠(HScroll)に入れる
        fits: (() => {
          const h = e.closest("[data-hscroll]")
          return h ? h.scrollWidth <= h.clientWidth + 1 : null
        })(),
      }
    })
    if (t.rows !== 3) fail(`案を比べる表の行が案の数(3)でない(${t.rows})`)
    // 良い向きは既定と違う「多いほど良い」の列(処理量)だけに書く。単位は括弧なしで項目名の下に
    if (
      t.heads.length !== 4 ||
      t.heads.some((h) => h.includes("少ないほど")) ||
      !t.heads[3].includes("多いほど良い") ||
      !t.heads[0].includes("円") ||
      t.heads.some((h) => /[()（）]/.test(h))
    )
      fail(`案を比べる表の列の見出しに、単位と多いほど良い列の向きが括弧なしで出ない(${t.heads.join(" / ")})`)
    if (!t.phrase.length || !t.phrase.every((w) => w === "auto-phrase")) fail(`案を比べる表の案の名前が語の切れ目で折られない(${t.phrase.join(",")})`)
    if (t.cost[0] !== "1,280,000") fail(`案を比べる表の数が桁区切りで出ない(${t.cost[0]})`)
    if (!t.align.every((a) => a === "right")) fail(`案を比べる表の数が右揃えでない(${t.align.join(",")})`)
    if (t.bestCost.join() !== "false,false,true") fail(`小さいほど良い項目(月額)で、いちばん小さい値だけが強調されない(${t.bestCost.join()})`)
    if (t.bestWork.join() !== "true,false,false") fail(`良い向きを書かない項目(工数)が、小さいほど良いとして強調されない(${t.bestWork.join()})`)
    if (!t.bestLook.length || t.bestLook.some((b) => b.weight < 700 || b.color !== t.ink))
      fail(`いちばん良い値が本文の色の太字でない(緑などの色が付く: ${JSON.stringify(t.bestLook[0])})`)
    if (t.recFilled) fail("推す案の行に塗り(ピル・帯)がある")
    if (t.recLabel || t.recWeight >= 600) fail(`推す案の行を、未決事項の下の1文のほかに太字か「推す案」の字でも示している(${t.recLabel}・${t.recWeight})`)
    if (!t.reason.startsWith("案2 を推す。")) fail(`推す案と理由が未決事項の下の1文「案2 を推す。…」で出ない(${t.reason})`)
    if (t.listed !== 0) fail(`表を出すとき、案が表の外の一覧にも出る(${t.listed})`)
    if (t.fits === null) fail("案を比べる表が、続きのある端をフェードさせる横送りの枠に入っていない")
    else if (!t.fits) fail("案3つ・項目4つの表が、本文の列に入らず横に送られる")
  }
  // コードの色付けの関数・引数の色は、コードの地(soft)と差分の追加・削除の行の地の上でも 4.5:1 以上(ライト)
  const codeContrast = await page.evaluate(() => {
    const probe = document.createElement("i")
    document.body.append(probe)
    const rgba = (v) => (
      (probe.style.color = v),
      getComputedStyle(probe)
        .color.match(/[\d.]+/g)
        .map(Number)
    )
    const over = (fg, bg) => (fg.length < 4 ? fg : fg.slice(0, 3).map((x, i) => x * fg[3] + bg[i] * (1 - fg[3])))
    const panel = rgba("var(--color-panel)")
    const lum = (c) =>
      c
        .slice(0, 3)
        .map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        .reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const bgs = {
      soft: rgba("var(--color-soft)"),
      "+": over(rgba("color-mix(in srgb, var(--color-new) 10%, transparent)"), panel),
      "-": over(rgba("color-mix(in srgb, var(--color-err) 10%, transparent)"), panel),
    }
    const out = []
    for (const v of ["--color-code-fn", "--color-code-param"])
      for (const [k, bg] of Object.entries(bgs)) {
        const r = ratio(rgba(`var(${v})`), bg)
        if (r < 4.5) out.push(`${v} / ${k} ${r.toFixed(2)}`)
      }
    probe.remove()
    return out
  })
  if (codeContrast.length) fail(`コードの色付けの字が地の色に対して 4.5:1 に届かない(${codeContrast.join("・")})`)
  // ○×表の △ は墨(琥珀は文書全体で「変更」の色なので使わない)。見本は部品カタログの表 md-table の ○×表
  const partial = await page.evaluate(() => {
    const probe = document.createElement("i")
    document.body.append(probe)
    const tone = (v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color)
    const ink = tone("--color-ink")
    probe.remove()
    return { ink, colors: [...new Set([...document.querySelectorAll('main article td [data-cell-mark="一部"]')].map((e) => getComputedStyle(e).color))] }
  })
  if (!partial.colors.length) fail("部品カタログの ○×表に △ のセルがない")
  else if (partial.colors.some((c) => c !== partial.ink)) fail(`○×表の △ が墨でない(${partial.colors.join(" / ")})`)
  const box = (id) => page.locator(`main [data-ref="${id}"]:has([data-metric])`).first()
  if (
    !(await box("api")
      .waitFor({ timeout: 10000 })
      .then(
        () => true,
        () => false,
      ))
  )
    fail("metric を書いた部品の箱に、量の行が出ない")
  else {
    const read = (id) =>
      box(id).evaluate((b) => {
        const m = b.querySelector("[data-metric]")
        const after = m.querySelector("[data-metric-after]")
        return {
          text: m.textContent,
          trend: m.dataset.trend,
          lines: m.children.length,
          after: after?.textContent,
          color: after && getComputedStyle(after).color,
          fits:
            m.scrollWidth <= m.clientWidth + 1 &&
            m.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1 &&
            m.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1,
        }
      })
    const api = await read("api")
    const nat = await read("nat")
    const cache = await read("cache")
    if (api.text !== "月額 ¥320k → ¥120k 改善" || api.after !== "¥120k") fail(`部品の量が「月額 ¥320k → ¥120k 改善」と出ない(${api.text})`)
    if (api.trend !== "1" || nat.trend !== "-1" || cache.trend !== "0")
      fail(`量の良し悪しが、減った費用・増えた費用・片方だけで 1・-1・0 にならない(${api.trend}・${nat.trend}・${cache.trend})`)
    // 良し悪しは後ろの語で言い、後の値は墨にする(緑・赤は同じ図の新規・削除の色で、緑の数字が「新しい物」に読めた)
    if (!api.color || api.color !== nat.color) fail(`良くなった量と悪くなった量の後の値の色が違う(新規・削除の色とぶつかる)(${api.color} / ${nat.color})`)
    if (!nat.text.endsWith("悪化") || cache.text.endsWith("改善") || cache.text.endsWith("悪化")) fail(`量の良し悪しが後ろの語(改善・悪化)で出ない(${nat.text} / ${cache.text})`)
    if (nat.lines < 2) fail("箱に入らない量の行が折り返さない")
    if (/…/.test(nat.text) || !nat.text.replace(/\s*悪化$/, "").endsWith("¥2,150,000")) fail(`箱に入らない量の行が省かれる(${nat.text})`)
    for (const [id, r] of [
      ["api", api],
      ["nat", nat],
      ["cache", cache],
    ])
      if (!r.fits) fail(`${id} の量の行が箱からはみ出す`)
  }
}

// 箱と線の図(scripts/fixtures/box-diagrams): どの図も縮図の性質を満たし(thumbFaults)、箱は重ならず囲みの中にあり、
// 線の両端は箱の縁にあって、関係の種類どおりの印(継承は三角・合成は黒い菱形・実装と依存は破線)で描く。図の中の文字は検索で引け、[[図の id]] の札で図へ移る
const checkBoxDiagrams = async ([width, scheme]: readonly [number, string]) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", colorScheme: scheme })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[box-diagrams ${width} ${scheme}] ${m}`)
  await page.goto(fixtureUrl("box-diagrams.html"))
  const ids = ["order-domain", "reserve-domain"]
  if (!(await until(() => page.evaluate((ids) => ids.every((id) => document.querySelector(`main [data-ref="${id}"] [data-node]`)), ids), 10000))) {
    fail("箱と線の図が描かれない")
    return ctx.close()
  }
  await settled(page, 300)
  for (const f of await thumbFaults(page)) fail(f)
  for (const id of ids) {
    const r = await page.evaluate((id) => {
      const root = document.querySelector(`main [data-ref="${id}"]`)
      // 本文の図は縮図。図の座標は縮める前の大きさで見る
      const view = root.querySelector("[data-capture-view]")
      const scale = view.getBoundingClientRect().width / (view as HTMLElement).offsetWidth
      const rect = (e) => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })
      const nodes = [...view.querySelectorAll("[data-node]")].map((e) => ({ id: (e as HTMLElement).dataset.node, ...rect(e), group: (e as HTMLElement).dataset.inGroup }))
      const overlap = []
      for (const a of nodes)
        for (const b of nodes) if (a.id < b.id && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) overlap.push(`${a.id}/${b.id}`)
      const outside = nodes
        .filter((n) => n.x < -1 || n.y < -1 || n.x + n.w > (view as HTMLElement).offsetWidth + 1 || n.y + n.h > (view as HTMLElement).offsetHeight + 1)
        .map((n) => n.id)
      // 囲み(集約)の中の箱は、その枠から出ない
      const frames = new Map([...view.querySelectorAll("[data-group]")].map((e) => [(e as HTMLElement).dataset.group, rect(e)]))
      const escaped = nodes
        .filter((n) => {
          const g = n.group && frames.get(n.group)
          return g && (n.x < g.x - 1 || n.y < g.y - 1 || n.x + n.w > g.x + g.w + 1 || n.y + n.h > g.y + g.h + 1)
        })
        .map((n) => n.id)
      const byId = new Map(nodes.map((n) => [n.id, n]))
      const pts = (g) =>
        ((g.querySelector("[data-line]")?.getAttribute("d") ?? "").match(/-?[\d.]+/g) ?? [])
          .map(Number)
          .reduce((a, v, i) => (i % 2 ? ((a[a.length - 1].y = v), a) : [...a, { x: v, y: 0 }]), [])
      const onEdge = (p, n) =>
        n &&
        p.x >= n.x - 3 &&
        p.x <= n.x + n.w + 3 &&
        p.y >= n.y - 3 &&
        p.y <= n.y + n.h + 3 &&
        (Math.abs(p.x - n.x) < 3 || Math.abs(p.x - n.x - n.w) < 3 || Math.abs(p.y - n.y) < 3 || Math.abs(p.y - n.y - n.h) < 3 || n.h < 40)
      const edges = [...view.querySelectorAll("g[data-edge]")].map((g) => ({
        ...(g as SVGGElement).dataset,
        from: g.getAttribute("data-from"),
        to: g.getAttribute("data-to"),
        pts: pts(g),
        dash: g.querySelector("[data-line]")?.getAttribute("stroke-dasharray") ?? "",
      }))
      const loose = edges.filter((e) => e.pts.length && !(onEdge(e.pts[0], byId.get(e.from)) || onEdge(e.pts[0], byId.get(e.to)))).map((e) => `${e.from}→${e.to}`)
      // 線が途中の箱を横切らない(両端の箱は除く)
      const cross = []
      for (const e of edges)
        for (let i = 1; i < e.pts.length; i++) {
          const a = e.pts[i - 1],
            b = e.pts[i]
          for (const n of nodes) {
            if (n.id === e.from || n.id === e.to) continue
            const l = Math.min(a.x, b.x),
              r = Math.max(a.x, b.x),
              t = Math.min(a.y, b.y),
              btm = Math.max(a.y, b.y)
            if (l < n.x + n.w - 2 && r > n.x + 2 && t < n.y + n.h - 2 && btm > n.y + 2) cross.push(`${e.from}→${e.to} が ${n.id}`)
          }
        }
      // 線が大きく回り込まない: 両端の箱の囲み(集約)の外を通る部分の長さが、その部分の端どうしを縦横にまっすぐ結ぶ長さを 35rem 以上超えない
      // (囲みの中ではルートの横から縁の通り道を通るので、そこは数えない。線の中ほどの札の列へ寄る分の折れは残るので、段を飛んで回り込む線だけを捕まえる)
      const inside = (p, g) => g && p.x > g.x + 1 && p.x < g.x + g.w - 1 && p.y > g.y + 1 && p.y < g.y + g.h - 1
      const detour = []
      for (const e of edges) {
        let ps = e.pts
        const gf = frames.get(byId.get(e.from)?.group),
          gt = frames.get(byId.get(e.to)?.group)
        while (ps.length > 2 && inside(ps[0], gf) && inside(ps[1], gf)) ps = ps.slice(1)
        while (ps.length > 2 && inside(ps[ps.length - 1], gt) && inside(ps[ps.length - 2], gt)) ps = ps.slice(0, -1)
        if (ps.length < 2) continue
        const len = ps.slice(1).reduce((d, p, i) => d + Math.abs(p.x - ps[i].x) + Math.abs(p.y - ps[i].y), 0)
        const extra = len - Math.abs(ps[ps.length - 1].x - ps[0].x) - Math.abs(ps[ps.length - 1].y - ps[0].y)
        if (extra > 560) detour.push(`${e.from}→${e.to}(${Math.round(extra)}px)`)
      }
      // 囲みの中も含めた線全体の回り込みと、別の線と束になって並ぶ所(クラス図で確かめる)。束は、同じ向きの別の線の区間が 1rem 以内の間隔で
      // 5rem より長く重なる所(ELK は並ぶ線を 0.75rem 空けて引く)
      const whole = edges.map((e) => {
        const len = e.pts.slice(1).reduce((d, p, i) => d + Math.abs(p.x - e.pts[i].x) + Math.abs(p.y - e.pts[i].y), 0)
        const [a, b] = [e.pts[0], e.pts[e.pts.length - 1]]
        return { name: `${e.from}→${e.to}`, extra: e.pts.length ? len - Math.abs(b.x - a.x) - Math.abs(b.y - a.y) : 0 }
      })
      const segs = edges.flatMap((e, k) => e.pts.slice(1).map((p, i) => ({ k, a: e.pts[i], b: p })))
      const bundles = []
      for (const s of segs)
        for (const t of segs) {
          if (s.k >= t.k) continue
          const v = Math.abs(s.a.x - s.b.x) < 0.5
          if (v !== Math.abs(t.a.x - t.b.x) < 0.5) continue
          const [p, q] = v ? ["x", "y"] : ["y", "x"]
          if (Math.abs(s.a[p] - t.a[p]) > 16) continue
          const ov = Math.min(Math.max(s.a[q], s.b[q]), Math.max(t.a[q], t.b[q])) - Math.max(Math.min(s.a[q], s.b[q]), Math.min(t.a[q], t.b[q]))
          if (ov > 80) bundles.push(`${whole[s.k].name}|${whole[t.k].name}`)
        }
      // 縁を走る線: 両端の間の区間(最初と最後の区間は除く。端の箱へまっすぐ入る所は縁を走っても行き先がわかる)が、その区間の範囲にかかる
      // ほかの箱のどれよりも外側を通り、その箱の並びに沿って 12rem 以上走る所。ほかの箱は、両端の箱と両端の集約の中の箱を除いたもの。
      // 回り込みの長さでは、進む向きに沿って図の縁を下る線は捕まらない
      const rim = []
      for (const e of edges) {
        const own = new Set([e.from, e.to])
        for (const n of nodes) if (n.group && [byId.get(e.from)?.group, byId.get(e.to)?.group].includes(n.group)) own.add(n.id)
        for (let i = 2; i < e.pts.length - 1; i++) {
          const a = e.pts[i - 1],
            b = e.pts[i]
          const v = Math.abs(a.x - b.x) < 0.5
          const [p, q] = v ? ["x", "y"] : ["y", "x"]
          const lo = Math.min(a[q], b[q]),
            hi = Math.max(a[q], b[q])
          const by = nodes.filter((n) => !own.has(n.id) && n[q] < hi && n[q] + n[v ? "h" : "w"] > lo)
          if (!by.length) continue
          const outer = a[p] < Math.min(...by.map((n) => n[p])) || a[p] > Math.max(...by.map((n) => n[p] + n[v ? "w" : "h"]))
          const along = Math.min(hi, Math.max(...by.map((n) => n[q] + n[v ? "h" : "w"]))) - Math.max(lo, Math.min(...by.map((n) => n[q])))
          if (outer && along >= 192) rim.push(`${e.from}→${e.to}(${Math.round(along)}px)`)
        }
      }
      // クラス図の線の両端は、見えている箱(縁のある要素)の縁にある(添付した図の印の行など、箱の外に足した所の端から出ない)
      const vr = view.getBoundingClientRect()
      const seen = new Map(
        [...view.querySelectorAll("[data-node]")].map((e) => {
          const b = (e.querySelector("[data-box-kind]") ?? e).getBoundingClientRect()
          return [(e as HTMLElement).dataset.node, { x: (b.left - vr.left) / scale, y: (b.top - vr.top) / scale, w: b.width / scale, h: b.height / scale }]
        }),
      )
      const detached = edges
        .filter(
          (e) =>
            e.pts.length &&
            ![
              [e.pts[0], e.from],
              [e.pts.at(-1), e.to],
            ].every(([p, id]) => onEdge(p, seen.get(id)) || [e.from, e.to].some((x) => onEdge(p, seen.get(x)))),
        )
        .map((e) => `${e.from}→${e.to}`)
      // 端の印(矢じり・三角・菱形)は潰れずに大きさがある(向きを測れずに点になると、矢印のない線に見える)
      const flat = [...view.querySelectorAll("g[data-edge] [data-mark]")]
        .filter((m) => {
          const b = (m as SVGGraphicsElement).getBBox()
          return b.width < 1 && b.height < 1
        })
        .map((m) => `${(m.closest("[data-edge]") as HTMLElement).dataset.from}→${(m.closest("[data-edge]") as HTMLElement).dataset.to}`)
      // 線は構成図と同じく、縦横の直線(L)と、前後の点と縦か横に揃う角の丸め(Q)だけでできる。角は構成図と同じ半径(14px)で丸め、
      // 箱から最初の曲がり角までが短くて丸みが縮むことがない(区間の半分までしか丸められないので、短い区間の角だけ急に折れて見える)
      const shape = []
      const tight = []
      for (const g of view.querySelectorAll("g[data-edge]")) {
        const d = g.querySelector("[data-line]")?.getAttribute("d") ?? ""
        let p,
          bad = null
        const al = (u, v) => Math.abs(u.x - v.x) < 0.5 || Math.abs(u.y - v.y) < 0.5
        for (const [, c, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
          const a = (args.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
          if (c === "M") p = { x: a[0], y: a[1] }
          else if (c === "L") {
            const q = { x: a[0], y: a[1] }
            if (!al(p, q)) bad ??= "斜めの直線"
            p = q
          } else if (c === "Q") {
            const [k, q] = [
              { x: a[0], y: a[1] },
              { x: a[2], y: a[3] },
            ]
            if (!al(p, k) || !al(k, q)) bad ??= "縦横に揃わない角の丸め"
            if (Math.max(Math.hypot(k.x - p.x, k.y - p.y), Math.hypot(q.x - k.x, q.y - k.y)) < 6) tight.push(`${(g as HTMLElement).dataset.from}→${(g as HTMLElement).dataset.to}`)
            p = q
          } else bad ??= `命令 ${c}`
        }
        if (bad) shape.push(`${(g as HTMLElement).dataset.from}→${(g as HTMLElement).dataset.to}(${bad})`)
      }
      // 線の札(関係の名前・多重度)どうしは重ならない
      const tags = [...view.querySelectorAll("g[data-edge] text[data-label]")].map((t) => ({ name: t.textContent, b: (t as SVGGraphicsElement).getBBox() }))
      const tagHits = []
      for (let a = 0; a < tags.length; a++)
        for (let b = a + 1; b < tags.length; b++) {
          const [x, y] = [tags[a].b, tags[b].b]
          if (x.x < y.x + y.width - 1 && y.x < x.x + x.width - 1 && x.y < y.y + y.height - 1 && y.y < x.y + x.height - 1) tagHits.push(`${tags[a].name}/${tags[b].name}`)
        }
      return { scale, overlap, outside, escaped, loose, detached, flat, cross, detour, whole, bundles, rim, shape, tight, tagHits, edges: edges.map(({ pts, ...e }) => e) }
    }, id)
    if (r.shape.length) fail(`${id} の線が縦横の直線と角の丸めだけでできていない: ${r.shape.slice(0, 3).join(", ")}`)
    if (r.tight.length) fail(`${id} の線の角の丸みが 6px 未満に縮んで急に折れる: ${r.tight.slice(0, 3).join(", ")}`)
    if (r.tagHits.length) fail(`${id} の線の札が重なる: ${r.tagHits.slice(0, 3).join(", ")}`)
    if (r.overlap.length) fail(`${id} の箱が重なる: ${r.overlap.slice(0, 3).join(", ")}`)
    if (r.outside.length) fail(`${id} の箱が図の外に出る: ${r.outside.slice(0, 3).join(", ")}`)
    if (r.escaped.length) fail(`${id} の箱が囲みから出る: ${r.escaped.slice(0, 3).join(", ")}`)
    if (r.loose.length) fail(`${id} の線の端が箱の縁にない: ${r.loose.slice(0, 3).join(", ")}`)
    if (r.detached.length) fail(`${id} の線の端が、見えている箱から離れた所にある: ${r.detached.slice(0, 3).join(", ")}`)
    if (r.flat.length) fail(`${id} の線の端の印が潰れて見えない: ${r.flat.slice(0, 3).join(", ")}`)
    if (r.cross.length) fail(`${id} の線が途中の箱を横切る: ${r.cross.slice(0, 3).join(", ")}`)
    if (r.detour.length) fail(`${id} の線が回り込む: ${r.detour.slice(0, 3).join(", ")}`)
    if (r.rim.length) fail(`${id} の線が図の縁を走る: ${r.rim.slice(0, 3).join(", ")}`)
    // クラス図は、囲みの中も含めた線全体の回り込み(端どうしを縦横にまっすぐ結ぶより長い分)を 25rem までにし、線どうしを束にしない。
    // 相手との距離に比べた割合ではなく長さで見るのは、狭い列(800)では部品を2段に積み、2段目の部品への近い線が1段目の部品の脇を回る分
    // (〜20rem、距離の8割ほど)が残るため。集約ルートから囲みの縁を伝って遠くの箱へ回り込む線(〜28rem 以上)を捕まえる。
    // 進む向きに沿って囲みの外側を長く下る線(狭い列で、ルートの左右から下の箱へ向かう線)は回り込みが小さいので、縁を走る線の確かめで捕まえる
    const far = r.whole.filter((e) => e.extra > 400).map((e) => `${e.name}(${Math.round(e.extra)}px)`)
    if (far.length) fail(`${id} の線が回り込む: ${far.slice(0, 3).join(", ")}`)
    if (r.bundles.length) fail(`${id} の線が束になって並ぶ: ${r.bundles.slice(0, 3).join(", ")}`)
    if (id === "order-domain") {
      const want = { inherits: ["end", "triangle"], implements: ["end", "triangle"], composition: ["start", "diamond-filled"], aggregation: ["start", "diamond"] }
      for (const e of r.edges) {
        const w = want[e.kind]
        if (w && e[w[0]] !== w[1]) fail(`${e.kind} の線(${e.from}→${e.to})の${w[0] === "end" ? "先" : "元"}が ${w[1]} でない(${e[w[0]]})`)
        if (["implements", "dependency"].includes(e.kind) && e.change !== "removed" && !e.dash) fail(`${e.kind} の線(${e.from}→${e.to})が破線でない`)
      }
      for (const k of Object.keys(want)) if (!r.edges.some((e) => e.kind === k)) fail(`クラス図に ${k} の線が見つからない`)
    }
  }
  // 図(view)を添付した箱には、押せる印が付く
  for (const [id, v] of [["order-domain", "V-11"]])
    if (!(await page.locator(`main [data-ref="${id}"] [data-attach="${v}"]`).count())) fail(`${id} の箱に、添付した図 ${v} の印がない`)
  // 図の中の文字(属性名)は検索で引ける
  const key = process.platform === "darwin" ? "Meta+k" : "Control+k"
  for (const w of ["couponCode"]) {
    await page.keyboard.press(key)
    await page.locator("[cmdk-input]").fill(w)
    if (!(await until(() => page.evaluate(() => document.querySelectorAll("[cmdk-item]:not([data-value='act:copy'])").length > 0), 2000))) fail(`「${w}」を検索しても見つからない`)
    await page.keyboard.press("Escape")
  }
  // [[reserve-domain]] の札を押すと、その図へ移る
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 0))
  const chip = page.locator('main article button[data-copy="reserve-domain"]').first()
  if (await chip.count()) {
    await chip.click()
    if (
      !(await until(() =>
        page.evaluate(() => {
          const b = document.querySelector('main [data-ref="reserve-domain"]')?.getBoundingClientRect()
          return !!b && b.top < innerHeight && b.bottom > 0
        }),
      ))
    )
      fail("[[reserve-domain]] の札を押しても図へ移らない")
  } else fail("[[reserve-domain]] の札が見つからない")
  // クラス図の見出しは種類の印と名前だけ。ステレオタイプの行は種類を変えた箱にだけ出す(種類の印と同じことを言い、全部の箱の見出しを1行高くしていた)。
  // 種類の印は文字だけでは読めない(R・En)ので、指を置いたときと読み上げに種類の名前を持つ。
  // 変更前の語(取り消し線)は本文の灰で描く(薄い灰はダークで 4.09:1 しかなかった)
  const heads = await page.evaluate(() => {
    const probe = document.createElement("span")
    probe.className = "text-muted-foreground"
    document.querySelector("main").append(probe)
    const muted = getComputedStyle(probe).color
    probe.remove()
    const out = []
    for (const s of document.querySelectorAll("main [data-stereo]"))
      if (!s.querySelector("[class*=line-through], del, s")) out.push(`種類を変えていない箱にステレオタイプの行がある(${s.textContent})`)
    for (const k of document.querySelectorAll("main [data-box-kind] [data-kind-mark]"))
      if (!k.getAttribute("aria-label") || !(k as HTMLElement).title) out.push(`種類の印「${k.textContent}」に種類の名前がない`)
    if (!document.querySelector("main [data-box-kind] [data-kind-mark]")) out.push("クラス図の種類の印が見つからない")
    for (const o of document.querySelectorAll("main [data-box-kind] [data-old]"))
      if (getComputedStyle(o).color !== muted) out.push(`変更前の語「${o.textContent}」が本文の灰で描かれない`)
    return [...new Set(out)]
  })
  for (const h of heads) fail(h)
  // 大きく見る: 開くと図が出る
  const box = page.locator('main [data-ref="order-domain"]')
  await box.scrollIntoViewIfNeeded()
  // 大きく見るボタンは、図を包む部品(data-block)の直下にある
  const expand = page
    .locator("main [data-block]")
    .filter({ has: page.locator(`[data-ref="order-domain"]`) })
    .last()
    .locator("[data-expand]")
    .first()
  if (await expand.count()) {
    await expand.click()
    if (!(await until(async () => (await page.locator("[data-overlay] [data-node]").count()) > 5, 5000))) fail("大きく見るで開いてもクラス図の箱が出ない")
    // 箱の図も向きで配置を組み替えるので、縦・横の切り替えを出す
    if (!(await page.locator("[data-overlay] [data-orient-toggle]").count())) fail("大きく見たクラス図に縦・横の切り替えがない")
    // 見出しの行のある図でも、下の帯の拡大縮小のボタンが画面(ダイアログ)の中に入る(見出しの行の高さを枠の高さから引く。引かないと下の縁で切れた)
    const cut = await page.evaluate(() => {
      const d = document.querySelector("[data-overlay]")?.closest('[role="dialog"]') ?? document.querySelector("[data-overlay]")
      const b = document.querySelector('[data-overlay] [data-zoom-band] [aria-label="縮小"]')?.getBoundingClientRect()
      const r = d?.getBoundingClientRect()
      return b && r
        ? b.bottom <= r.bottom + 0.5 && b.bottom <= innerHeight
          ? null
          : `ボタンの下 ${Math.round(b.bottom)}px・画面の下 ${Math.round(Math.min(r.bottom, innerHeight))}px`
        : "ボタンが見つからない"
    })
    if (cut) fail(`大きく見たクラス図(見出しの行あり)で、拡大縮小のボタンが画面の下の縁で切れる(${cut})`)
    await page.keyboard.press("Escape")
  } else fail("クラス図に大きく見るのボタンがない")
  await ctx.close()
}

/** 画像のファイルの形式(png・webp)と幅・高さ。PNG は IHDR、WebP は VP8X・VP8・VP8L の頭から読む */
const imgSize = (buf) => {
  if (buf.subarray(1, 4).toString() === "PNG") return { type: "png", w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
  if (buf.subarray(0, 4).toString() !== "RIFF" || buf.subarray(8, 12).toString() !== "WEBP") return { type: "?", w: 0, h: 0 }
  const chunk = buf.subarray(12, 16).toString()
  if (chunk === "VP8X") return { type: "webp", w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) }
  if (chunk === "VP8 ") return { type: "webp", w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff }
  const b = buf.readUInt32LE(21)
  return { type: "webp", w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }
}
/** 本文の既定の列の幅(52rem)に左右の余白(24px ずつ)を足した、画像の幅の下限(CSS の px) */
const CAPTURE_MIN = 52 * 16 + 48

/**
 * 部品を画像にする(画像をコピー・画像で保存・devview image)。
 * 画像は部品を画面の外に描き直して作る。拡大・移動できる図は、本文の列の配置ではなく 16:10 の枠に入る配置で、全体が等倍の2倍で入る
 * (本文の縮図と同じ配置の選び方)。幅は本文の部品より狭くならない。
 * 図にマウスを載せて強調していても同じ画像になる。埋め込みの枠では、断られたら画像をダイアログに出す
 */
const checkCapture = async () => {
  const fail = (m) => failures.push(`[画像] ${m}`)
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    acceptDownloads: true,
    permissions: ["clipboard-read", "clipboard-write"],
  })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  const { components, connections, zones } = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
  const spec = { feature: { id: "capture", title: "画像" }, components, connections, zones }
  writeFileSync(join(dir, "capture.json"), JSON.stringify(spec))
  writeFileSync(join(dir, "capture.md"), "## 構成\n\n```devview api files\n```\n\n## 時間\n\n```chart\n時刻 | 件数\n09:00 | 1\n09:10 | 3\n```\n")
  await fixtureHtml("capture.html", join(dir, "capture.json"))
  await page.goto(base + "capture.html")
  await page.locator("main article").first().waitFor({ timeout: 10000 })
  await page.locator("main article [data-capture-busy], main article .react-flow.invisible").first().waitFor({ state: "detached", timeout: 10000 })
  /** 部品の、本文の中の CSS の大きさ(画像の幅の下限。拡大・移動できない部品は高さも下限) */
  const expected = (part) => part.evaluate((p) => ({ w: p.offsetWidth + 48, h: p.offsetHeight + 48, boxed: !!p.querySelector("[data-capture-box]") }))
  const save = async (part) => {
    await part.scrollIntoViewIfNeeded()
    await part.hover()
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 10000 }), part.locator('[data-capture="save"]').click()])
    const buf = readFileSync(await dl.path())
    return { name: dl.suggestedFilename(), buf, ...imgSize(buf) }
  }
  const kinds = {
    arch: 'main [data-block="arch"]',
    chart: 'main [data-block="chart"]',
  }
  const sizes = new Map()
  for (const [k, sel] of Object.entries(kinds)) {
    const part = page.locator(sel).first()
    const want = await expected(part).catch(() => null)
    const got = await save(part).catch((e) => (fail(`${k}: 画像で保存できない(${e.message.split("\n")[0]})`), null))
    if (!got || !want) continue
    sizes.set(k, got)
    if (process.env.SMOKE_TRACE) console.error(`[画像] ${k}: ${got.name} ${got.w}×${got.h}(本文 ${want.w}×${want.h})`)
    if (got.type !== "webp" || !got.name.startsWith("capture-") || !got.name.endsWith(".webp")) fail(`${k}: WebP のファイル(capture-….webp)にならない(${got.name}・${got.type})`)
    if (got.w < 2 * want.w - 4) fail(`${k}: 幅が本文の部品の2倍より狭い(${got.w}px、期待 ${2 * want.w}px 以上)`)
    if (!want.boxed && got.h < 2 * want.h - 4) fail(`${k}: 高さが部品の2倍より低い(${got.h}px、期待 ${2 * want.h}px 以上)`)
    if (k === "arch") {
      // 構成図は、本文の列の縦に流す配置ではなく、16:10 の枠に大きく入る、はっきり縦長でない(縦横の比 0.75 以上の)配置で写る
      if (got.w < got.h * 0.75) fail(`構成図の画像が縦長のまま(${got.w}×${got.h})。16:10 に入る配置で描いていない`)
      // 図の部品にマウスを載せて強調していても、強調のない画像になる(撮ったものと同じ中身)
      const i = await part.evaluate((p) => [...document.querySelectorAll("main article [data-figure-part]")].indexOf(p))
      await part.locator(".react-flow__node-comp").first().hover()
      const hovered = await page.evaluate((i) => window.__devviewCapture.image(i), i)
      if (hovered.data !== got.buf.toString("base64")) fail("構成図の部品にマウスを載せたまま画像にすると、強調(ほかを薄くした見た目)が写る")
      // 画像をコピー: クリップボードに同じ大きさの PNG が入る
      await part.hover()
      await part.locator('[data-capture="copy"]').click()
      const clip = await until(() => part.locator('[data-capture-done="copy"]').count(), 20000)
      const size = clip
        ? await page.evaluate(async () => {
            const item = (await navigator.clipboard.read()).find((i) => i.types.includes("image/png"))
            const bmp = item && (await createImageBitmap(await item.getType("image/png")))
            return bmp ? { w: bmp.width, h: bmp.height } : null
          })
        : null
      if (!size || size.w !== got.w || size.h !== got.h) fail(`画像をコピーしても、クリップボードに図の PNG が入らない(${size ? `${size.w}×${size.h}` : "なし"})`)
    }
  }
  // 既定の列で保存した画像と比べる。列を広げたときだけグラフが広がり、構成図は等倍のまま。
  const handle = page.locator("[data-col-handle=left]")
  await handle.press("ArrowLeft")
  const column = await page.locator("main article").evaluate((el) => el.offsetWidth)
  for (const [k, sel] of Object.entries(kinds)) {
    const def = sizes.get(k)
    if (!def) continue
    const wide = await save(page.locator(sel).first())
    if (k === "chart" && (wide.w <= def.w || wide.w / 2 - 48 < column - 1)) fail(`列を ${column}px に広げてもグラフの画像が広がらない(${def.w} → ${wide.w})`)
    if (k === "arch" && (wide.w !== def.w || wide.h !== def.h)) fail("列を広げると構成図の画像の大きさが変わる")
  }
  if (errors.length) fail(`画像にするときにエラー: ${errors.join(" | ")}`)
  await ctx.close()
}
/** 選んで見る部品(```select)の項目ごとに図がある文書。項目の中の図の書き出しと、ページの画像が今の項目で写ることを確かめる */
const selectDoc = () => {
  const d = join(dir, "selectcase")
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, "sel.md"),
    "## 状態\n\n````select 図\n--- 注文\n```states\n待機 -> 支払い済み: 支払う\n支払い済み -> 発送済み: 送る\n```\n--- 返品\n```states\n受付 -> 返金済み: 返金する\n```\n--- 推移\n```chart\n時刻 | エラー率(%)\n09:00 | 0.2\n09:10 | 3.1\n```\n````\n",
  )
  writeFileSync(join(d, "sel.json"), JSON.stringify({ feature: { id: "sel", title: "選ぶ図" } }))
  return join(d, "sel.md")
}
const selectSource = selectDoc()
// CLI は実行ごとに Chrome を起動する。続きのページに select を置き、同じ一覧から選択して図とページを出力する。
const checkImageCli = async () => {
  const fail = (m) => failures.push(`[画像 CLI] ${m}`)
  // -o を省いた書き先は機械で共有するので、同時に走る別の smoke と重ならない名前にする
  const id = `smoke-default-${process.pid}`
  const md = join(dir, `${id}.md`)
  const out = join(tmpdir(), "devview-images", id)
  writeFileSync(md, `# 注文\n\n[続き](${id}.more.md)\n`)
  writeFileSync(join(dir, `${id}.more.md`), "# 注文の詳細\n\n" + readFileSync(selectSource, "utf8"))
  // 実コマンドは --all で通す。個別の書き出しは同じ HTML とブラウザを使い、選択状態は毎回分ける。
  const published = join(dir, "image-source.html")
  const spec = loadDocument(md).spec!
  const render = async (options: Partial<ImageOpts>) => {
    const output: string[] = []
    const code = await exportImages(
      published,
      md,
      spec,
      {
        all: false,
        page: false,
        dark: false,
        orient: "auto",
        log: fail,
        warn: fail,
        ...options,
      },
      true,
      (line) => output.push(line),
      browser,
    )
    if (code) fail("書き出しに失敗")
    return JSON.parse(output.join("\n"))
  }
  const check = (w, path, type, alt) => {
    if (!w || !existsSync(path) || !w.path?.startsWith("/") || !existsSync(w.path) || realpathSync(w.path) !== realpathSync(path))
      return fail(`書いたファイルが見つからないか path が違う(${path}・${w?.path})`)
    const buf = readFileSync(path)
    const got = imgSize(buf)
    if (w.bytes !== buf.length || got.type !== type || w.contentType !== `image/${type}` || w.width !== got.w || w.height !== got.h || got.w < 2 * CAPTURE_MIN || !got.h)
      fail(`画像の形式・寸法・バイト数が実物と合わない(${JSON.stringify(w)}・${got.type} ${got.w}×${got.h} ${buf.length} バイト)`)
    if (!alt || w.title !== alt || w.alt !== alt) fail(`画像の代替テキストが題と違う(${w.alt}・${alt})`)
  }
  try {
    await cli("publish", md, "-o", published)
    const list: Listed[] = await render({ list: true })
    if (list.map((l) => l.item).join(" ") !== "注文 返品 推移" || list.some((l) => l.page !== "more"))
      return fail(`--list に続きのページの項目ごとの図が出ない(${JSON.stringify(list)})`)
    const folder = join(dir, "all-images")
    const all = JSON.parse(await cli("image", md, "--all", "-o", folder, "--json"))
    if (all.length !== list.length || list.some((part) => !all.some((img) => img.name === part.name && img.path === join(folder, basename(part.file)) && existsSync(img.path))))
      fail("--all の出力と --list の一覧が一致しない")
    const pick = list[1]
    if (!pick.target) return fail("選ばれていない項目「返品」の図を指定する target がない")
    const png = join(dir, "return.png")
    const one = await render({ target: pick.target, out: png })
    if (one.length !== 1 || one[0].name !== pick.name) fail(`一覧の target「${pick.target}」で「返品」の図だけを書き出せない`)
    check(one[0], png, "png", pick.title || pick.heading || pick.item)

    const page = await render({ page: true, target: "more" })
    if (page.length !== 1 || page[0].width !== 2 * CAPTURE_MIN) fail(`--page で既定の幅の画像が1枚できない(${JSON.stringify(page)})`)
    check(page[0], join(out, `${id}.more.webp`), "webp", "注文の詳細")
    const section = await render({ page: true, section: "状態", out: join(dir, "section.webp") })
    if (section.length !== 1 || section[0].title !== "状態" || !(section[0].height > 0 && section[0].height < page[0].height))
      fail("--section で続きのページから指定した節だけを切り出せない")
    const nope = await cliAny(["image", md, "--page", "nope"])
    if (!nope.code || !nope.out.includes("ページ「nope」がありません")) fail("存在しないページを指定しても失敗にならない")
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

/**
 * 図の一覧(devview image --list。図を描かずに文書のデータから求める)と、ビューアが描いた図(window.__devviewCapture.list())が、
 * どの文書・ページ・選んで見る部品の項目でも、同じ名前で同じ順に並ぶ。CLI は一覧で選んだ図を、そのページ・項目を開いて画面の番号で撮る
 * (撮る前に名前が合うかを確かめ、食い違えば失敗にする)。図の判定や名前の付け方を lib/figures と doc/Doc.tsx の片方だけ変えるとここで分かる
 */
const checkFigureList = async () => {
  const fail = (m: string) => failures.push(`[図の一覧] ${m}`)
  const listed = async (file: string): Promise<Listed[]> => {
    const out: string[] = []
    const opts = { all: false, page: false, dark: false, orient: "auto", list: true, log: fail, warn: fail } as const
    await exportImages("", file, loadDocument(file).spec!, opts, true, (s) => out.push(s))
    return JSON.parse(out.join("\n"))
  }
  const idle = (page) => until(() => page.evaluate(() => !document.querySelector("[data-capture-busy], .react-flow.invisible")), 10000)
  /** 開いているページの図。最初に描かれた図の後に、一番外の select の項目を順に選んだときにだけ描かれる図を並べる */
  const drawn = async (page) => {
    const now = () => page.evaluate(() => window.__devviewCapture.list().map((p) => ({ name: p.name, pick: p.pick })))
    const names = (await now()).map((p) => p.name)
    const counts: number[] = await page.evaluate(() => window.__devviewCapture.selects())
    for (const [sel, n] of counts.entries()) {
      for (let item = 1; item < n; item++) {
        await page.evaluate(([s, i]) => window.__devviewCapture.choose(s, i), [sel, item])
        await idle(page)
        names.push(...(await now()).filter((p) => p.pick === `${sel}:${item}`).map((p) => p.name))
      }
      if (n > 1) await page.evaluate((s) => window.__devviewCapture.choose(s, 0), sel)
    }
    return names
  }
  /** 一覧の名前は文書の中で重ならないよう -2・-3 を付けてある。画面の名前にも、ページの順に同じ付け方をして比べる */
  const compare = (label: string, want: Listed[], pages: [string, string[]][]) => {
    const used = new Set<string>()
    const unique = (n: string) => {
      let name = n
      for (let k = 2; used.has(name); k++) name = `${n}-${k}`
      used.add(name)
      return name
    }
    const got = pages.flatMap(([pg, names]) => names.map((n) => `${pg}:${unique(n)}`))
    const exp = want.map((l) => `${l.page}:${l.name}`)
    if (got.join("\n") !== exp.join("\n")) fail(`${label}: 画面の図(${got.join("・") || "なし"})と一覧(${exp.join("・") || "なし"})が食い違う`)
  }
  // 見本・テスト用の文書(全部の文書を入れた smoke.html で切り替える)。ページのある文書は、左のページ一覧で移って比べる
  let figures = 0
  await eachDoc("図の一覧", { width: 1440, height: 1000 }, examples, async (f, page) => {
    const want = await listed(f)
    figures += want.length
    const order = [...new Set(["", ...want.map((l) => l.page)])]
    const pages: [string, string[]][] = []
    for (const pg of order) {
      if (pg !== (await page.locator("main article").first().getAttribute("data-page"))) {
        await page.locator(`aside [data-page-link="${pg}"]`).first().click()
        await until(() => page.evaluate((p) => document.querySelector("main article")?.getAttribute("data-page") === p, pg), 10000)
      }
      await idle(page)
      pages.push([pg, await drawn(page)])
    }
    compare(basename(f), want, pages)
    if (order.length > 1) await page.locator('aside [data-page-link=""]').first().click()
  })
  if (figures < 50) fail(`比べた図が少ない(${figures} 点)。文書の切り替えや一覧の読み方を確かめてください`)
  // 見本にない形: 続きのページに選んで見る部品がある文書(項目ごとの図と、ページをまたいだ同じ名前)と、
  // ID の並びの添付の図(view.ids)を本文に置いた文書(添付の図の中にその ID の部品がもう一度並ぶ)
  const id = "figure-list"
  const md = join(dir, `${id}.md`)
  writeFileSync(md, `# 注文\n\n[続き](${id}.more.md)\n\n${readFileSync(selectSource, "utf8")}`)
  writeFileSync(join(dir, `${id}.more.md`), "# 注文の詳細\n\n" + readFileSync(selectSource, "utf8"))
  const view = join(dir, "figure-list-view.json")
  writeFileSync(
    view,
    JSON.stringify({
      feature: { id: "figure-list-view", title: "添付の図" },
      components: [
        { id: "api", name: "API", kind: "worker" },
        { id: "db", name: "DB", kind: "postgres" },
      ],
      connections: [{ from: "api", to: "db", label: "書く" }],
      views: [{ id: "V-1", title: "段階の図", ids: ["api", "db"] }],
    }),
  )
  writeFileSync(view.replace(/\.json$/, ".md"), "## 段階\n\n```devview V-1\n```\n\n## 後の図\n\n```chart\n時刻 | 件数\n09:00 | 1\n09:10 | 3\n```\n")
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" })
  try {
    const page = await ctx.newPage()
    for (const [file, pageIds] of [
      [md, ["", "more"]],
      [view, [""]],
    ] as const) {
      const html = `${basename(file).replace(/\.\w+$/, "")}.html`
      await fixtureHtml(html, file)
      const want = await listed(file)
      const pages: [string, string[]][] = []
      for (const pg of pageIds) {
        await page.goto(base + html + (pg ? `?page=${pg}` : ""))
        await page.locator(`main article[data-page="${pg}"]`).first().waitFor({ timeout: 10000 })
        await idle(page)
        pages.push([pg, await drawn(page)])
      }
      compare(basename(file), want, pages)
    }
    const items = (await listed(md)).filter((l) => l.item).length
    if (items < 4) fail(`選んで見る部品の項目の図が一覧に足りない(${items} 点)`)
    if ((await listed(view)).length < 3) fail("添付の図の中の部品が一覧にない")
    // 図1点の書き出しは、ID のある図をその図だけを描くページ(?only=)で開く。中の部品(添付の図の中の構成図など)も描き、
    // 描けなかった図は文書全体を開き直す。中の部品が空の包みのまま撮られると図が縮むので、文書全体を開く --all の同じ図と名前と寸法で比べる
    for (const file of [view, join(root, "examples/cloudflare-upload.md")]) {
      const html = join(dir, `${basename(file)}.solo.html`)
      await cli("publish", file, "-o", html, "--no-link-icons")
      const spec = loadDocument(file).spec!
      const opts = { all: false, page: false, dark: false, orient: "auto", log: () => {}, warn: fail } as const
      const written = async (o: Partial<ImageOpts>) => {
        const out: string[] = []
        const code = await exportImages(html, file, spec, { ...opts, ...o }, true, (s) => out.push(s), browser)
        return code ? [] : (JSON.parse(out.join("\n")) as { name: string; width: number; height: number }[])
      }
      const size = (w?: { name: string; width: number; height: number }) => w && `${w.name} ${w.width}×${w.height}`
      const all = await written({ all: true, out: join(dir, `${basename(file)}.all`) })
      for (const l of (await listed(file)).filter((x) => x.target && x.ids.length && !x.item)) {
        const [one] = await written({ target: l.target!, out: join(dir, "solo.webp") })
        const whole = all.find((w) => w.name === l.name)
        if (!one || !whole || size(one) !== size(whole)) fail(`図1点の書き出しで「${l.target}」の図が、--all の同じ図と違う(${size(one)}・${size(whole)})`)
      }
    }
  } finally {
    await ctx.close()
  }
}

/**
 * ページ全体の画像: 上のバーの保存のメニューの「ページを画像で保存」で、題から終わりまでの WebP ができる。幅は本文の既定の列の幅の2倍で、上のバー・目次・図の操作のボタンは入らない。
 * 上限(WebP の一辺・canvas の面積)を越える長い文書は、ブロックの境目で何枚かに区切られ(zip で保存)、各枚は上限以下で、図の途中では切れず、
 * 枚の高さの合計がページの高さに合う。
 */
/** ページの長さ(題から本文の終わりまで)と、図の操作のボタンの行の数(写しでは図の操作のボタンを外すので、その行の分だけ画像が短くなる) */
const pageLength = () => {
  const col = document.querySelector("main article").parentElement
  const h = col.querySelector("article").getBoundingClientRect().bottom - col.querySelector(":scope > header").getBoundingClientRect().top
  return { h, rows: document.querySelectorAll("main article [data-part-tools]").length }
}
/** 画像の中身の高さ(余白を除く)がページの長さに合うか。操作のボタンの行(1つ 48px まで)と、区切った所で外す上の余白(1枚 64px まで)の分だけ短くてよい */
const fits = (got, h, rows, slices) => got <= h + 4 && got >= h - 48 * rows - 64 * (slices - 1) - 4
const checkPageImage = async () => {
  const fail = (m) => failures.push(`[ページの画像] ${m}`)
  // 区切りを確かめる長い文書(見出しと段落と、区切りの近くに置いた図)。図は区切りの前後にまたがらないこと
  const doc = join(dir, "longpage")
  mkdirSync(doc, { recursive: true })
  const para = "長い文書の区切りを確かめるための段落です。見出しとブロックの境目で区切り、図や表の途中では切りません。".repeat(4)
  const md = Array.from(
    { length: 16 },
    (_, i) =>
      `## 節 ${i + 1}\n\n${para}\n\n${para}\n\n${i % 4 === 3 ? "```states\n待機 -> 送信中: 送る\n送信中 -> 済み: 成功\n送信中 -> 待機: 失敗\n```\n\n" : ""}### 小見出し ${i + 1}\n\n${para}\n`,
  ).join("\n")
  writeFileSync(join(doc, "longpage.md"), md)
  writeFileSync(join(doc, "longpage.json"), JSON.stringify({ feature: { id: "longpage", title: "長い文書" } }))
  await fixtureHtml("longpage.html", join(doc, "longpage.md"))
  await fixtureHtml("pagecase.html", selectSource)
  const open = async (width, file) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    const page = await ctx.newPage()
    await page.goto(base + file)
    await page.locator("main article").first().waitFor({ timeout: 10000 })
    await until(() => page.evaluate(() => !!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")), 10000)
    return { ctx, page }
  }
  // 短い文書: ボタンで1枚の WebP
  {
    const { ctx, page } = await open(1440, "pagecase.html")
    await page.evaluate(() => window.__devviewCapture.choose(0, 1))
    await page.locator('main [data-select-item="返品"]').first().waitFor({ state: "attached", timeout: 3000 })
    // 保存ボタンで実際に書き出す SVG から、選択中の項目と操作ボタンの有無も調べる。
    const parts = await page.evaluateHandle(() => {
      const seen: string[] = []
      const orig = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = function (n) {
        const s = orig.call(this, n)
        seen.push(s)
        return s
      }
      return seen
    })
    await page.locator("[data-save-menu]").click()
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.locator('[data-save="image"]').click()]).catch(() => [])
    const buf = dl && readFileSync(await dl.path())
    const size = buf && imgSize(buf)
    if (!size || size.type !== "webp" || !dl.suggestedFilename().endsWith(".webp")) fail(`ページを画像で保存しても WebP にならない(${dl?.suggestedFilename()}・${size?.type})`)
    else if (size.w !== 2 * CAPTURE_MIN) fail(`ページの画像の幅 ${size.w}px が、本文の既定の列の幅の2倍(${2 * CAPTURE_MIN}px)でない`)
    // 中身: 題から終わりまでの高さ(本文の列の高さ+余白)に合い、上のバー・目次・操作のボタンは入らない。写しの中身は測り台(iframe)にしかないので、写す元の DOM で見る
    const { h, rows } = await page.evaluate(pageLength)
    if (size && !fits(size.h / 2 - 48, h, rows, 1))
      fail(`ページの画像の高さ ${size.h / 2 - 48}px(余白を除く)が、ページの長さ(${Math.round(h)}px、図の操作のボタンの行 ${rows} つ)と合わない`)
    const svg = await parts.evaluate((seen) => seen.join("\n"))
    if (!svg.includes("返金済み") || svg.includes("支払い済み")) fail("ページの画像が、select で今選んでいる項目(返品)で写らない")
    if (/data-col-handle|aria-label="目次"|<header[^>]*class="[^"]*border-b/.test(svg)) fail("ページの画像に上のバー・目次・列の幅の取っ手が入る")
    if (/data-capture="(copy|save)"|data-expand/.test(svg)) fail("ページの画像に図の操作のボタンが入る")
    if (!svg.includes("選ぶ図")) fail("ページの画像に文書の題が入らない")
    await ctx.close()
  }
  // 長い文書は、実際に分割された各枚の DOM と、同じ出力の寸法を照合する。
  {
    const { ctx, page } = await open(1440, "longpage.html")
    const r = await page.evaluate(async () => {
      let total = 0
      const orig = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = function (n) {
        total += (n as HTMLElement).querySelectorAll?.("[data-block]").length ?? 0
        return orig.call(this, n)
      }
      try {
        const imgs = await window.__devviewCapture.page()
        return { imgs: imgs.map(({ name, w, h, type }) => ({ name, w, h, type })), total, figures: document.querySelectorAll("main article [data-block]").length }
      } finally {
        XMLSerializer.prototype.serializeToString = orig
      }
    })
    if (r.imgs.length < 2) fail(`上限を越える長い文書が区切られない(${r.imgs.length} 枚)`)
    // smoke の Chrome は大きな canvas を描けるので、1枚の上限は WebP の一辺(Safari の面積の上限に合わせて短く区切らない)
    const cap = 16383
    if (process.env.SMOKE_TRACE) console.error(`[ページの画像] longpage ${r.imgs.map((i) => `${i.w}×${i.h}`).join(" ")}`)
    if (r.imgs[0].h <= Math.floor(16777216 / r.imgs[0].w))
      fail(`区切った1枚目が Safari の面積の上限(高さ ${Math.floor(16777216 / r.imgs[0].w)}px)までで区切られ、描ける大きさまで使っていない(${r.imgs.map((i) => i.h).join(", ")})`)
    // 区切った各枚は倍率を下げない(幅が本文の既定の列の幅の2倍のまま)
    for (const i of r.imgs)
      if (i.type !== "image/webp" || i.h > cap || i.w !== 2 * CAPTURE_MIN)
        fail(`区切った ${i.name} が上限(高さ ${cap}px)を越えるか、倍率が下がるか、WebP でない(${i.w}×${i.h}・${i.type})`)
    if (!r.imgs.every((x, k) => x.name === `longpage-${String(k + 1).padStart(2, "0")}`)) fail(`区切った画像の名前が longpage-01… でない(${r.imgs.map((x) => x.name).join(", ")})`)
    // 図の途中で切れていない: 写しの区切りはブロックの境目だけ。各枚の上下の端に図の枠が切れて残らないことを、写しの組み方(区切った各枚の DOM)で確かめる
    const { total } = r
    if (total !== r.figures) fail(`区切った各枚の図の数の合計(${total})が、文書の図の数(${r.figures})と合わない(図が2枚にまたがるか、抜けている)`)
    // 高さの合計: 各枚の上下の余白(24px ずつ)を除いた中身の合計が、ページの長さに合う(区切った所の上の余白を外す分だけ短くなりうる)
    const { h, rows } = await page.evaluate(pageLength)
    const sum = r.imgs.reduce((a, i) => a + i.h / 2 - 48, 0)
    if (!fits(sum, h, rows, r.imgs.length))
      fail(`区切った画像の高さの合計(${Math.round(sum)}px、余白を除く)が、ページの長さ(${Math.round(h)}px、図の操作のボタンの行 ${rows} つ)と合わない`)
    await ctx.close()
  }
}

// 移った先の見せ方(チップ・影響の札・照合の件数・検索の Enter): 本文の箱の上端の近く(120px 以内)に着くか、文書の終わりで送りきって画面に入り、
// 着いた印(data-landed)が付く。図の中の要素なら、図の頭が画面に入る。既存の組のページの終わりで確かめる(ページを増やさない)
// 印の付いた要素(図の中の要素なら図の頭)の上端が本文の箱の上端から 120px 以内か、箱が送りきっていて要素が画面に入っている
const arrivedAt = (page, sel) =>
  until(
    () =>
      page.evaluate((sel) => {
        const el = [...document.querySelectorAll(`main ${sel}`)].find((e) => e.hasAttribute("data-landed"))
        if (!el) return false
        const main = document.querySelector("main")
        const box = main.getBoundingClientRect()
        const anchor = (el.closest(".react-flow") && el.parentElement.closest("section[data-ref], [data-block]")) || el
        const a = anchor.getBoundingClientRect()
        const r = el.getBoundingClientRect()
        const end = main.scrollTop + main.clientHeight >= main.scrollHeight - 2
        return (a.top >= box.top - 1 && a.top <= box.top + 120) || (end && r.top >= box.top && r.top < box.bottom)
      }, sel),
    5000,
  )

/** 文の中のチップ・影響の札・検索(割れない・所属・内部の ID を出さない・Enter で着く)・目次のフォーカスの枠(saga.html の組の終わりで) */
const checkLandingSaga = async (page, fail) => {
  const arrived = (sel) => arrivedAt(page, sel)
  const key = process.platform === "darwin" ? "Meta+k" : "Control+k"
  // 文の中のチップ
  await page
    .locator('main article p button[data-copy="processed_events"]')
    .first()
    .click()
    .catch(() => fail("文の中のチップ processed_events を押せない"))
  if (!(await arrived('[data-ref="processed_events"]'))) fail("文の中のチップで移った先が、画面の上端の近くに着かないか、着いた印がない")
  // チップで飛ぶと、URL の # が飛び先の ID になる(そのまま URL を渡せば同じ所を開ける)
  const chipHash = await page.evaluate(() => decodeURIComponent(location.hash))
  if (chipHash !== "#processed_events") fail(`チップで飛んだ後の URL の # が飛び先の ID にならない(${chipHash})`)
  // 図の影響の札: 複数の ID の札は、押した ID(最後の ID)の影響へ移る
  const multi = page.locator('main [data-block="arch"] .react-flow [data-impacts]').filter({ hasText: "·" }).first()
  if (await multi.count()) {
    await multi.scrollIntoViewIfNeeded()
    const at = await multi.evaluate((el) => {
      const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.includes("·"))
      const id = t.data.split("·").at(-1).trim()
      const i = t.data.lastIndexOf(id)
      const rg = document.createRange()
      rg.setStart(t, i)
      rg.setEnd(t, i + 1)
      const b = rg.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, id }
    })
    await page.mouse.click(at.x, at.y)
    if (!(await arrived(`[data-ref="${at.id}"]`))) fail(`影響の札の ${at.id} を押しても、その影響のカードに着かない`)
  }
  // 検索: 候補の文が一致した語の前後で割れず、所属が添えられ、Enter で移った先に着く
  await page.keyboard.press(key)
  await page.locator("[cmdk-input]").fill("ack 前")
  await until(() => page.evaluate(() => !!document.querySelector("[cmdk-item][data-value^='txt:']")), 2000)
  const hit = await page.evaluate(() => {
    const items = [...document.querySelectorAll("[cmdk-item]")]
    // 強調(mark)の行の箱が、直前の文字と同じ高さにある(別の段に割れていない)
    const split = items
      .filter((it) =>
        [...it.querySelectorAll("mark")].some((m) => {
          const prev = m.previousSibling
          if (!prev || prev.nodeType !== 3 || !(prev as Text).data.trim()) return false
          const rg = document.createRange()
          rg.setStart(prev, (prev as Text).data.length - 1)
          rg.setEnd(prev, (prev as Text).data.length)
          return Math.abs(rg.getBoundingClientRect().top - m.getBoundingClientRect().top) > 4
        }),
      )
      .map((it) => it.textContent)
    const txt = items.find((it) => (it as HTMLElement).dataset.value?.startsWith("txt:"))
    return { split, where: txt?.querySelector("[data-hit-where]")?.textContent ?? "", value: (txt as HTMLElement)?.dataset.value }
  })
  if (hit.split.length) fail(`検索の候補の文が、一致した語の前後で割れる(${hit.split[0]})`)
  if (!hit.where.includes("受け手が処理中に落ちる")) fail(`表のセルの検索の候補に、表の行の1列目が添えられない(${hit.where})`)
  if (hit.value) {
    await page.locator(`[cmdk-item][data-value="${hit.value}"]`).click()
    if (!(await arrived("article td, article p, article li"))) fail("検索の Enter で移った先が、画面の上端の近くに着かないか、着いた印がない")
    // 検索で移った後のフォーカスは、移った先(body に落ちると、Tab が文書の頭からになる)
    const focused = await until(
      () =>
        page.evaluate(() => !!document.activeElement?.closest("main article [data-landed], main article [data-landed] *") || !!document.activeElement?.hasAttribute("data-landed")),
      2000,
    )
    if (!focused) fail(`検索で本文の候補を選んだ後、フォーカスが移った先に行かない(${await page.evaluate(() => document.activeElement?.tagName)})`)
  }
  // 内部の ID のままの値(手順の from・to)は、検索の候補に表示名で出す
  await page.keyboard.press(key)
  await page.locator("[cmdk-input]").fill("dlq")
  await until(() => page.evaluate(() => document.querySelectorAll("[cmdk-item]:not([data-value='act:copy'])").length > 0), 2000)
  const raw = await page.evaluate(() => [...document.querySelectorAll("[cmdk-item] [data-hit-text]")].map((e) => e.textContent.trim()).filter((t) => t.toLowerCase() === "dlq"))
  if (raw.length) fail(`検索の候補に内部の ID がそのまま出る(${raw.join(", ")})`)
  await page.keyboard.press("Escape")
  // Esc で閉じると、開く前にフォーカスのあった所へ戻る
  const chip = page.locator('main article p button[data-copy="processed_events"]').first()
  await chip.focus()
  await page.keyboard.press(key)
  await page.locator("[cmdk-input]").waitFor()
  await page.keyboard.press("Escape")
  const backTo = await until(() => page.evaluate(() => document.activeElement?.getAttribute("data-copy") === "processed_events"), 2000)
  if (!backTo) fail(`検索を Esc で閉じた後、開く前のチップにフォーカスが戻らない(${await page.evaluate(() => document.activeElement?.tagName)})`)
  // 目次をマウスで押した後に、フォーカスの枠が残らない
  const toc = page.locator('nav[aria-label="目次"] a').nth(2)
  if (await toc.count()) {
    await toc.click()
    const ring = await page.evaluate(() => !!document.activeElement?.closest('nav[aria-label="目次"]') && document.activeElement.matches(":focus-visible"))
    if (ring) fail("目次をマウスで押した後に、フォーカスの枠が残る")
  }
  // 飛んだ後にブラウザの「戻る」で飛ぶ前の位置へ戻り、「進む」で飛び先へ戻る(文書から出ない)。最後に確かめる(今までのコードでは文書から出る)
  const top = () => page.evaluate(() => document.querySelector("main").scrollTop)
  const from = page.locator('main article p button[data-copy="processed_events"]').first()
  await from.evaluate((el) => el.scrollIntoView({ block: "end" }))
  const before = await top()
  const url = page.url().split("#")[0]
  await from.click()
  await arrived('[data-ref="processed_events"]')
  const there = await top()
  await page.goBack()
  const backOk = await until(async () => page.url().split("#")[0] === url && Math.abs((await top().catch(() => -1e9)) - before) < 4, 3000)
  if (!backOk) fail(`チップで飛んだ後の「戻る」で、飛ぶ前の位置へ戻らない(${page.url()}・${await top().catch(() => "文書の外")}px・飛ぶ前は ${before}px)`)
  else {
    await page.goForward()
    const fwdOk = await until(async () => Math.abs((await top()) - there) < 4 && (await page.evaluate(() => decodeURIComponent(location.hash))) === "#processed_events", 3000)
    if (!fwdOk) fail(`「戻る」の後の「進む」で、飛び先へ戻らない(${await top()}px・飛び先は ${there}px)`)
  }
}

/**
 * 入れ子のブロックと本文の列の操作(小さな文書を書き出して開く)。
 * - 比較・レビューへの対応の中の文の見出しは目次の項目ではない: 目次の項目と本文の送り先の印(data-heading)が、数・並び・id で1つずつ対応する
 * - 同じカード・前提は、対応の中に書いても文書の中で1回だけ描く(対応の中で先に描いたカードは、後の節ではチップ)
 * - 大きく見る画面・添付の図のモーダルは、開いたときから中身がある(空の画面を挟まない)
 * - 本文の列の取っ手: キーで幅を変え・Enter で既定の幅に戻し、ドラッグが取り消されても終わる(残った幅を保存し、その後の指の動きで幅を変えない)
 * - 窓の幅が 768px をまたいで変わり、スクロールする箱が <main> とページで入れ替わっても、読んでいた段落を画面の真ん中に留める
 */
// 選んで見る(```select): ボタンに今の項目の名前が出て、メニューで選ぶと中身が入れ替わり、選ばれていない項目は描かれない。
// ボタンは上のバーの文書の切り替えと同じ部品(同じクラス・高さ)。チップで選ばれていない項目の中の要素へ移ると、その項目に切り替わって着く。
// ライト・ダークで影がなく、狭い幅でもはみ出さない
const checkSelect = async () => {
  const fail = (m) => failures.push(`[選んで見る] ${m}`)
  for (const [width, scheme] of [
    [1280, "light"],
    [375, "dark"],
  ] as const) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    const at = `${width} ${scheme}`
    await page.goto(base + "select.html")
    const sel = page.locator("main [data-block=select]")
    await sel.waitFor({ timeout: 10000 })
    const button = sel.locator("[data-pick-menu]")
    const state = () =>
      sel.evaluate((x) => ({
        item: x.dataset.selectItem,
        button: x.querySelector("[data-pick-menu]").textContent,
        e2: !!document.querySelector('main [data-ref="E-2"]'),
        f1: !!document.querySelector('main [data-ref="F-1"]'),
        arch: !!x.querySelector('[data-block="arch"]'),
      }))
    let r = await state()
    if (r.item !== "構成" || r.button !== "見本: 構成") fail(`${at}: 最初の項目が既定にならないか、ボタンに今の項目の名前が出ない(${r.item} / ${r.button})`)
    if (r.e2 || r.f1 || !r.arch) fail(`${at}: 選ばれていない項目が描かれているか、選んだ項目が描かれない(${JSON.stringify(r)})`)
    // 上のバーの文書の切り替えと同じ部品(狭い画面では上のバーの文書のボタンは隠れないので、どの幅でも比べる)
    // 影はずらすかぼかすもの(枠線の代わりの 0 0 0 1px の輪は影ではない。layout の確かめと同じ見方)
    const shadowed = (v) =>
      v.split(/,(?![^(]*\))/).some((x) => {
        const m = x.replace(/^.*\)\s*/, "").match(/^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/)
        return m && !/rgba\(.*, 0\)/.test(x) && (+m[1] !== 0 || +m[2] !== 0 || +m[3] !== 0)
      })
    const look = (l) =>
      l.evaluate((b) => ({ cls: b.className, h: Math.round(b.getBoundingClientRect().height), font: getComputedStyle(b).fontSize, shadow: getComputedStyle(b).boxShadow }))
    const top = page.locator("header [data-pick-menu]")
    if (!(await top.count())) fail(`${at}: 上のバーに文書の切り替えのボタンがない(見比べられない)`)
    else {
      const [a, b] = [await look(button), await look(top)]
      if (a.cls !== b.cls || a.font !== b.font || (width > 400 && a.h !== b.h)) fail(`${at}: 選ぶボタンが上のバーの文書のボタンと違う(${JSON.stringify(a)} / ${JSON.stringify(b)})`)
    }
    if (shadowed((await look(button)).shadow)) fail(`${at}: 選ぶボタンに影がある`)
    // メニューで選ぶと中身が入れ替わる。メニューにも影がない
    await button.click()
    const menu = page.locator("[data-slot=dropdown-menu-content]")
    await menu.waitFor()
    const menuShadow = await menu.evaluate((m) => getComputedStyle(m).boxShadow)
    if (shadowed(menuShadow)) fail(`${at}: 選ぶメニューに影がある(${menuShadow})`)
    await page.getByRole("menuitem", { name: "API" }).click()
    await until(async () => (await state()).item === "API", 5000)
    r = await state()
    if (r.item !== "API" || r.button !== "見本: API" || !r.e2 || r.arch) fail(`${at}: メニューで選んでも中身が入れ替わらない(${JSON.stringify(r)})`)
    // API の経路やグラフの読み上げ用の表で文書全体に横スクロールを作らない。
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fail(`${at}: 本文が画面より横に広い`)
    // 画面中央が後続の段落にあるときも、長い項目へ切り替えるときはボタンを動かさない。
    await button.click()
    await page.getByRole("menuitem", { name: "説明" }).click()
    await button.evaluate((b) => {
      const main = b.closest("main")
      const box = main.scrollHeight > main.clientHeight ? main : document.scrollingElement
      box.scrollTop += b.getBoundingClientRect().top - 120
    })
    await settled(page)
    const before = await button.boundingBox()
    await button.click()
    await page.getByRole("menuitem", { name: "API" }).click()
    await settled(page)
    if ((await state()).item !== "API") fail(`${at}: 説明からAPIに戻らない`)
    const after = await button.boundingBox()
    if (Math.abs(after.y - before.y) > 1) fail(`${at}: 切り替えでボタンの位置が動く(${before.y} → ${after.y})`)
    // チップで選ばれていない項目の中の手順図へ移ると、その項目に切り替わって着く
    await page.locator("main article button[data-copy='F-1']").first().click()
    await until(async () => (await state()).f1 && (await page.evaluate(() => !!document.querySelector('main [data-ref="F-1"][data-landed]'))), 8000)
    r = await state()
    if (r.item !== "手順" || !r.f1) fail(`${at}: チップで選ばれていない項目の手順図へ移っても、項目が切り替わらない(${JSON.stringify(r)})`)
    else if (!(await page.evaluate(() => !!document.querySelector('main [data-ref="F-1"][data-landed]')))) fail(`${at}: 切り替えた項目の手順図に着かない`)
    // 狭い幅でもはみ出さない(ボタンの文字は折り返し、項目の中身は本文の列に収まる)
    const over = await sel.evaluate((x) => {
      const col = x.closest("article").getBoundingClientRect()
      return [...x.querySelectorAll("[data-pick-menu], [data-block]")].filter((e) => e.getBoundingClientRect().right > col.right + 1).map((e) => e.dataset.block ?? "button")
    })
    if (over.length) fail(`${at}: 選んで見るが本文の列からはみ出す(${over.join("・")})`)
    await ctx.close()
  }
}

const checkNested = async () => {
  const fail = (m) => failures.push(`[入れ子] ${m}`)
  const src = join(dir, "nested")
  mkdirSync(src)
  const paras = Array.from(
    { length: 60 },
    (_, i) => `段落 ${i + 1}。本文の列の幅を変えても、読んでいた段落が画面の真ん中に留まるかを確かめる文です。少し長めに書き、折り返しの行数が幅で変わるようにします。`,
  ).join("\n\n")
  writeFileSync(
    join(src, "nested.json"),
    JSON.stringify({
      feature: { id: "nested", title: "入れ子" },
      decisions: [{ id: "D-1", title: "判断", why: "理由" }],
      assumptions: ["前提の文"],
      views: [{ id: "V-1", title: "添付の図", ids: ["D-1"] }],
    }),
  )
  writeFileSync(
    join(src, "nested.md"),
    `# 入れ子\n\n## 前の節\n\n添付の図は [[V-1]]。\n\n\`\`\`states\n待機 -> 実行中: 始める\n実行中 -> 待機: 止める\n\`\`\`\n\n## 対応の節\n\n` +
      "````replies\n直した | alice | src/a.ts:1\n> 見出しのある指摘\n### 対応の中の見出し\n答えの文。\n```devview D-1\n```\n```devview assumptions\n```\n````\n\n" +
      // 上の段の前提は、前にある対応の中の前提より後に置く(上の段の前提が、入れ子の中の前提に負けて消えないか)
      `## 後の節\n\n\`\`\`devview assumptions\n\`\`\`\n\n\`\`\`devview D-1\n\`\`\`\n\n${paras}\n`,
  )
  await fixtureHtml("nested.html", join(src, "nested.md"))
  // 前後の比較の中にだけ前提を置いた文書(上の段に置き場所がないので、終わりの前提の節に1回だけ出る)
  writeFileSync(join(src, "compare-only.json"), JSON.stringify({ feature: { id: "compare-only", title: "比較の中の前提" }, assumptions: ["前提の文"] }))
  writeFileSync(join(src, "compare-only.md"), "# 比較の中の前提\n\n````compare 前 | 後\n前の文。\n```devview assumptions\n```\n---\n後の文。\n````\n")
  await fixtureHtml("compare-only.html", join(src, "compare-only.md"))
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "nested.html")
  await page
    .locator("main article [data-reply]")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => fail("レビューへの対応が描かれない"))

  const r = await page.evaluate(() => ({
    title: document.querySelector("header")?.innerText.includes(document.querySelector<HTMLElement>("main h1").innerText),
    hrefs: [...document.querySelectorAll('nav[aria-label="目次"] a')].map((a) => a.getAttribute("href")),
    ids: [...document.querySelectorAll("main article [data-heading]")].map((h) => `#${h.id}`),
    inner: !!document.querySelector("main article [data-reply] h4"),
    cards: document.querySelectorAll('main article [data-ref="D-1"]').length,
    // 対応の中で先に描いたカードは、後の節ではチップにする
    chips: [...document.querySelectorAll("main article [data-drawn-again]")].filter((c) => !c.closest("[data-reply]")).length,
    assumptions: document.querySelectorAll("main article [data-assumptions]").length,
    assumptionsInReply: !!document.querySelector("main article [data-reply] [data-assumptions]"),
  }))
  if (!r.title) fail("1ページの文書の題がヘッダーにない")
  if (!r.inner) fail("レビューへの対応の中の見出しが描かれない")
  if (r.hrefs.join(" ") !== r.ids.join(" ")) fail(`目次の項目と本文の見出しの送り先が1つずつ対応しない(目次: ${r.hrefs.join(" ")} | 本文: ${r.ids.join(" ")})`)
  if (r.cards !== 1 || !r.chips) fail(`対応の中で描いたカードを後の節にも置くと、もう一度描かれる(カード ${r.cards} 枚・チップの行 ${r.chips})`)
  if (r.assumptions !== 1) fail(`前提が ${r.assumptions} か所に描かれる(上の段の置き場所の1か所だけ)`)
  if (r.assumptionsInReply) fail("前提が、上の段の置き場所ではなく、前にあるレビューへの対応の中に描かれる(上の段の前提が消える)")
  {
    const p = await ctx.newPage()
    await p.goto(base + "compare-only.html")
    await p
      .locator("main article [data-assumptions]")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    const c = await p.evaluate(() => ({
      n: document.querySelectorAll("main article [data-assumptions]").length,
      inCompare: !!document.querySelector('main article [data-block="compare"] [data-assumptions]'),
    }))
    if (c.n !== 1 || c.inCompare) fail(`前後の比較の中にだけ置いた前提が、終わりの前提の節に1回だけ出ない(${c.n} か所・比較の中 ${c.inCompare})`)
    await p.close()
  }

  // 開いた直後の中身: 中身を描く箱が文書に入ったとき、もう中身がある
  await page.evaluate(() => {
    window.__empty = []
    new MutationObserver((recs) => {
      for (const rec of recs)
        for (const n of rec.addedNodes) {
          if (!(n instanceof Element)) continue
          for (const b of [n, ...n.querySelectorAll("*")])
            if (b.matches("[data-overlay-scroll], [data-view-body]"))
              window.__empty.push(b.childElementCount === 0 ? (b.getAttribute("data-overlay-scroll") !== null ? "大きく見る画面" : "添付の図のモーダル") : "")
        }
    }).observe(document.body, { childList: true, subtree: true })
  })
  for (const [open, what] of [
    [() => page.locator('main article [data-block="states"] [data-expand]').first().click(), "大きく見る画面"],
    [() => page.locator("main article [data-view-chip]").first().click(), "添付の図のモーダル"],
  ] as const) {
    await open().catch(() => fail(`${what}を開けない`))
    if (!(await until(async () => (await page.evaluate(() => window.__empty.length)) > 0, 3000))) fail(`${what}が開かない`)
    await page.keyboard.press("Escape")
    await until(async () => !(await page.locator("[data-overlay]").count()))
    const empty = await page.evaluate(() => window.__empty.splice(0).filter(Boolean))
    if (empty.length) fail(`${empty[0]}が、開いた直後に中身のない画面を1回出す`)
  }

  // 本文の列の取っ手(キー)
  const col = () =>
    page.evaluate(() => ({
      w: document.querySelector("[data-column]").getBoundingClientRect().width,
      now: Number(document.querySelector("[data-col-handle=left]").getAttribute("aria-valuenow")),
      saved: localStorage.getItem("devview:column"),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    }))
  const handle = page.locator("[data-col-handle=left]")
  await handle.focus()
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-col-handle"))
  if (focused !== "left") fail("本文の列の取っ手にキーボードで移れない")
  else {
    const c0 = await col()
    await page.keyboard.press("ArrowLeft")
    await until(async () => (await col()).w > c0.w + 1, 2000)
    const c1 = await col()
    if (!(c1.w > c0.w + 1) || c1.now !== c0.now + 2 || Number(c1.saved) !== c1.now)
      fail(`取っ手で ← を押しても本文の列が 2rem 広がらない(${Math.round(c0.w)} → ${Math.round(c1.w)}px・${c0.now} → ${c1.now}・保存 ${c1.saved})`)
    await page.keyboard.press("Enter")
    await until(async () => (await col()).now === c0.now, 2000)
    const c2 = await col()
    if (Math.abs(c2.w - c0.w) > 1 || c2.now !== c0.now) fail(`取っ手で Enter を押しても既定の幅に戻らない(${Math.round(c2.w)}px・${c2.now})`)
    await page.setViewportSize({ width: 820, height: 900 })
    if (await handle.isVisible()) fail("狭い画面に幅調整が残る")
    await page.setViewportSize({ width: 1600, height: 900 })
  }

  // 本文の列の取っ手(ドラッグの取り消し): 取り消されたら、そこで終えて今の幅を保存し、その後の指の動きでは幅を変えない
  {
    const b = await handle.boundingBox()
    const x = b.x + b.width / 2
    const y = b.y + 200
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let k = 1; k <= 4; k++) await page.mouse.move(x + 15 * k, y)
    await until(async () => (await col()).w > 0, 500)
    await handle.evaluate((h) => h.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1, pointerType: "mouse" })))
    const cut = await col()
    for (let k = 5; k <= 8; k++) await page.mouse.move(x + 15 * k, y)
    await page.mouse.up()
    const after = await col()
    if (Math.abs(after.w - cut.w) > 1) fail(`ドラッグが取り消された後の指の動きで、本文の列の幅が変わる(${Math.round(cut.w)} → ${Math.round(after.w)}px)`)
    if (!cut.saved || Math.abs(Number(cut.saved) * cut.rem - cut.w) > 2) fail(`ドラッグが取り消されたとき、見えている幅(${Math.round(cut.w)}px)が保存されない(保存 ${cut.saved})`)
    await handle.focus()
    await page.keyboard.press("Enter")
  }

  // 窓の幅を 768px をまたいで変えても、読んでいた段落を真ん中に留める
  {
    const centered = () =>
      page.evaluate(() => {
        const main = document.querySelector("main")
        const page = !/(auto|scroll)/.test(getComputedStyle(main).overflowY)
        const r = page ? { top: 0, height: innerHeight } : main.getBoundingClientRect()
        const cy = r.top + r.height / 2
        const p = [...document.querySelectorAll("main article p")].find((p) => {
          const q = p.getBoundingClientRect()
          return q.top <= cy && cy < q.bottom
        })
        return p?.textContent.match(/段落 \d+/)?.[0] ?? ""
      })
    await page.evaluate(() => {
      const p = [...document.querySelectorAll("main article p")].find((p) => p.textContent.startsWith("段落 30。"))
      p.scrollIntoView({ block: "center" })
    })
    await still(centered, 2000)
    const before = await centered()
    const pos = () => page.evaluate(() => [document.querySelector("main").scrollTop, document.scrollingElement.scrollTop])
    for (const width of [700, 1600]) {
      await page.setViewportSize({ width, height: 900 })
      await still(pos, 2000)
      const now = await centered()
      if (!before || now !== before) fail(`窓の幅を ${width}px に変えると、真ん中で読んでいた段落(${before || "なし"})が ${now || "なし"} にずれる`)
    }
  }
  await page.setViewportSize({ width: 375, height: 650 })
  await page.getByRole("button", { name: "メニューを開く" }).click()
  await page.locator("dialog nav a").filter({ hasText: "後の節" }).click()
  const visible = await page.evaluate(() => {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)))?.getBoundingClientRect()
    return target && target.top >= document.querySelector("header").getBoundingClientRect().bottom && target.bottom <= innerHeight
  })
  if (!visible) fail("狭い画面で目次から移動した見出しがヘッダーの下に見えない")
  await ctx.close()
}

/**
 * 文書に貼った画像(カタログのスクリーンショットの節): 埋め込んだ data URI で描き、説明が読み上げとキャプションの両方にある
 * (表のセルの画像はキャプションを出さず、説明は読み上げ(alt と押す所の名前)にだけ使う。何の画面かは列の見出しが示す)。
 * 幅と高さは読み込む前から決まり、本文や比較の片側の幅に収め、拡大しない。押すと大きく見る画面で、描く大きさのまま開く
 */
const checkScreenshot = async (page) => {
  const fail = (m) => failures.push(`[スクリーンショット] ${m}`)
  // 開いた直後(幅を変える前)の吹き出しの形
  await page.evaluate(() => document.fonts.ready)
  await still(
    () => page.evaluate(() => [...document.querySelectorAll("main [data-image-notes] [data-image-notes-shape] path")].map((e) => JSON.stringify(e.getBoundingClientRect())).join()),
    2000,
  )
  for (const m of await bubbleShapeFaults(page)) fail(m)
  const shots = await page.locator("main article [data-image]").evaluateAll((fs) =>
    fs.map((f) => {
      const img = f.querySelector("img")
      const box = (f.closest("[data-side]") ?? f.closest("article")).getBoundingClientRect()
      return {
        alt: img.alt,
        cell: f.hasAttribute("data-cell-image"),
        label: f.querySelector("button")?.getAttribute("aria-label") ?? "",
        cap: f.querySelector("figcaption")?.textContent ?? "",
        data: img.getAttribute("src").startsWith("data:image/"),
        w: Number(img.getAttribute("width")),
        h: Number(img.getAttribute("height")),
        shown: img.getBoundingClientRect().width,
        room: box.width,
        side: !!f.closest("[data-side]"),
      }
    }),
  )
  if (shots.length < 3) return fail(`カタログに画像が3枚(1枚と比較の左右)描かれていない(${shots.length} 枚)`)
  if (!shots.some((x) => x.side)) fail("前後の比較の左右に置いた画像が描かれていない")
  for (const x of shots) {
    if (!x.data) fail(`画像「${x.alt}」が埋め込んだ data URI で描かれていない`)
    if (x.cell ? !x.alt || x.cap || !x.label.includes(x.alt) : !x.alt || x.cap !== x.alt)
      fail(
        x.cell
          ? `表のセルの画像の説明が、読み上げ(alt と押す所の名前)だけに出ていない(alt: ${x.alt} / 名前: ${x.label} / キャプション: ${x.cap})`
          : `画像の説明が読み上げ(alt)とキャプションの両方にない(alt: ${x.alt} / キャプション: ${x.cap})`,
      )
    if (!x.w || !x.h) fail(`画像「${x.alt}」に、読み込む前に場所を決める幅と高さがない`)
    if (x.shown > Math.min(x.w, x.room) + 1) fail(`画像「${x.alt}」が原寸(${x.w}px)か置き場所(${Math.round(x.room)}px)より大きく描かれる(${Math.round(x.shown)}px)`)
  }
  // 大きく見る画面(画像と、注釈付きの画像): ほかの図と同じ拡大縮小の枠に入り、開いたときは全体が見える大きさ(描く大きさを超えない)で枠の真ん中にある。
  // 拡大のボタンで大きくなる。画面の題(読み上げ)は画像の説明
  for (const [sel, what, w0] of [
    ["main article [data-image]:not([data-cell-image])", "画像", shots[0].w],
    ["main article [data-image-notes]", "注釈付きの画像", undefined],
  ]) {
    const fig = page.locator(sel).first()
    if (!(await fig.count())) {
      fail(`${what}が描かれていない(大きく見る画面を確かめられない)`)
      continue
    }
    await fig.scrollIntoViewIfNeeded()
    const alt = await fig.locator("img").first().getAttribute("alt")
    await fig.locator("button").first().click()
    const big = page.locator("[data-overlay] [data-zoom-view] img").first()
    if (!(await until(async () => (await big.count()) > 0 && (await big.evaluate((i) => i.naturalWidth > 0)), 5000))) {
      fail(`${what}を押しても、大きく見る画面の拡大縮小の枠に画像が出ない`)
      await page.keyboard.press("Escape")
      await until(async () => !(await page.locator("[data-overlay]").count()))
      continue
    }
    const read = () =>
      page.evaluate(() => {
        const ov = document.querySelector("[data-overlay]")
        const f = ov.querySelector("[data-zoom-view]").parentElement.getBoundingClientRect()
        // 絵の全体(注釈付きの画像は吹き出しを含む)
        const v = ov.querySelector("[data-zoom-view] > *").getBoundingClientRect()
        const i = ov.querySelector("[data-zoom-view] img").getBoundingClientRect()
        return {
          dx: v.left + v.width / 2 - (f.left + f.width / 2),
          dy: v.top + v.height / 2 - (f.top + f.height / 2),
          inside: v.left >= f.left - 1 && v.top >= f.top - 1 && v.right <= f.right + 1 && v.bottom <= f.bottom + 1,
          w: i.width,
          title: ov.querySelector("[data-slot=dialog-title]")?.textContent ?? "",
        }
      })
    await still(read, 2000)
    const at = await read()
    if (!at.inside || Math.abs(at.dx) > 2 || Math.abs(at.dy) > 2)
      fail(`${what}の大きく見る画面で、開いたときに全体が枠の真ん中にない(ずれ ${Math.round(at.dx)}, ${Math.round(at.dy)}px・枠に入る ${at.inside})`)
    if (w0 && at.w > w0 + 1) fail(`${what}の大きく見る画面で、画像が描く大きさ(${w0}px)より大きく引き伸ばされる(${Math.round(at.w)}px)`)
    if (at.title !== alt) fail(`${what}の大きく見る画面の題が画像の説明でない(${at.title} / ${alt})`)
    await page.locator('[data-overlay] [data-zoom-band] [aria-label="拡大"]').first().click()
    const zoomed = await until(async () => (await read()).w > at.w + 1, 2000)
    if (!zoomed) fail(`${what}の大きく見る画面で、拡大のボタンを押しても画像が大きくならない`)
    await page.keyboard.press("Escape")
    await until(async () => !(await page.locator("[data-overlay]").count()))
  }
}

// 確かめる組。同時に開くページを JOBS 個までにして、1つのブラウザの中で並べる。
// 全部を一度に開くと、レンダラーが CPU を奪い合って1つずつの待ちが延び、負荷の高い機械では読み込みや操作が時間切れになる。
// 組はおおよそ長くかかる順に並べる(長い組が最後に残って、ほかが空いたまま待たないように)。1つの組はなるべく 10 秒前後に収める
// catalog.html は文書が大きく、開くたびに数秒ぶんの CPU を使う。同じ画面の大きさ・テーマで見る確かめは、1つのページを順に使い回す。
// 確かめの間で、開いたオーバーレイを閉じ、送った位置・# ・指を戻して、開いた直後と同じにする(読み込み直さない)
const onCatalog = (viewport, checks) => async () => {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "catalog.html")
  for (const check of checks) {
    await check(page)
    if (await page.locator("[data-overlay]").count()) {
      await page.keyboard.press("Escape")
      await page.locator("[data-overlay]").first().waitFor({ state: "hidden" })
    }
    // 読み取りだけの検査ではマウスの移動や再描画を起こさない。
    if (
      await page.evaluate(() => {
        if (location.hash) history.replaceState(null, "", location.pathname)
        const main = document.querySelector("main")
        if (main?.scrollTop || main?.scrollLeft) main.scrollTo(0, 0)
        return main?.matches(":hover")
      })
    )
      await page.mouse.move(0, 0)
  }
  await ctx.close()
}

/** 図の部品ごとに、Tab で止まる所に同じ動作(同じ読み上げの名前)が2つない(部品カタログの全部の図で) */
const checkFigureStops = async (page) => {
  const fail = (m) => failures.push(`[Tab の止まり] ${m}`)
  await page
    .locator("main .react-flow__node")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  // 配置中の図(見えない間)は縮図と大きく見るボタンが一時的に並ぶので、すべての図の配置が済んでから数える
  await page.waitForFunction(() => !document.querySelector("main [data-capture-busy], main .react-flow.invisible"), undefined, { timeout: 10000 }).catch(() => {})
  // 図1枚(縮図、縮図でなければ部品)の中の止まりの名前が重ならない。縮図そのものが開くボタンなら、同じ部品の大きく見るボタンは止まりにならない
  const dup = await page.evaluate(() =>
    [...document.querySelectorAll("main [data-figure-part]")].flatMap((part) => {
      const stops = [...part.querySelectorAll("a[href], button, [tabindex]")].filter(
        (e) => (e as HTMLElement).tabIndex >= 0 && !(e as HTMLButtonElement).disabled && e.closest("[data-figure-part]") === part && e.getClientRects().length,
      )
      const out = []
      const units = new Map()
      for (const e of stops) {
        const u = e.closest("[data-thumb]") ?? part
        units.set(u, [...(units.get(u) ?? []), e.getAttribute("aria-label") ?? e.textContent.trim()])
      }
      for (const names of units.values()) {
        const twice = [...new Set(names.filter((n, i) => n && names.indexOf(n) !== i))]
        if (twice.length) out.push(`${(part as HTMLElement).dataset.block}: ${twice.join("・")}`)
      }
      if (stops.some((e) => e.matches('[data-thumb][role="button"]')) && stops.some((e) => e.matches("[data-expand]")))
        out.push(`${(part as HTMLElement).dataset.block}: 縮図と大きく見るボタン`)
      return out
    }),
  )
  if (dup.length) fail(`図の Tab の止まりに同じ動作が2つある(${dup.slice(0, 5).join(" / ")})`)
}
// OS のクリップボードはコンテキストをまたいで1つなので、読み書きする組(画像・runbook)は同時に走らせない(互いの中身を読んで落ちる)
let clipboardFree = Promise.resolve()
const withClipboard = (fn) => () => {
  const run = clipboardFree.then(fn)
  clipboardFree = run.catch(() => {})
  return run
}
// 同じ操作を文書数だけ繰り返さず、参照・分岐・障害・差分・貼付画像を持つ文書で通す。
const upload = "examples/cloudflare-upload"
const fixtures = (...names: string[]) => names.map((name) => "scripts/fixtures/" + name)
// 配布する単体 HTML から、見本の操作とソースの参照を行き来できること。
async function checkGuide() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true, reducedMotion: "reduce" })
  try {
    await page.goto(pathToFileURL(join(root, "dist/site/index.html")).href)
    const search = page.getByRole("searchbox")
    await page.locator('main a[href="?part=components"]').first().click()
    // 検索から見本に移動して戻った後も、検索を閉じれば一覧の読んでいた位置に戻る。
    const main = page.locator("main")
    await main.evaluate((el) => (el.scrollTop = 600))
    await search.fill("手順図")
    await page.locator('main a[href="?part=flow"]').click()
    await page.getByRole("button", { name: "手順図を選ぶ" }).click()
    await page.getByRole("menuitem", { name: "分岐", exact: true }).click()
    await page.locator('main [data-ref="F-8"]').first().waitFor()
    await page.goBack()
    if ((await search.inputValue()) !== "手順図") failures.push("[部品ガイド] 戻ると検索語が消える")
    await search.press("Escape")
    if (!(await until(() => main.evaluate((el) => el.scrollTop === 600)))) failures.push("[部品ガイド] 検索を閉じると一覧の位置が変わる")
    // 開いている見本を検索から選んだ場合も、戻る先は直前の検索結果。
    await page.goForward()
    await page.getByRole("button", { name: "手順図を選ぶ" }).waitFor()
    await page.setViewportSize({ width: 390, height: 520 })
    // 余白・フォントで変わるスクロール範囲に収まる位置から検索する。
    const reading = await main.evaluate((el) => {
      el.scrollTop = Math.floor((el.scrollHeight - el.clientHeight) / 2)
      return el.scrollTop
    })
    if (!reading) failures.push("[部品ガイド] 読み位置を検証できない")
    await search.fill("flow")
    await search.press("Enter")
    await page.getByRole("button", { name: "手順図を選ぶ" }).waitFor()
    await page.goBack()
    await page.locator('main a[href="?part=flow"]').waitFor()
    if ((await search.inputValue()) !== "flow") failures.push("[部品ガイド] 同じ部品を選ぶと検索結果に戻れない")
    await search.press("Escape")
    if (!(await until(() => main.evaluate((el, pos) => el.scrollTop === pos, reading)))) failures.push("[部品ガイド] 元の見本の位置を復元できない")
    await page.goForward()
    if (!(await until(() => main.evaluate((el) => el.scrollTop === 0)))) failures.push("[部品ガイド] 同じ見本の履歴で位置を混同している")
    await search.fill("操作デモ")
    await main.locator('a[href="?part=live"]').click()
    const run = main.getByRole("button", { name: "実行", exact: true })
    await run.first().waitFor()
    if (await main.locator("iframe").count()) failures.push("[操作デモ] 実行前にコードが起動した")
    await run.first().click()
    await run.click()
    const react = main.frameLocator('iframe[title="React のプレビュー"]')
    const vue = main.frameLocator('iframe[title="Vue のプレビュー"]')
    await react.getByRole("button", { name: "増やす" }).click()
    await vue.getByRole("slider").press("ArrowRight")
    await react.getByText(/8,640/).waitFor()
    await vue.getByText(/25,920/).waitFor()
    if (await main.locator("iframe").evaluateAll((frames) => frames.some((f) => f.getAttribute("sandbox") !== "allow-scripts"))) failures.push("[操作デモ] 実行枠の権限が異なる")
    // 新しいタブやコピーではクリック処理を経由しない。見本の外へのリンクは href 自体で行き先を示す。
    await page.goto(new URL("?part=inline", page.url()).href)
    await main.getByRole("link", { name: "注記の書き方" }).waitFor()
    const targets = await main.locator("a").evaluateAll((links) => links.map((link) => link.search + link.hash))
    if (!targets.includes("?part=callout") || !targets.includes("?doc=catalog#E-1")) failures.push("[部品ガイド] 文中リンクを別タブで開くと参照先に着かない")
    await page.goto(new URL("?part=flow#F-8", page.url()).href)
    await page.locator('main [data-ref="F-8"]').first().waitFor()
    // 開閉後の最終位置だけでは、前の幅で中央を計算して一瞬逆に動く不具合を見逃す。
    await page.setViewportSize({ width: 1360, height: 880 })
    await main.locator("[data-thumb-scale]").first().waitFor()
    const centered = await page.getByRole("button", { name: "サイドバーを閉じる" }).evaluate(async (button) => {
      const layer = document.querySelector("main [data-thumb-scale]")!
      button.click()
      await new Promise(requestAnimationFrame)
      const box = layer.parentElement!.getBoundingClientRect()
      const fig = layer.getBoundingClientRect()
      return layer.isConnected && Math.abs(fig.left + fig.width / 2 - box.left - box.width / 2) <= 1
    })
    if (!centered) failures.push("[部品ガイド] サイドバーの開閉直後に手順図が中央からずれる")
    await page.goto(new URL("?part=md-table", page.url()).href)
    await main.locator("table colgroup").first().waitFor({ state: "attached" })
    const overflow = await page.getByRole("button", { name: "サイドバーを開く" }).evaluate(async (button) => {
      button.click()
      await new Promise(requestAnimationFrame)
      return [...document.querySelectorAll("main table")].some((table) => {
        const frame = table.parentElement!
        return frame.scrollWidth > frame.clientWidth
      })
    })
    if (overflow) failures.push("[部品ガイド] サイドバーを開いた直後に比較表が横にはみ出す")
  } finally {
    await page.close()
  }
}

type SmokeJob = [string, () => Promise<unknown>, (() => Promise<unknown>)?]
const allJobs: SmokeJob[] = [
  // 準備が済んだ組のうち、操作の多いものを先にする。短い組を最後に残し、待ち時間を分散する。
  // 日常確認のプレビュー遷移と保存反映は、ページと serve の操作に含める。
  ["serve", checkServe, browserReady],
  ["ページ", () => checkPages({ browser, base, dir, root, failures, until, cliAny }), browserReady],
  ["画像 CLI", checkImageCli, browserReady],
  ["図の一覧", checkFigureList, smokeHtml],
  ["ページの画像", checkPageImage, browserReady],
  ["バッチ画像", checkRender, browserReady],
  ["部品ガイド", checkGuide, browserReady],
  // カタログは同じ幅の検査でページを共有する。
  [
    "部品カタログ",
    onCatalog({ width: 1280, height: 900 }, [
      checkFigureStops,
      checkMetrics,
      checkLayout,
      checkScreenshot,
      checkErLayout,
      checkWaterfall,
      (p) => checkFigures({ failures, until }, 1280, p),
      checkWriter,
      (p) => checkLanes(1280, p),
      checkThreshold,
      (p) => checkDataParts({ failures, until }, p),
      // 操作を伴わない読み取りの間は状態を戻さない。検査ごとのマウス移動とレイアウト再計算を避ける。
      async (page) => {
        for (const read of [
          checkCardHeads,
          checkFieldTables,
          checkRuledTables,
          checkCompareCode,
          checkErrorRows,
          checkRoutes,
          checkTableCards,
          checkLineCharts,
          checkPieLeaders,
          checkChartHeads,
          checkNumUnits,
        ])
          await read({ failures }, page)
      },
      // 幅の必要な図や表は部品の中だけで横に送る。文字を大きくしても文書全体を横に送らせない。
      async (page) => {
        await page.setViewportSize({ width: 320, height: 844 })
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "150%"
        })
        // サイズが変わった直後は ResizeObserver で図を描き直す前の幅が残る。
        if (!(await until(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))))
          failures.push("[部品カタログ] 文字を大きくすると文書が画面の幅を超える")
      },
    ]),
    catalogHtml,
  ],
  ["文書と手順", () => checkFrame("top", null, "light", [upload, ...fixtures("ratelimit", "incident")]), smokeHtml],
  ["選んで見る", checkSelect],
  ["HTML で保存", () => checkHtmlSave({ browser, base, dir, root, failures, until, cliAny }), smokeHtml],
  ["orient", checkOrient],
  ["runbook", withClipboard(checkRunbook)],
  ["広い画面", () => checkWidth(1920), smokeHtml],
  ["差分と画像", () => checkFrame("top", null, "light", fixtures("diff", "diff-fit", "screenshot")), smokeHtml],
  ...(["frame(same-origin)", "frame(opaque)"] as const).map((name): SmokeJob => [
    name,
    () => checkFrame(name, frames[name], name === "frame(opaque)" ? "light" : "dark", [upload, ...fixtures("screenshot")]),
    smokeHtml,
  ]),
  [
    "構成図",
    () =>
      eachDoc(
        "arch-fit",
        { width: 1440, height: 1000 },
        [upload, "examples/devview", ...fixtures("dataplatform", "arch-text", "hub", "saga-bus")].map((f) => join(root, f + ".json")),
        (f, page) => checkArchFit([f, 1440, 1000], page),
      ),
    smokeHtml,
  ],
  ["画像", withClipboard(checkCapture), browserReady],
  ["クラス図", () => checkBoxDiagrams([800, "dark"]), smokeHtml],
  ["リンクのアイコン", () => checkLinkIcons({ browser, base, dir, failures, cliAny }), browserReady],
  ["分岐の吹き出し", () => checkFlowRoom(["authz.html", 800, 900]), smokeHtml],
  ["図外の吹き出し", () => checkFlowRoom(["flow-room.html", 760, 900]), smokeHtml],
  ["saga", checkSaga, smokeHtml],
  ["文字", () => checkText("text.html", [1920, 1.5]), smokeHtml],
  ["目次と本文幅", () => checkWidth(1280), smokeHtml],
  ["アイコン", () => checkArch(["icon.html", 1440])],
  ["クラウド", () => checkArch(["cloudicon.html", 800])],
  ["手順と吹き出し", checkFlowLayout, smokeHtml],
  ["views", checkViews, smokeHtml],
  ["入れ子", checkNested, browserReady],
  ["その場の手順図", () => checkInlineFlow({ browser, base, dir, root, failures, until, cliAny }), browserReady],
  ["試算と数式", () => checkCalc({ browser, dir, failures, until, cliAny }), browserReady],
  ["極端なデータ", () => checkExtremeData({ browser, base, failures })],
  ["gateway", () => checkGateway(800), smokeHtml],
  ["グラフ", () => checkChart([1920, 2]), smokeHtml],
  ["印刷", checkPrint, smokeHtml],
  ["flow-continue", checkFlowContinue, smokeHtml],
]
{
  const jobs = filter ? allJobs.filter(([name]) => filter.test(name)) : allJobs
  if (!jobs.length) failures.push(`SMOKE_ONLY に一致する検査がありません (${process.env.SMOKE_ONLY})`)
  console.log(`ブラウザ検査 ${jobs.length} 組、最大 ${JOBS} 並列`)
  // 前提の書き出しを待つ間は、ほかの組に枠を譲る。
  await Promise.all(
    jobs.map(async ([label, fn, ready = prep], index) => {
      await ready()
      await schedule(() => timed(label, fn), index + 1)
    }),
  )
  // 全体で一度は描いたことを確かめる集計。個別実行では選ばなかった組の見本は現れない。
  if (jobs.length === allJobs.length) checkCoverage()
}

function checkCoverage() {
  if (!fitSeen.oneSided) failures.push("[diff] 追加だけ・削除だけの差分が見つからない(全幅での表示を確かめられていない)")
  if (!diffSeen.more) failures.push("[diff] 折り返さない表示で横にはみ出している差分の枠が見つからない(端で切れた行に何も重ならないことを確かめられていない)")
  if (!fitSeen.doc) failures.push("[diff] 最初の表示の差分の見出しが見つからない(境目と行の頭を確かめられていない)")
  if (!fitSeen.wrapped) failures.push("[diff] 折り返す表示の差分の見出しが見つからない(はみ出さないこと・左右の行の高さ・続きの字下げを確かめられていない)")
  for (const [k, what] of Object.entries({
    drawnAgain: "前に描いたカードへのチップ",
    count: "再生前の手順図の「N手順」",
    must: "手順図の線のラベルの must の印",
    steps: "再生していない手順図の手順のラベル",
    loop: "自分自身への手順のループ",
    down: "障害の部品の札",
    degraded: "劣化の部品の札",
    legend: "構成図の凡例",
    replaced: "削除した部品の置き換え先の札",
    tip: "構成図の部品の説明の吹き出し",
    "review-legend": "実装レビューの印(設計と違う・未実装)のある構成図",
  }))
    if (!seen.has(k)) failures.push(`[部品] ${what}がどの文書にも出てこず、確かめられなかった`)
}

await browser.close()
await server.stop(true)

if (failures.length) {
  console.error(`✗ スモークテストで ${failures.length} 件の失敗`)
  for (const f of [...new Set(failures)].slice(0, 40)) console.error("  " + f)
  process.exit(1)
}
console.log("✓ ブラウザ操作・描画と CLI の検査が通りました")
