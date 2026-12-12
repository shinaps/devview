// 書き出した HTML を実際のブラウザで開き、すべての文書・部品・要素・コードの場所を触って、描画の失敗がないかを確かめる。
// アーティファクトのような埋め込みの枠(同一オリジンあり/なし)でも同じことをする。
// pnpm smoke で動く。Chrome は DEVVIEW_CHROME、なければインストール済みの Chrome、Playwright のキャッシュの順に探す。
// push 前は verify --extended、リリース時は verify --full。
// - 時間はほぼ CPU(ページを開くたびのビューア約 3MB の読み込みと図の配置)。確かめは同じ HTML・画面の大きさで開いている組に足し、文書ごとの確かめは smoke.html の中で切り替える(eachDoc)
// - 埋め込みの枠や、同じ確かめを別の幅・テーマで繰り返す組は full(組) の印を付け、全部の確かめだけで走らせる(速い確かめは外した組の名前を終わりに出す)
// - 固定の時間で待たない(waitForTimeout)。until / still で条件を見る。再生などの時間は ctx.clock で早送りする
// - 組は前回の時間の長い順に始まる。SMOKE_TIME=1 で組ごとの時間と、時間切れまで待った until が出る
import { execFile, execFileSync, spawn } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { availableParallelism, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { crc32, gzipSync } from "node:zlib"
import { labelOnly } from "../packages/viewer/src/lib/flowPlayback.ts"
import { launch } from "./chrome.ts"
import {
  allBlocks,
  chartAxisKind,
  chartTimes,
  docBodyProse,
  docImages,
  docProse,
  embedGroups,
  flowScenes,
  ganttSchedule,
  ganttShown,
  gitCommits,
  hubIds,
  Kind,
  limitSeries,
  metricTrend,
  parseDoc,
  QUADRANT_GONE,
  quantity,
  removedPart,
  Spec,
  timelineTimes,
  unitMismatch,
  validate,
  viewTables,
  waterfallBars,
} from "../packages/schema/src/index.ts"
import { grammarsFor } from "../packages/cli/src/highlight.ts"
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
  let plain = 0
  let wrapped = 0
  let oneSided = 0
  for (const d of root.querySelectorAll("[data-split-diff]")) {
    const where = d.closest("[data-copy]")?.dataset.copy ?? ""
    if (!d.clientWidth) continue
    // 折り返す表示は行に data-diff-side、折り返さない表示は片側の枠に data-diff-pane を持つ
    const lines = (side) => d.querySelectorAll(`[data-diff-side="${side}"][data-line], [data-diff-pane="${side}"] [data-line]`).length
    if (!lines("left") || !lines("right")) oneSided++
    for (const h of d.querySelectorAll("[data-diff-hunk]")) {
      const box = h.getBoundingClientRect()
      const mid = box.left + box.width / 2
      if (h.scrollWidth > h.clientWidth + 1) out.push(`${where}: 差分の見出しごと横にはみ出す`)
      if (!h.matches("[data-wrapped]")) {
        plain++
        const panes = [...h.querySelectorAll("[data-diff-pane]")]
        if (panes.length !== 2) {
          out.push(`${where}: 折り返さない表示の差分が左右に並ばない`)
          continue
        }
        // 境目(右の枠の、区切りの線を持つ親の左の縁)が真ん中にある
        const edge = panes[1].parentElement.getBoundingClientRect().left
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
      if (!firstRight || Math.abs(firstRight.getBoundingClientRect().left - mid) > 1)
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
      if (lt.length !== rt.length || lt.some((t, i) => Math.abs(t - rt[i]) > 1)) out.push(`${where}: 折り返した差分で、左右の行の頭の高さが揃わない`)
    }
  }
  return { out, plain, wrapped, oneSided }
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

// 構成図の最初の見え方(枠に全部入る・左右の真ん中・札・凡例・置き換え先・説明の吹き出し)は、部品のある材料すべてで見る。
// 材料を足しても見落とさないよう、examples と fixtures から集める
// hub(線が2つの部品に集まる構成図)も見る。集まる線は札にまとめる(lib/hubs.ts)ので、列の中でも2列に並ぶ
const fitFiles = examples.filter((f) => JSON.parse(readFileSync(f, "utf8")).components?.length)
// 構成図の並び(入口から呼ばれる側が上・兄弟の地域が横に並ぶ・大きく見る画面でも同じ並び)を確かめる材料。単独でも書き出す
const orderFiles = ["scripts/fixtures/recsys", "scripts/fixtures/ratelimit"]
// 構成図の箱の文字・線と見出し・影響の ID を確かめる構成
const archFiles = [
  "scripts/fixtures/arch-text",
  "scripts/fixtures/wide",
  "scripts/fixtures/dense",
  "scripts/fixtures/migration",
  "scripts/fixtures/gateway",
  "scripts/fixtures/incident",
  "scripts/fixtures/sso",
  "examples/infra-multicloud",
  "examples/cloudflare-upload",
  "examples/devview",
]
// checkArchFit・checkArch は、材料ごとに書き出した HTML を開き直さず、全部の文書を入れた smoke.html の中で文書を切り替えて見る
// (ページを開くたびにビューア(約 3MB)を読み込み直すのが重い。切り替えた直後の見え方は、開き直したときと同じ)。
// checkArch のうち、checkArchFit と同じ画面の大きさ(800 × 1000)のものは、そのページで続けて行う
const archDocs = ["scripts/fixtures/text", ...archFiles]
const archShared = new Set(archDocs.filter((f) => fitFiles.includes(join(root, `${f}.json`))).map((f) => `${f.split("/").pop()}.html`))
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
/** smoke.html を画面の大きさ viewport で開き、files(.json)の文書のうち part 番目の組の分を順に切り替えて check(file, page) を行う */
const eachDoc = async (label, viewport, files, part, parts, check) => {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "smoke.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  for (const [i, f] of files.entries()) {
    if (i % parts !== part) continue
    const t = performance.now()
    const ok = await switchDoc(page, docId(f)).then(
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
const browserReady = launch()
const smokeHtml = cli("publish", ...examples, "-o", html).then((out) => process.stdout.write(out))
const prep = Promise.all([
  smokeHtml,
  // 表現のキーと名前(利用者が「これで表現して」と頼む呼び名): キーは一意で小文字の kebab-case(描く部品が違うものだけ。変わり種のキーの / や名前の括弧は作らない)、
  // 名前も一意で、手引きの早見表にすべてのキーと名前の組がある(キーか名前から書き方を引けないと、頼まれても書けない)
  (async () => {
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
  })(),
  (async () => {
    const skill = readFileSync(join(root, ".claude/skills/devview/data.md"), "utf8")
    const tpl = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]).find((b) => b.includes('"components"'))
    writeFileSync(join(dir, "template.json"), tpl)
    await cli("check", join(dir, "template.json"))
  })(),
  // 文字の折れ・重なり・切れを確かめる文書だけの書き出し(最初に開く文書にする)
  cli("publish", join(root, "scripts/fixtures/text.json"), "-o", join(dir, "text.html")),
  // check の成功の行に、地の文(型の目安と比べる)と全体(上限と比べる)の字数が出る
  (async () => {
    const f = join(dir, "prose.md")
    writeFileSync(f, "# 題\n\nあいう えお `ls`\n\n- [ ] か\n\n> [!NOTE]\n> き\n\n| a |\n|---|\n\n```sh\nls\n```\n")
    const out = await cli("check", f)
    if (!out.includes("地の文 5字・全体 31字(上限 2500)")) failures.push(`[check] 成功の行に地の文と全体の字数が出ない(${out.trim()})`)
  })(),
  // outline: レビューする側のための事実の一覧。節ごとの見出しと部品のキー・行・地の文の字数、地の文を挟んでも続く同じ部品、check の結果を出す
  (async () => {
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
  })(),
  // スキルのフォルダはどれも install.sh がユーザーのスキルにリンクする(足したスキルがほかのリポジトリで使えないままにならない)。
  // devview-review の手引き(核・型・書き方・データ)・カタログは devview のフォルダへのリンクで読むので、リンク先があることも見る
  (async () => {
    const install = readFileSync(join(root, "scripts/install.sh"), "utf8")
    for (const name of readdirSync(join(root, ".claude/skills")))
      if (!install.includes(`link .claude/skills/${name} "$skills_dir/${name}"`)) failures.push(`[install] scripts/install.sh が .claude/skills/${name} をリンクしない`)
    for (const f of ["devview.md", "syntax.md", "data.md", "data-sections.md", "types", "catalog.md"])
      if (!existsSync(join(root, ".claude/skills/devview-review", f))) failures.push(`[install] .claude/skills/devview-review/${f} のリンク先がない`)
  })(),
  // データの feature.title が文書の「# 題」を置き換えるときは知らせる。題の行を外しても、check の行の番号は .md の行の番号のまま
  (async () => {
    writeFileSync(join(dir, "titled.json"), JSON.stringify({ feature: { id: "titled", title: "データの題" } }))
    writeFileSync(join(dir, "titled.md"), "# 文書の題\n\n```chart waterfall\n項目 | 値\n開始 | 10\n増 | 5\n合計 | 10\n```\n")
    const out = await cli("check", join(dir, "titled.json"))
    if (!out.includes("「# 文書の題」は出ません")) failures.push(`[check] feature.title が文書の題を置き換えるのを知らせない(${out.trim()})`)
    if (!out.includes("文書 6 行目")) failures.push(`[check] 題の行を外した文書で、check の行の番号が .md の行とずれる(${out.trim()})`)
  })(),
  // 例の文書(エージェントがまねる型)は、読み手に決めてほしいこと(ask のある注目点と未決事項)を全部「決めてほしいこと」の節に置き、
  // 結論からは ID で指すだけにする(期限のある未決事項が文書の終わりに埋もれたり、ask の文を結論で書き写したりしない)
  (async () => {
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
        if (!pointed.has(x.id)) failures.push(`[examples] ${name} の ${x.id}(決めてほしいこと)を結論から指していない`)
        const said = (x.ask ?? x.text).replace(/[。?？]$/, "")
        if (conclusion.includes(said.slice(0, 12))) failures.push(`[examples] ${name} の結論が ${x.id} の決めてほしいことを書き写している`)
      }
    }
  })(),
  // 部品カタログ: 書き出せる(parts.md の書き方と、書き出す描かれ方だけの文書が check を通る)
  // 選んで見るの項目は全部並べて書き出す(見本の描かれ方の確かめは、選ばれていない項目も見る)。選んで見るそのものは、ほどかない catalog-select.html で確かめる
  run("pnpm", ["catalog", "--flat", "-o", join(dir, "catalog.html")], { cwd: root }),
  // 選んで見る(select)の確かめの文書: 写真のアップロードのデータに、構成図・API・手順図を選んで見る文書を書き、ほかの文書と一緒に書き出す(上のバーの文書の切り替えのボタンと見比べる)
  (async () => {
    copyFileSync(join(root, "examples/cloudflare-upload.json"), join(dir, "select.json"))
    writeFileSync(
      join(dir, "select.md"),
      "# 選んで見る\n\n[[E-2]] と [[F-1]] を見る。\n\n````select 見本\n--- 構成\n```devview components\n```\n--- API\n```devview E-2\n```\n--- 手順\n```devview F-1\n```\n````\n",
    )
    await cli("publish", join(dir, "select.json"), join(root, "examples/devview.json"), "-o", join(dir, "select.html"))
  })(),
  // 書き出しの中身: 参照するファイルの中身は入れない(本物の .env も)。参照するファイルの言語の文法だけが入る。
  // .env は利用者のグローバルの git ignore で無視されがちなので、リポジトリに置かずここで作る
  (async () => {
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
  })(),
  // 文書の画像: どの誤りも公開を止めるエラーにする(画像の抜けた文書を見せず、文書のフォルダの外・外の URL は読まない)
  (async () => {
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
  })(),
  // 部品のアイコン(icon): データの JSON からの相対パスの画像を data URL にして入れる。ない画像は知らせて外す
  (async () => {
    const repo = join(dir, "iconcase")
    mkdirSync(repo)
    writeFileSync(join(repo, "run.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#4285f4"/></svg>')
    const spec = JSON.parse(readFileSync(join(root, "examples/infra-multicloud.json"), "utf8"))
    spec.components.find((c) => c.id === "api").icon = "run.svg"
    spec.components.find((c) => c.id === "db").icon = "missing.svg"
    writeFileSync(join(repo, "infra.json"), JSON.stringify(spec))
    const out = await cli("check", join(repo, "infra.json"))
    if (!out.includes("missing.svg")) failures.push("[icon] ない画像のアイコンを check が知らせない")
    await cli("publish", join(repo, "infra.json"), "-o", join(dir, "icon.html"))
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
  })(),
  // 部品の icon がデータのフォルダの外(..・絶対パス・外を指すリンク)を指したら、エラーにして公開を止め、外のファイルを読まない。
  // 段階に添付する図(views)の部品の icon も同じく埋め込み、その service の公式アイコンも入れる。その場で書いた構成図の icon は埋め込めないので知らせる
  (async () => {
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
  })(),
  // CLI の入口: ない・読めない・フォルダの引数、値のない引数、書けない出力先は、スタックトレースではなく直し方の文で止める。
  // 1つのファイルが読めなくても、check は残りを確かめる
  (async () => {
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
  })(),
  // serve: --port 0 は実際の番号を出す。別のホスト名からの読み込みは断る(ポートは問わない)。
  // 続けて別のファイルを保存しても両方を知らせ、消したファイルも知らせる
  (async () => {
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
      await until(async () => events.includes("connected"))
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
  })(),
  // serve に文書のファイルを渡すと、その文書(と同じ名前の .json)だけを一覧にし、その文書を選んだ URL を出す。
  // 見張るのもその文書と、使う icon だけ(隣の文書・下のフォルダの文書の保存は知らせない)
  (async () => {
    const live = join(dir, "serve-file")
    mkdirSync(join(live, "icons"), { recursive: true })
    mkdirSync(join(live, "sub"))
    writeFileSync(join(live, "a.md"), "# A\n\n本文\n")
    writeFileSync(join(live, "b.md"), "# B\n\n本文\n")
    writeFileSync(join(live, "icons/i.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>')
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
      await until(async () => events.includes("connected"))
      const seen = (file) => events.split("\n\n").filter((e) => e.includes(`"file":"${file}"`)).length
      writeFileSync(join(live, "a.md"), "# A2\n")
      writeFileSync(join(live, "sub/c.md"), "# C\n")
      writeFileSync(join(live, "b.md"), "# B2\n")
      if (!(await until(async () => seen("b.json") >= 1))) failures.push("[serve-file] 渡した文書を保存しても知らせない")
      const before = seen("b.json")
      writeFileSync(join(live, "icons/i.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>')
      if (!(await until(async () => seen("b.json") > before))) failures.push("[serve-file] 文書が使う icon の画像を保存し直しても知らせない")
      if (seen("a.md") || seen("c.md")) failures.push(`[serve-file] 渡していない文書の保存も知らせる(${events.replace(/\n+/g, " ")})`)
      es.destroy()
    } finally {
      proc.kill()
    }
  })(),
  // devview icons: 配布ページで同意を求める提供元(Azure)は、利用者が --accept で同意したときだけ取る。同意の要らない AWS はそのまま取る。
  // ネットにはつながず、fixtures の SVG を各社の zip と同じ名前で入れた小さな zip を DEVVIEW_ICON_ZIPS から読ませる
  (async () => {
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
    const [out] = await Promise.all([icons(plain), icons(agreed, "--accept", "azure")])
    if (!existsSync(join(plain, "aws/lambda.svg"))) failures.push("[icons] 同意の要らない AWS のアイコンを取得していない")
    if (existsSync(join(plain, "azure/functions.svg"))) failures.push("[icons] 同意していないのに Azure のアイコンを取得している")
    if (!out.includes("devview icons --accept azure")) failures.push("[icons] Azure を飛ばしたときに、同意の仕方(--accept azure)を案内していない")
    if (!existsSync(join(agreed, "azure/functions.svg"))) failures.push("[icons] --accept azure で同意しても Azure のアイコンを取得しない")
  })(),
  // アイコン集(Iconify の logos・simple-icons): 公式アイコンのないサービスをロゴで描く。使う順は 公式 → アイコン集 → 種類のアイコン。
  // 埋め込みは fixtures のキャッシュ(iconify/ の下)で、取得は手で作った小さな tarball で、ネットにつながずに確かめる
  (async () => {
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
  })(),
  // orderFiles(ratelimit・recsys)は下で同じ名前に書き出すので、ここでは書き出さない(同じファイルに2回同時に書かない)
  // 構成図の材料のうち、ほかの確かめ(gateway・migration・sso)が単独で開くもの。箱の文字・最初の見え方は smoke.html の中で見る
  ...["gateway", "migration", "sso"].map((f) => cli("publish", join(root, `scripts/fixtures/${f}.json`), "-o", join(dir, `${f}.html`))),
  // 狭い枠で大きな吹き出し(分岐の場面)を出す手順図。吹き出しが図の中の文字を隠さないか(置けなければ図の枠の下に出すか)を見る
  cli("publish", join(root, "scripts/fixtures/flow-room.md"), "-o", join(dir, "flow-room.html")),
  // 未決事項・目次・実装レビューの要約・列の名前の変更を確かめる文書は、単独でも書き出す(文書の切り替えの並びに頼らずに開くため)
  cli("publish", join(root, "scripts/fixtures/decide-review.json"), "-o", join(dir, "decide.html")),
  // 目次の幅・段・今の位置を確かめる文書(D1 の見出しの並び)
  cli("publish", join(root, "scripts/fixtures/toc.md"), "-o", join(dir, "toc.html")),
  // 判断・確認の部品の極端なデータ(長い ID・長い名前・値のない項目・戻せない影響・コードのある注目点)
  cli("publish", join(root, "scripts/fixtures/judge.json"), "-o", join(dir, "judge.html")),
  cli("publish", join(root, "scripts/fixtures/warehouse.json"), "-o", join(dir, "warehouse.html")),
  // 参照先を変えた外部キーと、削除する外部キーのある ER 図
  cli("publish", join(root, "scripts/fixtures/er-moved.json"), "-o", join(dir, "er-moved.html")),
  // 段階に添付した図(手順・部品・表のチップの印と全画面のモーダル)を確かめる文書も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/staged-er.json"), "-o", join(dir, "staged-er.html")),
  // 1つのテーブルに2つのテーブルがつながり、行の高さを揃えれば線を直線で引ける ER 図
  cli("publish", join(root, "scripts/fixtures/er-straight.json"), "-o", join(dir, "er-straight.html")),
  // 手続き型の API・前提の置き場所・IMPORTANT の囲みを確かめる文書も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/procedure.json"), "-o", join(dir, "procedure.html")),
  // 手順の分岐・must のラベル・吹き出し・大きく見る画面の手順図を確かめる文書(レート制限・推薦の ML 基盤)も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/ratelimit.json"), "-o", join(dir, "ratelimit.html")),
  cli("publish", join(root, "scripts/fixtures/recsys.json"), "-o", join(dir, "recsys.html")),
  // ほぼ全部の部品が2つの部品(地図・正本)につながり、列の幅では細く縦に長くなる構成図。大きく見る画面の横と、縮めたときの組み替えを確かめる
  // 大きく見る画面の横と縮めたときの組み替えは、線をまとめない(hub: false)写しで見る。まとめると線が減って横の図が短くならず、
  // 線の多い図を横にしたときの確かめにならないため
  (async () => {
    const hub = JSON.parse(readFileSync(join(root, "scripts/fixtures/hub.json"), "utf8"))
    for (const c of hub.components) c.hub = false
    writeFileSync(join(dir, "hub-lines.json"), JSON.stringify(hub))
    writeFileSync(join(dir, "hub-lines.md"), readFileSync(join(root, "scripts/fixtures/hub.md"), "utf8"))
    await cli("publish", join(dir, "hub-lines.json"), "-o", join(dir, "hub.html"))
  })(),
  // 分岐の枝の続き・終わり・新規の手順のピル・説明のホバーを確かめる文書(請求書の IDOR)も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/authz.json"), "-o", join(dir, "authz.html")),
  // 実装レビューの根拠・API の変更の区分・エラーのヘッダ・複合索引・新規のテーブルを確かめる文書も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/order-history.json"), "-o", join(dir, "order-history.html")),
  // 箱と線の図(クラス図)も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/box-diagrams.json"), "-o", join(dir, "box-diagrams.html")),
  // ふつうの並びでは線が交わる状態遷移図・クラス図(並びの候補から線の交わりの少ないものを選ぶかを見る)
  cli("publish", join(root, "scripts/fixtures/untangle.json"), "-o", join(dir, "untangle.html")),
  // API の変更前と変更後を確かめる文書も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/api-migration.json"), "-o", join(dir, "api-migration.html")),
  // 長い名前・多い行の API とテーブル(極端なデータ)も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/data-extreme.json"), "-o", join(dir, "data-extreme.html")),
  // イベント・同じ経路・本文の検索・図の影響の札・改名した列・差分の外の行番号を確かめる文書(注文のサーガ)も、単独で書き出す
  cli("publish", join(root, "scripts/fixtures/saga.json"), "-o", join(dir, "saga.html")),
  cli("publish", join(root, "scripts/fixtures/saga-bus.json"), "-o", join(dir, "saga-bus.html")),
  // 運用手順書(コードのコピー・見出しへのリンクなど)も単独で書き出し、サンドボックスの枠で開くページも作る
  cli("publish", join(root, "scripts/fixtures/runbook.json"), "-o", join(dir, "runbook.html")),
  (async () =>
    writeFileSync(
      join(dir, "runbook-frame.html"),
      `<!doctype html><body style="margin:0"><iframe src="runbook.html" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>`,
    ))(),
]).then(() => process.env.SMOKE_TIME && console.error(`  ${((performance.now() - tPrep) / 1000).toFixed(1)}s 書き出しと check`))
// 待つのは組を始めるとき。それまでに失敗しても、未処理の拒否で落とさない
prep.catch(() => {})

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
  const doc = readFileSync(join(root, "scripts/fixtures/api-migration.md"), "utf8")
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

// .devview/ の中で check すると、既定の .devview が見つからない。1つ上で実行するよう案内する
const cwdCheck = (async () => {
  const inside = join(dir, "cwd-check", ".devview")
  mkdirSync(inside, { recursive: true })
  writeFileSync(join(inside, "a.md"), "# 題\n\nあ\n")
  const out = await new Promise<string>((ok) =>
    execFile("bun", [join(root, "packages/cli/bin/devview.js"), "check"], { cwd: inside, encoding: "utf8" }, (_, stdout, stderr) => ok(`${stdout}${stderr}`)),
  )
  if (!out.includes("1つ上のフォルダ")) failures.push(`[check] .devview/ の中で実行したとき、1つ上で実行するよう案内しない(${out.trim()})`)
})()

// check: 注目点の対象は「テーブル名.列名」も受ける。すべてのメソッドは ANY(* でも同じ)。エラーに change と headers を書ける。
// 索引の列はそのテーブルの列で、降順は「列名 DESC」
{
  const fail = (m) => failures.push(`[order-history] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/order-history.json"), "utf8"))
  const doc = readFileSync(join(root, "scripts/fixtures/order-history.md"), "utf8")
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
  const doc = readFileSync(join(root, "scripts/fixtures/box-diagrams.md"), "utf8")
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
const server = createServer((req, res) => {
  const f = join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname))
  // favicon など、置いていないものは空で返す(404 をコンソールのエラーとして数えない)
  if (!f.startsWith(dir) || !existsSync(f)) return res.writeHead(204).end()
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(readFileSync(f))
}).listen(0, "127.0.0.1")
await new Promise((r) => server.once("listening", r))
const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`

const browser = await browserReady
// 全部の確かめ(SMOKE_FULL=1)か、速い確かめ(既定)か。速い確かめで外した組の名前は終わりに出す
const FULL = process.env.SMOKE_FULL === "1"
const skipped = []
// 同時に開くページ(確かめる組)の数。SMOKE_JOBS で変えられる
const JOBS = Number(process.env.SMOKE_JOBS) || Math.max(2, availableParallelism() - 2)

// 広い画面(1280〜4K)と、ブラウザの倍率 150%・200%(CSS の幅が狭くなる): 本文の列は画面の中央(目次の入る空きがなければ左へ寄る)、目次は列の右の縁のすぐ外。
// 文も部品も、左右の端を列の端に揃える(はみ出しも、中身の幅での縮みもない)。差分とコードだけは、列の外の空きへ広げてよい(wideOk)
const checkWidth = async ([width, zoom]: readonly [number, number]) => {
  const tag = `[幅 ${width}${zoom > 1 ? ` 倍率 ${zoom * 100}%` : ""}]`
  const ctx = await browser.newContext({
    viewport: { width: Math.round(width / zoom), height: Math.round((width * 0.5625) / zoom) },
    deviceScaleFactor: zoom,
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
  if (m.toc) {
    // 目次は本文の列の右の縁のすぐ外(一定の間)にあり、列と一緒に動く。列は右の空きが目次に足りれば画面の中央、
    // 足りなければ目次が画面の右の余白に着く所まで左へ寄る。目次は画面の外にはみ出さず、列は既定の幅(52rem)が入るなら細くしない
    const gap = m.toc.l - m.col.r
    if (gap < 1.5 * m.rem || gap > 2.5 * m.rem) failures.push(`${tag} 目次が本文の列の右の縁のすぐ外にない(間 ${Math.round(gap)}px)`)
    const left = m.col.l - m.area.l
    const right = m.area.r - m.col.r
    if (Math.abs(left - right) > 2 && m.area.r - m.toc.r > 2)
      failures.push(
        `${tag} 本文の列が画面の中央になく、目次も右の余白に着いていない(左 ${Math.round(left)}px・右 ${Math.round(right)}px・目次の右 ${Math.round(m.area.r - m.toc.r)}px)`,
      )
    if (m.toc.r > m.area.r + 1) failures.push(`${tag} 目次が画面の右の余白にはみ出す(${Math.round(m.toc.r - m.area.r)}px)`)
    const room = m.area.r - m.area.l - 15 * m.rem
    if (m.col.w < Math.min(52 * m.rem, room) - 1)
      failures.push(`${tag} 本文の列が既定の幅より細い(${Math.round(m.col.w)}px・既定 ${52 * m.rem}px・目次の下限を除いた幅 ${Math.round(room)}px)`)
  }
  // 列より広い差分・コードは、列の外の空きの全部(本文の枠の左の内側まで)を使い、目次があれば右の端を列に揃えて左へ、なければ左右に同じだけ広がる(目次に重ならない)
  const wideOk = (m, p) =>
    (p.name === "diff" || p.name === "code") &&
    p.l < m.col.l - 1 &&
    Math.abs(p.l - m.area.l) <= 1 &&
    (m.toc ? Math.abs(p.r - m.col.r) <= 1 : Math.abs(p.l + p.r - m.col.l - m.col.r) <= 2 && p.r <= m.area.r + 1)
  // 文も部品も、左右の端が列の端に揃う(列を広げきって目次を畳んだときも見る)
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
  if (width === 1920 && zoom === 1) {
    const h = await page.locator('[data-col-handle="right"]').boundingBox()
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
      await page.mouse.move(h.x + h.width / 2 + 100, y, { steps: 5 })
      await page.mouse.up()
      const after = await page.locator("[data-column]").boundingBox()
      await settled(page, 300)
      const mid1 = await mid()
      if (mid0 === null) failures.push(`${tag} 画面の真ん中に本文が見つからない(幅を変えたときの位置を確かめられない)`)
      else if (Math.abs(mid1 - mid0) > 4) failures.push(`${tag} 列の幅を変えると、画面の真ん中にあった段落が ${Math.round(mid1 - mid0)}px 動く`)
      if (Math.abs(after.width - m.col.w - 200) > 8) failures.push(`${tag} 取っ手を 100px 動かしても列の幅が左右に 100px ずつ広がらない(${Math.round(after.width - m.col.w)}px)`)
      if (Math.abs(after.x + after.width / 2 - center) > 2) failures.push(`${tag} 幅を変えると列が中央からずれる`)
      // 目次は列の右の縁と一緒に、取っ手を動かした分だけ動く
      const toc1 = await page.locator('nav[aria-label="目次"]').boundingBox()
      if (m.toc && toc1 && Math.abs(toc1.x - m.toc.l - 100) > 2) failures.push(`${tag} 取っ手を 100px 動かしても、目次が一緒に 100px 動かない(${Math.round(toc1.x - m.toc.l)}px)`)
      // 列を広げても、本文の図は縮図の性質を保つ(列の幅に合わせて縮め直す)
      for (const f of await thumbFaults(page)) failures.push(`${tag} 列を広げたあと: ${f}`)
      await page.locator('[data-col-handle="right"]').dblclick()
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
      await page.mouse.move(h.x + h.width / 2 + 100, y, { steps: 5 })
      await page.mouse.up()
      await settled(page, 300)
      const low1 = await mid()
      if (low0 !== null && Math.abs(low1 - low0) > 20) failures.push(`${tag} 下端の近くで列の幅を広げると、画面の真ん中にあった段落が ${Math.round(low1 - low0)}px 動く`)
      await page.locator('[data-col-handle="right"]').dblclick()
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
  // 列を目次の横に入らない幅まで広げると目次を畳み、本文は画面の幅近く(左右の余白だけ残す)まで広がる。狭めると目次が戻り、ダブルクリックでも戻る。
  // 広げた幅は保存され、開き直しても目次は畳まれたまま。目次を出す幅のうち狭い 1280 で見る(広げていなければ目次は出たまま)。
  // 保存した幅は確かめの前後で消す(ほかの確かめに残さない)
  if (width === 1280 && zoom === 1) {
    const forget = () => page.evaluate(() => localStorage.removeItem("devview:column"))
    await forget()
    const tocOn = () =>
      page.evaluate(() => {
        const n = document.querySelector('nav[aria-label="目次"]')
        return !!n && getComputedStyle(n).display !== "none"
      })
    const drag = async (dx) => {
      const h = await page.locator('[data-col-handle="right"]').boundingBox()
      const x = h.x + h.width / 2
      const y = Math.max(h.y, 0) + 200
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y, { steps: 10 })
      await page.mouse.up()
      await settled(page, 300)
    }
    const wideEnough = (w) => w >= m.vw - 2 * 48
    if (!m.toc) failures.push(`${tag} 列を広げる前から目次が畳まれている`)
    await drag(600)
    const wide = await measure()
    if (await tocOn()) failures.push(`${tag} 列を目次の横に入らない幅まで広げても目次が畳まれない`)
    if (!wideEnough(wide.col.w)) failures.push(`${tag} 目次を畳んでも、本文の列が画面の幅近くまで広がらない(${Math.round(wide.col.w)}px / 画面 ${m.vw}px)`)
    if (Math.abs((wide.col.l + wide.col.r) / 2 - m.vw / 2) > 2) failures.push(`${tag} 目次を畳むと本文の列が画面の中央からずれる`)
    aligned(wide, `${tag} 目次を畳んだあと:`)
    for (const f of await thumbFaults(page)) failures.push(`${tag} 目次を畳んだあと: ${f}`)
    await page.reload()
    await page
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    await settled(page, 300)
    const again = await measure()
    if (await tocOn()) failures.push(`${tag} 広げた幅で開き直すと目次が戻る(畳まれたままにならない)`)
    if (Math.abs(again.col.w - wide.col.w) > 1) failures.push(`${tag} 広げた幅で開き直すと列の幅が変わる(${Math.round(wide.col.w)}px → ${Math.round(again.col.w)}px)`)
    await drag(-600)
    if (!(await tocOn())) failures.push(`${tag} 列を目次の横に入る幅まで狭めても目次が戻らない`)
    else {
      const narrow = await measure()
      if (narrow.toc && narrow.col.r > narrow.toc.l) failures.push(`${tag} 狭めて目次が戻ったとき、本文の列が目次に重なる`)
    }
    await drag(600)
    await page.locator('[data-col-handle="right"]').dblclick()
    await settled(page, 300)
    const reset = await measure()
    if (!(await tocOn())) failures.push(`${tag} 目次を畳んだ後にダブルクリックで元の幅に戻しても、目次が戻らない`)
    if (Math.abs(reset.col.w - m.col.w) > 1) failures.push(`${tag} 目次を畳んだ後のダブルクリックで元の幅に戻らない`)
    await forget()
  }
  await ctx.close()
}

/** part/parts: 文書を parts 組に分け、part 番目の組だけを確かめる(全部の確かめをする組は重いので、別のコンテキストで並べて走らせる) */
const checkFrame = async (name, sandbox, scheme, part = 0, parts = 1) => {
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
  // 同じ仕組みで、組によって変わらない確かめ(たどる部品・手順図の印・次へで送る・全部の部品を大きく見る)は、通常の表示のライトだけで行う
  const full = name === "top" && scheme === "light"
  // 配置だけを測る確かめ(文字の大きさ・列・省略・図の文字・線のラベル・差分の左右・押して開く所)は、テーマにも枠にもよらない
  // (枠は画面いっぱいなので幅が同じ)。文書ごとに図の配置を計算し直すのが重いので、通常の表示のライトだけで行う
  const layout = full
  // 枠の中で動くか(目次で送る・大きく見る・手順図の再生)は、制限の強い同一オリジンなしの枠で見る。同一オリジンありの枠は、
  // 枠であることは同じで、できることは通常の表示と同じなので、オリジンで変わる確かめ(描画・# の行き先・⌘K・右クリックのコピー)だけにする。
  // ダークは CSS の色が変わるだけ(ビューアの描き方は変わらない)なので、最初からダークで開くのは同一オリジンありの枠にまとめ、
  // 同一オリジンなしの枠では、ライトで確かめたあと同じページで OS の設定をダークに切り替えて見る(読み込み直さない)
  const moves = name !== "frame(same-origin)"
  // 大きく見るで開いた部品の種類(この組の中で、種類ごとに1つ開けば足りる)
  const expandSeen = new Set()
  // 枠の中では、目次で送る・手順図の再生・# の行き先・右クリックのメニューは、この組で一度通れば足りる(仕組みは文書によらない。
  // 文書ごとの中身は通常の表示で全部の文書について見ている)。描画とダークへの切り替えは、枠の中でも全部の文書で見る
  const frameSeen = new Set()
  const perDoc = (key) => full || !frameSeen.has(key)
  // 複数の文書は、上のバーのメニューで切り替える
  const specs = Number(
    (await app
      .locator('[aria-label="文書を切り替える"]')
      .getAttribute("data-specs")
      .catch(() => null)) ?? 0,
  )
  const openSpec = async (n) => {
    const sw = app.locator('[aria-label="文書を切り替える"]')
    await sw.click()
    // 前の確かめで開いた右クリックのメニュー(コピーしたあと時計で閉じる。時計を差し替えているので残る)の項目まで数えると、
    // 別の文書を開いてしまう。文書の切り替えの項目(題の span に文書の id が title で付く)だけを数える
    const item = app
      .getByRole("menuitem")
      .filter({ has: app.locator("span[title]") })
      .nth(n)
    const title = (await item.innerText()).trim()
    await item.click()
    // 切り替わったのを見てから次へ進む(切り替わる前の文書を、次の文書として確かめてしまわないように)
    if (!(await until(async () => (await sw.innerText()).trim() === title))) throw new Error(`「${title}」に切り替わらない(${(await sw.innerText()).trim()})`)
  }
  for (let s = 0; s < Math.max(specs, 1); s++) {
    if (s % parts !== part) continue
    if (specs) await step(`spec ${s}`, () => openSpec(s))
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
      // 目次: 右の目次の見出しを押すと、文書のその見出しまで送り、目次ではその見出しが光る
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
      // 短い経路・手順のラベル・自分自身への手順・障害の印(手順のラベルは再生する前に見る)。同じ仕組みなので通常の表示のライトだけで確かめ、どの文書にも出てこなければ最後に失敗にする
      if (full)
        await step(`spec ${s} calls steps loop status`, async () => {
          const bad = []
          // 部品が3つ以下の一本道のたどる部品は、図(と再生バー)ではなく1行の流れで出る
          for (const chain of await app.locator("main article [data-chain]").all()) {
            seen.add("chain")
            const card = chain.locator("xpath=ancestor::*[@data-ref][1]")
            if (await card.locator(".react-flow, [data-flow-steps]").count()) bad.push(`${await card.getAttribute("data-ref")} は1行の流れなのに図も出ている`)
          }
          // 分岐のあるたどる部品は、今のとおり図にする
          const cards = app.locator('main article [data-ref^="E-"]')
          for (let k = 0; k < (await cards.count()); k++) if (await cards.nth(k).locator("[data-flow-steps]").count()) seen.add("graph")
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
            // この手順のある文書(サンプルの incident)でだけ確かめる
            if (!(await app.locator("main article").evaluate((a, l) => a.textContent.includes(l.slice(2)), label))) continue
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
      // 文書に描いた手順図に含まれる API の経路は、図にせず1行の流れとその手順図へのリンクにする
      if (full)
        await step(`spec ${s} flow count must same-route`, async () => {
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
          for (const same of await app.locator("main article [data-same-route]").all()) {
            const card = same.locator("xpath=ancestor::*[@data-ref][1]")
            const id = await card.getAttribute("data-ref")
            if (await card.locator("[data-flow-steps]").count()) bad.push(`${id} は手順図と同じ経路なのに図も出ている`)
            if (!(await card.locator("[data-chain]").count())) bad.push(`${id} は手順図と同じ経路なのに1行の流れがない`)
            if (!(await same.innerText()).includes("と同じ経路")) bad.push(`${id} に「と同じ経路」がない`)
            const to = await same.locator("[data-copy]").first().getAttribute("data-copy")
            if ((await same.getAttribute("data-same-route")) === "api") {
              // 前の API と同じ経路: リンク先の API のカードが文書でこのカードより前にあり、その経路(1行の流れか図)が出ている
              const before = await card.evaluate((c, to) => {
                const t = document.querySelector(`main article [data-ref="${to}"]`)
                return !!t && !!(t.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) && !!t.querySelector("[data-chain], [data-flow-steps]")
              }, to)
              if (!before) bad.push(`${id} のリンク先の API ${to} が、前に経路つきで出ていない`)
              else seen.add("sameApi")
            } else if (!(await app.locator(`main article [data-ref="${to}"] [data-flow-steps]`).count())) bad.push(`${id} のリンク先の手順図 ${to} が文書にない`)
            else seen.add("same")
          }
          if (bad.length) throw new Error(bad.slice(0, 3).join(" / "))
        })
      // 手順図の再生: 本文の縮図には再生の操作がなく、「再生」で大きく見る画面を開いて再生を始める。再生すると時間で場面が進み、その手順が光る。スペースで止まる
      if (moves && perDoc("play") && (await app.locator("main [data-flow-steps]").count()))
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
          // どの場面でも、吹き出しは光っている線と両端の部品を隠さない(場面ごとに選んで確かめる)。
          // 吹き出しの置き場所は色や枠に関係しないので、通常の表示のライトだけで見る
          const scenes = full ? await player.locator("[data-progress] button").count() : 0
          const covered = []
          const cut = []
          for (let k = 0; k < scenes; k++) {
            await player.locator("[data-progress] button").nth(k).click()
            await ctx.clock.runFor(100)
            // 吹き出しは前の場面の場所から動いてくるので、止まってから測る(動いている途中は線の上を通ることがある)
            await still(
              () =>
                flow.evaluate((f) => {
                  const r = f.querySelector("[data-bubble] > div")?.getBoundingClientRect()
                  return r ? `${Math.round(r.left)},${Math.round(r.top)}` : ""
                }),
              2000,
            )
            const bad = await flow.evaluate(bubbleCovers)
            if (bad) covered.push(`手順 ${k + 1}: ${bad}`)
            // 光っている線の両端の部品は、図の枠の中に見える(行き先が枠の外に切れると、大きく見ても流れを追えない)。図を送り終えてから測る
            // (送りは 300ms の動きで、時計を止めてあるので進めないと始めの位置のまま止まって見える)
            await ctx.clock.runFor(400)
            await still(() => flow.evaluate((f) => f.querySelector("[data-stage][data-current] .react-flow__viewport")?.style.transform ?? ""), 2000)
            const off = await flow.evaluate(litCut)
            if (off) cut.push(`手順 ${k + 1}: ${off}`)
          }
          // 失敗を投げる前に閉じる(開いたままだと、この文書の後の確かめが全部オーバーレイに遮られる)
          await page.keyboard.press("Escape")
          await until(async () => !(await app.locator("[data-overlay]").count()), 3000)
          if (covered.length) throw new Error(`吹き出しが光っている線・部品・ラベルを隠す(${covered.slice(0, 3).join(" / ")})`)
          if (cut.length) throw new Error(`大きく見る画面で、光っている手順の部品が図の枠の外に切れる(${cut.slice(0, 3).join(" / ")})`)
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
      if (moves)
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
              const timing = b.evaluate(
                (btn, label) =>
                  new Promise((ok) => {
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
                label,
              )
              await b.hover()
              const r = await timing
              if (r.ms === undefined)
                failures.push(
                  `spec ${s} ${name} ${scheme} 図の操作のボタン「${label}」のツールチップが出ないか、文言が読み上げの名前とそろわない(${r.texts.join("・") || "出ない"})`,
                )
              else if (r.ms > 200) failures.push(`spec ${s} ${name} ${scheme} 図の操作のボタン「${label}」のツールチップが 200ms 以内に出ない(${Math.round(r.ms)}ms)`)
            }
            await page.mouse.move(0, 0)
          }
          const open = full
            ? all.flatMap((b, k) => (b.kind === "arch" || !expandSeen.has(b.key) ? (expandSeen.add(b.key), [k]) : []))
            : frameSeen.has("expand")
              ? []
              : (frameSeen.add("expand"), [0])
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
      if (layout)
        await step(`spec ${s} no inspector`, async () => {
          // 大きく見るボタン(data-expand)は、中身を隠さず同じ部品を大きく描き直すだけなので除く
          const left = await app.locator('aside[aria-label="インスペクタ"], main [aria-expanded]:not([data-expand])').count()
          if (left) throw new Error(`押して開く所が ${left} 個ある`)
        })
      // 文字は 1rem 以上。1rem 未満は text-fine(ピル・札・図の線の上の札・目盛り・ID など、styles.css に理由とともに書いた例外)だけに許す
      if (layout)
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
      if (layout)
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
      if (layout)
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
      if (layout)
        await step(`spec ${s} ${v} no ellipsis`, async () => {
          const cut = await app
            .locator("#root")
            .evaluate((root) =>
              [...root.querySelectorAll("*")]
                .filter((el) => getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1)
                .map((el) => el.textContent.trim().slice(0, 40)),
            )
          if (cut.length) throw new Error(`… で省略している: ${cut.slice(0, 3).join(" / ")}`)
        })
      // 左右に並べた差分: 最初は折り返さず、左右は同じ幅(境目が真ん中)で、行の頭から見せ、片側を横に動かすともう片側も同じ位置に動き、
      // 行番号は動かない。「折り返す」を1つ押すと画面の差分すべてが折り返し、そこでも境目が真ん中・行の頭から見え、はみ出さない
      if (layout && (await app.locator("main [data-split-diff]").count()))
        await step(`spec ${s} ${v} split diff`, async () => {
          const fit = await app.locator("main").evaluate(diffFit)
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
                if (!l || !r) {
                  out.push("折り返さない表示の差分が左右に並ばない")
                  continue
                }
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
          const back = await app.locator("main").evaluate(flipDiffWrap, false)
          fitSeen.wrapped += wrapped.wrapped
          if (wrapped.plain) throw new Error(`「折り返す」を押しても、折り返さない見出しが残る(${wrapped.plain} 個)`)
          if (wrapped.out.length) throw new Error(`折り返す表示: ${wrapped.out.slice(0, 3).join(" / ")}`)
          if (!back) throw new Error("「折り返す」をもう一度押しても、折り返さない表示に戻らない")
        })
      // 図の中の文字は、箱からはみ出したり切れたりしない(箱の大きさは文字を測って決め、入らなければ折り返す)
      if (layout)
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
      if (layout && (await app.locator("main .react-flow").count()))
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
  // 別のスペックへ切り替えて戻る
  if (specs > 1 && part === 0) {
    await step("switch and back", async () => {
      await openSpec(1)
      await openSpec(0)
    })
  }
  await ctx.close()
}
// serve: 編集中の保存(線や部品の追加・削除、壊れた JSON、id の変更)で、画面が落ちず、直せば戻るか
const checkServe = async () => {
  const live = join(dir, "live")
  mkdirSync(live)
  const src = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
  const put = (name, data) => writeFileSync(join(live, name), typeof data === "string" ? data : JSON.stringify(data))
  put("a.json", src)
  put("b.json", { ...src, feature: { ...src.feature, id: "other", title: "別のスペック" } })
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
      const reloaded = page.waitForResponse((r) => r.url().includes("/api/specs/"), { timeout: 5000 }).catch(() => null)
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
  // 壊れた JSON を保存しても、最後に読めた描画とスクロールの位置を残し(誤りは検証結果の印で知らせる)、直せば同じ位置のまま描き直す
  // 壊す前と直した後を同じ中身にして、位置が変わらないことを見る(中身が変われば、ブラウザのスクロールの錨で位置がずれてよい)
  await check("元に戻す", src.feature.title, () => put("a.json", src))
  await until(async () => !(await page.locator('[aria-label="検証結果"] .text-err').count()))
  const scrollMain = (y?: number) => page.evaluate((y?: number) => (y === undefined ? document.querySelector("main").scrollTop : (document.querySelector("main").scrollTop = y)), y)
  await scrollMain(1500)
  const kept = await scrollMain()
  if (kept < 500) failures.push(`[serve] 本文を送れない(scrollTop ${kept})`)
  // 検証結果の印が誤り(赤)か。この文書には注意が1つあるので、数ではなく色で見る
  const errMark = page.locator('[aria-label="検証結果"] .text-err')
  const keepsLast = async (label) => {
    const [text, nodes, y, errs] = await Promise.all([page.locator("#root").innerText(), page.locator("main .react-flow__node-comp").count(), scrollMain(), errMark.count()])
    if (text.includes("読めません") || !text.includes(src.feature.title) || !nodes) failures.push(`[serve] ${label}: 最後に読めた描画が消える`)
    if (Math.abs(y - kept) > 2) failures.push(`[serve] ${label}: スクロールの位置が ${kept} → ${y} に変わる`)
    return errs
  }
  for (const label of ["壊れた JSON", "壊れた JSON をもう一度保存"]) {
    await check(label, undefined, () => put("a.json", "{ broken"))
    await until(async () => (await errMark.count()) > 0)
    if (!(await keepsLast(label))) failures.push(`[serve] ${label}: 検証結果の印に誤りが出ない`)
  }
  await check("直す", src.feature.title, () => put("a.json", src))
  await until(async () => !(await errMark.count()))
  if (await keepsLast("直す")) failures.push("[serve] 直しても検証結果の印が誤りのまま")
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
  // 選んだ文書は URL(?doc=)に出し、読み直しても同じ文書を開く。URL で文書を選んで開ける
  if (new URL(page.url()).searchParams.get("doc") !== "ops") failures.push(`[serve] 選んだ文書が URL に出ない(${page.url()})`)
  await page.reload()
  await check("読み直しても同じ文書", "切り戻す")
  await page.goto(`http://127.0.0.1:${port}/?doc=other`)
  await check("URL で文書を選ぶ", "別のスペック")
  await page.goto(`http://127.0.0.1:${port}/?doc=ops`)
  await check("URL で文書だけのスペックを選ぶ", "切り戻す")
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
    if (!(await page.locator(sel).count())) failures.push(`[serve] 文書だけのスペックで${what}が描かれない`)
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
    await check("その場の構成図のある文書を保存し直す", undefined, () => scoped("\n本文を足した。\n"))
    const saved = Date.now()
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
    await new Promise((r) => setTimeout(r, Math.max(0, saved + 4600 - Date.now())))
    await still(view, 2000)
    const after = await view()
    if (!zoomed) failures.push("[serve] その場の構成図を大きく見る画面で開けない(配置のやり直しを確かめられない)")
    else if (after !== zoomed) failures.push(`[serve] 保存の後の強調が消えたとき、その場の構成図の配置がやり直され、拡大した見え方が戻る(${zoomed} → ${after})`)
  }
  await ctx.close()
  proc.kill()
}

// インフラ構成図: クラウドの札・入れ子のゾーン・自前のアイコンが描かれる。札は同じクラウドのゾーンの中では繰り返さない
const checkInfra = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "icon.html")
  const arch = page.locator('main [data-block="arch"]').first()
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const r = await arch.evaluate((a) => ({
    zones: a.querySelectorAll(".react-flow__node-zone").length,
    zoneTags: [...a.querySelectorAll(".react-flow__node-zone [data-provider]")]
      .map((e) => e.dataset.provider)
      .sort()
      .join(" "),
    compTags: a.querySelectorAll(".react-flow__node-comp [data-provider]").length,
    icon: !!a.querySelector('.react-flow__node-comp [data-icon] img[src^="data:image/svg+xml"]'),
    icons: a.querySelectorAll(".react-flow__node-comp [data-icon] img").length,
    zoneIcons: a.querySelectorAll("[data-zone-icon]").length,
    tech: a.querySelector('.react-flow__node-comp[data-id="db"]')?.textContent ?? "",
  }))
  // 公式アイコンを取得していなければ、今までどおり種類のアイコンと札で描く(部品に書いた icon の1つだけが画像)
  if (r.icons !== 1 || r.zoneIcons) failures.push(`[cloud icon] 公式アイコンのキャッシュがないのに、画像のアイコンが出ている(部品 ${r.icons}・ゾーン ${r.zoneIcons})`)
  if (r.zones !== 7) failures.push(`[infra] ゾーン(入れ子を含む)が 7 つ描かれていない(${r.zones})`)
  if (r.zoneTags !== "aws cloudflare gcp") failures.push(`[infra] ゾーンのクラウドの札が出ていない(${r.zoneTags})`)
  if (r.compTags) failures.push(`[infra] 同じクラウドのゾーンの中の部品に、クラウドの札を繰り返している(${r.compTags} 個)`)
  if (!r.icon) failures.push("[infra] 部品の icon の画像が描かれていない")
  if (!r.tech.includes("Cloud SQL")) failures.push("[infra] tech のない部品に、サービス名が出ていない")
  // 部品の説明は、大きく見る画面で指を置いたときだけ箱のそばの吹き出しに出る(本文の縮図では、枠に空きがなく文字も縮むので出さない)
  await arch.locator('.react-flow__node[data-id="db"]').hover({ force: true })
  if (await arch.locator("[data-tip]").count()) failures.push("[infra] 本文の縮図で部品の説明の吹き出しが出る")
  await arch.locator("[data-thumb]").click({ position: { x: 4, y: 4 } })
  const big = page.locator("[data-overlay]")
  const node = big.locator('.react-flow__node[data-id="db"]')
  await node.waitFor({ timeout: 5000 }).catch(() => {})
  await page.mouse.move(0, 0)
  // 吹き出しの文は説明だけを読む(下に手順図・API・テーブルのチップが並ぶことがある)
  const tipShown = () =>
    node
      .locator("[data-tip]")
      .evaluate((t) => getComputedStyle(t.parentElement).visibility === "visible" && (t.querySelector("[data-tip-desc]") ?? t).textContent)
      .catch(() => "")
  if (await tipShown()) failures.push("[infra] 指を置く前から部品の説明の吹き出しが出ている")
  // 大きく見る画面は図の上から見せるので、下の db を選んで見える所まで送ってから指を置く。
  // 図を送るのはキーボードで選んだとき(:focus-visible)だけなので、先にキーを押してキーボードで選んだことにする
  // (マウスの後の focus() では、ブラウザが枠の中をスクロールして一瞬見えるだけで、React Flow がすぐ戻す)
  await page.keyboard.press("Shift")
  await node.locator("[data-ref]").first().focus()
  await until(
    () =>
      node.evaluate((n) => {
        const r = n.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight
      }),
    8000,
  )
  await node.locator("[data-ref]").first().blur()
  // 送る動きの途中で指を置くと箱の外になることがあるので、出るまで指を置き直す。機械が重いと送る動きと吹き出しの遅れが延びるので、待ちは長めに取る(出れば待たずに進む)
  if (!(await until(async () => (await node.hover({ force: true }), (await tipShown()) === "注文と利用者を持つ。"), 10000)))
    failures.push("[infra] 部品に指を置いても説明の吹き出しが出ない")
  // 説明の吹き出しは、指している部品とつながる部品を隠さない
  const covered = await big.evaluate((a) => {
    const r = a.querySelector('.react-flow__node[data-id="db"] [data-tip] > div').getBoundingClientRect()
    return [...a.querySelectorAll(".react-flow__node-comp [data-ref]")]
      .filter((n) => !n.className.includes("opacity-45"))
      .filter((n) => {
        const q = n.getBoundingClientRect()
        return Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)) > 0.05 * q.width * q.height
      })
      .map((n) => n.getAttribute("data-ref"))
  })
  if (covered.length) failures.push(`[infra] 部品の説明の吹き出しが、指している部品かつながる部品を隠している: ${covered.join(", ")}`)
  await page.keyboard.press("Escape")
  // 公式アイコンがあれば service から選ぶ。部品に書いた icon(api)はそちらを優先し、読めない icon(db)は公式アイコンに戻る。ゾーンは見出しに出す
  await page.goto(base + "cloudicon.html")
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const src = (id) => arch.evaluate((a, id) => a.querySelector(`.react-flow__node-comp[data-id="${id}"] [data-icon] img`)?.getAttribute("src") ?? "", id)
  const b64 = (f) => readFileSync(f).toString("base64")
  if (!(await src("db")).includes(b64(join(iconFixtures, "gcp/cloud-sql.svg")))) failures.push("[cloud icon] service の公式アイコンが部品に描かれていない(db)")
  if (!(await src("api")).includes(b64(join(dir, "iconcase/run.svg")))) failures.push("[cloud icon] 部品に書いた icon より公式アイコンが優先されている(api)")
  if (await src("lb")) failures.push("[cloud icon] キャッシュにない公式アイコンの部品に画像が出ている(lb)")
  const zoneIcon = await arch.evaluate((a) => a.querySelector('.react-flow__node-zone[data-id="zone:vpc"] [data-zone-icon]')?.getAttribute("src") ?? "")
  if (!zoneIcon.includes(b64(join(iconFixtures, "gcp/vpc.svg")))) failures.push("[cloud icon] ゾーンの見出しに公式アイコンが出ていない(vpc)")
  // アカウント(プロジェクト)の公式アイコンが出るゾーンには、同じことを言うクラウドの札を出さない。アイコンのないクラウド(Cloudflare)は札を残す
  const zt = await arch.evaluate((a) => ({
    gcp: !!a.querySelector('.react-flow__node-zone[data-id="zone:gcp"] [data-zone-icon]'),
    gcpTag: !!a.querySelector('.react-flow__node-zone[data-id="zone:gcp"] [data-provider]'),
    cfTag: !!a.querySelector('.react-flow__node-zone[data-id="zone:cf"] [data-provider]'),
  }))
  if (!zt.gcp || zt.gcpTag || !zt.cfTag)
    failures.push(
      `[cloud icon] アカウントの公式アイコンのあるゾーンにクラウドの札が出るか、アイコンのないゾーンの札が消える(gcp のアイコン ${zt.gcp}・札 ${zt.gcpTag}・cloudflare の札 ${zt.cfTag})`,
    )
  // 文の中のチップのアイコンは、図の箱と同じ(公式アイコンか部品に書いた icon)。種類のアイコンにしない
  await page.goto(base + "chipicon.html")
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  for (const id of ["db", "api"]) {
    const node = await src(id)
    const chip = await page.evaluate((id) => document.querySelector(`main article p [data-inline-ref] [data-copy="${id}"] [data-icon] image`)?.getAttribute("href") ?? "", id)
    if (!node || chip !== node) failures.push(`[cloud icon] 文の中のチップ [[${id}]] のアイコンが、図の箱のアイコンと違う`)
  }
  await ctx.close()
  // アイコン集の単色のロゴ(currentColor で描くもの)は、図の箱でもチップでも文字の色(ink)で塗る(画像のままだと黒く、ダークモードで見えない)。カラーのロゴは画像のまま
  for (const scheme of ["light", "dark"]) {
    const c = await browser.newContext({ viewport: { width: 1600, height: 1000 }, reducedMotion: "reduce", colorScheme: scheme })
    const p = await c.newPage()
    await p.goto(base + "library.html")
    await p
      .locator(".react-flow__node-comp")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    const r = await p.evaluate(() => {
      const ink = getComputedStyle(document.body).color
      const fill = (el) => (el ? getComputedStyle(el).backgroundColor : "")
      return {
        ink,
        node: fill(document.querySelector('.react-flow__node-comp[data-id="events"] [data-ink]')),
        chip: fill(document.querySelector('main article p [data-inline-ref] [data-copy="events"] [data-ink]')),
        color: !!document.querySelector('.react-flow__node-comp[data-id="dash"] [data-icon] img[src^="data:image/svg+xml"]'),
      }
    })
    if (r.node !== r.ink || r.chip !== r.ink)
      failures.push(`[library icon] 単色のロゴが文字の色で塗られていない(${scheme}: 箱 ${r.node || "なし"}・チップ ${r.chip || "なし"}・文字 ${r.ink})`)
    if (!r.color) failures.push(`[library icon] カラーのロゴが画像で描かれていない(${scheme})`)
    await c.close()
  }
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
  if (height === 1000 && archShared.has(same)) await checkArch([same, width], page)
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
    if (width < 1400) continue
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
      else if (hit === "") seen.add("tip")
    }
    await page.mouse.move(0, 0)
    await page.keyboard.press("Escape")
    await until(() => big.count().then((n) => n === 0), 3000)
  }
}

// 構成図の並び(scripts/fixtures の recsys・ratelimit):
// - 入口から同期で呼ばれる側が上: アプリが呼ぶ推薦 API(配信のゾーン)が、学習・集計のゾーンより上にある
//   (裏の処理から配信へ書き戻す線が多くても、層の順を決めさせない)
// - 同じ部品から振り分けて呼ぶ兄弟の地域は横に並ぶ(縦に積むと図が長くなりすぎる)
// - 図の高さが、地域を縦に積み、線の束で段の間が空いていたころ(ratelimit 2828px)より十分低い。recsys は平行な線の間を 24px 空けるようにしてから(9周目)線の束の分だけ高く(3342px)、上限はその分を見る
// - 大きく見る画面の自動は、横で全体が読める大きさで入らなければ、画面の幅に入る縦の配置のうちいちばん背の低いものを選ぶ
//   (部品の並びは本文と変わってよい)。部品の範囲の高さ(等倍に戻した値)が、本文の縮図が縦の配置ならそれより高くない
const checkArchOrder = async (file) => {
  const tag = `[arch-order ${file}]`
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + file)
  const arch = page.locator('main [data-block="arch"]').first()
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await until(() => arch.evaluate((a) => !a.querySelector(".react-flow.invisible")), 5000)
  const read = (root) =>
    root.evaluate((a) => {
      const f = a.querySelector(".react-flow")
      const r = (e) => e.getBoundingClientRect()
      // 画面の上の倍率(本文の縮図の縮め具合と、大きく見る画面の拡大縮小を掛けたもの)。部品の箱の描いた幅と元の幅の比
      const one = f.querySelector(".react-flow__node-comp")
      const z = one ? r(one).width / one.offsetWidth : 1
      return {
        h: r(f).height / z,
        layout: a.querySelector("[data-layout]")?.dataset.layout,
        // 部品の範囲の高さを等倍に戻した値
        span: (() => {
          const rs = [...f.querySelectorAll(".react-flow__node-comp")].map(r)
          return (Math.max(...rs.map((q) => q.bottom)) - Math.min(...rs.map((q) => q.top))) / z
        })(),
        comps: Object.fromEntries([...f.querySelectorAll(".react-flow__node-comp")].map((e) => [e.dataset.id, { x: r(e).left + r(e).width / 2, y: r(e).top + r(e).height / 2 }])),
        zones: Object.fromEntries(
          [...f.querySelectorAll(".react-flow__node-zone")].map((e) => [e.dataset.id.slice(5), { l: r(e).left, r: r(e).right, t: r(e).top, b: r(e).bottom }]),
        ),
      }
    })
  const inline = await read(arch)
  if (file === "recsys.html") {
    const s = inline.zones.serving,
      o = inline.zones.offline
    if (!s || !o || s.t >= o.t) failures.push(`${tag} 入口から呼ばれる配信のゾーンが、学習・集計のゾーンより上にない`)
  }
  if (file === "ratelimit.html") {
    const a = inline.zones.tokyo,
      b = inline.zones.virginia
    if (!a || !b || !(a.r <= b.l || b.r <= a.l) || a.b <= b.t || b.b <= a.t) failures.push(`${tag} 東京と米国の地域のゾーンが横に並んでいない`)
  }
  const limit = { "ratelimit.html": 2100, "recsys.html": 3400 }[file]
  if (inline.h > limit) failures.push(`${tag} 図が縦に長すぎる(${Math.round(inline.h)}px)`)
  await arch.locator("[data-expand]").first().click()
  const ov = page.locator("[data-overlay]")
  await ov
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await until(() => ov.evaluate((o) => !o.querySelector(".react-flow.invisible")), 5000)
  const big = await read(ov)
  if (inline.layout === "DOWN" && big.layout !== "RIGHT" && big.span > inline.span + 1)
    failures.push(`${tag} 大きく見る画面の自動が、文書の中の図(${inline.layout} ${Math.round(inline.span)}px)より背の高い配置(${big.layout} ${Math.round(big.span)}px)を選ぶ`)
  await ctx.close()
}

// 大きく見る画面の縦・横の切り替え(自動の配置は checkArchOrder が見る)。横を選んだとき:
// - 横に流す配置(RIGHT)を等倍で描き、縦より横長になり、高さは枠に入る。最初は左端(入口の側)から見せる
// - 横に送れば右端の部品まで枠の中に届き(切れたままにならない)、線は部品を貫かない
// - 選んだ向きは、閉じて開き直しても、読み込み直しても同じ文書では覚えている
// - 手順図でも、次へで進めると、いまの手順のラベルが枠の中へ(横にも)送られる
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
  const open = async (part) => {
    await part.scrollIntoViewIfNeeded()
    await part.hover()
    await part.locator("[data-expand]").first().click()
    await settle()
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
  // 長い線のラベルの写し(data-head)は、線の集まる部品(6本以上)のそばには置かない(写しが並ぶと線の本数が倍に見える)
  await until(() => arch.evaluate((a) => !a.querySelector(".react-flow.invisible")), 5000)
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
  await open(arch)
  // 自動: hub は文書の中の配置でも横に流す配置でも、全体は読める大きさで入らない。横を左端から見せると図の左の一部しか見えず、
  // 背の高い右の部分に合わせた上の空きが残るので、文書の中の配置のまま、等倍(画面の幅に入らなければ幅に入るまで、0.8 倍まで縮めて)で上端から見せる
  // (細部を読む画面なので等倍より縮めない。画面の幅に入り、縦に送るだけで全体を読める)
  const auto = await read()
  if (auto.pressed !== "auto" || auto.layout === "RIGHT") fail(`大きく見る画面の自動が、横でも全体の入らない hub で横を選ぶ(${auto.pressed ?? "切り替えがない"}・${auto.layout})`)
  if (auto.s < 0.79 || auto.s > 1.01) fail(`自動の最初の表示が、等倍か、幅に入れるために縮めた大きさ(0.8 まで)でない(倍率 ${auto.s})`)
  if (auto.r.l < auto.f.l - 1 || auto.r.r > auto.f.r + 1 || auto.r.t - auto.f.t > 40)
    fail(`自動の図が枠の幅に入らないか、上端から始まらない(左 ${Math.round(auto.r.l - auto.f.l)}・右 ${Math.round(auto.f.r - auto.r.r)}・上 ${Math.round(auto.r.t - auto.f.t)}px)`)
  // 大きく見る画面: 拡大縮小のボタンは図の枠の内側の一番上の行(文書で図の操作のボタンを置く行)にあり、図を動かす所に重ならない。画像のボタンもある。
  // 縮めて枠に入った向きは真ん中に置かれる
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
  for (let i = 0; i < 4; i++) await ov.locator('[data-zoom-band] [aria-label="縮小"]').click()
  const centered = async () => {
    const r = await read()
    const g = { l: r.r.l - r.f.l, r: r.f.r - r.r.r, t: r.r.t - r.f.t, b: r.f.b - r.r.b }
    // 部品の外接で見るので、図の範囲(余白・線のラベル込み)との差の分だけ許す(片側の縁を線の束が走る配置では 50px ほど)。直す前は片側に 360px 寄っていた
    // 入らない向きは、片側だけ空いていない(空きは図の周りの余白まで)
    const axis = (a, z) => (Math.min(a, z) < -1 ? Math.max(a, z) <= 40 : Math.abs(a - z) <= 60)
    return axis(g.l, g.r) && axis(g.t, g.b) ? true : g
  }
  let c
  if (!(await until(async () => (c = await centered()) === true, 3000))) fail(`大きく見る画面で縮めて枠に入った図が、真ん中に置かれない(${JSON.stringify(c)})`)
  await ov.locator('[data-orient="down"]').click()
  await until(async () => (await read()).layout !== "RIGHT", 5000)
  await settle()
  const down = await read()
  if (down.layout === "RIGHT") fail("縦を選んでも縦の配置にならない")
  await ov.locator('[data-orient="right"]').click()
  await until(async () => (await read()).layout === "RIGHT", 5000)
  await settle()
  const right = await read()
  if (right.layout !== "RIGHT") fail(`横を選んでも横に流す配置にならない(${right.layout})`)
  if (right.s < 0.79 || right.s > 1.01) fail(`横の最初の表示が、等倍か、幅に入れるために縮めた大きさ(0.8 まで)でない(倍率 ${right.s})`)
  if (!(right.aspect > down.aspect)) fail(`横の図が縦の図より横長でない(横 ${right.aspect.toFixed(2)}・縦 ${down.aspect.toFixed(2)})`)
  // 縦は文書の中の配置(本文の縮図と同じ、横長の枠に向けて組んだ上から下の配置)で、列の幅に詰めた配置ではないので線はもう短い。
  // 横は線を遠回りさせない(縦より線の合計が3割以上長いと、横を選ぶと線を追いにくくなる)
  if (!(right.wires < down.wires * 1.3)) fail(`横にすると線の長さの合計が縦よりはっきり長くなる(横 ${Math.round(right.wires)}・縦 ${Math.round(down.wires)})`)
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
  for (let i = 0; i < 40; i++) await page.mouse.wheel(300, 0)
  await still(() => ov.evaluate((o) => o.querySelector(".react-flow__viewport")?.style.transform), 2000)
  const end = await read()
  if (end.r.r > end.f.r + 1) fail(`横に送っても右端の部品が枠の外に残る(${Math.round(end.r.r - end.f.r)}px)`)
  // 覚える: 閉じて開き直す・読み込み直す
  await page.keyboard.press("Escape")
  await open(arch)
  if ((await read()).layout !== "RIGHT") fail("閉じて開き直すと、選んだ横の向きを忘れる")
  await page.keyboard.press("Escape")
  await page.reload()
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await open(arch)
  const again = await read()
  if (again.layout !== "RIGHT" || again.pressed !== "right") fail("読み込み直すと、選んだ横の向きを忘れる")
  await page.keyboard.press("Escape")
  // 文書の中の図は、向きを選ぶ前の配置のまま
  const inline = await arch.evaluate((a) => a.querySelector("[data-layout]").dataset.layout)
  if (inline !== inline0) fail(`横を選んだあと、文書の中の図の配置が変わる(${inline0} → ${inline})`)
  // 手順図: 横で次へを進めると、いまの手順のラベルが枠の中に来る(右の外の手順へは横に送る)
  await page.goto(base + "sso.html")
  const flow = page.locator("main [data-block]:has([data-flow-steps])").first()
  await flow
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await open(flow)
  await ov.locator('[data-orient="right"]').click()
  await until(async () => (await read()).layout === "RIGHT", 5000)
  await settle()
  // 読める大きさの下限で横に全部入るときは、拡大して右の外に手順がある状態にしてから確かめる
  for (let i = 0; i < 4; i++) {
    const r = await read()
    if (r.r.r > r.f.r + 1) break
    await ov.locator('[data-zoom-band] [aria-label="拡大"]').first().click()
    await settle()
  }
  let sent = false
  // 右の外の手順に着くまで進める(読める大きさで描くと、左の数手順は枠の中にある)
  const steps = Math.min(12, await ov.locator("[data-player] [data-progress] button").count())
  for (let k = 0; k < steps && !sent; k++) {
    await ov.locator('[data-player] button[aria-label="次へ"]').click()
    let r
    await until(async () => {
      r = await ov.evaluate((o) => {
        const cur = o.querySelector("[data-stage][data-current]") ?? o
        const f = cur.querySelector("[data-layout]").getBoundingClientRect()
        const ls = [...cur.querySelectorAll(".react-flow__edgelabel-renderer > [data-on], .react-flow [data-loop][data-on]")].map((e) => e.getBoundingClientRect())
        const x = /translate\(([-\d.]+)px/.exec(cur.querySelector(".react-flow__viewport").style.transform)?.[1]
        return {
          inside: ls.length > 0 && ls.every((q) => q.left >= f.left - 1 && q.right <= f.right + 1),
          x: Number(x),
          player: !!o.querySelector("[data-player]")?.checkVisibility(),
        }
      })
      return r.inside
    }, 4000)
    if (!r.inside) fail(`横の手順図で、手順 ${k + 1} のラベルが枠の中に来ない`)
    if (!r.player) fail(`横の手順図で、手順 ${k + 1} のとき再生の操作が見えない`)
    if (r.x < -1) sent = true
  }
  if (!sent) fail("横の手順図で、次へで進めても右の外の手順へ横に送られない")
  // 縦の大きく見る画面で続きの図を再生: いまの手順の図の場所が送られ、光っている手順のラベルと吹き出しが図の場所に見える。
  // 吹き出しは図の枠の中に収まり、部品をほとんど隠さない(隠すのは2割まで)
  await ov.locator('[data-orient="down"]').click()
  await until(async () => (await read()).layout !== "RIGHT", 5000)
  await settle()
  const total = Number(/\/\s*(\d+)/.exec(await ov.locator("[data-player] [data-pos]").innerText())?.[1] ?? 0)
  // 横で進めた手順から始めず、最初の手順から順に進める
  await ov.locator("[data-player] [data-progress] button").first().click()
  // 進みバーは Tab で1度だけ止まるスライダーで、いまの手順を名前で読み上げ、→ で次の手順へ進む。フォーカスの輪郭線は、はみ出しを切る箱の外に出る
  {
    const bar = ov.locator("[data-player] [data-progress]")
    const tabs = await ov.locator("[data-player]").evaluate((p) => [...p.querySelectorAll("button, [tabindex]")].filter((e) => e.tabIndex >= 0).length)
    if (tabs !== 5) fail(`再生の操作で Tab の止まる所が 5 つ(前へ・再生・次へ・バー・速さ)でない(${tabs} 個)`)
    await bar.focus()
    const before = await bar.getAttribute("aria-valuenow")
    await page.keyboard.press("ArrowRight")
    const after = await until(async () => (await bar.getAttribute("aria-valuenow")) === String(+before + 1), 2000)
    const v = await bar.evaluate((e) => ({
      text: e.getAttribute("aria-valuetext") ?? "",
      clip: getComputedStyle(e).overflow !== "visible" || getComputedStyle(e.parentElement).overflow !== "visible",
    }))
    if (!after) fail(`進みバーで → を押しても次の手順へ進まない(${before})`)
    if (!/^\d+ \/ \d+: \S+ \S/.test(v.text)) fail(`進みバーの読み上げに、いまの手順の番号と名前がない(${v.text})`)
    if (v.clip) fail("進みバーのフォーカスの輪郭線が、はみ出しを切る箱に切られる")
    await ov.locator("[data-player] [data-progress] button").first().click()
  }
  let stagesSeen = new Set()
  for (let k = 0; k < total; k++) {
    await ov.locator('[data-player] button[aria-label="次へ"]').click()
    let r
    await until(async () => {
      r = await ov.evaluate((o) => {
        const cur = o.querySelector("[data-stage][data-current]")
        if (!cur) return { ok: false, why: "いまの図がない" }
        const box = o.querySelector("[data-stages]")?.getBoundingClientRect() ?? o.getBoundingClientRect()
        const fr = cur.querySelector(".react-flow").getBoundingClientRect()
        const vis = { l: Math.max(box.left, fr.left), r: Math.min(box.right, fr.right), t: Math.max(box.top, fr.top, 0), b: Math.min(box.bottom, fr.bottom, innerHeight) }
        const inV = (q) => q.left >= vis.l - 1 && q.right <= vis.r + 1 && q.top >= vis.t - 1 && q.bottom <= vis.b + 1
        const ls = [...cur.querySelectorAll(".react-flow__edgelabel-renderer > [data-on], .react-flow [data-loop][data-on]")].map((e) => e.getBoundingClientRect())
        const bub = cur.querySelector("[data-bubble] > div")?.getBoundingClientRect()
        // 説明のない1つだけの手順の場面は吹き出しを出さない(読み上げ専用の文で伝える)。そのときは光るラベルが見えればよい
        const quiet = !bub && !!o.querySelector("[data-step-live]")?.textContent
        if (!ls.length || (!bub && !quiet)) return { ok: false, why: "光るラベルか吹き出しがない" }
        const hidden = ls.filter((q) => !inV(q)).length
        if (quiet) return { ok: !hidden, why: hidden ? `光るラベル ${hidden} 個が図の場所に見えない` : "", stage: cur.getAttribute("data-stage") }
        const ov = (q) =>
          (Math.max(0, Math.min(bub.right, q.right) - Math.max(bub.left, q.left)) * Math.max(0, Math.min(bub.bottom, q.bottom) - Math.max(bub.top, q.top))) / (q.width * q.height)
        const cover = Math.max(0, ...[...cur.querySelectorAll(".react-flow__node-comp")].map((n) => ov(n.getBoundingClientRect())))
        const why = hidden
          ? `光るラベル ${hidden} 個が図の場所に見えない`
          : !inV(bub)
            ? "吹き出しが図の場所に見えない"
            : cover > 0.2
              ? `吹き出しが部品の ${Math.round(cover * 100)}% を隠す`
              : ""
        return { ok: !why, why, stage: cur.getAttribute("data-stage") }
      })
      return r.ok
    }, 4000)
    if (!r.ok) fail(`縦の大きく見る画面の手順 ${k + 1} で、${r.why}`)
    stagesSeen.add(r.stage)
  }
  if (stagesSeen.size < 2) fail(`縦の大きく見る画面で、続きの図をまたいで再生できていない(${[...stagesSeen].join(" ")})`)
  // ストーリーの部品(ストーリーとフローが何組も並ぶ)を大きく見る: 横を選ぶと、どのフローの図も横に流す配置になり、図の高さが枠に入る
  // (ほかのストーリーの高さまで引いて、枠が 170px ほどに潰れていた)。次へで進めても横のまま、再生中に縦を選べば縦に組み替わる
  await page.goto(base + "smoke.html")
  await switchDoc(page, docId(join(root, "examples/devview.json")))
  const stories = page
    .locator("main [data-block]")
    .filter({ has: page.locator("[data-flow-steps] ~ *, [data-flow-steps]") })
    .filter({ has: page.locator('[data-ref="US-2"]') })
    .first()
  await stories
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await open(stories)
  const lays = () =>
    ov.evaluate((o) =>
      [...o.querySelectorAll("[data-layout]")].map((w) => {
        const f = w.getBoundingClientRect()
        const rs = [...w.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect())
        return { layout: w.dataset.layout, frame: Math.round(f.height), h: Math.round(Math.max(...rs.map((x) => x.bottom)) - Math.min(...rs.map((x) => x.top))) }
      }),
    )
  await ov.locator('[data-orient="right"]').click()
  let ls = []
  if (!(await until(async () => (ls = await lays()).length > 1 && ls.every((l) => l.layout === "RIGHT" && l.h <= l.frame + 1), 5000)))
    fail(`ストーリーの部品で横を選んでも、横に流す配置で枠に入らない図がある(${ls.map((l) => `${l.layout} 枠${l.frame}・図${l.h}`).join(" / ")})`)
  // 続きの図(段階)をまたいで進めても横のまま。続きの図に分かれた手順図(F-1)は前の節のストーリー(US-1)の部品に描き、この一覧ではチップになるので、
  // そちらを開いて、最初の図の最後の場面から次へで進める(選んだ向きは同じ文書で次に開いたときも使う)
  await page.keyboard.press("Escape")
  await open(
    page
      .locator("main [data-block]")
      .filter({ has: page.locator("[data-flow-steps] [data-stage] ~ [data-stage]") })
      .filter({ has: page.locator('[data-ref="US-1"]') })
      .first(),
  )
  const multi = ov
    .locator("[data-flow-steps]")
    .filter({ has: page.locator("[data-stage] ~ [data-stage]") })
    .first()
  const play = multi.locator("[data-player]")
  const stages = await multi.locator("[data-stage]").evaluateAll((es) => es.map((e) => e.dataset.stage))
  const firstEnd = Number(stages[0]?.split("-")[1] ?? 0)
  await play
    .locator("[data-progress] button")
    .nth(firstEnd - 1)
    .click()
  await play.locator('button[aria-label="次へ"]').click()
  await still(
    async () =>
      JSON.stringify(await lays()) +
      (await multi
        .locator("[data-stage][data-current]")
        .getAttribute("data-stage")
        .catch(() => "")),
    3000,
  )
  const crossed = await multi
    .locator("[data-stage][data-current]")
    .getAttribute("data-stage")
    .catch(() => null)
  if (stages.length < 2 || crossed !== stages[1]) fail(`ストーリーの部品の続きの図に分かれた手順図で、次へで続きの図へ進めない(${stages.join("・")} で ${crossed})`)
  if ((await lays()).some((l) => l.layout !== "RIGHT")) fail("ストーリーの部品で横を選んで続きの図へ進めると、横の配置が保たれない")
  await play.locator('button[aria-label="再生"]').click()
  await ov.locator('[data-orient="down"]').click()
  if (!(await until(async () => (await lays()).every((l) => l.layout !== "RIGHT"), 5000))) fail("ストーリーの部品の再生中に縦を選んでも、縦に組み替わらない")
  await play
    .locator('button[aria-label="止める"]')
    .click()
    .catch(() => {})
  await page.keyboard.press("Escape")
  // 段階に添付した図(クラス図)のモーダルにも縦・横の切り替えが出て、選ぶと配置が変わる
  await page.goto(base + "box-diagrams.html")
  const mark = page.locator('main [data-attach="V-11"]').first()
  await mark.waitFor({ timeout: 10000 }).catch(() => {})
  await mark.scrollIntoViewIfNeeded()
  await mark.click()
  const modal = page.locator('[data-view-modal="V-11"]')
  const shape = () => modal.evaluate((m) => m.querySelector("[data-zoom-view]")?.getBoundingClientRect()).then((r) => r && r.width / r.height)
  if (!(await until(async () => (await modal.locator("[data-node]").count()) > 5, 5000))) fail("添付した図 V-11 のモーダルにクラス図が出ない")
  else if (!(await modal.locator("[data-orient-toggle]").count())) fail("添付した図のモーダルに、縦・横の切り替えがない")
  else {
    await modal.locator('[data-orient="down"]').click()
    await still(shape)
    const tall = await shape()
    await modal.locator('[data-orient="right"]').click()
    if (!(await until(async () => (await shape()) > tall * 1.2, 5000)))
      fail(`添付した図のモーダルで横を選んでも、横長の配置にならない(縦 ${tall?.toFixed(2)}・横 ${(await shape())?.toFixed(2)})`)
  }
  await page.keyboard.press("Escape")
  // 本文の中の手順図の配置は、画面(ウインドウ)の高さに依らない(高い画面だけ別の配置になり、線が手順の説明の箱を貫いていた。部品カタログの F-1)。
  // 同じ線の手順を重ねたラベルのかたまり(2行以上)の中ほどを、どの線も貫かない(線は縁に沿わせる。縁から 8px の内側までは縁に沿うとみなす)
  const seen = async () => {
    const sec = page.locator('main section[data-ref="F-1"]').first()
    await sec.scrollIntoViewIfNeeded()
    await until(() => sec.evaluate((s) => !!s.querySelector(".react-flow__node-comp") && !s.querySelector(".react-flow.invisible")), 8000)
    return sec.evaluate((s) => {
      const w = s.querySelector("[data-layout]")
      const f = w.getBoundingClientRect()
      // 本文の図は縮図で、縮める倍率は画面の高さで変わる(高さの上限)。並びは縮める前の位置で比べる
      const one = w.querySelector(".react-flow__node-comp")
      const k = one ? one.getBoundingClientRect().width / one.offsetWidth : 1
      const nodes = [...w.querySelectorAll(".react-flow__node-comp")]
        .map((n) => {
          const q = n.getBoundingClientRect()
          return `${n.dataset.id}:${Math.round((q.left - f.left) / k)},${Math.round((q.top - f.top) / k)}`
        })
        .join(" ")
      const groups = new Map()
      for (const e of w.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]"))
        groups.set(e.dataset.edge, [...(groups.get(e.dataset.edge) ?? []), e.getBoundingClientRect()])
      const tall = [...groups.values()]
        .filter((rs) => rs.length > 1)
        .map((rs) => ({
          left: Math.min(...rs.map((r) => r.left)),
          right: Math.max(...rs.map((r) => r.right)),
          top: Math.min(...rs.map((r) => r.top)),
          bottom: Math.max(...rs.map((r) => r.bottom)),
        }))
      let pierced = 0
      for (const path of w.querySelectorAll(".react-flow__edge-path")) {
        const mx = path.getScreenCTM()
        for (let d = 0, len = path.getTotalLength(); d <= len; d += 4) {
          const p = path.getPointAtLength(d).matrixTransform(mx)
          if (tall.some((r) => p.x > r.left + 8 * k && p.x < r.right - 8 * k && p.y > r.top + 8 * k && p.y < r.bottom - 8 * k)) {
            pierced++
            break
          }
        }
      }
      return { layout: `${w.dataset.layout} ${nodes}`, pierced, tall: tall.length }
    })
  }
  await page.goto(base + "catalog.html")
  const low = await seen()
  await page.setViewportSize({ width: 1440, height: 1400 })
  await page.reload()
  const high = await seen()
  if (low.layout !== high.layout) fail(`本文の中の手順図(部品カタログの F-1)の配置が、画面の高さで変わる(高さ 900: ${low.layout} / 1400: ${high.layout})`)
  if (!low.tall) fail("部品カタログの F-1 に手順を重ねたラベルのかたまりがなく、線が貫かないかを確かめられない")
  if (low.pierced || high.pierced) fail(`手順図(部品カタログの F-1)で、線が手順を重ねたラベルのかたまりの中を貫く(${Math.max(low.pierced, high.pierced)} 本)`)
  await ctx.close()
}

// 拡大縮小のあとに配置を選び直す(自動のとき):
// - 大きく見る画面で縦を手で選んでいれば、縮めても組み替わらない
// - 大きく見る画面の ER 図は、横(参照の深さごとの列)が入る倍率まで縮めると横に組み替わり、等倍に戻すと元の幅に戻る
// Ctrl + ホイールの倍率は掛け算なので、同じ量を逆に回すと元の倍率に戻る
const checkZoomRelayout = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[zoom-relayout] ${m}`)
  const wheelZoom = async (root, dy, n = 3) => {
    const c = await root.evaluate((e) => {
      const r = e.getBoundingClientRect()
      return { x: (r.left + r.right) / 2, y: (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2 }
    })
    await page.mouse.move(c.x, c.y)
    await page.keyboard.down("Control")
    for (let i = 0; i < n; i++) await page.mouse.wheel(0, dy)
    await page.keyboard.up("Control")
  }
  await page.goto(base + "hub.html")
  const arch = page.locator('main [data-block="arch"]').first()
  await arch
    .locator(".react-flow__node-comp")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await arch.scrollIntoViewIfNeeded()
  await until(() => arch.evaluate((a) => !a.querySelector(".react-flow.invisible")), 5000)
  // 手で選んだ縦は、縮めても変わらない
  await arch.hover()
  await arch.locator("[data-expand]").first().click()
  const ov = page.locator("[data-overlay]")
  await until(() => ov.evaluate((o) => !!o.querySelector(".react-flow__node-comp") && !o.querySelector(".react-flow.invisible")), 8000)
  await ov.locator('[data-orient="down"]').click()
  const big = ov.locator("[data-layout]")
  // 自動は hub に横を選んで開くので、縦に組み直すのを待ってから測る
  await until(async () => (await big.evaluate((f) => f.dataset.layout)) !== "RIGHT", 5000)
  const before = await big.evaluate((f) => f.dataset.layout)
  await wheelZoom(big, 30)
  // 縮めた後、配置と倍率が止まるまで待ってから比べる。ビューアは拡大縮小が止まって SETTLE_MS(200ms)後に配置を選び直すので、
  // 続けて読んだ2回が同じ(still)では選び直しの前に止まったと見誤る。同じ値が 500ms 続くまで待つ
  const layoutNow = () =>
    big.evaluate((f) => `${f.dataset.layout} ${f.closest("[data-overlay]")?.querySelector("[data-zoom-view], .react-flow__viewport")?.getAttribute("style") ?? ""}`)
  let held = { v: undefined, since: 0 }
  await until(async () => {
    const v = await layoutNow()
    if (v !== held.v) held = { v, since: Date.now() }
    return Date.now() - held.since >= 500
  }, 8000)
  const after = await big.evaluate((f) => f.dataset.layout)
  if (after !== before) fail(`大きく見る画面で縦を選んだのに、縮めると組み替わる(${before} → ${after})`)
  await page.keyboard.press("Escape")
  // ER 図(大きく見る画面で。本文の図は縮図で、拡大縮小しない)
  await page.goto(base + "catalog.html")
  const er = page.locator('main [data-block="er"]').nth(2)
  await er.scrollIntoViewIfNeeded()
  await until(async () => (await er.locator("[data-copy]").count()) > 0, 8000)
  await er.locator("[data-thumb]").click()
  const eov = page.locator("[data-overlay]")
  await until(async () => (await eov.locator("[data-copy]").count()) > 0, 8000)
  const width = () => eov.evaluate((e) => e.querySelector("[data-zoom-view]").offsetWidth)
  // 元の幅は配置が落ち着いてから測る(箱が出た直後は詰め直しの途中で、重い機械では途中の幅を元の幅と取り違えた)
  await still(width)
  const w0 = await width()
  const pane = eov.locator('[role="group"][aria-label="ER図"]')
  await wheelZoom(pane, 30, 5)
  if (!(await until(async () => (await width()) > w0 * 1.2, 3000))) fail(`ER 図を縮めても、横に組み替わらない(幅 ${w0} → ${await width()})`)
  // 等倍に戻したときに元の配置へ戻るかは見ない。大きく見る画面のこの ER 図は読める大きさの下限(等倍)で開き、最初の配置も枠に入らないので、
  // 戻しても入る配置がなく今の配置のまま(onSettle)になる。元に戻るのは、本文の図を枠に合わせて縮めていたころの性質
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

const checkLayout = async (shared) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  if (!shared) await page.goto(base + "catalog.html")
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
  // 障害の部品をキーボードで選んでも、障害の輪(ring)は残り、フォーカスはその外側の輪郭線(outline)で別に出る(同じ box-shadow にすると輪が置き換わる)。
  // 選んだ部品は線のラベルの層より前に出る(説明の吹き出しの上にラベルが描かれないように)
  const down = page
    .locator('main [data-block="arch"]')
    .filter({ has: page.locator('[data-status="down"]') })
    .first()
  if (await down.count()) {
    await down
      .locator("[data-thumb]")
      .first()
      .click({ position: { x: 20, y: 20 } })
    const node = page.locator('[data-overlay] [data-status="down"][tabindex="0"]').first()
    if (!(await until(() => node.count().then((n) => n > 0), 4000))) failures.push("[layout] 大きく見た障害の構成図で、説明のある障害の部品が選べない")
    else {
      // マウスで開いたあとの focus() では :focus-visible にならないので、Tab で選ぶ
      for (let i = 0; i < 20 && !(await node.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab")
      const f = await node.evaluate((e) => {
        const s = getComputedStyle(e)
        const wrap = e.closest(".react-flow__node")
        const labels = e.closest(".react-flow__viewport").querySelector(".react-flow__edgelabel-renderer")
        const probe = document.createElement("i")
        document.body.append(probe)
        probe.style.color = "var(--color-err)"
        const err = getComputedStyle(probe).color
        probe.remove()
        return { ring: s.boxShadow.includes(err), outline: s.outlineStyle, z: +getComputedStyle(wrap).zIndex || 0, lz: +getComputedStyle(labels).zIndex || 0 }
      })
      if (!f.ring) failures.push("[layout] 障害の部品を選ぶと、障害の赤い輪が別の輪に置き換わる")
      if (f.outline === "none") failures.push("[layout] 障害の部品を選んでも、フォーカスの輪郭線が出ない")
      if (f.z <= f.lz) failures.push(`[layout] 選んだ部品が線のラベルの層の下にある(部品 ${f.z}・ラベル ${f.lz})。説明の吹き出しにラベルが重なる`)
    }
    // 大きく見る画面では、説明のない部品も含めてどの部品も選べ、Tab の順(DOM の順)は見た目の順(上から、同じ段は左から)。
    // 選ぶと、指を置いたときと同じくほかの部品が薄くなる
    const ord = await page
      .locator("[data-overlay] .react-flow")
      .first()
      .evaluate((f) => {
        const ns = [...f.querySelectorAll(".react-flow__node-comp [data-ref]")]
        const rs = ns.map((n) => n.getBoundingClientRect())
        const bad = rs.findIndex((r, i) => i > 0 && (r.top < rs[i - 1].top - r.height / 2 || (Math.abs(r.top - rs[i - 1].top) <= r.height / 2 && r.left < rs[i - 1].left)))
        return {
          all: ns.every((n) => n.getAttribute("tabindex") === "0" && n.getAttribute("role") === "group"),
          bad: bad < 0 ? "" : `${ns[bad - 1].dataset.ref} → ${ns[bad].dataset.ref}`,
        }
      })
    if (!ord.all) failures.push("[layout] 大きく見た構成図で、選べない部品があるか、部品に role がない")
    if (ord.bad) failures.push(`[layout] 大きく見た構成図の Tab の順が見た目の順と違う(${ord.bad})`)
    const plain = page.locator("[data-overlay] .react-flow__node-comp [data-ref]:not([aria-description])").first()
    if (await plain.count()) {
      await plain.focus()
      const dim = await until(
        () =>
          page
            .locator("[data-overlay] .react-flow")
            .first()
            .evaluate((f) => [...f.querySelectorAll(".react-flow__node-comp [data-ref]")].some((n) => n.className.includes("opacity-45"))),
        2000,
      )
      if (!dim) failures.push("[layout] 大きく見た構成図で、説明のない部品を選んでも線が強調されない")
    }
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
  // 影響の印は押すとその影響へ移るので、キーボードで選べるボタンで、行き先を名前に持つ。ハブの札は、同じ行き先の札どうしでも名前で見分けられる
  const a11y = await page.locator("main").evaluate((m) => {
    const imp = [...m.querySelectorAll("[data-impacts]")].filter((e) => e.tagName !== "BUTTON" || !e.getAttribute("aria-label")).length
    const hub = [...m.querySelectorAll("[data-hub-tag]")].map((e) => e.getAttribute("aria-label") ?? "")
    return { imp, hubDup: hub.filter((x, i) => !x || hub.indexOf(x) !== i) }
  })
  if (a11y.imp) failures.push(`[layout] 構成図の影響の印が、名前のあるボタンでない(${a11y.imp} 個)`)
  if (a11y.hubDup.length) failures.push(`[layout] ハブの札の読み上げの名前が空か重なる(${a11y.hubDup.slice(0, 2).join(" / ")})`)
  // 大きく見る画面は細部を読む所なので、手順図を等倍より小さく描かない(入らなければ送る)。端はぼかさない(グラデーションで部品を隠さない)
  const flowThumb = page.locator("main [data-flow-steps] [data-thumb]").first()
  if (await flowThumb.count()) {
    await flowThumb.scrollIntoViewIfNeeded()
    await flowThumb.click({ position: { x: 20, y: 20 } })
    if (
      await until(
        () =>
          page
            .locator("[data-overlay] .react-flow__viewport")
            .count()
            .then((n) => n > 0),
        4000,
      )
    ) {
      await settled(page, 300)
      const z = await page
        .locator("[data-overlay]")
        .evaluate((o) => ({ s: new DOMMatrix(getComputedStyle(o.querySelector(".react-flow__viewport")).transform).a, fades: o.querySelectorAll("[data-edge-more]").length }))
      if (z.s < 0.99) failures.push(`[layout] 大きく見た手順図が等倍より小さく描かれる(倍率 ${z.s.toFixed(2)})`)
      if (z.fades) failures.push(`[layout] 大きく見た手順図の端に、部品を隠すぼかしがある(${z.fades} か所)`)
    } else failures.push("[layout] 手順図の縮図を押しても、大きく見る画面が開かない")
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
  // 変更前後の ER 図(6テーブル)
  const er = page.locator('main [data-block="er"]').nth(2)
  // 列の変わったテーブルは、どの ER 図でも箱が左右(変更前・変更後)に分かれる(テーブルごとの新規・削除は1つの箱)
  const unsplit = await page
    .locator("main")
    .evaluate((m) => [...m.querySelectorAll("[data-col-change]:not([data-split]):not([data-table-change])")].map((e) => e.getAttribute("data-copy")))
  if (unsplit.length) failures.push(`[layout] 列の変わったテーブルが左右に分かれていない: ${unsplit.slice(0, 3).join(", ")}`)
  // 説明の吹き出しが出る文字にだけ印(点線の下線)がある
  const marks = await page.locator("main").evaluate((m) => {
    const bad = []
    for (const n of m.querySelectorAll(".react-flow__node [aria-description], .react-flow__node [aria-label]")) {
      const has = !!n.getAttribute("aria-description"),
        mark = !!n.querySelector("[data-has-tip]")
      if (has !== mark) bad.push(n.getAttribute("aria-label"))
    }
    return bad
  })
  if (marks.length) failures.push(`[layout] 説明の有無と印(点線の下線)が合わない: ${marks.slice(0, 3).join(", ")}`)
  // 列の説明は、指を置かなくても ER 図の箱の中に出て、箱で切れない(箱の高さは説明を測って決める)
  const descs = await page.locator("main").evaluate((m) => {
    const out = { n: 0, bad: [] }
    for (const d of m.querySelectorAll("[data-block=er] [data-col-desc]")) {
      out.n++
      // 箱は overflow: hidden なので、文字の範囲が箱の枠の内側に入っているかで確かめる
      const box = d.closest("[data-copy]").getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(d)
      const r = range.getBoundingClientRect()
      // 縮図では箱の枠(1px)も縮むので、枠の太さは縮めた大きさで見る
      const k = box.width / d.closest("[data-copy]").offsetWidth
      if (!d.textContent || getComputedStyle(d).visibility !== "visible" || r.height < 1) out.bad.push(`${d.closest("[data-col]").dataset.col} が見えない`)
      else if (r.bottom > box.bottom - k + 0.5 || r.right > box.right - k + 0.5) out.bad.push(`${d.closest("[data-col]").dataset.col} が箱で切れる`)
    }
    // 説明の行数を測り違えると、その行から下が押し下がって最後の行が箱の外に出る。テーブルの説明は帯からはみ出す
    for (const box of m.querySelectorAll("[data-block=er] [data-copy]")) {
      const b = box.getBoundingClientRect()
      const rows = box.querySelectorAll("[data-col]")
      const k = b.width / box.offsetWidth
      if (rows.length && rows[rows.length - 1].getBoundingClientRect().bottom > b.bottom - k + 0.5) out.bad.push(`${box.dataset.copy} の最後の列が箱の外に出る`)
      const td = box.querySelector("[data-table-desc]")
      if (td) {
        const range = document.createRange()
        range.selectNodeContents(td)
        if (range.getBoundingClientRect().bottom > td.parentElement.getBoundingClientRect().bottom + 0.5) out.bad.push(`${box.dataset.copy} のテーブルの説明が帯からはみ出す`)
      }
    }
    return out
  })
  if (!descs.n) failures.push("[layout] ER 図の列の説明が、指を置く前から出ていない")
  if (descs.bad.length) failures.push(`[layout] ER 図の列の説明: ${descs.bad.slice(0, 3).join(" / ")}`)
  await er.scrollIntoViewIfNeeded()
  await er.locator("[data-expand]").first().click()
  const ov = page.locator("[data-overlay]")
  await until(async () => (await ov.locator("[data-copy]").count()) === 6, 5000).catch(() => {})
  await settled(page, 300)
  // オーバーレイは細部を読む画面なので、等倍より小さくしない。全体が入らなければ送る(端はぼかさない。グラデーションで部品を隠さない)
  const big = await ov.evaluate((e) => {
    const v = e.querySelector("[data-zoom-view]")
    const pane = v.closest('[role="group"]').getBoundingClientRect()
    const r = v.getBoundingClientRect()
    const out = r.top < pane.top - 1 || r.bottom > pane.bottom + 1 || r.left < pane.left - 1 || r.right > pane.right + 1
    return { s: r.width / v.offsetWidth, out, fades: e.querySelectorAll("[data-edge-more]").length }
  })
  if (big.s < 0.99) failures.push(`[layout] オーバーレイの ER 図が等倍より縮めて描かれている(倍率 ${big.s.toFixed(2)})`)
  if (big.fades) failures.push(`[layout] オーバーレイの ER 図の端に、部品を隠すぼかしがある(はみ出し ${big.out})`)
  await ctx?.close()
}

// テーブルの多い ER 図(カタログの15テーブル)を 1440px の幅で: 箱が横にも並んで図が低くなり、線は両端の箱の近くだけを通り、
// 1つのテーブルに入る線は列の行ごとに分かれる。大きく見るで開いた直後は、全体が枠に入るか、図の上端・中央から始まる
const checkErLayout = async (shared) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  const fail = (m) => failures.push(`[er] ${m}`)
  if (!shared) await page.goto(base + "catalog.html")
  const er = page
    .locator('main [data-block="er"]')
    .filter({ has: page.locator('[data-copy="audit_logs"]') })
    .filter({ has: page.locator('[data-copy="plans"]') })
    .first()
  await er.scrollIntoViewIfNeeded().catch(() => {})
  if (!(await until(async () => (await er.locator("[data-copy]").count()) >= 10 && (await er.locator("[data-rel]").count()) > 0, 8000))) {
    fail("テーブルの多い ER 図が見つからない")
    return ctx?.close()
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
  if (!g.side) fail("1440px の幅で、テーブルの箱が横に並んでいない(縦1列)")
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
  // 大きく見る: 開いた直後は、全体が枠に入るか、入らなければ図の上端から(横は中央)
  await er.locator("[data-expand]").first().click()
  const ov = page.locator("[data-overlay]")
  await until(async () => (await ov.locator("[data-copy]").count()) >= 10, 5000).catch(() => {})
  await settled(page, 300)
  const o = await ov.evaluate((e) => {
    const f = e.querySelector('[role="group"][aria-label="ER図"]').getBoundingClientRect()
    const v = e.querySelector("[data-zoom-view]").getBoundingClientRect()
    return {
      inside: v.left >= f.left - 1 && v.right <= f.right + 1 && v.top >= f.top - 1 && v.bottom <= f.bottom + 1,
      top: v.top - f.top,
      mid: v.left + v.width / 2 - (f.left + f.width / 2),
    }
  })
  if (!o.inside && (o.top < 0 || o.top > 40 || Math.abs(o.mid) > 2))
    fail(`大きく見るで開いた直後に、全体が枠に入らず、図の上端・中央からも始まらない(上 ${Math.round(o.top)}px・中心のずれ ${Math.round(o.mid)}px)`)
  // ER 図も縦・横を切り替えられる(切り替えると配置が変わることは er-straight で見る)。縮めて枠に入ったら、枠の真ん中に置く(ボタンは枠の外の帯)
  if (!(await ov.locator("[data-orient-toggle]").count())) fail("大きく見た ER 図に縦・横の切り替えがない")
  for (let i = 0; i < 5; i++) await ov.locator('[data-zoom-band] [aria-label="縮小"]').click()
  const mid = () =>
    ov.evaluate((e) => {
      const f = e.querySelector('[role="group"][aria-label="ER図"]').getBoundingClientRect()
      const v = e.querySelector("[data-zoom-view]").getBoundingClientRect()
      const g = [v.left - f.left, f.right - v.right, v.top - f.top, f.bottom - v.bottom]
      return Math.min(...g) >= -1 && Math.abs(g[0] - g[1]) <= 4 && Math.abs(g[2] - g[3]) <= 4 ? true : g.map(Math.round).join(",")
    })
  let m
  if (!(await until(async () => (m = await mid()) === true, 3000))) fail(`大きく見た ER 図を縮めても、枠の真ん中に置かれない(左・右・上・下 ${m})`)
  // 大きく見る画面では、テーブルをキーボードで選ぶと、指を置いたときと同じくそのテーブルの線が強調され、ほかの箱が薄くなる
  await ov
    .locator('[data-copy="orders"]')
    .first()
    .focus()
    .catch(() => {})
  const kb = await until(
    () =>
      ov.evaluate(
        (e) => e.querySelector('[data-copy="orders"]') === document.activeElement && [...e.querySelectorAll("[data-copy]")].some((b) => b.className.includes("opacity-45")),
      ),
    2000,
  )
  if (!kb) fail("大きく見た ER 図で、テーブルをキーボードで選べないか、選んでもそのテーブルの線が強調されない")
  await page.keyboard.press("Escape")
  // 状態遷移図に結んだ列(orders.status): ER 図の列の札は列名の欄に収まり、押すと本文のその状態遷移図が画面に出る。図の上には列のチップ
  const mark = er.locator('[data-states-mark="orders.status"]')
  if (!(await mark.count())) fail("状態遷移図に結んだ列 orders.status に、ER 図で状態遷移図へ移る札がない")
  else {
    const fit = await mark.evaluate((m) => m.getBoundingClientRect().right <= m.closest("[data-col]").getBoundingClientRect().right + 0.5 && m.scrollWidth <= m.clientWidth + 1)
    if (!fit) fail("ER 図の列の、状態遷移図へ移る札が箱からはみ出すか文字が切れる")
    await mark.click()
    const states = page.locator('main [data-states-column="orders.status"]')
    const shown = await until(
      () =>
        states.evaluate((s) => {
          const r = s.getBoundingClientRect()
          return r.top >= 0 && r.top < innerHeight
        }),
      3000,
    )
    if (!shown) fail("ER 図の列の札を押しても、結んだ状態遷移図が画面に出ない")
    if (!(await states.locator('[data-states-column-chip] [data-copy="orders"]').count())) fail("列に結んだ状態遷移図の上に、列のチップ(押すとテーブルへ移る)がない")
    // 列へのリンクは枠の中の枠にしない(縁のない、下線の付いた文字のリンク)
    const chipLook = await states
      .locator('[data-states-column-chip] [data-copy="orders"]')
      .first()
      .evaluate((e) => {
        const c = getComputedStyle(e)
        return { border: parseFloat(c.borderTopWidth), line: c.textDecorationLine }
      })
      .catch(() => null)
    if (chipLook && (chipLook.border > 0 || !chipLook.line.includes("underline")))
      fail(`列に結んだ状態遷移図の列へのリンクが、縁のない下線の付いた文字でない(縁 ${chipLook.border}px・${chipLook.line})`)
    // 始まり([*] -> pending)は黒丸1つ、終わり(shipped・cancelled -> [*])は二重丸が終わる状態ごとに。
    // 自分自身への遷移(pending -> pending)は箱の外へ出る輪で描かれ、そのラベルはどの状態の箱にも重ならない
    const g = await states.evaluate((s) => {
      const svg = s.querySelector("svg[role=group]")
      const boxes = [...svg.querySelectorAll("rect.fill-raised")].map((r) => r.getBoundingClientRect())
      const loop = [...svg.querySelectorAll("[data-state-edge]")].find((p) => p.dataset.from === p.dataset.to)
      const lb = loop && svg.querySelector(`[data-state-label="${loop.dataset.stateEdge}"] rect`)?.getBoundingClientRect()
      const lr = loop?.getBoundingClientRect()
      const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
      return {
        start: svg.querySelectorAll("[data-state-start]").length,
        end: svg.querySelectorAll("[data-state-end]").length,
        loop:
          !!loop &&
          !!lr &&
          ((b) => !!b && (lr.right > b.right + 8 || lr.left < b.left - 8 || lr.top < b.top - 8 || lr.bottom > b.bottom + 8))(
            svg.querySelector(`[data-state="${CSS.escape(loop.dataset.from)}"] rect`)?.getBoundingClientRect(),
          ),
        label: !!lb && !boxes.some((b) => over(lb, b)),
      }
    })
    if (g.start !== 1 || g.end !== 2) fail(`状態遷移図の始まり・終わりの印の数が違う(始まり ${g.start}・終わり ${g.end}。1 と 2 のはず)`)
    if (!g.loop) fail("状態遷移図の自分自身への遷移(pending -> pending)が、箱の外へ出る輪で描かれない")
    if (!g.label) fail("状態遷移図の自分自身への遷移のラベルが、状態の箱に重なる")
    // 状態に指を置くと、その状態に入る線と出る線が濃くなり、ほかの線は薄くなる(線の多い図で、どこから来てどこへ行けるかを追えるように)
    await states.locator('[data-state="pending"]').hover()
    const lit = await until(
      () =>
        states.evaluate((s) => {
          const es = [...s.querySelectorAll("[data-state-edge]")]
          const on = es.filter((e) => e.hasAttribute("data-on"))
          return (
            on.length > 0 &&
            on.every((e) => e.dataset.from === "pending" || e.dataset.to === "pending") &&
            es.some((e) => !e.hasAttribute("data-on") && Number(getComputedStyle(e).opacity) < 0.5)
          )
        }),
      2000,
    )
    if (!lit) fail("状態遷移図の状態に指を置いても、その状態に出入りする線が強調されない")
    await page.mouse.move(0, 0)
  }
  // 時刻・時間の条件(timer): 手順図の線のラベルと自分自身への手順の行に時計の印が出て、ラベルの文字は切れない
  const f12 = page.locator('main [data-ref="F-12"]').first()
  await f12.scrollIntoViewIfNeeded().catch(() => {})
  if (!(await until(async () => (await f12.locator("[data-timer-tag]").count()) >= 2, 5000))) fail("timer を書いた手順(F-12)の線のラベルと自分自身への手順の行に、時計の札が出ない")
  else {
    const cut = await f12.evaluate((f) =>
      [...f.querySelectorAll("[data-timer-tag]")]
        .filter((t) => t.scrollWidth > t.clientWidth + 1 || t.parentElement.scrollWidth > t.parentElement.clientWidth + 1)
        .map((t) => t.textContent),
    )
    if (cut.length) fail(`手順図の時計の札か、そのラベルの文字が切れる: ${cut.join(", ")}`)
  }
  // どの ER 図も、線と端の札・印は図の範囲(縮図に入れる大きさ)の内側にある。線の両端は、どれも両端のテーブルの左右の辺の上にある
  // (削除する関係・参照先を変えた関係の線も、その列の箱から出る。er-moved はその材料)
  const inside = (one) =>
    one.evaluate((e) => {
      const view = e.querySelector("[data-capture-view]")
      const f = view.getBoundingClientRect()
      const out = (q) => Math.max(f.left - q.left, q.right - f.right, f.top - q.top, q.bottom - f.bottom)
      return [...view.querySelectorAll("[data-copy], g[data-rel] path, g[data-rel] text, g[data-rel] circle")].flatMap((el) => {
        const d = out(el.getBoundingClientRect())
        return d > 0.5
          ? [
              `${el.closest("[data-rel]")?.dataset.rel ?? el.dataset.copy} の${el.tagName === "text" ? "札" : el.dataset.copy ? "箱" : "線"}が図の範囲の外へ ${Math.round(d)}px 出る`,
            ]
          : []
      })
    })
  // 線は、両端のほかのテーブルの箱を通らない。両端の行の高さが揃った、向かい合う箱どうしの線は、曲がりのない水平の直線
  for (const file of ["catalog.html", "warehouse.html", "er-straight.html", "er-moved.html"]) {
    await page.goto(base + file)
    const ers = page.locator('main [data-block="er"]')
    await ers
      .first()
      .locator("[data-rel]")
      .first()
      .waitFor({ timeout: 8000 })
      .catch(() => fail(`${file} の ER 図に線がない`))
    for (const one of await ers.all()) {
      await one.scrollIntoViewIfNeeded()
      await one
        .locator("[data-capture-view]")
        .waitFor({ timeout: 5000 })
        .catch(() => {})
      for (const b of await inside(one)) fail(`${file}: ${b}`)
      const bad = await one.evaluate((e) => {
        const out = []
        const view = e.querySelector("[data-capture-view]")
        const box = (n) => {
          const b = view.querySelector(`[data-copy="${CSS.escape(n)}"]`)
          return b && { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }
        }
        const onSide = (p, b) => b && (Math.abs(p.x - b.x) < 1.5 || Math.abs(p.x - b.x - b.w) < 1.5) && p.y > b.y && p.y < b.y + b.h
        const all = [...view.querySelectorAll("[data-copy]")].map((b) => [b.dataset.copy, box(b.dataset.copy)])
        for (const r of view.querySelectorAll("g[data-rel]")) {
          const d = r.querySelector("path").getAttribute("d")
          const n = (d.match(/-?[\d.]+/g) ?? []).map(Number)
          const first = { x: n[0], y: n[1] },
            last = { x: n[n.length - 2], y: n[n.length - 1] }
          if (!onSide(first, box(r.dataset.from)) || !onSide(last, box(r.dataset.to))) out.push(`${r.dataset.rel} の線が両端のテーブルの辺から出ていない`)
          // 曲がり角(roundedPath は角ごとに Q の制御点を置く)を始点・終点とつないだ折れ線で、ほかの箱を通るかを見る
          const toks = d.match(/[MLQ]|-?[\d.]+/g)
          const corners = toks.flatMap((t, i) => (t === "Q" ? [{ x: +toks[i + 1], y: +toks[i + 2] }] : []))
          const pts = [first, ...corners, last]
          for (const [name, b] of all) {
            if (name === r.dataset.from || name === r.dataset.to) continue
            const hit = pts.slice(1).some((q, i) => {
              const p = pts[i]
              return Math.min(p.x, q.x) < b.x + b.w - 1 && Math.max(p.x, q.x) > b.x + 1 && Math.min(p.y, q.y) < b.y + b.h - 1 && Math.max(p.y, q.y) > b.y + 1
            })
            if (hit) out.push(`${r.dataset.rel} の線が ${name} の箱を通る`)
          }
          // 両端が同じ高さで、2つの箱が横に向かい合う(間にほかの箱がない)なら、曲がらずに結べる
          const a = box(r.dataset.from),
            b = box(r.dataset.to)
          const [l, rr] = a.x < b.x ? [a, b] : [b, a]
          const facing =
            l.x + l.w < rr.x &&
            !all.some(
              ([nm, o]) =>
                nm !== r.dataset.from &&
                nm !== r.dataset.to &&
                o.x < rr.x &&
                o.x + o.w > l.x + l.w &&
                o.y < Math.max(first.y, last.y) + 1 &&
                o.y + o.h > Math.min(first.y, last.y) - 1,
            )
          if (facing && Math.abs(first.y - last.y) < 0.5 && corners.length) out.push(`${r.dataset.rel} の線は両端の行の高さが揃っているのに ${corners.length} 回曲がる`)
        }
        return out
      })
      for (const b of bad) fail(`${file}: ${b}`)
    }
  }
  if (!(await page.locator('main [data-block="er"] g[data-change="removed"]').count())) fail("er-moved.html に削除する関係の線がない")
  // 1280 の幅(本文の列 720px): 箱を1列に積んで入る ER 図(er-straight)・広い箱の脇に線を通す ER 図(ratelimit)も、線と札は枠の内側。
  // 列より広い箱のある ER 図(er-moved)は、横に送れることを端のぼかしで示す
  await page.setViewportSize({ width: 1280, height: 900 })
  for (const file of ["er-straight.html", "ratelimit.html", "er-moved.html"]) {
    await page.goto(base + file)
    const one = page.locator('main [data-block="er"]').first()
    await one.scrollIntoViewIfNeeded()
    await one
      .locator("g[data-rel]")
      .first()
      .waitFor({ timeout: 8000 })
      .catch(() => {})
    for (const b of await inside(one)) fail(`1280 の ${file}: ${b}`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  // buddies に buddy_builtins と buddy_profiles がつながる ER 図: 揃えられる線は曲がりが0。
  // 本文の列(縦の2列)では片方の列に2つが縦に並ぶので、揃うのは1本(もう1本は2回曲がる)。大きく見て横を選ぶと、参照される側から左に
  // buddy_builtins・buddies・buddy_profiles の3列になり、buddies が真ん中に来て、2本とも直線。縦に戻すと、縦長の配置に戻る
  const bends = (root) =>
    root.evaluate((e) =>
      Object.fromEntries([...e.querySelectorAll("g[data-rel]")].map((g) => [g.dataset.rel, (g.querySelector("path").getAttribute("d").match(/Q/g) ?? []).length])),
    )
  await page.goto(base + "er-straight.html")
  const straight = page.locator('main [data-block="er"]').first()
  await straight
    .locator("g[data-rel]")
    .nth(1)
    .waitFor({ timeout: 8000 })
    .catch(() => {})
  const inline = Object.values<number>(await bends(straight))
  if (inline.length !== 2 || !inline.includes(0) || inline.reduce((a, b) => a + b, 0) > 2)
    fail(`er-straight の本文の ER 図で、揃えられる線が直線にならない(曲がり ${inline.join("・")})`)
  // 列に指を置くとその列の線だけ、線に指を置くとその線だけが光り、ほかの線は薄くなる
  const lit = () =>
    straight.evaluate((e) =>
      Object.fromEntries(
        [...e.querySelectorAll("g[data-rel]")].map((g) => [g.dataset.rel, g.classList.contains("text-primary") ? "on" : g.classList.contains("opacity-25") ? "dim" : "idle"]),
      ),
    )
  await straight.locator('[data-copy="buddies"] [data-col="builtin_id"]').hover()
  let l = await lit()
  if (l["buddies.builtin_id"] !== "on" || l["buddy_profiles.buddy_id"] !== "dim") fail(`er-straight で列 builtin_id に指を置いても、その列の線だけが光らない(${JSON.stringify(l)})`)
  const hitAt = await straight.evaluate((e) => {
    const p = e.querySelector('g[data-rel="buddy_profiles.buddy_id"] [data-rel-hit]')
    if (!p) return null
    const q = p.getPointAtLength(p.getTotalLength() / 2)
    const m = p.getScreenCTM()
    return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f }
  })
  if (hitAt) await page.mouse.move(hitAt.x, hitAt.y)
  l = await lit()
  if (!hitAt || l["buddy_profiles.buddy_id"] !== "on" || l["buddies.builtin_id"] !== "dim") fail(`er-straight で線に指を置いても、その線だけが光らない(${JSON.stringify(l)})`)
  await page.mouse.move(0, 0)
  await straight.locator("[data-expand]").first().click()
  const sov = page.locator("[data-overlay]")
  await sov
    .locator("g[data-rel]")
    .nth(1)
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const aspect = () =>
    sov.evaluate((e) => {
      const v = e.querySelector("[data-zoom-view]")
      return v.offsetWidth / v.offsetHeight
    })
  await sov.locator('[data-orient="right"]').click()
  if (!(await until(async () => (await aspect()) > 2, 3000))) fail(`er-straight を大きく見て横を選んでも、横に流す配置にならない(横÷縦 ${(await aspect()).toFixed(2)})`)
  const wide = await bends(sov)
  const xs = await sov.evaluate((e) => Object.fromEntries([...e.querySelectorAll("[data-zoom-view] [data-copy]")].map((b) => [b.dataset.copy, b.offsetLeft])))
  if (!(xs.buddy_builtins < xs.buddies && xs.buddies < xs.buddy_profiles)) fail(`er-straight を横にすると、参照される側から左に並ばない(${JSON.stringify(xs)})`)
  if (Object.values(wide).length !== 2 || Object.values(wide).some((b) => b)) fail(`er-straight を横にすると、線が直線にならない(${JSON.stringify(wide)})`)
  await sov.locator('[data-orient="down"]').click()
  if (!(await until(async () => (await aspect()) < 1.6, 3000))) fail(`er-straight を大きく見て縦を選んでも、縦の配置に戻らない(横÷縦 ${(await aspect()).toFixed(2)})`)
  // 選んだ向きは文書ごとに覚えるので、ほかの確かめのために自動へ戻す
  await sov.locator('[data-orient="auto"]').click()
  await page.keyboard.press("Escape")
  await ctx?.close()
}

// 印刷(A4 の PDF)。本文が内側の箱でスクロールしたままだと1ページで切れ、上のバー・目次・図の操作のボタンまで刷られる。
// E-3 も1行の経路なので、配置が必要なのは全体図と手順図。両方の箱が表示されてから印刷・計測する。
async function openGateway(page: import("playwright-core").Page) {
  await page.goto(base + "gateway.html")
  await page.locator('main [data-ref="E-3"] [data-chain]').first().waitFor()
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

// 目次(D1 の見出しの並び: 9 個の ## と 2 個の ###、長い「Cloudflareの全体像とD1の分け方」を含む文書)。
// 目次は本文の列の右の縁のすぐ外に置き、列と一緒に動く。項目は1行で出すのが基本で、右の空きが足りるかぎり全部の項目が1行に入る幅まで広げる。
// 足りない幅では文節で折る(英数字の語の途中では折らない)。## は太く大きく、### は細く小さく字下げして従え、まとまりの間を空ける。
// 今の位置は太字と地の色で示し、### にいるときは親の ## の番号を濃くする
const checkToc = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[目次] ${m}`)
  await page.goto(base + "toc.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const read = () =>
    page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="目次"]')
      if (!(nav as HTMLElement)?.offsetParent) return null
      const col = document.querySelector("[data-column]").getBoundingClientRect()
      const n = nav.getBoundingClientRect()
      const links = [...nav.querySelectorAll("a")].map((a) => {
        const tn = [...a.childNodes].find((x) => x.nodeType === 3)
        const rects = [...(tn as Text).data].map((_, i) => {
          const r = document.createRange()
          r.setStart(tn, i)
          r.setEnd(tn, i + 1)
          return r.getBoundingClientRect()
        })
        // 行の折り目の前後の字(字の上端が下がる所)
        const breaks = rects.flatMap((r, i) => (i && r.top > rects[i - 1].top + 2 ? [(tn as Text).data.slice(i - 1, i + 1)] : []))
        const cs = getComputedStyle(a)
        const before = getComputedStyle(a, "::before")
        const box = a.getBoundingClientRect()
        return {
          text: (tn as Text).data,
          level: a.dataset.tocLevel,
          lines: breaks.length + 1,
          breaks,
          wordBreak: cs.wordBreak,
          weight: Number(cs.fontWeight),
          size: parseFloat(cs.fontSize),
          color: cs.color,
          bg: cs.backgroundColor,
          textLeft: rects[0].left,
          top: box.top,
          bottom: box.bottom,
          current: a.getAttribute("aria-current"),
          num: before.content,
          numColor: before.color,
        }
      })
      return { vw: innerWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), col: { l: col.left, r: col.right }, toc: { l: n.left, r: n.right }, links }
    })
  for (const width of [1920, 2560, 3440]) {
    await page.setViewportSize({ width, height: 1080 })
    await settled(page, 200)
    const m = await read()
    if (!m) {
      fail(`${width}px で目次が出ない`)
      continue
    }
    if (m.links.length !== 11) fail(`${width}px で目次の項目が 11 個でない(${m.links.length})`)
    // 目次は本文の列の右の縁から一定の間(2rem)の所にある。画面の右端に離れて置かない
    const gap = m.toc.l - m.col.r
    if (gap < 1.5 * m.rem || gap > 2.5 * m.rem) fail(`${width}px で目次が本文の列の右の縁のすぐ外にない(間 ${Math.round(gap)}px)`)
    // 余白が十分な幅では、本文の列は画面の中央にあり、目次の項目は全部1行
    if (Math.abs((m.col.l + m.col.r) / 2 - m.vw / 2) > 2) fail(`${width}px で本文の列が画面の中央にない`)
    const wrapped = m.links.filter((l) => l.lines > 1)
    if (wrapped.length) fail(`${width}px で目次の項目が1行に収まらない(${wrapped.map((l) => l.text).join("・")})`)
    if (width !== 1920) continue
    // 段の差: ## は太く大きく濃く番号付き、### は細く小さく、## の字の頭まで字下げする
    const heads = m.links.filter((l) => l.level === "head")
    const subs = m.links.filter((l) => l.level === "sub")
    if (heads.length !== 9 || subs.length !== 2) fail(`目次の ## と ### の数が 9 と 2 でない(${heads.length}・${subs.length})`)
    else {
      if (heads.some((h) => h.weight < 600) || subs.some((x) => x.weight >= 600 && !x.current)) fail("目次の ## が太字でないか、### が太字になっている")
      if (subs.some((x) => x.size >= heads[0].size)) fail("目次の ### の字が ## より小さくない")
      if (subs.some((x) => x.color === heads[0].color)) fail("目次の ### の字の色が ## と同じ濃さ")
      if (subs.some((x) => Math.abs(x.textLeft - heads[0].textLeft) > 2))
        fail(`目次の ### が ## の字の頭まで字下げされていない(## ${Math.round(heads[0].textLeft)}px・### ${subs.map((x) => Math.round(x.textLeft)).join("・")}px)`)
      if (heads.some((h) => !h.num.includes("counter"))) fail("目次の ## に番号が振られていない")
      // まとまりの間は、まとまりの中(## とその ###)の間より広い
      const idx = (l) => m.links.indexOf(l)
      const between = heads.slice(1).map((h) => h.top - m.links[idx(h) - 1].bottom)
      const within = subs.map((x) => x.top - m.links[idx(x) - 1].bottom)
      if (Math.min(...between) < Math.max(...within) + 4)
        fail(`目次のまとまりの間が、まとまりの中の間より広くない(間 ${Math.round(Math.min(...between))}px・中 ${Math.round(Math.max(...within))}px)`)
    }
    // 今の位置: ### を押すと、その項目が太字と地の色で光り、親の ## の番号が濃くなる
    await page.locator('nav[aria-label="目次"] a[data-toc-level="sub"]').first().click()
    if (!(await until(async () => (await page.locator('nav[aria-label="目次"] a[data-toc-level="sub"]').first().getAttribute("aria-current")) === "location")))
      fail("目次の ### を押しても、その項目が今の位置にならない")
    else {
      const c = await read()
      const cur = c.links.find((l) => l.current)
      const navBg = await page.locator('nav[aria-label="目次"]').evaluate((n) => getComputedStyle(n.closest("main") ?? document.body).backgroundColor)
      if (cur.weight < 600 || cur.bg === "rgba(0, 0, 0, 0)" || cur.bg === navBg) fail(`目次の今の位置が太字と地の色で示されない(太さ ${cur.weight}・地 ${cur.bg})`)
      const parent = c.links.filter((l, i) => l.level === "head" && i < c.links.indexOf(cur)).at(-1)
      const others = c.links.filter((l) => l.level === "head" && l !== parent)
      if (!parent || others.some((o) => o.numColor === parent.numColor)) fail("### を読んでいるとき、親の ## の番号がほかの ## と見分けられない")
    }
    // 取っ手で列を広げると、目次も取っ手と同じだけ動く
    await page.setViewportSize({ width: 2560, height: 1080 })
    await settled(page, 200)
    const h = await page.locator('[data-col-handle="right"]').boundingBox()
    const before = await read()
    await page.mouse.move(h.x + h.width / 2, 300)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + 100, 300, { steps: 5 })
    await page.mouse.up()
    await settled(page, 200)
    const after = await read()
    if (!after || Math.abs(after.toc.l - before.toc.l - 100) > 2)
      fail(`取っ手を 100px 動かしても、目次が一緒に 100px 動かない(${after ? Math.round(after.toc.l - before.toc.l) : "目次が消えた"}px)`)
    await page.locator('[data-col-handle="right"]').dblclick()
    await page.evaluate(() => localStorage.removeItem("devview:column"))
  }
  // 右の空きが足りない幅(文書の枠 1100px): 目次は畳まず、列は左へ寄って目次に場所を空け、入らない項目だけを折る。
  // 折るのは文節の区切りで、英数字の語(Cloudflare・D1・ID)の途中では折らない
  await page.setViewportSize({ width: 1100, height: 900 })
  await settled(page, 200)
  const n = await read()
  if (!n) fail("1100px で目次が出ない")
  else {
    if (n.toc.l < n.col.r) fail("1100px で本文の列が目次に重なる")
    if (n.toc.r > n.vw) fail("1100px で目次が画面の外にはみ出す")
    if (n.links.some((l) => l.wordBreak !== "auto-phrase")) fail("目次の項目が文節で折る指定(word-break: auto-phrase)になっていない")
    const cut = n.links.flatMap((l) => l.breaks.filter((b) => /^[A-Za-z0-9]{2}$/.test(b)).map((b) => `${l.text}(${b})`))
    if (cut.length) fail(`目次の項目が英数字の語の途中で折れる(${cut.join("・")})`)
  }
  // 狭い画面では目次を出さない
  await page.setViewportSize({ width: 900, height: 900 })
  await settled(page, 200)
  if (await read()) fail("900px で目次が出る(狭い画面では畳む)")
  await ctx.close()
}

// 未決事項のカードに決める人・期限・推す理由が出る。見出しより前の未決事項は目次から辿れる。
// 実装レビューの照合の件数が題の直下に出て、末尾の一覧と合う。名前を変えた列は、ER 図の変更前の側に前の名前で出る
const checkDecide = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[decide] ${m}`)
  await page.goto(base + "decide.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const card = page.locator('main article [data-ref="Q-1"]').first()
  const text = (loc) =>
    loc
      .first()
      .textContent({ timeout: 3000 })
      .catch(() => "")
  if (!(await text(card.locator("[data-owner]"))).includes("PM")) fail("未決事項のカードに決める人(owner)が出ない")
  if (!(await text(card.locator("[data-due]"))).includes("2026-12-20")) fail("未決事項のカードに期限(due)が出ない")
  // 決める人・期限はアイコンではなく字で書く(小さなアイコンは意味が読み取りにくい)
  if (
    !(await text(card.locator("[data-owner]"))).startsWith("決める人") ||
    !(await text(card.locator("[data-due]"))).startsWith("期限") ||
    (await card.locator("[data-owner] svg, [data-due] svg").count())
  )
    fail("決める人・期限が「決める人 PM」「期限 …」の字で出ない(アイコンのまま)")
  // 推す案と理由は、未決事項の下の1文「案1 を推す。理由」で言う(案の中に置くと、名前と印を2度出すことになる)
  const reason = await text(card.locator("[data-reason]"))
  if (!reason.startsWith("案1 を推す。") || !reason.includes("同意なし")) fail(`推す案と理由が未決事項の下の1文「案1 を推す。…」で出ない(${reason})`)
  // 目次に「目次」の字を置かない(見出しの並びで目次と分かる。UI を見れば分かるラベルは付けない)
  if (await page.locator('nav[aria-label="目次"] > :not(ol)').count()) fail("目次の上に、見れば分かる「目次」の字がある")
  // 目次: 見出しより前の未決事項は「決めてほしいこと」の項目になり、押すとその部品へ送る
  const links = page.locator('nav[aria-label="目次"] a')
  if ((await text(links)) !== "決めてほしいこと") fail(`見出しより前の未決事項が目次に出ない(目次の先頭: ${await text(links)})`)
  else {
    await until(() => page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible")), 5000)
    await page.locator("main").evaluate((m) => m.scrollTo(0, m.scrollHeight))
    await links.first().click()
    const seen = () =>
      card.evaluate((e) => {
        const r = e.getBoundingClientRect()
        return r.top >= 0 && r.top < innerHeight
      })
    if (!(await until(seen))) fail("目次の「決めてほしいこと」を押しても、未決事項の部品へ送られない")
    if (!(await until(async () => (await links.first().getAttribute("aria-current")) === "location"))) fail("未決事項の部品へ送っても、目次の「決めてほしいこと」が光らない")
  }
  // 実装レビューの要約: 題の直下にあり、件数が末尾の一覧と合い、違う・未実装があれば目立たせる。件数を押すと一覧へ移る
  const sum = await page.evaluate(() => {
    const s = document.querySelector("main header [data-review-summary]")
    const list = document.querySelector("main article [data-review-list]")
    return {
      // 題 → 要約 → 件数の順(件数は文書全体の要約の数字。題と、題を説明する1行の間に挟まない)
      under: !!s && s.parentElement?.lastElementChild === s && s.previousElementSibling?.matches("p"),
      tone: s?.getAttribute("data-review-summary"),
      head: s ? [...s.querySelectorAll("[data-n]")].map((n) => Number(n.textContent)) : [],
      // 一覧の頭には件数を出さない(件数は文書の頭の要約の1か所。押せる件数と押せない件数を同じ見た目で2か所に並べない)
      listCounts: list ? list.querySelectorAll(":scope > p [data-review]").length : -1,
    }
  })
  if (!sum.under) fail("実装レビューの件数の要約が、題と要約の後にない")
  if (sum.head.join(",") !== "1,1,1") fail(`要約の件数がデータと合わない(要約 ${sum.head.join(",")})`)
  if (sum.listCounts !== 0) fail(`結果の一覧の頭にも件数が出る(件数は文書の頭の要約の1か所: ${sum.listCounts})`)
  if (sum.tone !== "problems") fail("設計と違う・未実装があるのに、要約が目立たない")
  await page
    .locator('main header [data-review-summary] [data-count="diff"]')
    .click()
    .catch(() => fail("要約の件数を押せない"))
  const rowSeen = () =>
    page.locator('main article [data-review-list] [data-review-item="diff"]').evaluate((e) => {
      const r = e.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight
    })
  if (!(await until(rowSeen))) fail("要約の件数を押しても、結果の一覧のその状態の行へ移らない")
  // 目次は、送った行のある節を指す(前の節のままにしない)
  const tocOk = await until(
    () =>
      page.evaluate(() => {
        const el = document.querySelector('main article [data-review-list] [data-review-item="diff"]')
        const head = [...document.querySelectorAll("main article [data-heading]")].filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
        const cur = document.querySelector('nav[aria-label="目次"] [aria-current]')
        return !cur || cur.textContent === head?.textContent
      }),
    2000,
  )
  if (!tocOk) fail("要約の件数で結果の一覧へ移っても、目次が前の節を指したまま")
  // 結果の一覧のコードの場所: 本文に同じファイルの差分があり、その行が差分の範囲に入る場所だけがリンクで、押すとその差分のその行へ移る。
  // 指を置くと差分を吹き出しで見せる。範囲の外の行(差分のない場所)は文字のまま
  {
    const spots = await page.evaluate(() =>
      [...document.querySelectorAll('main article [data-review-list] [data-copy^="code:"]')].map((e) => ({ text: e.textContent, link: e.matches("button[data-code-link]") })),
    )
    const at = (t) => spots.find((x) => x.text === t)
    if (!at("src/routes/members.ts:14")?.link) fail(`差分のある場所(src/routes/members.ts:14)がリンクにならない(${JSON.stringify(spots)})`)
    if (!at("src/routes/members.ts:80") || at("src/routes/members.ts:80").link) fail(`差分の範囲の外の場所(src/routes/members.ts:80)が文字のままでない(${JSON.stringify(spots)})`)
    const link = page.locator("main article [data-review-list] button[data-code-link]").first()
    if (await link.count()) {
      await link.scrollIntoViewIfNeeded()
      await link.hover()
      const peek = page.locator('[data-slot="hover-card-content"][data-code-peek]')
      if (!(await until(async () => (await peek.locator('[data-line="+"]').count()) > 0))) fail("差分のある場所に指を置いても、差分が吹き出しで出ない")
      await page.mouse.move(0, 0)
      await link.click()
      const landed = () =>
        page.evaluate(() => {
          const l = document.querySelector('main article figure[data-diff-at] [data-landed][data-n="14"]')
          const r = l?.getBoundingClientRect()
          return !!r && r.top >= 0 && r.bottom <= innerHeight
        })
      if (!(await until(landed))) fail("差分のある場所を押しても、本文の差分のその行へ移って光らない")
    }
  }
  // 名前を変えた列: 変更前の側は前の名前、変更後の側は今の名前で、名前が変わったことを示す
  const er = page.locator('main article [data-block="er"]').first()
  await er
    .locator('[data-cell="before:role"]')
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const left = await text(er.locator('[data-cell="before:role"]'))
  const right = await text(er.locator('[data-cell="after:role"]'))
  if (!left.includes("is_admin") || left.includes("role")) fail(`名前を変えた列の変更前が前の名前で出ない(${left})`)
  // 変更後の側は今の名前だけ。改名は同じ行の左右の名前と ~ で読めるので、「← is_admin」を重ねて添えない
  if (!right.includes("role") || right.includes("is_admin")) fail(`名前を変えた列の変更後が今の名前だけで出ない(${right})`)
  // 名前に指を置くと、名前の変更と読める
  if (!(await er.locator('[data-renamed="after"][title^="名前を変更"]').count())) fail("名前を変えた列の名前に指を置いても、名前の変更と出ない")
  if (!(await er.locator('[data-renamed="before"] [data-changed="name"]').count())) fail("名前を変えた列の名前が強調されない")
  await ctx.close()
}

// 判断・確認の部品(判断・未決事項・案の比較・影響・注目点)は、1つの事実を1か所・1つの印で言う(scripts/fixtures/judge)。
// 極端なデータ(長い ID・長い名前・値のない項目・戻せない影響・コードのある注目点)でも崩れない。性質で確かめる:
// - 太字(600 以上)はカードの題と、案の比較のいちばん良い値と、戻せない影響の赤い字だけ
// - 推す案は未決事項の下の1文だけで言う。決めてほしいことはオレンジの ID と ask の文だけで言う。戻せないことは見出しの右の赤い字だけで言う
// - カードの中に、4辺の枠と角丸を持つ大きな箱(枠の中の枠)を置かない
// - ID の長さによらず、題の頭と本文の頭がそろう
const checkJudge = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[judge] ${m}`)
  await page.goto(base + "judge.html")
  if (
    !(await page
      .locator('main article [data-ref="R-2"]')
      .first()
      .waitFor({ timeout: 10000 })
      .then(
        () => true,
        () => false,
      ))
  ) {
    fail("判断・確認の部品の文書が描かれない")
    return ctx.close()
  }
  await page.evaluate(() => document.fonts.ready)
  const r = await page.evaluate(() => {
    const probe = document.createElement("i")
    document.body.append(probe)
    const tone = (v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color)
    const mod = tone("--color-mod")
    const faint = tone("--color-faint")
    probe.remove()
    const cards = [...document.querySelectorAll("main article [data-ref]")].filter((c) => /^[DQIR]-\d+$/.test((c as HTMLElement).dataset.ref))
    const own = (c, el) => el.closest("[data-ref]") === c
    const leaf = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())

    // 太字: 題(見出しの題の欄)・いちばん良い値・戻せない影響の赤い字のほかに、600 以上の字がない(コードの中の行番号などは数えない)
    const bold = cards.flatMap((c) =>
      [...c.querySelectorAll("*")]
        .filter((e) => own(c, e) && leaf(e) && +getComputedStyle(e).fontWeight >= 600)
        .filter(
          (e) =>
            !e.closest("[data-item-title]") &&
            !e.closest("[data-best]") &&
            !e.closest("[data-severe-label]") &&
            !e.closest("pre, figcaption") &&
            !e.closest("[data-hover-card], [data-slot=hover-card-content]"),
        )
        .map((e) => `${(c as HTMLElement).dataset.ref}「${e.textContent.trim().slice(0, 12)}」`),
    )
    // 推す案: 「推す案」の字がなく、未決事項の下の1文だけ
    const recLabels = document.querySelectorAll("main article [data-recommend]").length
    const q1Reason = document.querySelector('main article [data-ref="Q-1"] [data-reason]')?.textContent ?? ""
    // 案の比較: 灰色の棒がない。値のない項目は列ごと出さない。向きは多いほど良い列だけに書く
    const t1 = document.querySelector('main article [data-ref="Q-1"] [data-option-table]')
    const bars = document.querySelectorAll("main article [data-bar]").length
    const heads = t1 ? [...t1.querySelectorAll("[data-metric-head]")].map((h) => (h as HTMLElement).dataset.metricHead) : []
    const headText = t1 ? [...t1.querySelectorAll("[data-metric-head]")].map((h) => h.textContent) : []
    // 案の名前の列は、長い名前でも潰れない(16rem 以上)
    const nameCol = t1 ? Math.round(t1.querySelector("[data-option-row] td").getBoundingClientRect().width) : 0
    // どの案にも値のない項目しかない未決事項は、表ではなく案の一覧で出す
    const q2El = document.querySelector('main article [data-ref="Q-2"]')
    const q2 = { table: !!q2El?.querySelector("[data-option-table]"), list: q2El?.querySelectorAll("li[data-option]").length ?? 0 }
    // 影響: 戻せないことは見出しの右の赤い字だけ(性質の文で繰り返さない)。戻せるものは性質の文で言う
    const impacts = ["I-1", "I-2", "I-3"].map((id) => {
      const c = document.querySelector(`main article [data-ref="${id}"]`)
      const label = c?.querySelector("[data-severe-label]")?.textContent ?? ""
      const facts = [...(c?.querySelectorAll("[data-fact]") ?? [])].map((f) => f.textContent)
      // 性質の文の頭も本文の太さにする(全部を同じ重さの太字で積むと、どれが判断の材料か平らになり、赤い字の意味が弱まる)
      const heavy = [...(c?.querySelectorAll("[data-fact], [data-fact] *") ?? [])].some((e) => +getComputedStyle(e).fontWeight > 400)
      return { id, label, facts, heavy }
    })
    // 注目点: カードの中に「決めてほしいこと」の字がない。ask のあるカードは ID がオレンジ、ないカードは faint。ask は題のすぐ下(why より前)
    const focus = ["R-1", "R-2"].map((id) => {
      const c = document.querySelector(`main article [data-ref="${id}"]`)
      const ask = c?.querySelector("[data-ask]")
      const why = c?.querySelector("[data-why]")
      return {
        id,
        word: !!c && c.textContent.includes("決めてほしいこと"),
        idColor: c ? getComputedStyle(c.querySelector("[data-item-id]") ?? c).color : "",
        ask: !!ask,
        askFirst: !!ask && !!why && !!(ask.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING),
        askColor: ask ? getComputedStyle(ask).color : "",
      }
    })

    const ink = getComputedStyle(document.querySelector("main article")).color
    // 枠の中の枠: カードの中に、カードの半分より広く、4辺の枠と角丸を持つ箱がない
    const nested = cards.flatMap((c) => {
      const cw = c.getBoundingClientRect().width
      return [...c.querySelectorAll("*")]
        .filter((e) => {
          const s = getComputedStyle(e)
          const r = e.getBoundingClientRect()
          return r.width > cw / 2 && r.height > 40 && ["Top", "Right", "Bottom", "Left"].every((k) => parseFloat(s[`border${k}Width`]) > 0) && parseFloat(s.borderTopLeftRadius) > 0
        })
        .map((e) => `${(c as HTMLElement).dataset.ref} ${e.tagName.toLowerCase()}`)
    })
    // コードはカードの左右の端まで広げ、カードからはみ出さない
    const r1 = document.querySelector('main article [data-ref="R-1"]')
    const fig = r1?.querySelector("figure")
    const codeEdge = fig
      ? {
          l: Math.round(fig.getBoundingClientRect().left - r1.getBoundingClientRect().left),
          r: Math.round(r1.getBoundingClientRect().right - fig.getBoundingClientRect().right),
          b: Math.round(r1.getBoundingClientRect().bottom - r1.querySelectorAll("figure")[r1.querySelectorAll("figure").length - 1].getBoundingClientRect().bottom),
        }
      : null
    // ID の長さによらず、題の頭と本文の頭がそろう
    const align = ["D-1", "D-12", "Q-99", "Q-1"]
      .map((id) => {
        const c = document.querySelector(`main article [data-ref="${id}"]`)
        const title = c?.querySelector("[data-item-title]")
        const body = title?.parentElement?.nextElementSibling
        if (!title || !body) return `${id}: 題か本文がない`
        const bl = body.getBoundingClientRect().left + parseFloat(getComputedStyle(body).paddingLeft)
        const d = Math.round(title.getBoundingClientRect().left - bl)
        return d === 0 ? "" : `${id}: ${d}px`
      })
      .filter(Boolean)
    return { bold, recLabels, q1Reason, bars, heads, headText, nameCol, q2, impacts, focus, mod, faint, ink, nested, codeEdge, align }
  })
  if (r.bold.length) fail(`カードの題・いちばん良い値・戻せない影響の赤い字のほかに太字がある(${r.bold.slice(0, 6).join(" / ")})`)
  if (r.recLabels) fail(`推す案を「推す案」の字でも示している(未決事項の下の1文と重なる: ${r.recLabels}か所)`)
  if (!r.q1Reason.startsWith("案4 を推す。")) fail(`推す案が未決事項の下の1文「案4 を推す。…」で出ない(${r.q1Reason})`)
  if (r.bars) fail(`案の比較に数の棒が残る(${r.bars}本。少ないほど良い列では、いちばん長い棒がいちばん悪い値になる)`)
  if (r.heads.join() !== "月額の費用(税込み・試算),工数,処理量") fail(`どの案にも値のない項目が列として出る(${r.heads.join(" / ")})`)
  if (r.headText.some((h) => h.includes("少ないほど")) || !r.headText.find((h) => h.startsWith("処理量"))?.includes("多いほど良い"))
    fail(`良い向きが、多いほど良い列だけに書かれていない(${r.headText.join(" / ")})`)
  if (r.nameCol < 256) fail(`案の比較の案の名前の列が、長い名前で潰れる(${r.nameCol}px)`)
  if (r.q2.table || r.q2.list !== 2) fail(`どの案にも値のない項目しかない未決事項が、案の一覧で出ない(表 ${r.q2.table}・一覧 ${r.q2.list})`)
  for (const x of r.impacts)
    if (x.label && x.facts.some((f) => f.includes(x.label) || f.includes("元に戻せない")))
      fail(`${x.id} で戻せないことを2回言っている(見出しの「${x.label}」と、性質の文「${x.facts.find((f) => f.includes(x.label) || f.includes("元に戻せない"))}」)`)
  for (const x of r.impacts) if (x.heavy) fail(`${x.id} の性質の文に太字がある(太字は見出しの戻せない影響の赤い字だけ)`)
  const i1 = r.impacts.find((x) => x.id === "I-1")
  if (!i1.facts.some((f) => f.includes("直近7日分"))) fail(`一部しか戻せない影響の、戻せる範囲の説明が出ない(${i1.facts.join(" / ")})`)
  const i3 = r.impacts.find((x) => x.id === "I-3")
  if (i3.label || !i3.facts.some((f) => f.includes("元に戻せる"))) fail(`戻せる影響が、性質の文で「元に戻せる」と言わない(${i3.label}・${i3.facts.join(" / ")})`)
  for (const f of r.focus) {
    if (f.word) fail(`${f.id} のカードに「決めてほしいこと」の字がある(オレンジの ID と ask の文で足りる)`)
    if (f.ask && f.idColor !== r.mod) fail(`${f.id} は決めてほしいことがあるのに、ID がオレンジでない(${f.idColor})`)
    if (!f.ask && f.idColor !== r.faint) fail(`${f.id} は決めてほしいことがないのに、ID が faint でない(${f.idColor})`)
    if (f.ask && (!f.askFirst || f.askColor !== r.ink)) fail(`${f.id} の決めてほしいことが、題のすぐ下の本文の色の文でない(why より前 ${f.askFirst}・色 ${f.askColor})`)
  }
  if (r.nested.length) fail(`カードの中に枠の中の枠がある(${r.nested.slice(0, 4).join(" / ")})`)
  if (!r.codeEdge || r.codeEdge.l !== 1 || r.codeEdge.r !== 1 || r.codeEdge.b !== 1) fail(`注目点のコードが、カードの左右と下の端まで広がらない(${JSON.stringify(r.codeEdge)})`)
  if (r.align.length) fail(`ID の長さで、題の頭と本文の頭がずれる(${r.align.join(" / ")})`)
  // 検証結果のボタンは、書いている最中(serve)だけに出す。書き出した HTML を開くのは読み手で、書き手への注意を直せない
  if (await page.locator('[aria-label="検証結果"]').count()) fail("書き出した HTML に検証結果のボタンが出る(書き手への注意が読み手に見える)")
  // ブラウザのタブの題は文書の題(どの文書でも「devview」だと、複数開いたときに区別できない)
  const title = await page.title()
  if (!title.startsWith("判断・確認の部品の極端なデータ")) fail(`タブの題が文書の題でない(${title})`)
  // 文書の頭は、題 → 要約 → 照合の件数の順(題と、題を説明する1行を離さない)
  const order = await page.evaluate(() =>
    [...document.querySelectorAll("main header > *")].map((e) => (e.matches("h1") ? "題" : e.matches("[data-review-summary]") ? "件数" : "要約")).join(" → "),
  )
  if (order !== "題 → 要約 → 件数") fail(`文書の頭の並びが「題 → 要約 → 件数」でない(${order})`)
  // 検索は、影響のカードに出る性質の文(「元に戻せない」)でも影響を引ける
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
  await page.keyboard.type("元に戻せない")
  if (!(await until(async () => (await page.locator('[cmdk-item][data-value="ref:I-2"]').count()) > 0, 2000))) fail("検索で「元に戻せない」と打っても、戻せない影響(I-2)が出ない")
  await page.keyboard.press("Escape")
  await ctx.close()
}

// 実装レビュー・API・データの見え方(scripts/fixtures/order-history):
// - 設計どおりの照合も、根拠(note)を書いたものは一覧に出る。件数を押すと、その状態の行そのものが画面に入り、目次がその節になる
// - ストーリーの概要(ホバー)の受け入れ条件にチェックの印がなく、照合の結果と根拠が出る
// - API の概要は、受け取る・返す項目に変更の区分(削除の取り消し線・ピル)を付ける
// - エラーに変更のピルと返すヘッダが出る。ANY の札
// - 複合索引は1つの行に列の順と DESC で出て、ER 図の箱からはみ出さない。新規のテーブルは左右に分けない。保持期限の [[ID]] はチップになる
const checkOrderHistory = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[order-history] ${m}`)
  await page.goto(base + "order-history.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  const text = (loc) =>
    loc
      .first()
      .textContent({ timeout: 3000 })
      .catch(() => "")
  const list = page.locator("main article [data-review-list]")
  if (!(await text(list.locator('[data-review-item="ok"][data-copy="US-1"]'))).includes("0.38")) fail("設計どおりの照合の根拠(note)が一覧に出ない")
  // 件数を押すと、違いのある行が画面に収まり、目次はその節になる
  await page
    .locator('main header [data-review-summary] [data-count="diff"]')
    .click()
    .catch(() => fail("要約の件数を押せない"))
  const row = list.locator('[data-review-item="diff"]')
  const inView = () =>
    row.evaluate((e) => {
      const r = e.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight
    })
  if (!(await until(inView))) fail("要約の「設計と違う」を押しても、違いのある行が画面に収まらない")
  const current = () => text(page.locator('nav[aria-label="目次"] a[aria-current]'))
  if (!(await until(async () => (await current()) === "設計との照合"))) fail(`件数を押した後の目次の現在地が行の節にならない(${await current()})`)
  // ストーリーの概要: チェックの印なし、照合の根拠あり
  await page.locator('main article p button[data-copy="US-1"]').first().hover()
  const pop = page.locator('[data-slot="hover-card-content"]').filter({ hasText: "注文履歴をすぐに見たい" })
  await pop
    .first()
    .waitFor({ timeout: 3000 })
    .catch(() => fail("ストーリーのチップに指を置いても概要が出ない"))
  const story = await pop
    .first()
    .evaluate((e) => ({
      bullets: e.querySelectorAll("[data-bullet]").length,
      checks: e.querySelectorAll("svg.lucide-check").length,
      note: e.querySelector('[data-review-note="ok"]')?.textContent ?? "",
    }))
    .catch(() => ({}))
  if (story.bullets !== 2 || story.checks) fail(`ストーリーの概要の受け入れ条件にチェックの印が付く(点 ${story.bullets}・チェック ${story.checks})`)
  if (!story.note?.includes("0.38")) fail(`ストーリーの概要に照合の根拠が出ない(${story.note})`)
  await page.mouse.move(0, 0)
  // API の概要: 削除した項目は取り消し線と「削除」、受け取る項目も出る
  await page.locator('main article p button[data-copy="E-1"]').first().hover()
  const api = page.locator('[data-slot="hover-card-content"]').filter({ hasText: "total_pages" })
  await api
    .first()
    .waitFor({ timeout: 3000 })
    .catch(() => fail("API のチップに指を置いても概要が出ない"))
  const fields = await api
    .first()
    .evaluate((e) => {
      const f = (n) => e.querySelector(`[data-mini-field="${n}"]`)
      const struck = (n) => getComputedStyle(f(n)?.querySelector("code") ?? e).textDecorationLine
      return {
        total: f("total_pages")?.dataset.change,
        totalText: f("total_pages")?.textContent ?? "",
        struck: struck("total_pages"),
        page: f("page")?.dataset.change,
        cursor: f("cursor")?.textContent ?? "",
      }
    })
    .catch(() => ({}))
  if (fields.total !== "removed" || !fields.totalText.includes("削除") || !fields.struck?.includes("line-through"))
    fail(`API の概要で、削除した返す項目に取り消し線と「削除」がない(${fields.totalText} / ${fields.struck})`)
  if (fields.page !== "removed" || !fields.cursor.includes("新規")) fail("API の概要に、受け取る項目の変更が出ない")
  await page.mouse.move(0, 0)
  // エラー: 変更のピル・取り消し線・返すヘッダ。すべてのメソッドの札
  const errs = await page.evaluate(() => {
    const card = (id) => document.querySelector(`main article [data-ref="${id}"]`)
    const e1 = [...(card("E-1")?.querySelectorAll("[data-error]") ?? [])]
    const e2 = card("E-2")?.querySelector("[data-error]")
    return {
      method: card("E-2")?.querySelector("[data-method]")?.textContent,
      newPill: e1.find((x) => (x as HTMLElement).dataset.change === "new")?.textContent ?? "",
      removedStruck: (() => {
        const x = e1.find((y) => (y as HTMLElement).dataset.change === "removed")?.querySelector("code")
        return x ? getComputedStyle(x).textDecorationLine : ""
      })(),
      headers: [...(card("E-2")?.querySelectorAll("[data-error-header]") ?? [])].map((h) => h.textContent).join(" "),
      // 返すヘッダはエラーの下に字下げした1行ずつ(エラーの文と同じ段落に流さず、項目の表と同じ列の行にする)
      headerLines: e2 ? [...card("E-2").querySelectorAll("tr[data-error-header]")].filter((h) => h.previousElementSibling?.matches("[data-error], [data-error-header]")).length : 0,
      // メソッドの札は色で分けない(GET・POST の色に意味を持たせない)。本文の文字と同じ色
      methodTone: (() => {
        const m = card("E-1")?.querySelector("[data-method]")
        return m ? [getComputedStyle(m).color, getComputedStyle(document.querySelector("main article")).color] : []
      })(),
      // 同じカードの受け取る・返す項目の表は、型・説明の列の左端がそろう
      cols: ["E-1", "E-2"].map((id) => {
        const lists = [...(card(id)?.querySelectorAll("[data-fields]") ?? [])]
        const left = (i) => [...new Set(lists.flatMap((l) => [...l.querySelectorAll(`tbody > tr > td:nth-child(${i})`)].map((c) => Math.round(c.getBoundingClientRect().left))))]
        return { id, lists: lists.length, type: left(2), desc: left(3) }
      }),
    }
  })
  if (errs.headerLines < 1) fail("エラーの返すヘッダが、エラーの下の字下げした行で出ない")
  if (errs.methodTone.length && errs.methodTone[0] !== errs.methodTone[1]) fail(`メソッドの札に色が付く(${errs.methodTone.join(" / ")})`)
  for (const c of errs.cols.filter((x) => x.lists > 1))
    if (c.type.length !== 1 || c.desc.length !== 1) fail(`${c.id} のカードで、受け取る・返す項目の表の列の左端がそろわない(型 ${c.type.join(", ")} / 説明 ${c.desc.join(", ")})`)
  if (!errs.cols.some((x) => x.lists > 1)) fail("受け取る・返す項目の表が2つ以上あるカードが見つからない(列がそろうかを確かめられない)")
  if (errs.method !== "ANY") fail(`すべてのメソッドの API の札が ANY にならない(${errs.method})`)
  if (!errs.newPill.includes("新規") || !errs.removedStruck.includes("line-through")) fail(`エラーの新規・削除の区分が出ない(${errs.newPill} / ${errs.removedStruck})`)
  if (!errs.headers.includes("Retry-After") || !errs.headers.includes("integer")) fail(`エラーの返すヘッダが出ない(${errs.headers})`)
  // ER 図: 複合索引は1行、新規のテーブルは左右に分けない、保持期限のチップ、はみ出さない
  const er = page.locator('main article [data-block="er"]').first()
  await er
    .locator("[data-index]")
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const box = await er.evaluate((root) => {
    const b = (n) => root.querySelector(`[data-copy="${n}"]`)
    const inside = (n) => {
      const o = b(n)?.getBoundingClientRect()
      return [...(b(n)?.querySelectorAll("[data-index], [data-retention]") ?? [])].every((e) => {
        const r = e.getBoundingClientRect()
        return o && r.right <= o.right + 0.5 && r.bottom <= o.bottom && e.scrollWidth <= e.clientWidth + 0.5
      })
    }
    const idx = [...(b("orders")?.querySelectorAll("[data-index]") ?? [])]
    return {
      cols: idx.map((e) => e.querySelector("[data-index-cols]")?.textContent),
      changes: idx.map((e) => e.dataset.change),
      removedStruck: idx[1] ? getComputedStyle(idx[1].querySelector("[data-index-cols]")).textDecorationLine : "",
      newSplit: !!b("order_events")?.hasAttribute("data-split"),
      newEmpty: b("order_events")?.querySelectorAll("[data-empty]").length,
      chip: !!b("order_events")?.querySelector('[data-retention] button[data-copy="Q-1"]'),
      inside: inside("orders") && inside("order_events"),
      // その列だけの一意の索引の外部キーは1対1、複合の一意の索引の外部キーは1対多
      receipt: [...root.querySelectorAll('[data-rel="order_receipts.order_id"] text')].map((t) => t.textContent),
      event: [...root.querySelectorAll('[data-rel="order_events.order_id"] text')].map((t) => t.textContent),
    }
  })
  if (box.receipt.includes("N") || !box.event.includes("N")) fail(`一意の索引の外部キーの何対何が違う(1列: ${box.receipt.join(" ")} / 複合: ${box.event.join(" ")})`)
  if (box.cols.join(" | ") !== "user_id, created_at DESC, id DESC | user_id") fail(`ER 図の箱で、複合索引が列の順と DESC の1行にならない(${box.cols.join(" | ")})`)
  if (box.changes.join() !== "new,removed" || !box.removedStruck.includes("line-through"))
    fail(`ER 図の箱で、足した・消した索引の区分が出ない(${box.changes.join()} / ${box.removedStruck})`)
  if (box.newSplit || box.newEmpty) fail("新規のテーブルの ER 図の箱が、空の変更前の欄と左右に分かれる")
  if (!box.chip) fail("ER 図の箱の保持期限の [[Q-1]] がチップにならない")
  if (!box.inside) fail("ER 図の箱の索引・保持期限の行が箱からはみ出す")
  await checkLandingReview(page, fail)
  await ctx.close()
}

// API の変更前と変更後: 項目の前の型が取り消し線で今の型と並び、改名が1行で出て、見出しに前のパスが出る。
// 影響のカードの赤い縁は戻せるかで決まり、費用があっても戻せる影響は赤くない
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

  // 見出しの id が一意で目次の href がそれを指すことは、全部の文書について checkFrame の outline で確かめる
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

// API ゲートウェイの文書(scripts/fixtures/gateway): 4つの部品の一直線の API は1行の流れ、前の API と同じ経路の API は図を省いてリンク、
// 分岐のある API・手順図・構成図では、呼び出し元(加盟店)が先(縦に流す配置では上、横に流す配置では左)に来る(戻る向きの Webhook に引っぱられない)
const checkGateway = async (width) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[gateway 幅 ${width}] ${m}`)
  await openGateway(page)
  const r = await page.evaluate(() => {
    const card = (id) => document.querySelector(`main article [data-ref="${id}"]`)
    const e1 = card("E-1")
    const e2 = card("E-2")
    const first = [...document.querySelectorAll("main .react-flow")].map((f) => {
      const where = f.closest("[data-ref]")?.getAttribute("data-ref") ?? "構成図"
      const dir = f.closest("[data-layout]")?.getAttribute("data-layout")
      const at = (id) => f.querySelector(`.react-flow__node-comp [data-ref="${id}"]`)?.getBoundingClientRect()
      const [m, g] = [at("merchant"), at("gateway")]
      // COLS(ゾーンごとの塊を縦に組んで横に並べる)では、前の塊は左、同じ塊の中では上
      return { where, dir, ok: !!m && !!g && (dir === "RIGHT" ? m.left < g.left : dir === "COLS" ? m.right <= g.left || m.top < g.top : m.top < g.top) }
    })
    return {
      e1Chips: e1?.querySelectorAll("[data-chain] .rounded-md").length ?? 0,
      e1Chain: !!e1?.querySelector("[data-chain]"),
      e1Graph: !!e1?.querySelector(".react-flow, [data-flow-steps]"),
      e2Same: e2?.querySelector('[data-same-route="api"]')?.textContent ?? "",
      e2SameTo: e2?.querySelector('[data-same-route="api"] [data-copy]')?.getAttribute("data-copy"),
      e2Graph: !!e2?.querySelector(".react-flow, [data-flow-steps]"),
      // 同じ並びの E-3(処理のあとに呼び出し元へ Webhook で知らせる)も、E-1・E-2 とそろえて1行の流れで出る
      e3Chain: !!card("E-3")?.querySelector("[data-chain]") && !card("E-3")?.querySelector(".react-flow, [data-flow-steps]"),
      // 折り返した1行の流れの行は、矢印からは始まらない(手順のラベルか部品のチップから始まる)
      arrowFirst: [...document.querySelectorAll("main article [data-chain]")].flatMap((c) => {
        const items = [...c.querySelectorAll(":scope > * > *, :scope > *")].filter((x) => x.getClientRects().length && getComputedStyle(x).display !== "contents")
        const left = Math.min(...items.map((x) => x.getBoundingClientRect().left))
        return [...c.querySelectorAll('svg[aria-label="へ"]')].filter((a) => a.getBoundingClientRect().left - left < 4).map(() => c.closest("[data-ref]")?.getAttribute("data-ref"))
      }),
      first,
    }
  })
  if (!r.e1Chain || r.e1Graph) fail(`4つの部品の一直線の API(E-1)が1行の流れで出ない(1行 ${r.e1Chain}・図 ${r.e1Graph})`)
  if (r.e1Chips !== 4) fail(`E-1 の1行の流れに部品が4つ並ばない(${r.e1Chips})`)
  if (!r.e2Same.includes("と同じ経路") || r.e2SameTo !== "E-1" || r.e2Graph)
    fail(`前の API と同じ経路の E-2 が、図を省いて E-1 を指さない(${r.e2Same} → ${r.e2SameTo}・図 ${r.e2Graph})`)
  if (!r.e3Chain) fail("同じ並びの E-1・E-2 が1行の流れなのに、E-3 だけ図で出る")
  if (r.arrowFirst.length) fail(`1行の流れが「→」から始まる行に折れる(${r.arrowFirst.join(" ")})`)
  const wheres = r.first
    .map((x) => x.where)
    .sort()
    .join(" ")
  if (wheres !== "F-1 構成図") fail(`構成図・手順図の図がそろわない(${wheres})`)
  for (const x of r.first) if (!x.ok) fail(`${x.where} の図(${x.dir})で、呼び出し元の加盟店が API ゲートウェイより先に来ない`)
  await ctx.close()
}

const checkApiMigration = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[api-migration] ${m}`)
  await page.goto(base + "api-migration.html")
  await page
    .locator('main article [data-ref="E-1"]')
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const r = await page.evaluate(() => {
    const card = document.querySelector('main article [data-ref="E-1"]')
    const rows = [...(card?.querySelectorAll("tr") ?? [])]
    const row = (name) => rows.find((tr) => tr.querySelector("td")?.textContent?.includes(name))
    const struck = (e) => !!e && getComputedStyle(e).textDecorationLine.includes("line-through")
    const amount = row("amount")
    const renamed = row("payment_method")
    const impact = (id) => {
      const c = document.querySelector(`main article [data-ref="${id}"]`)
      const label = c?.querySelector("[data-severe-label]")
      const look = label && getComputedStyle(label)
      return {
        severe: c?.hasAttribute("data-severe"),
        border: c ? getComputedStyle(c).borderTopColor : "",
        // 戻せない影響の赤は、見出しの右端の字1つだけ(枠・札の地・ID・本文を赤くしない)
        label: label?.textContent ?? "",
        labelPlain: !!look && /rgba\(.*, 0\)$|transparent/.test(look.backgroundColor) && parseFloat(look.borderTopWidth) === 0,
        reds:
          c && label
            ? [...c.querySelectorAll("*")].filter(
                (x) => x !== label && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && getComputedStyle(x).color === look.color,
              ).length
            : 0,
        icons: c ? c.querySelectorAll(":scope > div svg").length : 0,
      }
    }
    return {
      type: amount?.querySelector("td:nth-child(2)")?.textContent ?? "",
      typeStruck: struck(amount?.querySelector("td:nth-child(2) del")) && amount?.querySelector("td:nth-child(2) del")?.textContent === "string",
      renamedRows: rows.filter((tr) => /source|payment_method/.test(tr.querySelector("td")?.textContent ?? "")).length,
      renamed: renamed?.querySelector("td")?.textContent ?? "",
      renamedStruck: struck(renamed?.querySelector("[data-renamed-from] del")),
      head: card?.querySelector("[data-was-endpoint]")?.textContent ?? "",
      headStruck: struck(card?.querySelector("[data-was-endpoint] del")),
      i1: impact("I-1"),
      i2: impact("I-2"),
      i1Cost: document.querySelector('main article [data-ref="I-1"]')?.textContent ?? "",
      i2Cost: document.querySelector('main article [data-ref="I-2"]')?.textContent ?? "",
    }
  })
  if (!r.type.replace(/\s/g, "").startsWith("string→integer") || !r.typeStruck) fail(`項目の前の型が取り消し線で今の型と並ばない(${r.type})`)
  if (r.renamedRows !== 1 || !r.renamed.replace(/\s/g, "").startsWith("source→payment_method") || !r.renamedStruck)
    fail(`改名した項目が1行の「source → payment_method」で出ない(${r.renamedRows} 行: ${r.renamed})`)
  if (!r.head.includes("POST /v1/charges") || !r.headStruck) fail(`API の見出しに前のパスが取り消し線で出ない(${r.head})`)
  if (r.i1.severe || r.i1.label) fail("戻せる影響のカードに、戻せない影響の赤い字が出る")
  if (!r.i2.severe || r.i2.label !== "元に戻せない" || !r.i2.labelPlain) fail(`戻せない影響が、見出しの右端の枠のない赤い字「元に戻せない」で出ない(${r.i2.label})`)
  if (r.i1.border !== r.i2.border) fail("戻せない影響のカードの縁が赤い(赤は見出しの字の1か所だけ)")
  if (r.i2.reds) fail(`戻せない影響のカードに、見出しの字のほかにも赤い字が ${r.i2.reds} か所ある`)
  if (r.i1.icons || r.i2.icons) fail("影響のカードの文の前に飾りのアイコンがある(文がアイコンと同じことを言う)")
  if (!r.i1Cost.includes("費用・負荷が増える")) fail("戻せる影響の費用が本文に出ない")
  // 費用の向きは書いた値の符号から読む(「月額 -38万円」を「増える」と言わない)
  if (!r.i2Cost.includes("費用・負荷が減る") || r.i2Cost.includes("増える")) fail(`減る費用(月額 -38万円)が「費用・負荷が減る」と出ない`)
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
  await page.goto(base + file)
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
  for (const i of (await reachable(tips)).slice(0, 4)) await hover(stage.locator(tips).nth(i), `手順のラベル ${i + 1}`)
  const comps = ".react-flow__node-comp"
  for (const i of (await reachable(comps)).slice(0, 4)) await hover(stage.locator(comps).nth(i), `コンポーネント ${i + 1}`)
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
    await still(() => where("[data-bubble]"), 2000)
    const bad = await flow.evaluate(bubbleHides, ["[data-bubble]", true])
    if (bad) fail(`再生中の手順 ${k + 1} の吹き出しが隠す: ${bad}`)
    docked += await flow.locator('[data-bubble][data-side^="dock"]').count()
  }
  await ctx.close()
  // 狭い幅の分岐の場面は、図の中のどこに置いても文字を隠すので、図の上か下の帯に出る(帯に出す道を通っているか)
  if (file === "flow-room.html" && width < 800 && !docked) fail("図の中に置けない場面でも、吹き出しが図の上か下の帯に出ない")
}

const checkMigration = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await ctx.clock.install()
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[migration] ${m}`)
  await page.goto(base + "migration.html")
  let flow = page
    .locator("main section")
    .filter({ has: page.locator("[data-flow-steps]") })
    .first()
  await flow
    .locator(".react-flow__edgelabel-renderer > div")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await until(async () => {
    await ctx.clock.runFor(100)
    return page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible"))
  }, 5000)
  const r = await flow.evaluate((f) => {
    const labels = [...f.querySelectorAll(".react-flow__edgelabel-renderer > div:not([data-bubble])")]
    const strike = (e) => getComputedStyle(e).textDecorationLine.includes("line-through")
    const has = (t) => labels.filter((e) => e.textContent.includes(t))
    return {
      plain: has("注文を書く(正)").map((e) => ({ strike: strike(e) })),
      removed: has("注文を古い表に書く").map((e) => ({ strike: strike(e) })),
      // 手順の番号は data-step(丸数字)で見る(図の字は数字の太字にして描く)
      joined: labels.filter((e) => e.dataset.step === "④" && /\s5\s/.test(e.textContent)).map((e) => e.textContent),
      back: labels.filter((e) => e.dataset.step === "⑤").map((e) => ({ text: e.textContent, back: e.hasAttribute("data-back") })),
    }
  })
  if (r.plain.length !== 1) fail(`change のない手順「① 注文を書く(正)」が ${r.plain.length} 本の線に出る(1本だけに出てほしい)`)
  if (r.plain.some((x) => x.strike)) fail("change のない手順「① 注文を書く(正)」に取り消し線が付く")
  if (r.removed.length !== 1 || !r.removed[0].strike) fail("消える手順「⑥ 注文を古い表に書く」が、取り消し線つきで1本の線にだけ出ない")
  if (r.joined.length) fail(`行きの手順と戻りの手順が1つのラベルにつながって出る(${r.joined[0]})`)
  if (r.back.length !== 1 || !r.back[0].back) fail(`戻りの手順「⑤」が、戻りの線の別のラベルで出ない(${r.back.map((x) => x.text).join(" / ")})`)
  // 影響の ID は、見てわかる間(半角の空白1つでは詰まって「I-1I-3」に見える)か区切りの印をはさむ
  const ids = await page
    .locator('main [data-block="arch"] [data-impacts]')
    .first()
    .evaluate((e) => {
      const t = [...e.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.data.includes("I-3"))
      if (!t) return { text: e.textContent, gap: 0 }
      const rect = (i, j) => {
        const r = document.createRange()
        r.setStart(t, i)
        r.setEnd(t, j)
        return r.getBoundingClientRect()
      }
      const end = t.data.indexOf("I-1") + 3
      const start = t.data.indexOf("I-3")
      return { text: e.textContent, gap: rect(start, start + 1).left - rect(end - 1, end).right, mark: /[·,、/|]/.test(t.data.slice(end, start)) }
    })
    .catch(() => ({ text: "", gap: 0 }))
  if (!(ids.mark || ids.gap >= 8)) fail(`部品の箱の影響の ID が区切られていない(「${ids.text}」・間 ${Math.round(ids.gap)}px)`)
  // 再生中の吹き出し(大きく見る画面で): どの場面でも、光っている線のラベルを隠さない
  flow = await openFlow(page, flow, ctx.clock)
  const player = flow.locator("[data-player]")
  const scenes = await player.locator("[data-progress] button").count()
  if (!scenes) fail("手順図の再生の区切りがない")
  for (let k = 0; k < scenes; k++) {
    await player.locator("[data-progress] button").nth(k).click()
    // 手順を選ぶとページが吹き出しまで送られ、止めたままの指の下に部品が来ると、その部品へのホバーが再生の吹き出しより先に立つ
    // (ホバーした部品の説明を優先する作り)。ここでは吹き出しの置き場所を見るので、指を図の外へ逃がす
    await page.mouse.move(0, 0)
    let last = ""
    await until(async () => {
      await ctx.clock.runFor(100)
      const now = await flow.evaluate((f) => {
        const q = f.querySelector("[data-bubble] > div")?.getBoundingClientRect()
        return q ? `${Math.round(q.left)},${Math.round(q.top)}` : ""
      })
      const still = now !== "" && now === last
      last = now
      return still
    }, 3000)
    const hid = await flow.evaluate((f) => {
      const b = f.querySelector("[data-bubble] > div")?.getBoundingClientRect()
      const on = [...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-on]")]
      if (!b) return "吹き出しがない"
      if (!on.length) return "光っている線のラベルがない"
      return on
        .filter((l) => {
          const q = l.getBoundingClientRect()
          return Math.max(0, Math.min(b.right, q.right) - Math.max(b.left, q.left)) * Math.max(0, Math.min(b.bottom, q.bottom) - Math.max(b.top, q.top)) > 0.1 * q.width * q.height
        })
        .map((l) => `「${l.textContent}」を隠す`)
        .join(" ")
    })
    if (hid) fail(`再生中の手順 ${k + 1}: ${hid}`)
  }
  await ctx.close()
}

// 手順の多い流れ(SSO のログイン: 5部品・12手順・戻りあり): 続きの手順図に区切って描き、番号は通しで振る。手順ごとにラベルの行が1つで、行どうし・部品と重ならない。
// 戻りの手順は呼ぶ向きと逆向きの線に載る。must の手順は太字と地で示し、理由の文は図に常に出さず、指を置いたときの説明に出る。再生の区切りは手順の数と同じ。画面の外の手順を選ぶと、その手順まで送る
const checkSso = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  await ctx.clock.install()
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[sso] ${m}`)
  await page.goto(base + "sso.html")
  const flow = page.locator('main section[data-ref="F-1"]')
  await flow
    .locator(".react-flow__edgelabel-renderer > div")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await until(async () => {
    await ctx.clock.runFor(100)
    return page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible"))
  }, 5000)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/sso.json"), "utf8"))
  const steps = spec.flows[0].steps
  const names = Object.fromEntries(spec.components.map((c) => [c.id, c.name]))
  const r = await flow.evaluate((f) => {
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    const out = {
      stages: f.querySelectorAll("[data-stage]").length,
      lines: [],
      loops: [...f.querySelectorAll(".react-flow [data-loop]")].map((e) => ({ step: e.getAttribute("data-loop"), text: e.textContent })),
      edges: [...f.querySelectorAll(".react-flow__edge[aria-label]")].map((e) => e.getAttribute("aria-label")),
      overlap: [],
    }
    for (const rf of f.querySelectorAll(".react-flow")) {
      const ls = [...rf.querySelectorAll(".react-flow__edgelabel-renderer > div:not([data-bubble])")].map((e) => ({ e, r: e.getBoundingClientRect() }))
      const nodes = [...rf.querySelectorAll(".react-flow__node-comp")].map((e) => e.getBoundingClientRect())
      ls.forEach((x, i) => {
        out.lines.push({
          step: x.e.getAttribute("data-step"),
          text: x.e.textContent,
          must: x.e.hasAttribute("data-must") && !!x.e.querySelector("[data-must-bg]"),
          tip: x.e.getAttribute("data-tip-text") ?? "",
          back: x.e.hasAttribute("data-back"),
        })
        for (const y of ls.slice(i + 1)) if (hit(x.r, y.r)) out.overlap.push(`「${x.e.textContent}」と「${y.e.textContent}」`)
        if (nodes.some((n) => hit(x.r, n))) out.overlap.push(`「${x.e.textContent}」と部品の箱`)
      })
    }
    return out
  })
  if (r.stages < 2) fail(`12手順の流れが続きの手順図に区切られない(${r.stages} 枚)`)
  if (r.overlap.length) fail(`手順のラベルが重なる(${r.overlap.slice(0, 2).join(" / ")})`)
  const circled = (n) => String.fromCodePoint(0x2460 + n - 1)
  steps.forEach((s, i) => {
    const n = circled(i + 1)
    if (s.from === s.to) {
      const own = r.loops.filter((l) => l.step === n).map((l) => l.text)
      if (own.length !== 1) fail(`自分自身への手順 ${n} のループの行が1つでない`)
      else if (s.must && (own[0].includes("⚠") || own[0].includes(s.say.slice(0, 8)))) fail(`must の自分自身への手順 ${n} の行に ⚠ か理由の文が出る(${own[0]})`)
      return
    }
    const own = r.lines.filter((l) => l.step === n)
    if (own.length !== 1) return fail(`手順 ${n} のラベルの行が ${own.length} 個(1つずつ別の行にしてほしい: ${own.map((l) => l.text).join(" / ")})`)
    if (!own[0].text.includes(s.label)) fail(`手順 ${n} のラベルの行に「${s.label}」がない(${own[0].text})`)
    if (s.must && (!own[0].must || own[0].text.includes("⚠"))) fail(`must の手順 ${n} のラベルが太字と地の印でない(${own[0].text})`)
    // must の理由の文は図に常に出さず(文の箱が図に重なる)、ほかの手順の説明と同じく指を置いたときに出す
    const say = s.say?.replace(/[`*]/g, "").slice(0, 8)
    if (s.must && say && (own[0].text.includes(say) || !own[0].tip.includes(say))) fail(`must の手順 ${n} の理由の文が、図に常に出るか、指を置いたときの説明にない(${own[0].text})`)
    // 線の読み上げは「送り手 → 受け手: ラベル」。戻りの手順は送り手(呼ばれた側)から引かれた線に載る
    const edge = r.edges.find((a) => a.includes(n))
    if (!edge?.startsWith(`${names[s.from]} → ${names[s.to]}:`)) fail(`手順 ${n} の線の向きが手順と違う(${edge})`)
    if (s.type === "return" && !own[0].back) fail(`戻りの手順 ${n} が戻りの線(白抜きの矢じり)に載らない`)
  })
  // 再生の区切りは手順の数と同じ(大きく見る画面で)。本文の数字も手順の数
  if ((await flow.locator("[data-pos]").innerText()).trim() !== `${steps.length}手順`) fail("再生前の数字が手順の数でない")
  const player = (await openFlow(page, flow, ctx.clock)).locator("[data-player]")
  const segs = await player.locator("[data-progress] button").count()
  if (segs !== steps.length) fail(`再生の区切りが ${segs} 個(手順は ${steps.length})`)
  await ctx.close()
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
  await page.goto(base + "authz.html")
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
    if (s.parallel && !/-\d+$/.test(pf.nums[i])) fail(`並列の手順の番号が -1・-2 にならない(${pf.nums[i]})`)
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

// 手順図の分岐と読みやすさ(レート制限・推薦の ML 基盤の材料):
// - 分岐(when を続けた手順)は同じ番号の枝(⑤a・⑤b)で、枝ごとに条件の札を持ち、再生では1つの場面で枝を同時に光らせる
// - 1つの手順のラベルは1つの行。ループの行は文節の途中(「1 / つ」「引 / く」)で折れない
// - 同じ線の手順を重ねたかたまりの下を、ほかの線がくぐらない
// - 吹き出しの行の頭が「:」にならない
// - 大きく見る画面では、再生の操作がダイアログの中にあり、図の枠は操作の上で終わる
const checkFlowBranch = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  await ctx.clock.install()
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[flow-branch] ${m}`)
  const settle = () =>
    until(async () => {
      await ctx.clock.runFor(100)
      return page.locator("main").evaluate((m) => !m.querySelector(".react-flow.invisible") && !!m.querySelector(".react-flow__edgelabel-renderer > div"))
    }, 8000)
  // 図の中の文字と箱の性質(どの手順図にも当てはまる)
  const props = () =>
    page.locator("main article").evaluate((a) => {
      const out = []
      const split = (lines) => {
        for (let i = 1; i < lines.length; i++) {
          const [p, q] = [lines[i - 1].trimEnd(), lines[i]]
          if ((/[0-9]$/.test(p) && q.charCodeAt(0) > 127) || (/[\u4e00-\u9fff\u30a0-\u30ff]$/.test(p) && /^[\u3041-\u309f]/.test(q)))
            out.push(`文節の途中で折れる「${p.slice(-4)} / ${q.slice(0, 4)}」`)
        }
      }
      for (const f of a.querySelectorAll("[data-flow-steps]")) {
        const heads = new Map()
        const groups = new Map()
        for (const b of f.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]")) {
          const h = b.getAttribute("data-step")
          heads.set(h, (heads.get(h) ?? 0) + 1)
          const e = b.getAttribute("data-edge")
          groups.set(e, [...(groups.get(e) ?? []), b])
        }
        // 手順を重ねたかたまり(2行以上)の下を、ほかの線がくぐらない(自分の線は除く)。かたまりの文字の後ろは地の色で線を消すので、
        // くぐる線は途中で切れて見え、どこへ行く線か追えなくなる。枠がないので、かたまりの縁に接するだけの線は見た目に何も起きず数えない
        for (const [own, rows] of groups) {
          if (rows.length < 2) continue
          const rs = rows.map((x) => x.getBoundingClientRect())
          const r = {
            left: Math.min(...rs.map((q) => q.left)),
            right: Math.max(...rs.map((q) => q.right)),
            top: Math.min(...rs.map((q) => q.top)),
            bottom: Math.max(...rs.map((q) => q.bottom)),
          }
          for (const g of rows[0].closest(".react-flow").querySelectorAll(".react-flow__edge")) {
            if (g.getAttribute("data-id") === own) continue
            const path = g.querySelector("path.react-flow__edge-path")
            if (!path) continue
            const m = path.getScreenCTM()
            const L = path.getTotalLength()
            for (let t = 0; t <= L; t += 2) {
              const p = path.getPointAtLength(t)
              const x = m.a * p.x + m.c * p.y + m.e
              const y = m.b * p.x + m.d * p.y + m.f
              if (x > r.left + 1.5 && x < r.right - 1.5 && y > r.top + 1.5 && y < r.bottom - 1.5) {
                out.push(`「${rows[0].textContent.slice(0, 12)}」のかたまりの下を別の線がくぐる`)
                break
              }
            }
          }
        }
        for (const [h, n] of heads) if (n > 1) out.push(`手順 ${h} のラベルが ${n} 個の箱に分かれる`)
        for (const l of f.querySelectorAll(".react-flow [data-loop]")) {
          split([...l.querySelectorAll(".block")].map((c) => c.textContent))
        }
      }
      return out
    })
  // 場面ごとに(大きく見る画面で): 吹き出しの番号の書き方・行の頭が「:」でない
  const scenes = async (card) => {
    const source = new URL(page.url()).pathname
      .split("/")
      .pop()
      .replace(/\.html$/, ".json")
    const spec: Spec = JSON.parse(readFileSync(join(root, "scripts/fixtures", source), "utf8"))
    const id = await card.getAttribute("data-ref")
    const { steps } = spec.flows.find((f) => f.id === id)
    const { scenes } = flowScenes(steps)
    const flow = await openFlow(page, card, ctx.clock)
    const player = flow.locator("[data-player]")
    const n = await player.locator("[data-progress] button").count()
    for (let k = 0; k < n; k++) {
      await player.locator("[data-progress] button").nth(k).click()
      // 指は図の隅を通してから再生の操作の数字の上に置く(手順を押したときに図が送られ、指の下を通った部品へのホバーが残ると、
      // ホバーした部品の説明が再生の吹き出しより先に立つ。ここでは吹き出しの文を見るので、ホバーを外す)
      const bb = await flow.locator(".react-flow").last().boundingBox()
      if (bb) await page.mouse.move(bb.x + 2, Math.min(Math.max(bb.y + 2, 2), 898))
      await player.locator("[data-pos]").hover()
      // 説明のない単独の場面では吹き出しは出ない。選択が反映されたことを確認してから有無を検査する。
      const scene = scenes[k]
      const quiet = labelOnly(steps, scene)
      const selected = player.locator("[data-progress] button").nth(k)
      if (
        !(await until(async () => {
          await ctx.clock.runFor(100)
          if ((await selected.getAttribute("aria-current")) !== "step") return false
          return quiet || (await flow.locator(`[data-bubble] [data-scene="${k}"]`).count()) > 0
        }, 5000))
      )
        fail(`${id} の場面 ${k + 1} が表示されない`)
      const bad = await flow.evaluate((f) => {
        const b = f.querySelector("[data-bubble] > div")
        // 説明も添付もない1つだけの手順の場面は、吹き出しを出さない(ラベルと同じことを繰り返すだけなので)。ここでは出ている吹き出しの文だけを見る
        if (!b) return null
        // 吹き出しの文は行末まで流し込む(文節で折らない)。番号は図の線のラベルと同じ数字の太字(「1」「5a」。塗りの丸の「1」にすると、同じ手順が2つの見た目になる)
        if (getComputedStyle(b.querySelector("[data-scene]") ?? b).wordBreak === "auto-phrase") return "吹き出しの文を文節で折る"
        const odd = [...b.querySelectorAll("[data-step-badge]")].find(
          (x) => !/^\d+(?:[a-z]|-\d+)?$/.test(x.textContent) || getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)",
        )
        if (odd) return `吹き出しの番号「${odd.textContent}」が図のラベルと同じ書き方(数字の太字)でない`
        // 「:」は前の部品の名前と同じ行に並ぶ(innerText は inline-flex の前後で改行するので、描いた位置で見る)
        const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (!/^\s*[:：]/.test((t as Text).data)) continue
          const range = document.createRange()
          range.selectNodeContents(t)
          const r = range.getBoundingClientRect()
          const prev = t.previousSibling?.nodeType === 1 ? (t.previousSibling as HTMLElement).getBoundingClientRect() : null
          if (!prev || Math.abs(prev.bottom - r.bottom) > 8 || prev.right > r.left + 2) return `「:」が行の頭に来る(${t.parentElement.textContent.slice(0, 16)})`
        }
        return ""
      })
      if ((bad === null) !== quiet) fail(`${id} の場面 ${k + 1} の吹き出しの有無が違う`)
      if (bad === null) quietScenes++
      else if (bad) fail(`${await card.getAttribute("data-ref")} の手順 ${k + 1} の吹き出し: ${bad}`)
    }
  }
  let quietScenes = 0

  await page.goto(base + "ratelimit.html")
  await settle()
  for (const m of await props()) fail(`ratelimit: ${m}`)
  const flow = page.locator('main section[data-ref="F-1"]')
  // 分岐の枝: 同じ番号に a・b を付け、枝ごとに条件の札を持つ
  const branch = await flow.evaluate((f) =>
    [...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-step]")]
      .filter((b) => /[a-z]$/.test(b.getAttribute("data-step")))
      .map((b) => ({ head: b.getAttribute("data-step"), cond: b.querySelector("[data-cond-tag]")?.textContent ?? "" })),
  )
  if (branch.length !== 2 || branch.some((b) => !b.cond)) fail(`分岐の枝に条件の札がない(${JSON.stringify(branch)})`)
  if (
    branch
      .map((b) => b.head)
      .sort()
      .join() !== "⑤a,⑤b"
  )
    fail(`分岐の枝の番号が ⑤a・⑤b でない(${branch.map((b) => b.head).join(" ")})`)
  // 再生(大きく見る画面で): 分岐は1つの場面で、枝を同時に光らせ、吹き出しに枝を並べる
  if ((await flow.locator("[data-pos]").innerText()).trim() !== "5手順") fail(`分岐を1つと数えた手順の数が出ない(${await flow.locator("[data-pos]").innerText()})`)
  const fov = await openFlow(page, flow, ctx.clock)
  await fov.locator("[data-player] [data-progress] button").nth(4).click()
  await until(async () => {
    await ctx.clock.runFor(100)
    return (await fov.locator("[data-bubble] [data-scene]").count()) > 0
  }, 5000)
  const lit = await fov.evaluate((f) => ({
    on: [...f.querySelectorAll(".react-flow__edgelabel-renderer > [data-on]")].map((e) => e.getAttribute("data-step")),
    said: f.querySelector("[data-bubble]")?.innerText ?? "",
  }))
  if (lit.on.sort().join() !== "⑤a,⑤b") fail(`分岐の場面で枝が同時に光らない(${lit.on.join(" ")})`)
  if (!(lit.said.includes("上限内なら") && lit.said.includes("超えたら"))) fail(`分岐の場面の吹き出しに枝の条件が並ばない(${lit.said.slice(0, 40)})`)
  await scenes(flow)
  // 大きく見る画面: 再生の操作はダイアログの中に見え、図の枠は操作の上で終わる(scenes が開いたまま)
  await still(() => page.locator("[data-overlay]").evaluate((d) => d.querySelector(".react-flow")?.getBoundingClientRect().height ?? 0), 3000)
  const ov = await page.locator("[data-overlay]").evaluate((d) => {
    const r = d.getBoundingClientRect()
    const p = d.querySelector("[data-player]").getBoundingClientRect()
    const f = d.querySelector(".react-flow").closest(".relative").getBoundingClientRect()
    return {
      inside: p.top >= r.top && p.bottom <= r.bottom && p.left >= r.left && p.right <= r.right,
      above: f.bottom <= p.top + 1,
      dialog: Math.round(r.bottom),
      player: Math.round(p.bottom),
      frame: Math.round(f.bottom),
    }
  })
  if (!ov.inside) fail(`大きく見る画面で、再生の操作がダイアログの外にある(操作の下端 ${ov.player} / ダイアログの下端 ${ov.dialog})`)
  if (!ov.above) fail(`大きく見る画面で、図の枠が再生の操作の下まで伸びる(図 ${ov.frame} / 操作 ${ov.player})`)
  await page.keyboard.press("Escape")

  // 続きの図が複数ある手順図(SSO の12手順)も、大きく見る画面で再生の操作がダイアログの中に見える
  await page.goto(base + "sso.html")
  await settle()
  await openFlow(page, page.locator('main section[data-ref="F-1"]'), ctx.clock)
  await ctx.clock.runFor(500)
  const multi = await page.locator("[data-overlay]").evaluate((d) => {
    const r = d.getBoundingClientRect()
    const p = d.querySelector("[data-player]").getBoundingClientRect()
    const first = d.querySelector(".react-flow").closest(".relative").getBoundingClientRect()
    return { inside: p.top >= r.top && p.bottom <= r.bottom, fits: first.height <= r.height, player: Math.round(p.bottom), dialog: Math.round(r.bottom) }
  })
  if (!multi.inside) fail(`続きの図のある手順図を大きく見ると、再生の操作がダイアログの外にある(操作の下端 ${multi.player} / ダイアログの下端 ${multi.dialog})`)
  if (!multi.fits) fail("続きの図のある手順図を大きく見ると、1枚の図がダイアログより高い")
  await page.keyboard.press("Escape")

  await page.goto(base + "recsys.html")
  await settle()
  for (const m of await props()) fail(`recsys: ${m}`)
  for (const id of ["F-2", "F-3"]) await scenes(page.locator(`main section[data-ref="${id}"]`))
  if (!quietScenes) fail("説明のない1つだけの手順の場面でも、ラベルと同じことを繰り返す吹き出しが出る")
  await ctx.close()
}

// IMPORTANT の注記は未決事項と別のアイコン・色で、書き手の見出しのまま出る。前提は ```devview assumptions の所に1度だけ出る。
// 手続き型の API のカードは、メソッドの札・手続き名・エラーの名前(数字のないもの)を出す
/**
 * 並びの候補から線の交わりの少ないものを選ぶ(ER図と同じ自動の並び)。ふつうの並び(書いた順を守る・既定の探索・交わりを数えない選び方)では線が交わる
 * クラス図(untangle)と構成図(hub)で、本文の縮図の配置の交わり(data-thumb-cross の1つ目)が、ふつうの並びだけから選んでいた配置(2つ目)より少ない。
 * 状態遷移図は確かめない: 線を縦横の直線で引く(ELK の ORTHOGONAL)ようになってから、書いた順を守る並びでも ELK が交わりを解き、
 * ふつうの並びで交わる図を作れない(書いた順と逆に結ぶ候補の図でも交わり 0 になった)
 */
const checkUntangle = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[線の交わり] ${m}`)
  for (const [file, kinds] of [
    ["untangle.html", ["クラス図"]],
    ["hub.html", ["構成図"]],
  ]) {
    await page.goto(base + file)
    const ready = () => page.evaluate((n) => !document.querySelector("[data-capture-busy]") && document.querySelectorAll("main [data-thumb-cross]").length >= n, kinds.length)
    if (!(await until(ready, 15000))) {
      fail(`${file}: 縮図に線の交わりの数(data-thumb-cross)が出ない`)
      continue
    }
    const seen = await page.evaluate(() =>
      [...document.querySelectorAll("main [data-thumb-cross]")].map((t) => [
        t.getAttribute("aria-label").replace("を大きく見る", ""),
        ...(t as HTMLElement).dataset.thumbCross.split(" ").map(Number),
      ]),
    )
    for (const kind of kinds) {
      const x = seen.find(([k]) => k === kind)
      if (!x) fail(`${file}: ${kind}の縮図がない`)
      else if (!(x[2] > 0)) fail(`${file}: ${kind}が、ふつうの並びで線の交わる図になっていない(確かめにならない。交わり ${x[2]})`)
      else if (!(x[1] < x[2])) fail(`${file}: ${kind}で、線の交わりの少ない並びを選んでいない(選んだ配置 ${x[1]}・ふつうの並び ${x[2]})`)
    }
  }
  await ctx.close()
}

const checkProcedure = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[procedure] ${m}`)
  await page.goto(base + "procedure.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page
    .locator('main article [data-ref="E-1"]')
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const r = await page.evaluate(() => {
    const art = document.querySelector("main article")
    const color = (v) => {
      const s = document.createElement("span")
      s.style.color = v
      art.append(s)
      const c = getComputedStyle(s).color
      s.remove()
      return c
    }
    const alert = [...art.querySelectorAll("[data-alert]")].find((a) => a.textContent.includes("戻す基準"))
    const icon = alert?.querySelector("svg")
    const assumptions = [...art.querySelectorAll("[data-assumptions]")]
    const step = [...art.querySelectorAll("li")].find((l) => l.textContent.includes("pnpm install"))
    const card = (id) => art.querySelector(`[data-ref="${id}"]`)
    const method = (id) => card(id)?.querySelector("[data-method]")
    return {
      alert: !!alert,
      label: alert?.querySelector("span")?.textContent,
      iconClass: icon?.getAttribute("class") ?? "",
      iconColor: icon ? getComputedStyle(icon).color : "",
      border: alert ? getComputedStyle(alert).borderTopColor : "",
      primary: color("var(--color-primary)"),
      primaryRing: color("var(--color-primary-ring)"),
      assumptions: assumptions.length,
      assumptionsText: assumptions[0]?.textContent ?? "",
      beforeStep: !!(assumptions[0] && step && assumptions[0].compareDocumentPosition(step) & Node.DOCUMENT_POSITION_FOLLOWING),
      lastIsAssumptions: art.lastElementChild?.matches("[data-assumptions]") ?? false,
      m1: method("E-1")?.textContent,
      m2: method("E-2")?.textContent,
      m2Clipped: method("E-2") ? method("E-2").scrollWidth > method("E-2").clientWidth : true,
      path1: card("E-1")?.querySelector("code")?.textContent,
      errors1: [...(card("E-1")?.querySelectorAll("[data-error]") ?? [])].map((e) => e.textContent),
      errors3: [...(card("E-3")?.querySelectorAll("[data-error]") ?? [])].map((e) => e.textContent),
      undef: art.textContent.includes("undefined"),
    }
  })
  if (!r.alert) fail("「> [!IMPORTANT] 戻す基準」の囲みが見つからない")
  else {
    if (r.label !== "戻す基準") fail(`IMPORTANT の囲みに書き手の見出しが出ない(${r.label})`)
    if (/help|question/.test(r.iconClass)) fail(`IMPORTANT の注記のアイコンが未決事項(?)のまま(${r.iconClass})`)
    // 見出しを書いた IMPORTANT(決まり・基準)は、決めてほしいことの感嘆符と別のアイコン
    if (r.iconClass) fail(`見出しを書いた IMPORTANT の囲みにアイコンが残る(${r.iconClass})`)
    // 色(灰色でない・WARNING と CAUTION と見分けがつく)は runbook の確かめが見る
  }
  if (r.assumptions !== 1) fail(`前提が ${r.assumptions} 回出る(置いた所に1回だけ出てほしい)`)
  if (!r.assumptionsText.includes("Node 22")) fail("```devview assumptions の所に前提が出ない")
  if (!r.beforeStep) fail("```devview assumptions を置いた前提が、後ろの手順より前に出ない")
  if (r.lastIsAssumptions) fail("```devview assumptions を置いたのに、前提が文書の終わりにも出る")
  if (r.m1 !== "mutation" || r.m2 !== "subscription") fail(`手続き型の API のメソッドの札が出ない(${r.m1} / ${r.m2})`)
  if (r.m2Clipped) fail("「subscription」のメソッドの札が切れる")
  if (r.path1 !== "expense.create") fail(`手続き型の API のカードに手続き名が出ない(${r.path1})`)
  if (!r.errors1.some((t) => t.startsWith("UNAUTHORIZED") && t.includes("ログインしていない"))) fail(`数字のないエラーの名前が出ない(${r.errors1.join(" / ")})`)
  if (!r.errors3.some((t) => t.startsWith("503") && t.includes("UNAVAILABLE"))) fail(`数字と名前の両方があるエラーが出ない(${r.errors3.join(" / ")})`)
  if (r.undef) fail("文書に「undefined」が出る")
  await ctx.close()
}

// テーブル: カードの見出しに置き場所が出る。PART・CLUSTER の札、複合主キーの印、テーブルの説明と保持期限がカードと ER 図に出る。
// 同じ文書のカードどうしで、型・札・説明の列の左端がそろう。左右に分けた ER 図の箱では、列の説明が変更後の側に出る(列の説明が常に出ることは layout が見る)
// どの手順図のどの手順でも、吹き出しは光っている線・部品・ラベルを隠さない(部品の間が狭い図・枠の端のラベルで隠していた。
// saga-bus は9周目の saga の材料で、F-1 の手順13・F-2 の手順8 で隠していた)。手順をすべて選ぶので、ほかの確かめのあとに順に走らせる
// 同じ文書・幅では縮図を先に測り、そのまま開いて再生中の重なりを測る。
const checkFlowLayout = async (file: string, width: number, align: boolean, cover: boolean) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  try {
    const page = await ctx.newPage()
    await page.goto(base + file)
    if (align) await checkFlowAlign(page, file, width)
    if (cover) await checkFlowCover(page, file, width)
  } finally {
    await ctx.close()
  }
}
const checkFlowCover = async (page, file, w) => {
  const fail = (m) => failures.push(`[flow-cover ${file}] ${m}`)
  await until(() => page.locator("main").evaluate((m) => m.querySelectorAll(".react-flow").length > 0 && !m.querySelector(".react-flow.invisible")), 8000)
  for (const card of await page
    .locator("main section[data-ref]")
    .filter({ has: page.locator("[data-flow-steps]") })
    .all()) {
    const sec = await openFlow(page, card)
    const player = sec.locator("[data-player]")
    const n = await player.locator("[data-progress] button").count()
    for (let k = 0; k < n; k++) {
      await player.locator("[data-progress] button").nth(k).click()
      await still(
        () =>
          sec.evaluate((f) => {
            const r = f.querySelector("[data-bubble] > div")?.getBoundingClientRect()
            return r ? `${Math.round(r.left)},${Math.round(r.top)}` : ""
          }),
        2000,
      )
      const bad = await sec.evaluate(bubbleCovers)
      if (bad) fail(`幅 ${w} の ${await card.getAttribute("data-ref")} 手順 ${k + 1} で、吹き出しが光っている線・部品・ラベルを隠す(${bad})`)
    }
  }
}

// 書き出しに入れる文法は、コードの色付けに効くものだけ(Ruby のヒアドキュメントの SQL は入れ、使わない C++ などは入れない)。
// 外しても色が変わらないことは、外すかを決めるとき CLI が色付けして比べている
const checkGrammars = async () => {
  const fail = (m) => failures.push(`[文法] ${m}`)
  const names = async (text) =>
    (await grammarsFor(["ruby"], [{ lang: "ruby", text }]))
      .map((g) => g.name)
      .sort()
      .join(",")
  const plain = await names("def up\n  add_index :orders, :user_id\nend")
  if (plain !== "ruby") fail(`ヒアドキュメントのない Ruby に、ほかの言語の文法が入る(${plain})`)
  const heredoc = await names("def up\n  execute <<~SQL\n    SELECT id FROM orders\n  SQL\nend")
  if (heredoc !== "ruby,sql") fail(`SQL のヒアドキュメントのある Ruby に入る文法が、Ruby と SQL にならない(${heredoc})`)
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
  if (file !== "saga.html" && !many) fail("続きの手順図に区切った流れが見つからない")
}

// 注文のサーガ(scripts/fixtures/saga): イベントのカード・同じ経路・本文の検索・図の影響の札・改名した列・表の識別子・目次・見出しの余白・チップ・差分の行番号
const checkSaga = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[saga] ${m}`)
  const spec = JSON.parse(readFileSync(join(root, "scripts/fixtures/saga.json"), "utf8"))
  await page.goto(base + "saga.html")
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
          same: !!c?.querySelector("[data-same-route]"),
        }
      })
    const same = Object.fromEntries(
      spec.endpoints.filter((e) => e.method !== "event").map((e) => [e.id, card(e.id)?.querySelector("[data-same-route] [data-copy]")?.getAttribute("data-copy") ?? null]),
    )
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
    return { events, same, alertChips, tall, broken, tops, renamed: renamed ?? "", atLine }
  }, spec)
  if (!r.events.length) fail("イベントのカードがない")
  for (const e of r.events) {
    if (!e.order) fail(`${e.id} のカードが「発行 → トピック → 受ける」の順で読めない`)
    if (e.returns) fail(`${e.id} はイベントなのに「返す」がある`)
    if (!e.payload) fail(`${e.id} のペイロードの表がない`)
    if (e.same) fail(`${e.id} はイベントなのに「同じ経路」が出る`)
  }
  // 同じ経路は、手順図がその API を指しているときだけ(E-1 は F-1 の手順のラベルに POST /orders がある。E-9 は部品の並びが同じでも F-1 に出てこない)
  if (r.same["E-1"] !== "F-1") fail(`手順のラベルに API のパスがあるのに「F-1 と同じ経路」が出ない(${r.same["E-1"]})`)
  if (r.same["E-9"]?.startsWith("F-")) fail(`手順図に出てこない API に「${r.same["E-9"]} と同じ経路」が出る`)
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
  await page.locator("[cmdk-input]").fill("orders_past_deadline")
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

const checkData = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[data] ${m}`)
  await page.goto(base + "warehouse.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  const er = page.locator('main [data-block="er"]').first()
  await er
    .locator("[data-col-desc]")
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => {})
  const r = await page.evaluate(() => {
    const card = (n) => document.querySelector(`main article [data-ref="${n}"]`)
    const box = (n) => document.querySelector(`main [data-block="er"] [data-copy="${n}"]`)
    const text = (e, sel) => e?.querySelector(sel)?.textContent ?? ""
    const left = (c, i) => [...c.querySelectorAll(`[data-field] > td:nth-child(${i})`)].map((td) => Math.round(td.getBoundingClientRect().left))
    const cards = ["events", "expenses", "users", "orders"].map(card).filter(Boolean)
    const orders = card("orders")
    const field = (n) => orders?.querySelector(`[data-field="${n}"]`)
    const was = field("ordered_at")?.querySelector("[data-was]")
    const tone = (k) => {
      const e = card("events")?.querySelector(`[data-key="${k}"] > * > *`) ?? card("expenses")?.querySelector(`[data-key="${k}"] > * > *`)
      return e ? `${getComputedStyle(e).backgroundColor} ${getComputedStyle(e).color}` : ""
    }
    return {
      cards: cards.length,
      store: cards.map((c) => text(c, "[data-store]")),
      tags: [...(card("events")?.querySelectorAll("[data-key]") ?? [])].map((e) => e.textContent),
      composite: [...(card("expenses")?.querySelectorAll("[data-composite]") ?? [])].map((e) => e.textContent),
      single: card("users")?.querySelectorAll("[data-composite]").length,
      cardDesc: text(card("expenses"), "[data-table-desc]"),
      cardRet: text(card("expenses"), "[data-retention]"),
      erStore: text(box("expenses"), "[data-store]"),
      erDesc: text(box("expenses"), "[data-table-desc]"),
      erRet: text(box("expenses"), "[data-retention]"),
      erKeys: text(box("expenses"), '[data-col="expense_no"] [data-keys]'),
      erSplitDesc: text(box("daily_spend"), '[data-cell="after:expense_count"] [data-col-desc]'),
      // 列ごとの左端: 同じ埋め込みに並べたカードは、どのカードのどの行でも同じ値になるはず(ほかの埋め込みのカードには合わせない)
      groups: [...document.querySelectorAll('main article [data-block="embed"]')]
        .map((g) => [...g.querySelectorAll(":scope [data-ref]")].filter((c) => c.querySelector("[data-field]")))
        .filter((cs) => cs.length > 1)
        .map((cs) => [2, 3, 4].map((i) => [...new Set(cs.flatMap((c) => left(c, i)))])),
      // 複合主キーの列から引く外部キーは1対多(「N」)
      erLine: [...document.querySelectorAll('main [data-block="er"] [data-rel="expenses.user_id"] text')].map((t) => t.textContent),
      // テーブルのカードの列の変更前: 型は「~~DATE~~ → TIMESTAMP」、足した・外したキーは札に「追加」「削除」
      wasOld: was?.querySelector("del")?.textContent ?? "",
      wasStruck: was ? getComputedStyle(was.querySelector("del")).textDecorationLine : "",
      wasText: was?.textContent ?? "",
      added: field("order_id")?.querySelector('[data-key-change="added"]')?.textContent ?? "",
      removed: field("status")?.querySelector('[data-key-change="removed"]')?.textContent ?? "",
      removedStruck: (() => {
        const e = field("status")?.querySelector('[data-key-change="removed"] [data-key] > * > *')
        return e ? getComputedStyle(e).textDecorationLine : ""
      })(),
      // 足した・外した札の印は、ほかの所と同じ新規・削除のピル
      markPills: [...(orders?.querySelectorAll("[data-key-change] [data-slot=badge]:not([data-key] *)") ?? [])].map((e) => e.textContent),
      // 分割・クラスタの要約の行(クラスタは列の並びの順)と、PART・CLUSTER・PK の札の色の違い
      layoutPart: [...(orders?.querySelectorAll('[data-layout] [data-layout-key="PART"] code') ?? [])].map((e) => e.textContent),
      layoutCluster: [...(orders?.querySelectorAll('[data-layout] [data-layout-key="CLUSTER"] code') ?? [])].map((e) => e.textContent),
      layoutText: orders?.querySelector("[data-layout]")?.textContent ?? "",
      tones: ["PART", "CLUSTER", "PK"].map(tone),
      // 変えていないテーブル・API に「既存」と書かない(印は変えた所にだけ付ける)
      plain: [...document.querySelectorAll("main article [data-ref] span")].filter((b) => b.childElementCount === 0 && b.textContent.trim() === "既存").length,
      // 列の幅は、同じ埋め込みのカードの中身だけで決める(文書のほかのテーブルの長い型に引かれて、型の列が広がり説明の列が狭まらないように)。
      // 型の中身の違う別々の埋め込みの expenses と events は、型の列の幅が違う(文書全体で1つの幅にそろえない)
      typeCol: ["expenses", "events"].map((n) => {
        const td = card(n)?.querySelector("[data-field] > td:nth-child(2)")
        return td ? Math.round(td.getBoundingClientRect().width) : 0
      }),
      // カードの表は、カードの幅からはみ出さない
      overflow: cards.filter((c) => c.scrollWidth > c.clientWidth + 0.5).map((c) => (c as HTMLElement).dataset.ref),
    }
  })
  if (r.cards !== 4) fail(`テーブルのカードが4枚出ない(${r.cards})`)
  if (r.store.join(" ") !== "raw clean clean clean") fail(`カードの見出しに置き場所の名前が出ない(${r.store.join(" / ")})`)
  if (r.wasOld !== "DATE" || !r.wasStruck.includes("line-through") || !r.wasText.includes("TIMESTAMP"))
    fail(`テーブルのカードで、変えた型が「~~DATE~~ → TIMESTAMP」で出ない(${r.wasText} / ${r.wasStruck})`)
  if (!r.added.includes("クラスタ") || !r.added.includes("新規")) fail(`足したキーの札に「新規」のピルが出ない(${r.added})`)
  if (!r.removed.includes("IDX") || !r.removed.includes("削除") || !r.removedStruck.includes("line-through"))
    fail(`外したキーの札が取り消し線と「削除」で出ない(${r.removed} / ${r.removedStruck})`)
  // 要約の札は表の札と同じ文字(パーティション・クラスタ。略号として通じない PART・CLUSTER は日本語で書く)
  if (r.layoutPart.join(" ") !== "ordered_at" || r.layoutCluster.join(" ") !== "shop_id order_id" || !r.layoutText.includes("パーティション") || !r.layoutText.includes("クラスタ"))
    fail(`分割・クラスタの要約の行が「パーティション ordered_at / クラスタ shop_id → order_id」にならない(${r.layoutText})`)
  // 札は色で分けない(意味のない色分けをしない。どの札も同じ灰色)
  if (new Set(r.tones).size !== 1 || r.tones.some((t) => !t)) fail(`パーティション・クラスタ・PK の札の色がそろわない(${r.tones.join(" / ")})`)
  if (r.markPills.sort().join(" ") !== "削除 新規") fail(`足した・外した札の印が新規・削除のピルで出ない(${r.markPills.join(" ")})`)
  if (r.overflow.length) fail(`テーブルのカードの表がカードからはみ出す(${r.overflow.join(", ")})`)
  if (r.plain) fail(`変えていないテーブルに「既存」と出る(${r.plain} 個)`)
  if (!r.typeCol[0] || r.typeCol[0] === r.typeCol[1])
    fail(`テーブルのカードの型の列が、ほかの埋め込みのテーブルの型の幅に引かれる(expenses ${r.typeCol[0]}px・events ${r.typeCol[1]}px)`)
  if (!r.tags.includes("パーティション") || !r.tags.includes("クラスタ")) fail(`パーティション・クラスタの札が出ない(${r.tags.join(" ")})`)
  if (r.composite.length !== 2 || !r.composite.every((t) => t.includes("複合"))) fail(`複合主キーの列の PK の札に「複合」が出ない(${r.composite.join(" / ")})`)
  if (r.single) fail("1列だけの主キーにも「複合」が出る")
  if (!r.cardDesc.includes("支出1件が1行") || !r.cardRet.includes("無期限")) fail(`カードにテーブルの説明・保持期限が出ない(${r.cardDesc} / ${r.cardRet})`)
  if (r.erStore !== "clean") fail(`ER 図の箱の見出しに置き場所の名前が出ない(${r.erStore})`)
  if (!r.erDesc.includes("支出1件が1行") || !r.erRet.includes("無期限")) fail(`ER 図の箱にテーブルの説明・保持期限が出ない(${r.erDesc} / ${r.erRet})`)
  if (!r.erKeys.includes("複合")) fail(`ER 図で複合主キーだと分からない(${r.erKeys})`)
  if (r.erSplitDesc !== "その日の支出の件数") fail(`左右に分けた ER 図の箱で、列の説明が変更後の側に出ない(${r.erSplitDesc})`)
  const names = ["型", "札", "説明"]
  if (!r.groups.length) fail("テーブルのカードを2枚以上並べた埋め込みがない(列がそろうかを確かめられない)")
  for (const g of r.groups) g.forEach((xs, i) => xs.length !== 1 && fail(`同じ埋め込みのカードどうしで${names[i]}の列の左端がそろわない(${xs.join(", ")}px)`))
  if (!r.erLine.includes("N")) fail(`複合主キーの列から引く外部キーが1対多で描かれない(${r.erLine.join(" ")})`)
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
  await page.goto(base + file)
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
      tocPhrase: 0,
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
    // 目次の項目は、折り返しても1文字だけの行を作らない
    const toc = document.querySelector('nav[aria-label="目次"]')
    const tocShown = !!(toc as HTMLElement)?.offsetParent
    if (tocShown)
      for (const a of toc.querySelectorAll("a")) {
        counts.toc++
        const ls = lines(a)
        if (ls.length > 1 && ls.some((l) => l.n === 1)) bad.push(`目次の項目「${a.textContent}」に1文字だけの行がある`)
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
    // 目次の項目は、日本語の文節で折れる環境(word-break: auto-phrase)では語の途中で折れない。目次の幅を少しずつ狭めて、折れた所が語の区切りかを確かめる
    const phrase = tocShown && CSS.supports("word-break", "auto-phrase")
    if (phrase) {
      const seg = new Intl.Segmenter("ja", { granularity: "word" })
      const seen = new Set()
      const pen = document.createElement("canvas").getContext("2d")
      const longer = (a, word) => {
        const cs = getComputedStyle(a)
        pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        return pen.measureText(word).width > a.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      }
      const full = Math.floor(box(toc).width)
      // 160px より狭くすると、1つの文節(「アカウントとの」など)が1行に入らず、文字の途中で折るのが正しい戻り方になるので、そこまでは狭めない
      for (let w = full; w >= 160; w -= 8) {
        ;(toc as HTMLElement).style.width = `${w}px`
        for (const a of toc.querySelectorAll("a")) {
          const t = a.firstChild
          if (a.childNodes.length !== 1 || t.nodeType !== Node.TEXT_NODE) continue
          const edges = new Set([...seg.segment((t as Text).data)].map((s) => s.index))
          const range = document.createRange()
          let prev = null
          for (let i = 0; i < (t as Text).length; i++) {
            if (/\s/.test((t as Text).data[i])) continue
            range.setStart(t, i)
            range.setEnd(t, i + 1)
            const r = range.getBoundingClientRect()
            // 1つの語そのものが行の幅より長い(「スクリーンショット」を狭い目次の字下げした行に置く)ときは、語の途中で折るのが正しい戻り方。
            // 片仮名の複合語は、分ける語(スクリーン・ショット)より、ブラウザが1つの文節として扱う続きの片仮名で測る
            if (
              prev &&
              r.top > prev.top + r.height / 2 &&
              !edges.has(i) &&
              !longer(
                a,
                [...(t as Text).data.matchAll(/[ァ-ヺー]+/g)].find((m) => m.index < i && i < m.index + m[0].length)?.[0] ??
                  [...seg.segment((t as Text).data)].findLast((x) => x.index <= i).segment,
              )
            ) {
              const key = (t as Text).data + i
              if (!seen.has(key)) bad.push(`目次の項目「${(t as Text).data.slice(0, i)}/${(t as Text).data.slice(i)}」が語の途中で折れる(目次の幅 ${w}px)`)
              seen.add(key)
            }
            counts.tocPhrase++
            prev = r
          }
        }
      }
      ;(toc as HTMLElement).style.width = ""
    }
    // ストーリーの受け入れ条件には見出しが付く(見出しがないと、上の「なぜ」の続きの文に読める)
    for (const ul of document.querySelectorAll("main [data-story-head] ul"))
      if (ul.closest("[data-acceptance]")?.firstElementChild?.textContent !== "受け入れ条件") bad.push(`ストーリーの受け入れ条件に見出しがない(${ul.textContent.slice(0, 20)})`)
    // トレースの名前の列は枠の 45% まで(長い名前に合わせて広げると、棒の場所が押しつぶされて子の棒が点になる)。長い名前は列の中で折れ、列からはみ出さない
    for (const n of document.querySelectorAll('main [data-block="trace"] [data-span-name]')) {
      const grid = n.parentElement.parentElement
      const g = box(grid)
      if (getComputedStyle(grid).gridTemplateColumns.split(" ").length < 2) {
        // 名前を棒の上の行に置くのは枠が狭いときだけ(35rem)。広い枠で1列になっていたら、列の指定が効いていない
        if (g.width > 600) bad.push(`広い枠(${Math.round(g.width)}px)のトレースで、名前と棒が横に並ばない`)
        continue
      }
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
        const ticks = [...fig.querySelector(":scope > :not([data-figure-bar])").children[1].children].map(box)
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
    return { bad, counts, tocShown, phrase, data, compChip, stepCols }
  })
  for (const b of bad.bad) failures.push(`${tag} ${b}`)
  if (file === "text.html") {
    for (const [k, n] of Object.entries(bad.counts))
      if (!n && !(k === "toc" && !bad.tocShown) && !(k === "tocPhrase" && !bad.phrase)) failures.push(`${tag} 確かめる ${k} が見つからない`)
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
    // チップのホバーで出る概要は、本文の列の中に収まり、右に留めた目次に重ならない。列の右端にいちばん近いチップで確かめる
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
          return pop && { pop: [pop.left, pop.right], toc: toc.left, col: [col.left, col.right] }
        })
        if (!r) failures.push(`${tag} 文の中のチップにホバーしても概要が出ない`)
        else if (r.pop[1] > r.toc || r.pop[1] > r.col[1] + 1 || r.pop[0] < r.col[0] - 1)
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
  await page.goto(base + "text.html")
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
        limits: p.querySelectorAll("[data-limit-label]").length,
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
    if (total.limits !== 1 || parts.some((p) => p.limits))
      failures.push(`${tag} しきい値のラベルが桁の合うグラフ(合計)にだけ出ていない(合計 ${total.limits}、内訳 ${parts.map((p) => p.limits).join(", ")})`)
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

// 系列の多いグラフと積み上げ(text.md の費用の内訳): 桁が1つ違わない5系列は1枚に全部描かれる(分けると上下で目盛りが違い、同じ増え方が違って見える)。
// 積み上げは面が系列の数だけ重なり、縦軸は 0 から、一番上に合計の線、吹き出しに合計と全系列が出る
// 時間とレーンの図の描かれ方(部品カタログの見本で): 横軸が日付・時刻の間隔どおり、依存の矢印の向き、重ならない・枠からはみ出さない、
// 長いものは縮めずに枠の中で横にスクロールする。大きく見る画面でも同じ図が描かれる
const checkLanes = async (width, shared) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  const fail = (m) => failures.push(`[レーン ${width}] ${m}`)
  // 依存(after)は、カタログの書き方から読む(画面の矢印の数だけでは、どれとどれがつながるべきか分からない)
  const deps = allBlocks(parseDoc(readFileSync(join(root, "catalog/parts.md"), "utf8")))
    .filter((b) => b.type === "gantt")
    .map((b) => b.gantt.tasks.flatMap((t) => t.after.map((a) => [a, t.name])))
  if (!shared) await page.goto(base + "catalog.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  await settled(page, 300)
  const r = await page.evaluate((deps) => {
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
    // 色の意味をそろえる: 緑は新規・琥珀は変更・赤は削除と障害だけに使い、ほかは墨と灰にする。系列の色(青など)は意味のない飾りになるので使わない。
    // 図の中の要素の文字・地・枠・塗り・線の色に、意味の違う色(names)がないか
    const tokenRgb = (v) => {
      const p = document.createElement("span")
      p.style.color = `var(--color-${v})`
      document.body.append(p)
      const c = getComputedStyle(p).color
      p.remove()
      return c
    }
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
        const hit = seen.map((c) => c && want.get(c)).find(Boolean)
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
  }, deps)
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
  await ctx?.close()
}

const checkStacked = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[積み上げ] ${m}`)
  await page.goto(base + "text.html")
  await page
    .locator("main article")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
  const r = await page.evaluate(() => {
    const charts = [...document.querySelectorAll('main article [data-block="chart"]')].filter((c) => c.textContent.includes("開発環境"))
    const plain = charts.find((c) => !c.querySelector("[data-chart-area]"))
    const stacked = charts.find((c) => c.querySelector("[data-chart-area]"))
    const eks = [...document.querySelectorAll('main article [data-block="chart"]')].find((c) => c.textContent.includes("EKS"))
    return {
      plain: plain && { panels: plain.querySelectorAll("[data-chart-panel]").length, lines: plain.querySelectorAll("[data-chart-line]").length },
      eks: eks && { panels: eks.querySelectorAll("[data-chart-panel]").length, lines: eks.querySelectorAll("[data-chart-line]").length },
      stacked: stacked && {
        areas: stacked.querySelectorAll("[data-chart-area]").length,
        total: stacked.querySelectorAll("[data-chart-total]").length,
        low: Math.min(...[...stacked.querySelectorAll("line.stroke-grid + text")].map((t) => Number(t.textContent.replace(/,/g, "")))),
        legend: [...stacked.querySelectorAll("[data-chart-legend] > span:not([data-chart-unit])")].map((e) => e.textContent),
        // 線の右端の札は、上から並んだ順に
        ends: [...stacked.querySelectorAll("[data-chart-end]")]
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((e) => e.getAttribute("data-chart-end")),
      },
    }
  })
  if (!r.plain || r.plain.panels !== 1 || r.plain.lines !== 5) fail(`桁の近い5系列(380〜70万円)が1枚のグラフに全部描かれない(${JSON.stringify(r.plain)})`)
  if (!r.eks || r.eks.panels !== 1 || r.eks.lines !== 4) fail(`10倍に満たない系列(合計 480・S3 78万円)が分かれるか、描かれない系列がある(${JSON.stringify(r.eks)})`)
  if (!r.stacked) fail("```chart stacked の面が描かれない")
  else {
    if (r.stacked.areas !== 5 || r.stacked.total !== 1) fail(`積み上げの面が系列の数だけないか、合計の線がない(面 ${r.stacked.areas}・合計 ${r.stacked.total})`)
    if (r.stacked.low !== 0) fail(`積み上げの縦軸が 0 から始まらない(一番下の目盛り ${r.stacked.low})`)
    // 系列の名前は、凡例か線の右端の札のどちらか1つだけに、合計と全系列を、面の重なりと同じ上からの順(合計、一番上の開発環境 … 一番下の計算)で出す
    const want = "合計・開発環境・S3・NAT・DB・計算"
    if (r.stacked.legend.length && r.stacked.ends.length) fail(`積み上げの系列の名前が、凡例(${r.stacked.legend.join("・")})と右端の札(${r.stacked.ends.join("・")})の両方に出る`)
    const names = (r.stacked.ends.length ? r.stacked.ends : r.stacked.legend).join("・")
    if (names !== want) fail(`積み上げの系列の名前が、合計と全系列を面の重なりの順で揃えていない(${names || "なし"})`)
    const chart = page
      .locator('main article [data-block="chart"]')
      .filter({ has: page.locator("[data-chart-area]") })
      .first()
    await chart.scrollIntoViewIfNeeded()
    const band = await chart.evaluate((el) => {
      const b = [...el.querySelectorAll('svg rect[fill="transparent"]')].at(-1).getBoundingClientRect()
      return [b.left + b.width / 2, b.top + b.height / 2]
    })
    await page.mouse.move(band[0], band[1])
    await until(() => chart.evaluate((el) => !!el.querySelector('[role="tooltip"]')))
    const tip = await chart.evaluate((el) => el.querySelector('[role="tooltip"]')?.textContent ?? "")
    // 2026-11 の合計は 380 + 170 + 110 + 90 + 70 = 820
    if (!tip.includes("合計: 820万円") || !["計算", "DB", "NAT", "S3", "開発環境"].every((n) => tip.includes(n))) fail(`積み上げの吹き出しに合計と全系列が出ない(${tip})`)
    // 吹き出しは、ほかのグラフと同じく描く範囲の中に置き、凡例(単位)を隠さない(値は吹き出しに全部あるので、面は隠れてよい)
    const over = await chart.evaluate((el) => {
      const t = el.querySelector('[role="tooltip"]').getBoundingClientRect()
      const lg = el.querySelector("[data-chart-legend]")?.getBoundingClientRect()
      return [Math.round(t.top), Math.round(lg?.bottom ?? 0)]
    })
    if (over[0] < over[1]) fail(`積み上げの吹き出しが凡例を隠す(吹き出しの上端 ${over[0]}・凡例の下端 ${over[1]})`)
    // どの時刻でも、吹き出しは右に入るなら点の右に出て、点より左(前の時刻の面と値)を隠さない
    const hits = await chart.evaluate((el) => {
      const s = el.querySelector("[data-chart-panel] svg").getBoundingClientRect()
      return [...el.querySelectorAll("[data-chart-hit]")].map((b) => {
        const r = b.getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2, s.left + Number(b.dataset.x)]
      })
    })
    let right = 0
    for (const [i, [bx, by, px]] of hits.entries()) {
      await page.mouse.move(bx, by)
      // 描き直しを待ってから測る: 吹き出しの縦線が今の時刻の点にある
      const read = () =>
        chart.evaluate((el, px) => {
          const tip = el.querySelector('[role="tooltip"]')
          const line = el.querySelector("svg g > line.stroke-line-2")?.getBoundingClientRect()
          if (!tip || !line || Math.abs(line.left - px) > 1) return null
          const r = tip.getBoundingClientRect()
          return { left: r.left, w: r.width, fig: el.querySelector("figure").getBoundingClientRect().right }
        }, px)
      await until(read)
      const t = await read()
      if (!t) {
        fail(`積み上げの${i + 1}番目の時刻にマウスを乗せても吹き出しが出ない`)
        continue
      }
      if (t.left >= px) right++
      else if (t.fig - 1 - px >= t.w + 12) fail(`積み上げの${i + 1}番目の時刻の吹き出しが、右に入るのに点の左に出て前の時刻を隠す`)
    }
    if (!right) fail("積み上げで、点の右に出た吹き出しがない(吹き出しの向きを確かめられない)")
  }
  await ctx.close()
}

// 書き手が手引きだけで書く書き方の描かれ方(部品カタログの見本で): 時系列の段階の札、対応の状態のピル、しきい値が書いた系列のグラフに付く、
// トレースの長さが ms・s・min で出る、同じ形の部品の「×N」、見出しへのリンクで見出しへ移る
// ウォーターフォールと表の合計の行(catalog の見本): 開始・合計の棒は 0 の線から立ち、増減の棒は宙に浮いて増減で色が分かれ、
// 棒の間は前の棒の頂の高さの線でつながり、どの棒にも値のラベルがあり、縦軸は 0 から。合計の行は太字で上に太い線。明暗どちらの配色でも
// しきい値と実測・時刻でない横軸・時系列の間隔(catalog の「決済成功率」「ワーカー数」と日付の時系列)。場合ごとではなく性質で確かめる:
// しきい値の線も値もすべて線を描く所の内側(端に貼り付かない)、しきい値の線の種類は系列のどの線とも違う、危険な側の網は書いた側にある、
// 危険な側を書けば近い点・超えた点の値が出て、すべての点には出ない、吹き出しにしきい値までの余裕が出る、数の軸は値に比例・段階の軸は等間隔、
// 時刻でない軸には軸の名前が軸の下に出る(大きく見ても欠けない)、時系列の点の間は空きが長いほど狭くならず、縮めた空きには印がある
const checkThreshold = async (scheme) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", colorScheme: scheme })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[しきい値 ${scheme}] ${m}`)
  await page.goto(base + "catalog.html")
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
    // 本文の始まり: 行の最後の列の、段階の札を除いた最初の中身の左端
    const text = [...ol.querySelectorAll("[data-timeline-item]")].map((li) => {
      const body = [...li.lastElementChild.childNodes].find((n) => !(n.nodeType === 1 && (n as HTMLElement).matches("[data-phase]")))
      const r = document.createRange()
      r.selectNode(body)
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
    if (tlCols.text.length > 1) fail(`時系列で、段階の札のない行の本文の始まりがそろわない(${tlCols.text.join(" ")})`)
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
  await ctx.close()
}

const checkWaterfall = async (scheme, shared = undefined) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", colorScheme: scheme })
  const page = shared ?? (await ctx.newPage())
  const fail = (m) => failures.push(`[ウォーターフォール ${scheme}] ${m}`)
  if (!shared) await page.goto(base + "catalog.html")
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
  await ctx?.close()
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
  if (!ctx) {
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

const checkWriter = async (shared) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  const fail = (m) => failures.push(`[書き方] ${m}`)
  if (!shared) await page.goto(base + "catalog.html")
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
    // 幅を変えて、吹き出しの折り返しが変わっても同じ性質を保つ(既定の幅の列・広い列・目次を畳む幅・狭い幅)
    const vp = page.viewportSize()
    const box = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main [data-image-notes] [data-image-notes-note], main [data-image-notes] [data-image-notes-shape] path")]
          .map((e) => JSON.stringify(e.getBoundingClientRect()))
          .join(),
      )
    for (const width of [1440, 1000, 860, 420]) {
      await page.setViewportSize({ width, height: vp.height })
      await still(box, 2000)
      for (const m of (await shotFaults()).faults) fail(`幅 ${width}px で: ${m}`)
      for (const m of await bubbleShapeFaults(page)) fail(`幅 ${width}px で: ${m}`)
    }
    await page.setViewportSize(vp)
    await still(box, 2000)
  }

  const r = await page.evaluate(() => {
    const art = document.querySelector("main article")
    const chart = [...art.querySelectorAll('[data-block="chart"]')].find((c) => c.textContent.includes("5xx のアラート"))
    const panelOf = (label) =>
      [...(chart?.querySelectorAll("[data-chart-panel]") ?? [])].find((p) => [...p.querySelectorAll("[data-limit-label]")].some((l) => l.textContent.includes(label)))
    const trace = [...art.querySelectorAll('[data-block="trace"]')].find((t) => t.textContent.includes("夜間の集計ジョブ"))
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
      spans: [...(trace?.querySelectorAll("[data-span-ms]") ?? [])].map((e) => e.textContent),
      traceText: trace?.textContent ?? "",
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
  if (r.spans.join() !== "7min,850ms,6min,45s" || /\d{5,}/.test(r.traceText)) fail(`トレースの長さが長さに合う単位で出ない(${r.spans.join(", ")})`)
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
  await ctx?.close()
}

// 段階に添付した図(scripts/fixtures/staged-er): 手順図のラベル・部品の箱・表のチップに印が出て、押すと全画面のモーダルでその段階の ER 図が出る。
// 前 / 次(ボタンと ←→)で同じ流れの段階を順に移れ、Esc で閉じる。検索で図の中だけにある列名が当たり、選ぶとその図が開く
const checkViews = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[views] ${m}`)
  await page.goto(base + "staged-er.html")
  const modal = page.locator("[data-view-modal]")
  const at = (id) => until(async () => (await modal.getAttribute("data-view-modal").catch(() => null)) === id)
  const mark = page.locator('main [data-stage] [data-attach="V-1"]').first()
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
  await page
    .locator("[data-view-modal]")
    .waitFor({ timeout: 3000 })
    .catch(() => {})
  if (!(await until(async () => !(await playing()), 2000))) fail("添付の図のモーダルを開いても、裏で手順図の再生が続く")
  await page.keyboard.press("Escape")
  await until(async () => (await page.locator("[data-view-modal]").count()) === 0)
  if (await playing()) fail("添付の図のモーダルを閉じると、止まっていた再生が勝手に続く")
  await page.keyboard.press("Escape")
  await until(async () => (await page.locator("[data-overlay]").count()) === 0)
}

// 段階の図の縮図の吹き出し(scripts/fixtures/staged-er): 図のチップ・印に指を置いて待つと、その図の題と縮図が吹き出しで出る。
// 置いてすぐは出ない・元のチップに地の色が付く・矢印がチップを指す・画面からはみ出さない・影がない・指を外す/Esc/スクロールで閉じる・
// 吹き出しの上に指を移しても閉じない・中を押すと全画面で開く(表のチップの順に前後へ移れる)・モーダルを閉じてフォーカスが戻っても出ない・タッチでは出ない
const checkViewPeek = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[view-peek] ${m}`)
  await page.goto(base + "staged-er.html")
  const peek = page.locator("[data-view-peek]")
  const shown = (id) =>
    until(async () => (await peek.getAttribute("data-view-peek", { timeout: 100 }).catch(() => null)) === id && (await peek.locator("[data-thumb]").count()) > 0, 4000)
  const gone = () => until(async () => (await peek.count()) === 0)
  // 指を、チップも吹き出しもない所(本文の上の余白)へ外す
  const away = () => page.mouse.move(4, 4)
  const chip = page.locator('main table [data-view-chip="V-2"]').first()
  if (
    !(await chip.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    ))
  ) {
    fail("表に段階の図のチップがない")
    return ctx.close()
  }
  await chip.evaluate((c) => c.scrollIntoView({ block: "center" }))
  await settled(page)
  const bgBefore = await chip.evaluate((c) => getComputedStyle(c).backgroundColor)
  await chip.hover()
  if (await until(async () => (await peek.count()) > 0, 200)) fail("チップに指を置いてすぐ(200ms)に吹き出しが出る(通り過ぎる指でも出てしまう)")
  if (!(await shown("V-2"))) {
    fail("段階の図のチップに指を置いて待っても、その図の縮図の吹き出しが出ない")
    return ctx.close()
  }
  // 配置が止まってから測る(縮図の大きさが決まると吹き出しの位置が変わる)
  await still(() => peek.evaluate((p) => [p.getBoundingClientRect().top, p.getBoundingClientRect().height]))
  const m = await page.evaluate(() => {
    const p = document.querySelector("[data-view-peek]")
    const a = document.querySelector("[data-slot=hover-card-arrow]")
    const c = document.querySelector('main table [data-view-chip="V-2"][data-popup-open]')
    const r = (e) => e.getBoundingClientRect()
    const shadowed = [p, a, ...p.querySelectorAll("*")].filter((e) => {
      const s = getComputedStyle(e)
      const box = s.boxShadow.split(/,(?![^(]*\))/).some((x) => {
        const m = x.replace(/^.*\)\s*/, "").match(/^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/)
        return m && !/rgba\(.*, 0\)/.test(x) && (+m[1] !== 0 || +m[2] !== 0 || +m[3] !== 0)
      })
      return box || s.filter.includes("drop-shadow") || s.backgroundImage.includes("gradient")
    })
    const P = r(p)
    const top = document.elementFromPoint(P.left + P.width / 2, P.top + P.height / 2)
    return {
      title: p.querySelector("[data-peek-title]")?.textContent ?? "",
      chip: c && { left: r(c).left, right: r(c).right, top: r(c).top, bottom: r(c).bottom, bg: getComputedStyle(c).backgroundColor },
      arrow: a && { x: r(a).left + r(a).width / 2, y: r(a).top + r(a).height / 2 },
      popup: { left: P.left, right: P.right, top: P.top, bottom: P.bottom },
      vw: innerWidth,
      vh: innerHeight,
      onTop: p.contains(top),
      shadowed: shadowed.map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 2).join(".")}`),
    }
  })
  if (!m.title.includes("段階2")) fail(`吹き出しに図の題が出ない(${m.title || "なし"})`)
  if (!m.chip) fail("吹き出しを出している間、元のチップに開いている印(data-popup-open)が付かない")
  else {
    if (m.chip.bg === bgBefore) fail(`吹き出しを出している間も、元のチップの地の色が変わらない(どのチップの吹き出しか分からない。${m.chip.bg})`)
    if (!m.arrow) fail("吹き出しに、チップを指す矢印がない")
    else {
      if (m.arrow.x < m.chip.left || m.arrow.x > m.chip.right)
        fail(`吹き出しの矢印がチップを指さない(矢印 ${Math.round(m.arrow.x)}・チップ ${Math.round(m.chip.left)}〜${Math.round(m.chip.right)})`)
      const below = m.popup.top >= m.chip.bottom
      const between = below ? m.arrow.y >= m.chip.bottom - 1 && m.arrow.y <= m.popup.top + 1 : m.arrow.y <= m.chip.top + 1 && m.arrow.y >= m.popup.bottom - 1
      if (!between)
        fail(
          `吹き出しの矢印が、チップと吹き出しの間にない(矢印 y ${Math.round(m.arrow.y)}・チップ ${Math.round(m.chip.top)}〜${Math.round(m.chip.bottom)}・吹き出し ${Math.round(m.popup.top)}〜${Math.round(m.popup.bottom)})`,
        )
    }
  }
  if (m.popup.left < 0 || m.popup.top < 0 || m.popup.right > m.vw || m.popup.bottom > m.vh)
    fail(`吹き出しが画面からはみ出す(${["left", "top", "right", "bottom"].map((k) => Math.round(m.popup[k])).join(" ")})`)
  if (!m.onTop) fail("吹き出しの上に別のものが重なる")
  if (m.shadowed.length) fail(`吹き出しに影かグラデーションがある(${m.shadowed.slice(0, 4).join(" / ")})`)
  // 吹き出しの上に指を移しても閉じない
  await page.mouse.move((m.popup.left + m.popup.right) / 2, (m.popup.top + m.popup.bottom) / 2, { steps: 8 })
  if (await until(async () => (await peek.count()) === 0, 600)) fail("吹き出しの上に指を移すと閉じる")
  // 指を外すと閉じる
  await away()
  if (!(await gone())) fail("指を外しても吹き出しが閉じない")
  // Esc で閉じる
  await chip.hover()
  if (await shown("V-2")) {
    await page.keyboard.press("Escape")
    if (!(await gone())) fail("Esc で吹き出しが閉じない")
  }
  // スクロールで閉じる
  await away()
  await gone()
  await chip.hover()
  if (await shown("V-2")) {
    // 表は文書の終わりの近くにあり、下へは送れないことがあるので上へ送る
    await page.mouse.wheel(0, -60)
    if (!(await gone())) fail("スクロールしても吹き出しが閉じない")
  }
  // 中を押すと全画面で開き、表のチップの順に前後へ移れる。吹き出しは閉じる
  await away()
  await gone()
  await chip.evaluate((c) => c.scrollIntoView({ block: "center" }))
  await chip.hover()
  const modal = page.locator("[data-view-modal]")
  if (await shown("V-2")) {
    await peek.click()
    if (!(await until(async () => (await modal.getAttribute("data-view-modal").catch(() => null)) === "V-2"))) fail("吹き出しの中を押しても、その図の全画面が開かない")
    else if (!(await modal.textContent()).includes("2 / 3")) fail("吹き出しから開いた図の前後の並びが、表の段階の順にならない")
    if (!(await gone())) fail("吹き出しの中を押して全画面を開いても、吹き出しが残る")
    // 閉じるとフォーカスはチップに戻るが、吹き出しは出さない(次の Esc が吹き出しを閉じるのに使われないように)
    await away()
    await page.keyboard.press("Escape")
    await until(async () => (await modal.count()) === 0)
    if (await until(async () => (await peek.count()) > 0, 1500)) fail("全画面を閉じてフォーカスがチップに戻ると、吹き出しが出る")
  }
  // 部品の箱に添付した図の印にも出て、その印に地の色が付く
  const mark = page.locator('main [data-ref="db"] [data-attach="V-3"]').first()
  await mark.evaluate((c) => c.scrollIntoView({ block: "center" }))
  await settled(page)
  await mark.hover()
  if (!(await shown("V-3"))) fail("部品の箱に添付した図の印に指を置いて待っても、縮図の吹き出しが出ない")
  else if (!(await mark.evaluate((e) => e.matches("[data-popup-open]") && getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)")))
    fail("吹き出しを出している間、元の印に地の色が付かない")
  // 大きく見る画面(ダイアログ)の中の印からも、画面の上に出る。Esc 1回は吹き出しだけを閉じ、中を押すと全画面が大きく見る画面の上に開き、閉じると大きく見る画面に戻る
  await away()
  await gone()
  await page.locator("main [data-play-open]").first().scrollIntoViewIfNeeded()
  await page.locator("main [data-play-open]").first().click()
  const overlay = page.locator("[data-overlay]")
  const inMark = page.locator("[data-overlay] [data-attach]").first()
  if (
    !(await inMark.waitFor({ timeout: 5000 }).then(
      () => true,
      () => false,
    ))
  )
    fail("大きく見る画面に添付した図の印が出ない")
  else {
    // 再生を止めて(吹き出しが動いて印が外れないように)、印の上で待つ
    await page
      .locator('[data-overlay] button[aria-label="止める"]')
      .click()
      .catch(() => {})
    await settled(page)
    const peekOver = async () => {
      await page.locator("[data-overlay] [data-attach]").first().hover()
      return until(async () => (await peek.count()) > 0 && (await peek.locator("[data-thumb]").count()) > 0, 4000)
    }
    if (!(await peekOver())) fail("大きく見る画面の中の印に指を置いて待っても、縮図の吹き出しが出ない")
    else {
      const onTop = await peek.evaluate((p) => {
        const r = p.getBoundingClientRect()
        return p.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
      if (!onTop) fail("大きく見る画面の中の印の吹き出しが、画面の下に隠れる")
      await page.keyboard.press("Escape")
      if (!(await gone())) fail("大きく見る画面の中の吹き出しが Esc で閉じない")
      if (!(await overlay.count())) fail("吹き出しを Esc で閉じると、大きく見る画面まで閉じる")
      else if (await peekOver()) {
        await peek.click()
        if (!(await until(async () => (await modal.count()) > 0))) fail("大きく見る画面の中の吹き出しを押しても、図の全画面が開かない")
        await away()
        await page.keyboard.press("Escape")
        await until(async () => (await modal.count()) === 0)
        if (!(await overlay.count())) fail("吹き出しから開いた図の全画面を閉じると、大きく見る画面まで閉じる")
      }
    }
  }
  await ctx.close()
  // タッチの端末では出さない(押すと全画面で開く)
  const touch = await browser.newContext({ viewport: { width: 1024, height: 800 }, hasTouch: true, reducedMotion: "reduce" })
  const tp = await touch.newPage()
  await tp.goto(base + "staged-er.html")
  const tchip = tp.locator('main table [data-view-chip="V-2"]').first()
  if (
    await tchip.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    )
  ) {
    await tchip.evaluate((c) => c.scrollIntoView({ block: "center" }))
    await tchip.tap()
    if (!(await until(async () => (await tp.locator("[data-view-modal]").count()) > 0))) fail("タッチでチップを押しても全画面が開かない")
    if (await until(async () => (await tp.locator("[data-view-peek]").count()) > 0, 1200)) fail("タッチでチップを押すと、縮図の吹き出しが出る")
  }
  await touch.close()
}

/**
 * 構成図の箱から大きく見る画面へ(scripts/fixtures の recsys。大きく見る画面で図が枠の高さに入らない背の高い構成図):
 * - 本文の縮図で下の段の箱を押して開くと、その箱が枠の中にあって光る(上端から見せると、下の段の箱は枠の外から始まっていた)
 * - 検索(⌘K)でそのコンポーネントを選んでも、同じく大きく見る画面で枠の中にあって光る
 * - 箱の吹き出しに、その箱が出てくる手順図のチップがあり、押すと画面を閉じてその手順図へ移る。どこにも出てこない箱にはチップがない
 */
const checkArchFocus = async () => {
  const fail = (m) => failures.push(`[arch-focus] ${m}`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "recsys.html")
  const arch = page.locator('main [data-block="arch"]').first()
  const big = page.locator("[data-overlay]")
  await until(() => arch.evaluate((a) => !!a.querySelector(".react-flow__node-comp") && !a.querySelector(".react-flow.invisible")), 10000)
  // 本文の縮図でいちばん下の段の箱
  const low = await arch.evaluate((a) => {
    const ns = [...a.querySelectorAll(".react-flow__node-comp")].map((n) => ({
      id: n.dataset.id,
      name: n.querySelector("[data-text=name]")?.textContent ?? "",
      y: n.getBoundingClientRect().bottom,
    }))
    return ns.sort((p, q) => q.y - p.y)[0]
  })
  const opened = () => until(() => big.evaluate((o) => !!o.querySelector(".react-flow__node-comp") && !o.querySelector(".react-flow.invisible")).catch(() => false), 8000)
  // 押した箱が枠の中にあり、光っているか。図が枠の高さに入らないこと(上端から見せればその箱が枠の外になること)も見る(入る図では確かめにならない)
  const inFrame = async (how) => {
    await until(() => big.evaluate((o, id) => !!o.querySelector(`.react-flow__node[data-id="${id}"] [data-ref][data-landed]`), low.id).catch(() => false), 3000)
    const m = await big.evaluate((o, id) => {
      const f = o.querySelector(".react-flow").getBoundingClientRect()
      const nodes = [...o.querySelectorAll(".react-flow__node-comp")].map((n) => n.getBoundingClientRect())
      const r = o.querySelector(`.react-flow__node[data-id="${id}"] [data-ref]`)
      const b = r.getBoundingClientRect()
      return {
        inside: b.top >= f.top - 1 && b.bottom <= f.bottom + 1 && b.left >= f.left - 1 && b.right <= f.right + 1,
        tall: b.bottom - Math.min(...nodes.map((n) => n.top)) > f.height,
        lit: r.hasAttribute("data-landed"),
      }
    }, low.id)
    if (!m.tall) fail(`${how}: 大きく見る画面で図が枠の高さに入り、下の段の箱が枠に入るかの確かめにならない`)
    if (!m.inside) fail(`${how}: 下の段の ${low.id} が大きく見る画面の枠の外から始まる`)
    if (!m.lit) fail(`${how}: 大きく見る画面で ${low.id} の箱が光らない`)
  }
  await arch.locator(`.react-flow__node[data-id="${low.id}"] [data-ref]`).click()
  if (!(await opened())) fail("縮図の箱を押しても大きく見る画面が開かない")
  else await inFrame("縮図の箱を押して開いたとき")
  await page.keyboard.press("Escape")
  await until(() => big.count().then((n) => n === 0), 3000)
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
  await page.locator("[cmdk-input]").fill(low.name)
  await page.locator(`[cmdk-item][data-value="ref:${low.id}"]`).click()
  if (!(await opened())) fail(`検索で ${low.name} を選んでも大きく見る画面が開かない`)
  else await inFrame("検索で選んで開いたとき")
  // 枠の中の、手順図のチップを持つ箱に指を置く。吹き出しのチップへ指を移しても吹き出しは消えず、押すと画面を閉じてその手順図へ移る
  // 吹き出しが箱のそばに出る箱を選ぶ(そばのどこに置いても図の文字を隠す箱は、吹き出しを図の枠の下に出すので、箱から吹き出しへ指を移す確かめにならない)。
  // 置き場所は指を置いた(フォーカスした)ときに決まるので、箱に1つずつフォーカスして見る
  const hosts = await big.evaluate((o) => {
    const f = o.querySelector(".react-flow").getBoundingClientRect()
    return [...o.querySelectorAll(".react-flow__node-comp")].flatMap((n) => {
      const r = n.querySelector("[data-ref]").getBoundingClientRect()
      const chip = n.querySelector('[data-use^="F-"]')
      return chip && r.top >= f.top && r.bottom <= f.bottom && r.left >= f.left && r.right <= f.right ? [{ id: n.dataset.id, flow: chip.dataset.use }] : []
    })
  })
  let host = null
  for (const h of hosts) {
    await big.locator(`.react-flow__node[data-id="${h.id}"] [data-ref]`).focus()
    if (!(await until(() => big.evaluate((o, id) => !!o.querySelector(`.react-flow__node[data-id="${id}"] [data-tip][data-side]`), h.id), 500))) continue
    // フォーカスした箱が枠の中へ送られることがあるので、置き場所が決まってから箱の位置を測る
    const r = await big.locator(`.react-flow__node[data-id="${h.id}"] [data-ref]`).boundingBox()
    host = { ...h, x: r.x + r.width / 2, y: r.y + 12 }
    break
  }
  if (!host) fail(`大きく見る画面の枠の中に、吹き出しが箱のそばに出て手順図のチップを持つ箱がない(チップを持つ箱 ${hosts.length})`)
  else {
    // キーボードでも、箱から Tab でチップへ移れる(箱のフォーカスが外れた瞬間に吹き出しを隠すと、チップにフォーカスできず文書の頭へ落ちていた)
    const comp = big.locator(`.react-flow__node[data-id="${host.id}"] [data-ref]`)
    await comp.focus()
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Tab")
    let reached = false
    for (let k = 0; k < 8 && !reached; k++) {
      await page.keyboard.press("Tab")
      reached = await page.evaluate((id) => !!document.activeElement?.closest(`.react-flow__node[data-id="${id}"] [data-uses]`), host.id)
    }
    if (!reached) fail(`${host.id} の箱から Tab で吹き出しのチップへ移れない`)
    await comp.evaluate((e) => e.focus())
    await comp.blur()
    await page.mouse.move(host.x, host.y)
    const chip = big.locator(`.react-flow__node[data-id="${host.id}"] [data-use="${host.flow}"]`)
    if (!(await until(() => chip.isVisible(), 2000))) fail(`${host.id} に指を置いても、吹き出しに手順図 ${host.flow} のチップが出ない`)
    else {
      // 指を移す間に吹き出しが跳ばない(光り方で置き場所を決めていたころは、指が箱を出入りするたびに箱の反対側へ跳び、指の下から逃げた)。
      // 図ごと動くこと(キーボードで選んだ箱を枠の中へ送る動きの終わり)と分けるため、箱からの位置で比べる
      const rel = () =>
        big.evaluate(
          (o, [id, use]) => {
            const n = o.querySelector(`.react-flow__node[data-id="${id}"]`)
            const b = n.querySelector("[data-ref]").getBoundingClientRect()
            const r = n.querySelector(`[data-use="${use}"]`).getBoundingClientRect()
            return [Math.round(r.left - b.left), Math.round(r.top - b.top)]
          },
          [host.id, host.flow],
        )
      const before = await rel()
      // 箱の、吹き出しのある側の縁の近くから、間を通って吹き出しのチップへ指を移す(重い機械では指の動きの間が空くので、箱の真ん中から斜めに動かすと、
      // 箱の角の外を通る間に吹き出しが閉じることがある。読み手も吹き出しへはその側から入る)
      const start = await big.evaluate((o, id) => {
        const n = o.querySelector(`.react-flow__node[data-id="${id}"]`)
        const b = n.querySelector("[data-ref]").getBoundingClientRect()
        const t = n.querySelector("[data-tip]")
        const r = t.getBoundingClientRect()
        const clamp = (v, lo, hi) => Math.max(lo + 4, Math.min(hi - 4, v))
        const side = t.dataset.side
        if (side === "left" || side === "right") return { x: side === "left" ? b.left + 4 : b.right - 4, y: clamp(r.top + r.height / 2, b.top, b.bottom) }
        return { x: clamp(r.left + r.width / 2, b.left, b.right), y: side === "top" ? b.top + 4 : b.bottom - 4 }
      }, host.id)
      await page.mouse.move(start.x, start.y)
      const c = await chip.boundingBox()
      await page.mouse.move(c.x + 8, c.y + c.height / 2, { steps: 12 })
      if (!(await chip.isVisible())) fail(`${host.id} の吹き出しのチップへ指を移す途中で、吹き出しが消える`)
      else {
        const after = await rel()
        // 跳ぶのは反対側へ移るような数十 px の動き。負荷の高い機械では、小数の位置の丸めで 1px ずれることがあるので、2px までは同じ所と見る。
        if (after.some((v, i) => Math.abs(v - before[i]) > 2)) fail(`${host.id} の吹き出しが、指を箱から移す間に別の所へ跳ぶ(${before.join(",")} → ${after.join(",")})`)
      }
      await chip.click()
      // 重い機械では閉じる動きと送る動きが延びるので、待ちは長めに取る(閉じれば待たずに進む)
      if (!(await until(() => big.count().then((n) => n === 0), 10000))) fail("吹き出しの手順図のチップを押しても、大きく見る画面が閉じない")
      else if (
        !(await until(
          () =>
            page
              .locator(`main [data-ref="${host.flow}"][data-landed]`)
              .count()
              .then((n) => n > 0),
          10000,
        ))
      )
        fail(`吹き出しの手順図のチップを押しても、手順図 ${host.flow} へ移らない`)
    }
  }
  // チップは、データでその箱の ID を指す手順図・API・テーブルだけ(onlinefs は手順図 3 つと、store のテーブル。dash は accessedBy のテーブルだけ)。
  // どの手順図・API・テーブルにも出てこない箱(ratelimit の rebalancer)にはチップがない
  const uses = async (file, ids) => {
    await page.goto(base + file)
    await until(() => arch.evaluate((a) => !!a.querySelector(".react-flow__node-comp") && !a.querySelector(".react-flow.invisible")), 10000)
    await arch.locator("[data-thumb]").click({ position: { x: 4, y: 4 } })
    if (!(await opened())) return null
    return big.evaluate((o, ids) => ids.map((id) => [...o.querySelectorAll(`.react-flow__node[data-id="${id}"] [data-use]`)].map((e) => e.dataset.use).join(" ")), ids)
  }
  const [online, dash] = (await uses("recsys.html", ["onlinefs", "dash"])) ?? []
  if (online !== "F-1 F-2 F-3 user_features") fail(`onlinefs の吹き出しのチップが、出てくる手順図とテーブルの並びでない(${online})`)
  if (dash !== "watch_events") fail(`dash の吹き出しのチップが、accessedBy に書いたテーブルだけでない(${dash})`)
  const [none] = (await uses("ratelimit.html", ["rebalancer"])) ?? []
  if (none !== "") fail(`どこにも出てこない rebalancer の吹き出しにチップがある(${none})`)
  await ctx.close()
}

// リンクの行き先の表示: 外のリンクは指を置くとツールチップでホストとパスを省かずに出し、新しいタブの印が付く。
// ほかのページへのリンク・同じページの見出しへのリンク・要素へのリンクは、段階の図と同じ吹き出しで約 800ms 後に行き先を出す
// (置いてすぐは出ない・矢印がリンクを指す・影がない・指を外すと閉じる・中を押すと移る・タッチでは出ない)。列と注目点のチップにも概要が出る
const checkLinkPeek = async () => {
  const fail = (m) => failures.push(`[link-peek] ${m}`)
  const pub = await cliAny(["publish", join(root, "examples/order-payments.md"), "-o", join(dir, "linkpeek.html")])
  if (pub.code) return fail(`examples/order-payments.md を publish できない(${pub.out.slice(0, 200)})`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const peek = page.locator("[data-link-peek]")
  const away = () => page.mouse.move(4, 4)
  const gone = () => until(async () => (await peek.count()) === 0)
  const shown = () => until(async () => (await peek.count()) > 0 && (await peek.innerText().catch(() => "")).trim().length > 0, 4000)
  // 吹き出しの形: 矢印がリンクを指し、リンクと吹き出しの間にあり、画面に収まり、影・グラデーションがない
  const shape = (sel) =>
    page.evaluate((sel) => {
      const p = document.querySelector("[data-link-peek]")
      const a = p.parentElement.querySelector("[data-slot=hover-card-arrow]") ?? document.querySelector("[data-slot=hover-card-arrow]")
      const l = [...document.querySelectorAll(sel)].find((e) => e.matches("[data-popup-open]"))
      const r = (e) => e.getBoundingClientRect()
      const bad = [p, a, ...p.querySelectorAll("*")].filter((e) => {
        const s = getComputedStyle(e)
        const box = s.boxShadow.split(/,(?![^(]*\))/).some((x) => {
          const m = x.replace(/^.*\)\s*/, "").match(/^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/)
          return m && !/rgba\(.*, 0\)/.test(x) && (+m[1] !== 0 || +m[2] !== 0 || +m[3] !== 0)
        })
        return box || s.filter.includes("drop-shadow") || s.backgroundImage.includes("gradient")
      })
      const P = r(p)
      return {
        link: l && { left: r(l).left, right: r(l).right, top: r(l).top, bottom: r(l).bottom },
        arrow: a && { x: r(a).left + r(a).width / 2, y: r(a).top + r(a).height / 2 },
        popup: { left: P.left, right: P.right, top: P.top, bottom: P.bottom },
        vw: innerWidth,
        vh: innerHeight,
        bad: bad.map((e) => e.tagName.toLowerCase()),
      }
    }, sel)
  const checkShape = async (what, sel) => {
    const m = await shape(sel)
    if (!m.link) return fail(`${what}: 吹き出しを出している間、元のリンクに開いている印(data-popup-open)が付かない`)
    if (!m.arrow) return fail(`${what}: 吹き出しにリンクを指す矢印がない`)
    if (m.arrow.x < m.link.left - 1 || m.arrow.x > m.link.right + 1) fail(`${what}: 吹き出しの矢印がリンクを指さない`)
    const below = m.popup.top >= m.link.bottom
    const between = below ? m.arrow.y >= m.link.bottom - 1 && m.arrow.y <= m.popup.top + 1 : m.arrow.y <= m.link.top + 1 && m.arrow.y >= m.popup.bottom - 1
    if (!between) fail(`${what}: 吹き出しの矢印がリンクと吹き出しの間にない`)
    if (m.popup.left < 0 || m.popup.top < 0 || m.popup.right > m.vw || m.popup.bottom > m.vh) fail(`${what}: 吹き出しが画面からはみ出す`)
    if (m.bad.length) fail(`${what}: 吹き出しに影かグラデーションがある(${m.bad.slice(0, 3).join(" / ")})`)
  }

  // ほかのページへのリンク(# なし): ページの題と見出しの並び
  await page.goto(base + "linkpeek.html")
  const toApi = page.locator('main article a[data-page-link="api"]')
  if (
    !(await toApi.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    ))
  ) {
    fail("ほかのページへのリンクがない")
    return ctx.close()
  }
  await toApi.evaluate((e) => e.scrollIntoView({ block: "center" }))
  await settled(page)
  await toApi.hover()
  if (await until(async () => (await peek.count()) > 0, 200)) fail("リンクに指を置いてすぐ(200ms)に吹き出しが出る")
  if (!(await shown())) fail("ほかのページへのリンクに指を置いて待っても、行き先の吹き出しが出ない")
  else {
    const title = await peek
      .locator("[data-peek-title]")
      .innerText()
      .catch(() => "")
    const heads = await peek.locator("[data-peek-heads] li").allInnerTexts()
    if (title !== "API の詳細") fail(`ページへのリンクの吹き出しにページの題が出ない(${title})`)
    if (heads.join(" / ") !== "与信 / 出荷の知らせ") fail(`ページへのリンクの吹き出しに、そのページの見出しの並びが出ない(${heads.join(" / ")})`)
    await checkShape("ページへのリンク", "a[data-page-link]")
    await away()
    if (!(await gone())) fail("指を外しても、リンクの吹き出しが閉じない")
  }
  // 中を押すとそのページへ移る
  await toApi.hover()
  if (await shown()) {
    await peek.click()
    if (!(await until(async () => (await page.locator("main article").getAttribute("data-page")) === "api"))) fail("ページへのリンクの吹き出しの中を押しても、そのページへ移らない")
    if (!(await gone())) fail("吹き出しの中を押して移っても、吹き出しが残る")
  }
  // ほかのページの見出しへのリンク(#全体): ページの題・見出し・段落の頭。押すと移る
  await away()
  const back = page.locator('main article a[data-page-link=""]')
  await back.evaluate((e) => e.scrollIntoView({ block: "center" }))
  await settled(page)
  await back.hover()
  if (!(await shown())) fail("ほかのページの見出しへのリンクに指を置いて待っても、吹き出しが出ない")
  else {
    const t = {
      page: await peek
        .locator("[data-peek-page]")
        .innerText()
        .catch(() => ""),
      head: await peek
        .locator("[data-peek-title]")
        .innerText()
        .catch(() => ""),
      lead: await peek
        .locator("[data-peek-lead]")
        .innerText()
        .catch(() => ""),
    }
    if (t.page !== "注文と決済の構成" || t.head !== "全体" || !t.lead.startsWith("注文 API は決済に与信を頼み"))
      fail(`見出しへのリンクの吹き出しに、ページの題・見出し・段落の頭が出ない(${JSON.stringify(t)})`)
    if (!/[。.]$/.test(t.lead)) fail(`段落の頭が文の途中で切れる(${t.lead})`)
    await checkShape("見出しへのリンク", "a[data-page-link]")
    await away()
    await gone()
  }
  await back.click()
  if (!(await until(async () => (await page.locator("main article").getAttribute("data-page")) === ""))) fail("見出しへのリンクを押しても、そのページへ移らない")

  // 外部リンクは smoke-link-icons の小さな文書で、内部リンクはカタログで確認する。
  await page.goto(base + "catalog.html")
  await page.locator("main article").first().waitFor()
  {
    // 同じページの見出しへのリンク: 見出しの文字と最初の段落の頭
    const same = page.locator("main p a").filter({ hasText: "注記の書き方" }).first()
    await same.hover()
    if (!(await shown())) fail("同じページの見出しへのリンクに指を置いて待っても、吹き出しが出ない")
    else {
      const head = await peek
        .locator("[data-peek-title]")
        .innerText()
        .catch(() => "")
      const lead = await peek
        .locator("[data-peek-lead]")
        .innerText()
        .catch(() => "")
      if (!head || !lead) fail(`同じページの見出しへのリンクの吹き出しに、見出しと段落の頭が出ない(${head} / ${lead})`)
      await checkShape("同じページの見出しへのリンク", "main a")
    }
    await away()
    await gone()
    // 要素へのリンク: 要素の概要
    const el = page.locator("main p a").filter({ hasText: "API の E-1" }).first()
    await el.hover()
    if (!(await shown())) fail("要素へのリンクに指を置いて待っても、吹き出しが出ない")
    else if (!(await peek.innerText()).includes("/photos/upload-url")) fail("要素へのリンクの吹き出しに、その要素の概要が出ない")
    await away()
    await gone()
  }
  // 列と注目点のチップ: ほかのチップと同じくホバーで概要
  for (const [id, want] of [
    ["photos.id", "photos"],
    ["R-1", ""],
  ]) {
    const chip = page.locator(`main p :is([data-copy="photos"], [data-inline-ref])`).filter({ hasText: id }).first()
    if (!(await chip.count())) {
      fail(`${id} のチップがない`)
      continue
    }
    await chip.hover()
    const card = page.locator("[data-slot=hover-card-content]:not([data-link-peek]):not([data-view-peek])")
    if (!(await until(async () => (await card.count()) > 0 && (await card.innerText()).trim().length > 0, 2000))) fail(`${id} のチップに指を置いても、概要が出ない`)
    else if (want && !(await card.innerText()).includes(want)) fail(`${id} のチップの概要にテーブルの名前が出ない`)
    await away()
    await until(async () => (await card.count()) === 0)
  }
  await ctx.close()
  // タッチでは出さない(押すと移る)
  const touch = await browser.newContext({ viewport: { width: 1024, height: 800 }, hasTouch: true, reducedMotion: "reduce" })
  const tp = await touch.newPage()
  await tp.goto(base + "linkpeek.html")
  const tl = tp.locator('main article a[data-page-link="api"]')
  if (
    await tl.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    )
  ) {
    await tl.evaluate((e) => e.scrollIntoView({ block: "center" }))
    await tl.tap()
    if (!(await until(async () => (await tp.locator("main article").getAttribute("data-page")) === "api"))) fail("タッチでページへのリンクを押しても移らない")
    if (await until(async () => (await tp.locator("[data-link-peek]").count()) > 0, 1200)) fail("タッチでリンクを押すと、行き先の吹き出しが出る")
  }
  await touch.close()
}

// 未決事項の案を数で比べる表(数は右揃え・桁区切り、良い向きの項目はいちばん良い値を強調)と、構成図の部品の量の変更前後
// (後の値を良し悪しの色で出し、箱に入らなければ折り返して箱を縦に伸ばす)。見本は部品カタログの Q-9 と「部品の量の変更前後」の図
const checkMetrics = async (shared) => {
  const ctx = shared ? null : await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  const fail = (m) => failures.push(`[metric] ${m}`)
  if (!shared) await page.goto(base + "catalog.html")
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
  await ctx?.close()
}

// 箱と線の図(scripts/fixtures/box-diagrams): どの図も縮図の性質を満たし(thumbFaults)、箱は重ならず囲みの中にあり、
// 線の両端は箱の縁にあって、関係の種類どおりの印(継承は三角・合成は黒い菱形・実装と依存は破線)で描く。図の中の文字は検索で引け、[[図の id]] の札で図へ移る
const checkBoxDiagrams = async ([width, scheme]: readonly [number, string]) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", colorScheme: scheme })
  const page = await ctx.newPage()
  const fail = (m) => failures.push(`[box-diagrams ${width} ${scheme}] ${m}`)
  await page.goto(base + "box-diagrams.html")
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
  await page.goto(base + "catalog.html")
  await page.locator("main article").first().waitFor({ timeout: 10000 })
  await until(() => page.evaluate(() => !document.querySelector(".react-flow.invisible") && !document.body.innerText.includes("配置を計算中")), 10000)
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
    er: 'main [data-block="er"]',
    states: 'main [data-block="states"]',
    chart: 'main [data-block="chart"]',
    gantt: 'main [data-block="gantt"]',
  }
  for (const [k, sel] of Object.entries(kinds)) {
    const part = page.locator(sel).first()
    const want = await expected(part).catch(() => null)
    const got = await save(part).catch((e) => (fail(`${k}: 画像で保存できない(${e.message.split("\n")[0]})`), null))
    if (!got || !want) continue
    if (process.env.SMOKE_TRACE) console.error(`[画像] ${k}: ${got.name} ${got.w}×${got.h}(本文 ${want.w}×${want.h})`)
    if (got.type !== "webp" || !got.name.startsWith("catalog-") || !got.name.endsWith(".webp")) fail(`${k}: WebP のファイル(catalog-….webp)にならない(${got.name}・${got.type})`)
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
      // 向きを決めると、その向きで描く(縦は本文と同じ縦に流す配置で、横に流す配置より縦に長い)
      const [down, right] = await page.evaluate((i) => Promise.all([window.__devviewCapture.image(i, "down"), window.__devviewCapture.image(i, "right")]), i)
      if (down.h / down.w <= right.h / right.w) fail(`構成図を縦(down)で画像にしても、横(right)の画像と変わらない(縦 ${down.w}×${down.h}・横 ${right.w}×${right.h})`)
      // 向きを決めないときは、貼った先で縮めて出されても読めるよう、横長すぎる画像なら縦に流す配置と比べて 16:10 に近いほうになる
      // (図の形によっては縦に流しても横長のままなので、比の上限ではなく、縦の配置より 16:10 から遠くないことを確かめる)
      const off = (x) => Math.abs(Math.log(x.w / x.h / 1.6))
      if (got.w / got.h > 2 && off(got) > off(down) + 0.01) fail(`構成図の画像がとても横長(${got.w}×${got.h})で、縦に流す配置(${down.w}×${down.h})のほうが 16:10 に近い`)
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
  // クラス図(箱と線の図)も、箱にマウスを載せて強調していても強調のない画像になる。ボタンの名前は要素の ID ではなく図の題
  const box = page
    .locator('main [data-block="embed"]')
    .filter({ has: page.locator("[data-capture-box] [data-node]") })
    .first()
  if (await box.count()) {
    const i = await box.evaluate((p) => [...document.querySelectorAll("main article [data-figure-part]")].indexOf(p))
    await box.scrollIntoViewIfNeeded()
    await page.mouse.move(0, 0)
    const plain = (await page.evaluate((i) => window.__devviewCapture.image(i), i)).data
    await box.locator("[data-node]").first().hover()
    const hovered = (await page.evaluate((i) => window.__devviewCapture.image(i), i)).data
    if (hovered !== plain) fail("クラス図の箱にマウスを載せたまま画像にすると、強調(ほかを薄くした見た目)が写る")
    const name = await box.locator('[data-capture="copy"]').getAttribute("aria-label")
    const id = await box.getAttribute("data-part-id")
    if (!name || name.startsWith(id)) fail(`クラス図の画像のボタンの名前が、図の題ではなく要素の ID(${name})`)
  } else fail("カタログにクラス図が見つからず、画像の強調を確かめられなかった")
  if (errors.length) fail(`画像にするときにエラー: ${errors.join(" | ")}`)
  await ctx.close()
}
// 画像の確かめのうち、埋め込みの枠と CLI は互いに関係しないので別の組にして並べる(CLI は自分で Chrome を立てるので時間がかかる)
const checkCaptureFrames = async () => {
  const fail = (m) => failures.push(`[画像] ${m}`)
  // 埋め込みの枠: コピーは同一オリジンなら入り、同一オリジンなしでは断られて画像をダイアログに出す。保存は枠の中では画像を出す(右クリックで保存できる)。
  // クリップボードの許可は Chrome の利用者の既定(押した操作での書き込みは許す)に合わせて与える。与えないと Playwright では許可待ちのまま止まる
  for (const name of ["frame(opaque)", "frame(same-origin)"]) {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] })
    const p = await c.newPage()
    await p.goto(base + encodeURIComponent(`${name}.html`))
    const app = p.frameLocator("iframe")
    const part = app.locator('main [data-block="er"]').first()
    await part
      .locator("[data-capture-box]")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    for (const k of ["copy", "save"]) {
      await part.scrollIntoViewIfNeeded().catch(() => {})
      await part.hover()
      await part.locator(`[data-capture="${k}"]`).click()
      const img = app.locator("[data-capture-preview] img")
      // 画像がまだないときに evaluate を呼ぶと、要素が出るまで既定の待ち(30秒)で止まり、until が1回しか見ないまま時間切れになる。数えてから読む
      const loaded = async () => (await img.count()) > 0 && (await img.evaluate((i) => i.naturalWidth > 0).catch(() => false))
      // コピーできた印(チェック)は少しで消えるので、画像の表示と一緒に待つ
      let copied = false
      const shown = await until(async () => (copied ||= k === "copy" && (await part.locator('[data-capture-done="copy"]').count()) > 0) || (await loaded()), 20000).then(
        () => !copied && loaded(),
      )
      if (process.env.SMOKE_TRACE) console.error(`[画像] ${name} ${k}: ${copied ? "コピーできた" : shown ? "画像を出した" : "どちらもない"}`)
      if (!shown && !copied) fail(`${name}: 「${k === "copy" ? "画像をコピー" : "画像で保存"}」を押しても、コピーも画像の表示もされない`)
      if (shown && !(await app.locator("[data-capture-preview]").innerText()).includes("右クリック"))
        fail(`${name}: 画像のダイアログに、右クリックでコピー・保存できることが出ない`)
      // 画像は画面に入る大きさで全体を見せ(等倍だと縦横に送らないと見えない)、枠の中では止められる保存のリンクは出さない
      const look =
        shown &&
        (await app.locator("[data-capture-preview]").evaluate((d) => {
          const r = d.querySelector("img").getBoundingClientRect()
          return { link: !!d.querySelector("a[download]"), fits: r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.top >= -1 }
        }))
      if (look?.link) fail(`${name}: 枠の中の画像のダイアログに、止められる保存のリンクが出る`)
      if (look && !look.fits) fail(`${name}: 画像のダイアログの画像が画面に入らない(縦横に送らないと全体が見えない)`)
      await p.keyboard.press("Escape")
      await until(async () => !(await app.locator("[data-capture-preview]").count()))
    }
    await c.close()
  }
}
// CLI: devview image で、要素の ID の図(-o に .png を書くと PNG)と、--all --dark で全部の図が WebP になり、--page でページ全体が WebP になる。
// 当たらない図の指定は失敗にする。互いに関係しないので同時に走らせる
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
const checkImageCli = async () => {
  const fail = (m) => failures.push(`[画像] ${m}`)
  const out = join(dir, "images")
  const md = join(root, "examples/infra-multicloud.md")
  const sel = selectDoc()
  mkdirSync(out, { recursive: true })
  const pages = checkImagePages(out, fail)
  const agent = checkImageAgent(out, md, sel, fail)
  const [, , , , , , bad] = await Promise.all([
    // select の選ばれていない項目の中の図も、--all と項目の名前の指定で書き出せる
    cli("image", sel, "--all", "-o", join(out, "sel")).catch((e) => fail(`devview image --all(select)が失敗する(${e.message.split("\n")[0]})`)),
    cli("image", sel, "返品", "-o", join(out, "sel-return.webp")).catch((e) =>
      fail(`devview image で select の選ばれていない項目の図を指定すると失敗する(${e.message.split("\n")[0]})`),
    ),
    cli("image", md, "gcp", "--orient", "right", "-o", join(out, "gcp.png")).catch((e) => fail(`devview image が失敗する(${e.message.split("\n")[0]})`)),
    cli("image", md, "gcp", "-o", join(out, "gcp.webp")).catch((e) => fail(`devview image(WebP)が失敗する(${e.message.split("\n")[0]})`)),
    cli("image", md, "--all", "--dark", "-o", join(out, "all")).catch((e) => fail(`devview image --all が失敗する(${e.message.split("\n")[0]})`)),
    cli("image", md, "--page", "-o", join(out, "page.webp")).catch((e) => fail(`devview image --page が失敗する(${e.message.split("\n")[0]})`)),
    cli("image", md, "ない見出し", "-o", join(out, "x.png")).then(
      () => true,
      () => false,
    ),
  ])
  const size = (f) => (existsSync(join(out, f)) ? imgSize(readFileSync(join(out, f))) : null)
  const one = size("gcp.png")
  if (one?.type !== "png" || one.w < 1000) fail(`devview image -o gcp.png で PNG ができない(${JSON.stringify(one)})`)
  const webp = size("gcp.webp")
  if (webp?.type !== "webp" || webp.w < 1000) fail(`devview image -o gcp.webp で WebP ができない(${JSON.stringify(webp)})`)
  const all = existsSync(join(out, "all")) ? readdirSync(join(out, "all")) : []
  if (all.length < 2 || !all.every((f) => f.startsWith("infra-multicloud-") && f.endsWith(".webp"))) fail(`devview image --all で図ごとの WebP ができない(${all.join(", ")})`)
  // ページ全体: 本文の既定の列の幅の2倍で、題から終わりまでが1枚に入る(この文書は上限より短い)
  const page = size("page.webp")
  if (page?.type !== "webp" || page.w !== 2 * CAPTURE_MIN || page.h < 2000) fail(`devview image --page でページ全体の WebP ができない(${JSON.stringify(page)})`)
  if (bad) fail("devview image に当たらない図を指定しても失敗にならない")
  const sels = existsSync(join(out, "sel")) ? readdirSync(join(out, "sel")).sort() : []
  if (sels.join(" ") !== "sel-状態-推移.webp sel-状態-注文.webp sel-状態-返品.webp") fail(`devview image --all で select の項目ごとの図ができない(${sels.join(", ")})`)
  if (size("sel-return.webp")?.type !== "webp") fail("devview image で select の選ばれていない項目の図(返品)を書き出せない")
  await pages
  // --list の既定の名前は、--all で書いた名前と同じ(一覧に出ない図・一覧にしかない図がない)
  const listed = await agent
  const stems = (fs) =>
    fs
      .map((f) => f.replace(/\.(webp|png)$/, ""))
      .sort()
      .join(" ")
  if (listed && stems(listed.map((l) => l.file.split("/").pop())) !== stems(all))
    fail(`devview image --list の図が --all で書いた図と食い違う(一覧 ${stems(listed.map((l) => l.name))}・--all ${stems(all)})`)
}
/**
 * エージェントの出口: --list --json で図を選び、--json で書いたファイルの値をそのまま貼り先のアップロードに渡す。
 * 一覧の target は渡し直すとその図だけに当たり、ページ・select の項目も出る。書き出しの json は実物と合う(path がある・bytes が実サイズ・
 * contentType と寸法が中身と同じ・alt が題)。-o を省くと、リポジトリ・今のフォルダではなく OS の一時フォルダの devview-images/<id>/ に書く
 * 返すのは infra-multicloud の一覧(呼び手が --all の結果と比べる)
 */
const checkImageAgent = async (out, md, sel, fail) => {
  // 標準出力だけを丸ごと読む(エージェントは | jq や JSON.parse(stdout) で読むので、注意・案内の行が混ざると使えない)
  const json = (args, label) =>
    new Promise((ok) =>
      execFile("bun", [join(root, "packages/cli/bin/devview.js"), ...args], { encoding: "utf8", cwd: out }, (e, stdout, stderr) => ok({ e, stdout, stderr })),
    ).then(({ e, stdout, stderr }) => {
      try {
        if (e) throw new Error(stderr.slice(0, 200))
        return JSON.parse(stdout)
      } catch (e) {
        fail(`${label} が標準出力に JSON だけを出さない(${e.message.split("\n")[0]})`)
        return undefined
      }
    })
  // 既定の書き先は同時に走るほかの smoke と重ならない id の文書で確かめる(devview-images/<id>/ は機械で1つ)。
  // 図(見出し「状態」の図は <id>-状態)と節(<id>-<見出し>)は同じ名前になりうるので、同時に書く図と節は別の見出しにする
  const id = `smoke-default-${process.pid}`
  const d = join(dir, "imagedefault")
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, `${id}.md`), "# 既定の書き先\n\n## 状態\n\n```states\n待機 -> 済み: 進める\n```\n\n## 説明\n\n節の画像の文。\n")
  const [list, opList, selList, wrote, png, def, defPage, defSection] = await Promise.all([
    json(["image", md, "--list", "--json"], "devview image --list --json"),
    json(["image", join(root, "examples/order-payments.md"), "--list", "--json"], "devview image --list --json(続きのページ)"),
    json(["image", sel, "--list", "--json"], "devview image --list --json(select)"),
    json(["image", md, "gcp", "--json", "-o", join(out, "agent-gcp.webp")], "devview image --json"),
    json(["image", md, "gcp", "--json", "--format", "png", "-o", join(out, "agent-gcp")], "devview image --json --format png"),
    json(["image", join(d, `${id}.md`), "状態", "--json"], "devview image --json(-o なし)"),
    json(["image", join(d, `${id}.md`), "--page", "--json"], "devview image --page --json(-o なし)"),
    json(["image", join(d, `${id}.md`), "--section", "説明", "--json"], "devview image --section --json(-o なし)"),
  ])
  if (list) {
    for (const l of list) {
      if (!l.file.endsWith(`${l.name}.webp`)) fail(`devview image --list の既定のファイル名が図の名前と違う(${l.name}・${l.file})`)
      if (l.target !== null && !(l.ids.includes(l.target) || [l.title, l.heading, l.item].includes(l.target)))
        fail(`devview image --list の target が図の ID・題・見出し・項目のどれでもない(${JSON.stringify(l)})`)
    }
    // target は渡し直すとその図だけに当たる: 同じ照らし方で前の図に当たる指定は選ばない
    const gcp = list.find((l) => l.ids.includes("gcp"))
    if (gcp?.target !== "gcp") fail(`devview image --list に要素の ID gcp の図が target gcp で出ない(${JSON.stringify(gcp)})`)
  }
  if (opList && !opList.some((l) => l.page === "pay" && l.title === "決済")) fail(`devview image --list に続きのページ(pay)の図が出ない(${JSON.stringify(opList)})`)
  if (selList && selList.map((l) => l.item).join(" ") !== "注文 返品 推移") fail(`devview image --list に select の項目ごとの図が出ない(${selList?.map((l) => l.item).join(" ")})`)
  const real = (w, want) => {
    if (!w) return
    const label = `devview image --json(${want})`
    if (!w.path.startsWith("/") || !existsSync(w.path)) return fail(`${label} の path が書いたファイルの絶対パスでない(${w.path})`)
    const buf = readFileSync(w.path)
    const got = imgSize(buf)
    if (w.bytes !== buf.length) fail(`${label} の bytes(${w.bytes})が実サイズ(${buf.length})と違う`)
    if (w.contentType !== `image/${got.type}` || got.type !== want) fail(`${label} の contentType(${w.contentType})が中身(${got.type})と違う`)
    if (w.width !== got.w || w.height !== got.h) fail(`${label} の寸法(${w.width}×${w.height})が実寸(${got.w}×${got.h})と違う`)
    if (!w.alt || w.alt !== w.title || !w.name) fail(`${label} の alt が図の題でない(${JSON.stringify({ title: w.title, alt: w.alt, name: w.name })})`)
  }
  if (wrote?.length !== 1 || png?.length !== 1) fail(`devview image --json が書いた1枚の記録を出さない(${JSON.stringify(wrote)}・${JSON.stringify(png)})`)
  real(wrote?.[0], "webp")
  real(png?.[0], "png")
  const gcp = list?.find((l) => l.ids.includes("gcp"))
  if (gcp && wrote?.[0] && wrote[0].alt !== (gcp.title || gcp.heading || gcp.item))
    fail(`devview image --json の alt(${wrote[0].alt})が一覧の題(${gcp.title || gcp.heading})と違う`)
  const p = def?.[0]?.path ?? ""
  const tmp = realpathSync(tmpdir())
  if (!realpathSync(existsSync(p) ? p : tmp).startsWith(join(tmp, "devview-images", id)) || p.startsWith(root) || p.startsWith(out))
    fail(`devview image の -o を省いた書き先が、一時フォルダの devview-images/<id>/ でない(${p})`)
  real(def?.[0], "webp")
  // ページ・節も同じ所に、既定の名前(<id>.webp・<id>-<見出し>.webp)で書く。ページの代替テキストはページの題
  for (const [w, name, alt] of [
    [defPage?.[0], `${id}.webp`, "既定の書き先"],
    [defSection?.[0], `${id}-説明.webp`, "説明"],
  ]) {
    if (!w || !realpathSync(existsSync(w.path) ? w.path : tmp).startsWith(join(tmp, "devview-images", id, name)))
      fail(`devview image の -o を省いたページ・節の書き先が、一時フォルダの devview-images/<id>/${name} でない(${w?.path})`)
    else if (w.alt !== alt) fail(`devview image の ページ・節の alt(${w.alt})が題(${alt})でない`)
  }
  rmSync(join(tmpdir(), "devview-images", id), { recursive: true, force: true })
  return list
}
/**
 * 続きのページ(<id>.<page>.md)の図とページ: 図は描いた画面から探すので、続きのページにしかない図(決済の中身の図)も、指定・--all で書き出せる。
 * --page <page> はそのページ全体を <id>.<page>.webp に、ページのファイルを渡した --page はそのページを、ない名前のページは失敗にする
 */
const checkImagePages = async (out, fail) => {
  const op = join(root, "examples/order-payments.md")
  const [one, all, pay, api, nope] = await Promise.all([
    cliAny(["image", op, "決済", "-o", join(out, "op-pay.webp")]),
    cliAny(["image", op, "--all", "-o", join(out, "op-all")]),
    cliAny(["image", op, "--page", "pay", "-o", join(out, "order-payments.pay.webp")]),
    cliAny(["image", join(root, "examples/order-payments.api.md"), "--page", "-o", join(out, "order-payments.api.webp")]),
    cliAny(["image", op, "--page", "nope"]),
  ])
  const size = (f) => (existsSync(join(out, f)) ? imgSize(readFileSync(join(out, f))) : null)
  if (one.code || size("op-pay.webp")?.type !== "webp") fail(`devview image で続きのページにある図(決済)を書き出せない(${one.out.slice(0, 200)})`)
  const files = existsSync(join(out, "op-all")) ? readdirSync(join(out, "op-all")).sort() : []
  if (all.code || files.join(" ") !== "order-payments-全体.webp order-payments.pay-決済.webp") fail(`devview image --all が続きのページの図を書き出さない(${files.join(", ")})`)
  if (pay.code || size("order-payments.pay.webp")?.type !== "webp")
    fail(`devview image --page pay で続きのページの画像(order-payments.pay.webp)ができない(${pay.out.slice(0, 200)})`)
  if (api.code || size("order-payments.api.webp")?.type !== "webp") fail(`ページのファイルを渡した devview image --page で、そのページの画像ができない(${api.out.slice(0, 200)})`)
  const [a, b] = [size("order-payments.pay.webp"), size("order-payments.api.webp")]
  if (a && b && a.h === b.h) fail("devview image --page で、別のページを指定しても同じ高さの画像になる(ページを移っていない)")
  if (!nope.code || !nope.out.includes("ページ「nope」がありません")) fail(`devview image --page にない名前のページを渡しても失敗にならない(${nope.out.slice(0, 200)})`)
}

/**
 * 列より広い差分・コード(Doc の Wide): 広い画面では、列の幅で行が入らない差分・コードだけが、列の外の空きの全部(目次の手前まで)へ広がる。
 * 幅は列の幅か空きの全部の2つだけで、広げたものどうしは左右の端が揃う。文と行の短い差分は列の幅のまま。空きの狭い 1280 と、紙(印刷)と、比べる表の中では広げない。
 * 広げても左右の境目は真ん中で、肝心の識別子(行末)が切れずに見え、行の短い差分の横では列の幅の取っ手を掴める
 */
const checkWideCode = async () => {
  const fail = (m) => failures.push(`[広い差分] ${m}`)
  const doc = join(dir, "widecode")
  mkdirSync(doc, { recursive: true })
  const md = [
    "## 長い差分",
    "地の文は列の幅のまま。".repeat(8),
    "```diff src/agent.ts:3\n@@ -1,4 +1,4 @@\n export const agent = new https.Agent({\n-  maxSockets: Number(process.env.PSP_MAX_SOCKETS), // LEFTEND\n+  maxSockets: Number(process.env.PSP_MAX_SOCKETS), // RIGHTEND\n })\n```",
    "```sh\nexport PSP_MAX_SOCKETS=64 PSP_POOL_SIZE=32 PSP_QUEUE_TIMEOUT_MS=2000 PSP_BASE_URL=https://psp.example.com # CODEEND\n```",
    "## 短い差分",
    "```diff src/a.ts:1\n-const a = 1\n+const a = 2\n```",
    "## 比べる",
    "````compare 変更前 | 変更後\n前\n\n```ts\n" + `const before = "${"b".repeat(90)}"` + "\n```\n---\n後\n\n```ts\nconst after = 1\n```\n````",
  ].join("\n\n")
  writeFileSync(join(doc, "widecode.md"), md)
  writeFileSync(join(doc, "widecode.json"), JSON.stringify({ feature: { id: "widecode", title: "広い差分" } }))
  await cli("publish", join(doc, "widecode.md"), "-o", join(dir, "widecode.html"))
  // 見出しのない(目次のない)文書: 左右へ同じだけ広げる
  writeFileSync(join(doc, "widecodeplain.md"), md.replace(/^## .*\n\n/gm, ""))
  writeFileSync(join(doc, "widecodeplain.json"), JSON.stringify({ feature: { id: "widecodeplain", title: "目次のない広い差分" } }))
  await cli("publish", join(doc, "widecodeplain.md"), "-o", join(dir, "widecodeplain.html"))
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1000 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const look = () =>
    page.evaluate(async () => {
      await document.fonts.ready
      const box = (e) => e.getBoundingClientRect()
      const art = box(document.querySelector("main article"))
      const col = box(document.querySelector("[data-column]"))
      const grid = document.querySelector("[data-doc-grid]")
      const areaL = box(grid).left + parseFloat(getComputedStyle(grid).paddingLeft)
      const blocks = [...document.querySelectorAll("main article > [data-block]")].filter(
        (b) => (b as HTMLElement).dataset.block === "diff" || (b as HTMLElement).dataset.block === "code" || (b as HTMLElement).dataset.block === "compare",
      )
      const frame = (b) => box(b.querySelector(":scope > [data-wide] > *") ?? b.firstElementChild)
      const [long, sh, short, cmp] = blocks.map(frame)
      // 比べる表の中のコード(片側の枠の外へはみ出さないか)
      const inner = box(blocks[3].querySelector("pre"))
      // 印の字の右端が、その字を横に送る枠の右端の内側にあるか(切れずに見えるか)
      const seen = (mark) => {
        const w = document.createTreeWalker(document.querySelector("main article"), NodeFilter.SHOW_TEXT)
        for (let n; (n = w.nextNode());) {
          const i = n.textContent.indexOf(mark)
          if (i < 0) continue
          const r = document.createRange()
          r.setStart(n, i)
          r.setEnd(n, i + mark.length)
          const pane = n.parentElement.closest("[data-diff-pane], pre")
          return r.getBoundingClientRect().right <= box(pane).right + 0.5
        }
        return null
      }
      const hunk = document.querySelector("main article [data-diff-hunk]")
      const [l, r] = hunk.querySelectorAll("[data-diff-pane]")
      // 行の短い差分の横(列の左の縁の外)で、列の幅の取っ手を掴めるか
      const h = box(document.querySelector('[data-col-handle="left"]'))
      blocks[2].scrollIntoView({ block: "center" })
      const sb = box(blocks[2])
      const handle = !!document.elementFromPoint(h.left + h.width / 2, sb.top + sb.height / 2)?.closest("[data-col-handle]")
      return {
        art,
        col,
        areaL,
        long,
        sh,
        short,
        cmp,
        inner,
        left: seen("LEFTEND"),
        right: seen("RIGHTEND"),
        code: seen("CODEEND"),
        halves: [box(l.parentElement).width, box(r.parentElement).width],
        handle,
      }
    })
  await page.goto(base + "widecode.html")
  await page.locator("main article [data-diff-hunk]").first().waitFor({ timeout: 10000 })
  await settled(page, 300)
  const w = await look()
  const px = (n) => Math.round(n)
  if (!(w.long.width > w.art.width + 100)) fail(`1920 で、行の長い差分が列より広がらない(${px(w.long.width)}px・列 ${px(w.art.width)}px)`)
  if (Math.abs(w.long.right - w.col.right) > 1 || Math.abs(w.long.left - w.areaL) > 1)
    fail(`1920 で、広げた差分が目次の手前(列の右の縁)から本文の枠の左の内側までの空きの全部にならない(左 ${px(w.long.left)}・右 ${px(w.long.right)}・列の右 ${px(w.col.right)})`)
  if (Math.abs(w.halves[0] - w.halves[1]) > 1.5) fail(`1920 で、広げた差分の左右の幅が違う(${w.halves.map(px).join(":")})`)
  if (!w.left || !w.right) fail(`1920 で、広げた差分の行末が切れる(左 ${w.left}・右 ${w.right})`)
  if (!(w.sh.width > w.art.width + 100) || !w.code) fail(`1920 で、行の長いコードが列より広がらないか、行末が切れる(${px(w.sh.width)}px)`)
  // 行の長さが違っても、広げたものどうしは左右の端が揃う(揃わない理由が読み手に分からないので)
  if (Math.abs(w.sh.left - w.long.left) > 1 || Math.abs(w.sh.right - w.long.right) > 1)
    fail(`1920 で、広げたコードと差分の端が揃わない(コード ${px(w.sh.left)}〜${px(w.sh.right)}・差分 ${px(w.long.left)}〜${px(w.long.right)})`)
  if (Math.abs(w.short.width - w.art.width) > 1 || Math.abs(w.short.left - w.art.left) > 1)
    fail(`1920 で、行の短い差分が列の幅でない(${px(w.short.width)}px・列 ${px(w.art.width)}px)`)
  if (Math.abs(w.cmp.width - w.art.width) > 1 || w.inner.left < w.cmp.left - 1 || w.inner.right > w.cmp.right + 1)
    fail(`1920 で、比べる表か、その中のコードが列の幅に収まらない(表 ${px(w.cmp.width)}px・コード ${px(w.inner.left)}〜${px(w.inner.right)})`)
  if (!w.handle) fail("1920 で、行の短い差分の横で列の幅の取っ手を掴めない")
  // 紙は画面の空きと関係がないので、列の幅で刷る
  await page.emulateMedia({ media: "print" })
  const p = await look()
  if (Math.abs(p.long.width - p.art.width) > 1 || Math.abs(p.sh.width - p.art.width) > 1)
    fail(`印刷で、差分・コードが列の幅でない(${px(p.long.width)}px・${px(p.sh.width)}px・列 ${px(p.art.width)}px)`)
  await page.emulateMedia({ media: "screen" })
  // 空きの狭い 1280 では、差分もコードも列の幅のまま
  await page.setViewportSize({ width: 1280, height: 900 })
  await settled(page, 300)
  const n = await look()
  for (const [k, b] of Object.entries({ 差分: n.long, コード: n.sh }))
    if (Math.abs(b.width - n.art.width) > 1 || Math.abs(b.left - n.art.left) > 1) fail(`1280 で、${k}が列の幅でない(${px(b.width)}px・列 ${px(n.art.width)}px)`)
  await page.goto(base + "widecodeplain.html")
  await page.locator("main article [data-diff-hunk]").first().waitFor({ timeout: 10000 })
  await settled(page, 300)
  const pn = await look()
  if (Math.abs(pn.long.width - pn.art.width) > 1) fail(`目次のない文書の 1280 で、差分が列の幅でない(${px(pn.long.width)}px・列 ${px(pn.art.width)}px)`)
  await page.setViewportSize({ width: 1920, height: 1000 })
  await settled(page, 300)
  const pw = await look()
  if (!(pw.long.width > pw.art.width + 100) || Math.abs(pw.long.left + pw.long.right - pw.col.left - pw.col.right) > 2 || Math.abs(pw.long.left - pw.areaL) > 1)
    fail(`目次のない文書の 1920 で、行の長い差分が左右へ同じだけ広がらない(左 ${px(pw.long.left)}・右 ${px(pw.long.right)}・列 ${px(pw.col.left)}〜${px(pw.col.right)})`)
  await ctx.close()
}

/**
 * 広い表・コードの画像(ページ・節・部品で同じ規則): 画像の幅は max(列の幅, 広い表・コード・横にはみ出す部品の本来の幅)で、上限は列の2倍。
 * 地の文は列の幅のまま。上限を越える表はセルの中で、コードは行を折り返して入れる。どの場合も右端の文字(ENDCOL・CODEEND など)が画像の中に入る。
 * 切れていないかは、写しの SVG を別のページに置いて、印の文字の右端が画像の右端と、はみ出しを切る箱の右端の内側にあるかで確かめる(文字が DOM にあるだけでは、切れていても見つかる)。
 * 節の画像は、見出しから次の同じ段以上の見出しの前まで。見出しの右クリック・Shift+F10 のメニューから保存でき、名前は <id>-<見出し>.webp
 */
const checkWideImage = async () => {
  const fail = (m) => failures.push(`[広い画像] ${m}`)
  const doc = join(dir, "wideimage")
  mkdirSync(doc, { recursive: true })
  const vals = [
    "ord_01HZXK9Q4M7N2P3R5S6T",
    "customer.long.name@example-company.co.jp",
    "payment_status_authorized_pending_capture",
    "東京都千代田区丸の内一丁目一番一号ビル十階",
    "2026-12-11T10:00:00.000+09:00",
    "2026-12-11T10:05:30.123+09:00",
    "pi_3PqRsTuVwXyZ0123456789AbCdEf",
    "ENDCOL",
  ]
  const row = `| ${vals.join(" | ")} |`
  const journey = Array.from({ length: 16 }, (_, i) => `手順の名前をすこし長く書いた行動 ${i + 1}${i === 15 ? " JOURNEYEND" : ""} | ${(i % 5) + 1} | 利用者`).join("\n")
  const md = [
    "# 広い画像",
    "## はじめに",
    "地の文は列の幅のまま折り返す。".repeat(12),
    "## 広い表の節",
    `| ${vals.map((_, i) => `列${i + 1}`).join(" | ")} |\n|${"---|".repeat(vals.length)}\n${row}\n${row}`,
    "### 小見出し",
    "```ts\n" + `const capture = await client.payments.capture({ ${Array.from({ length: 30 }, (_, i) => `field${i}: "value-${i}"`).join(", ")}, last: "CODEEND" })` + "\n```",
    "## 中くらいの節",
    "```ts\n" + `const middle = "${"m".repeat(120)}MIDEND"` + "\n```",
    "## 差分の節",
    "```diff src/a.ts:1\n" + `-const left = "${"l".repeat(40)}LEFTEND"\n+const right = "${"r".repeat(40)}RIGHTEND"` + "\n```",
    "## とても長い差分の節",
    "```diff src/b.ts:1\n" + `-const left = "${"l".repeat(300)}LONGLEFTEND"\n+const right = "${"r".repeat(300)}LONGRIGHTEND"` + "\n```",
    "## 次の節",
    "NEXTSECTION の文。",
    "```journey\nsection 長い旅\n" + journey + "\n```",
  ].join("\n\n")
  writeFileSync(join(doc, "wideimage.md"), md)
  writeFileSync(join(doc, "wideimage.json"), JSON.stringify({ feature: { id: "wideimage", title: "広い画像" } }))
  await cli("publish", join(doc, "wideimage.md"), "-o", join(dir, "wideimage.html"))
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
  const page = await ctx.newPage()
  await page.goto(base + "wideimage.html")
  await page.locator("main article").first().waitFor({ timeout: 10000 })
  await until(() => page.evaluate(() => !!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")), 10000)
  // 写しの SVG(canvas に描く画像の data URL。最後の1枚)と画像の大きさ。run は画像を作る式
  const shoot = (run, on = page) =>
    on.evaluate(async (run) => {
      const seen = []
      const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        configurable: true,
        get: desc.get,
        set(v) {
          if (typeof v === "string" && v.startsWith("data:image/svg+xml")) seen.push(decodeURIComponent(v.slice(v.indexOf(",") + 1)))
          desc.set.call(this, v)
        },
      })
      try {
        const r = await new Function(`return (${run})()`)()
        const imgs = Array.isArray(r) ? r : [r]
        return { imgs: imgs.map(({ name, w, h }) => ({ name, w, h })), html: seen.at(-1) }
      } finally {
        Object.defineProperty(HTMLImageElement.prototype, "src", desc)
      }
    }, run)
  // 写しを測る別のページ。SVG の幅(画像の CSS の px)の中に、印の文字の右端が入り、切る箱の外に出ていないか
  const probe = await ctx.newPage()
  const inside = async (html, w, marks) => {
    await probe.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`)
    await probe.evaluate(() => document.fonts.ready)
    return probe.evaluate(
      ({ marks }) => {
        const svg = document.querySelector("svg")
        const edge = svg.getBoundingClientRect().right
        const out = {}
        for (const m of marks) {
          const walker = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT)
          let n
          let right = null
          while ((n = walker.nextNode())) {
            const i = n.textContent.indexOf(m)
            if (i < 0) continue
            const r = document.createRange()
            r.setStart(n, i)
            r.setEnd(n, i + m.length)
            right = Math.max(...[...r.getClientRects()].map((x) => x.right))
            for (let e = n.parentElement; e && e !== svg; e = e.parentElement) {
              const cs = getComputedStyle(e)
              if (cs.overflowX !== "visible" && e.getBoundingClientRect().right < right - 1) right = Infinity
            }
            break
          }
          out[m] = right === null ? "ない" : right === Infinity ? "切れる" : right <= edge + 1 ? "入る" : "はみ出す"
        }
        return out
      },
      { marks },
    )
  }
  const COL = 52 * 16
  const CAP = 2 * COL
  // ページ: 表の最後の列とコードの最後(上限を越えて折り返す)と、折り返せない横に長いジャーニーの最後(上限を越えて広げる)が入る
  const pg = await shoot("() => window.__devviewCapture.page()")
  const pw = pg.imgs[0].w / 2 - 48
  if (pg.imgs.length !== 1 || pw < CAP - 1) fail(`広い表と横に長い図のあるページの画像の幅が上限(${CAP}px)より狭い(${pg.imgs.map((i) => `${i.w}×${i.h}`).join(" ")})`)
  const pin = await inside(pg.html, pw, ["ENDCOL", "CODEEND", "MIDEND", "JOURNEYEND"])
  for (const [m, v] of Object.entries(pin)) if (v !== "入る") fail(`ページの画像で ${m} が${v}`)
  // 地の文は列の幅のまま・上限を越えた表はセルの中で折り返す・上限を越えたコードは折り返す
  const shape = await (async () => {
    await probe.setContent(`<!doctype html><html><body style="margin:0">${pg.html}</body></html>`)
    return probe.evaluate(() => {
      const p = [...document.querySelectorAll("article p")].find((e) => e.textContent.includes("地の文は列の幅"))
      const td = [...document.querySelectorAll("td")].find((e) => e.textContent.includes("customer.long"))
      const code = [...document.querySelectorAll("[data-code]")].find((e) => e.textContent.includes("CODEEND"))
      const line = code && [...code.querySelectorAll("[data-code-line]")].find((e) => e.textContent.includes("CODEEND"))
      return {
        p: p?.getBoundingClientRect().width,
        td: td && td.getBoundingClientRect().height / parseFloat(getComputedStyle(td).lineHeight),
        line: line && line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight),
      }
    })
  })()
  if (!(Math.abs(shape.p - COL) <= 1)) fail(`ページの画像の地の文が列の幅(${COL}px)で組まれない(${shape.p}px)`)
  if (!(shape.td > 1.5)) fail(`上限を越える表のセルが折り返さない(${shape.td} 行)`)
  if (!(shape.line > 1.5)) fail(`上限を越えるコードの行が折り返さない(${shape.line} 行)`)
  // 節: 見出しから次の同じ段以上の見出しの前まで。小見出しは入り、次の節は入らない。名前は <id>-<見出し>
  const sec = await shoot(`() => window.__devviewCapture.section("広い表の節")`)
  const text = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")
  if (sec.imgs[0]?.name !== "wideimage-広い表の節") fail(`節の画像の名前が wideimage-広い表の節 でない(${sec.imgs[0]?.name})`)
  if (!text(sec.html).includes("小見出し") || text(sec.html).includes("中くらいの節") || text(sec.html).includes("はじめに"))
    fail("節の画像が、見出しから次の同じ段の見出しの前までになっていない")
  if (Math.abs(sec.imgs[0].w / 2 - 48 - CAP) > 1) fail(`上限を越える表とコードの節の画像の幅が上限(${CAP}px)で止まらない(${sec.imgs[0].w}×${sec.imgs[0].h})`)
  if (!(sec.imgs[0].h < pg.imgs[0].h)) fail(`節の画像(${sec.imgs[0].h})がページの画像(${pg.imgs[0].h})より短くない`)
  const sin = await inside(sec.html, sec.imgs[0].w / 2 - 48, ["ENDCOL", "CODEEND"])
  for (const [m, v] of Object.entries(sin)) if (v !== "入る") fail(`節の画像で ${m} が${v}`)
  // 上限より狭いコードだけの節は、列より広く上限より狭い幅(本来の幅)
  const mid = await shoot(`() => window.__devviewCapture.section("中くらいの節")`)
  const mw = mid.imgs[0].w / 2 - 48
  if (!(mw > COL + 8 && mw < CAP - 8)) fail(`上限より狭い広いコードの節の画像の幅(${mw}px)が、列(${COL}px)より広く上限(${CAP}px)より狭くならない`)
  if ((await inside(mid.html, mw, ["MIDEND"])).MIDEND !== "入る") fail("中くらいの節の画像でコードの右端が入らない")
  // 差分の左右: 長い行の差分は、左の行の終わりが右の側に重ならず、右の行の終わりまで入り、境目は真ん中のまま
  const df = await shoot(`() => window.__devviewCapture.section("差分の節")`)
  const dw = df.imgs[0].w / 2 - 48
  if (!(dw > COL + 8)) fail(`長い行の差分の節の画像が列の幅(${COL}px)のまま(${dw}px)`)
  if ((await inside(df.html, dw, ["RIGHTEND"])).RIGHTEND !== "入る") fail("差分の節の画像で右の行の終わりが入らない")
  const split = await probe.evaluate(() => {
    const [l, r] = ["left", "right"].map((k) => document.querySelector(`[data-diff-pane="${k}"]`)?.getBoundingClientRect())
    const hunk = document.querySelector("[data-diff-hunk]")?.getBoundingClientRect()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n
    let end = null
    while ((n = walker.nextNode())) {
      const i = n.textContent.indexOf("LEFTEND")
      if (i < 0) continue
      const range = document.createRange()
      range.setStart(n, i)
      range.setEnd(n, i + 7)
      end = range.getBoundingClientRect().right
    }
    return l && r && hunk && end !== null ? { over: end - r.left, center: Math.abs(r.left - (hunk.left + hunk.width / 2)) } : null
  })
  if (!split) fail("差分の節の画像に左右の差分が見つからない")
  else {
    if (split.over > 1) fail(`差分の節の画像で、左の行の終わりが右の側に ${Math.round(split.over)}px 重なる`)
    if (split.center > 2) fail(`差分の節の画像で、左右の境目が真ん中から ${Math.round(split.center)}px ずれる`)
  }
  // 左右に並べると上限を越える差分は、上限を越えて広げず、折り返す表示(左右の行を同じ段に置く)で写す。行の終わりまで入る
  const lf = await shoot(`() => window.__devviewCapture.section("とても長い差分の節")`)
  const lw = lf.imgs[0].w / 2 - 48
  if (lw > CAP + 1) fail(`上限を越える差分の節の画像が上限(${CAP}px)を越えて広がる(${lw}px)`)
  if (!lf.html.includes("data-wrapped")) fail("上限を越える差分の節の画像が、折り返す表示で写されない")
  for (const [m, v] of Object.entries(await inside(lf.html, lw, ["LONGLEFTEND", "LONGRIGHTEND"]))) if (v !== "入る") fail(`上限を越える差分の節の画像で ${m} が${v}`)
  // 部品の画像: 横に送るジャーニーは、送った先の最後の行動まで入る
  const parts = await page.evaluate(() => window.__devviewCapture.list().map((p) => p.name))
  const ji = parts.findIndex((n) => n.includes("次の節"))
  if (ji < 0) fail(`ジャーニーの部品が画像にできる部品の一覧にない(${parts.join(", ")})`)
  else {
    const jp = await shoot(`() => window.__devviewCapture.image(${ji})`)
    const jw = jp.imgs[0].w / 2 - 48
    if (!(jw > COL)) fail(`横に送るジャーニーの画像が列の幅(${COL}px)のまま(${jw}px)`)
    if ((await inside(jp.html, jw, ["JOURNEYEND"])).JOURNEYEND !== "入る") fail("ジャーニーの画像で最後の行動が切れる")
  }
  // 列を広げて見ている画像(広い窓 2560px で列を 130rem に広げ、画面で見切れずに出ている表): 画像の土台の幅は見えている列の幅で、
  // ページ・節・部品のどの画像も幅が列の幅以上になり、表は画面と同じく折り返さずに右端まで入る(画像のときだけ折り返す・縮めることをしない)
  {
    const wdoc = join(dir, "widecol")
    mkdirSync(wdoc, { recursive: true })
    const toks = ["ord_01HZXK9Q4M7N2P3R5S6T_long_identifier", "payment_status_authorized_pending_capture", "customer.long.name@example-company.co.jp", "WIDEEND"]
    const wmd = [
      "# 列を広げた画像",
      "## 表の節",
      `| ${toks.map((_, i) => `列${i + 1}`).join(" | ")} |\n|${"---|".repeat(toks.length)}\n| ${toks.join(" | ")} |`,
      "## グラフの節",
      "```chart\n案 | p95(ms)\nA | 820\nB | 340\n```",
    ].join("\n\n")
    writeFileSync(join(wdoc, "widecol.md"), wmd)
    writeFileSync(join(wdoc, "widecol.json"), JSON.stringify({ feature: { id: "widecol", title: "列を広げた画像" } }))
    await cli("publish", join(wdoc, "widecol.md"), "-o", join(dir, "widecol.html"))
    const wctx = await browser.newContext({ viewport: { width: 2560, height: 1200 }, reducedMotion: "reduce" })
    await wctx.addInitScript(() => localStorage.setItem("devview:column", "130"))
    const wp = await wctx.newPage()
    await wp.goto(base + "widecol.html")
    await wp.locator("main article").first().waitFor({ timeout: 10000 })
    await until(() => wp.evaluate(() => !!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")), 10000)
    const view = await wp.evaluate(() => {
      const t = document.querySelector("main article table")
      const scroller = [...document.querySelectorAll("main article *")].find((e) => e.contains(t) && /auto|scroll/.test(getComputedStyle(e).overflowX))
      const td = Math.max(...[...t.querySelectorAll("td")].map((c) => c.getBoundingClientRect().height))
      return {
        col: (document.querySelector("main article") as HTMLElement).offsetWidth,
        table: t.getBoundingClientRect().width,
        td,
        scrolls: !!scroller && scroller.scrollWidth - scroller.clientWidth >= 1,
      }
    })
    if (!(view.col > CAP / 2 + 400) || view.scrolls || !(view.table > COL))
      fail(`2560px の窓で列を広げても、既定の列より広い表が見切れずに出ない(列 ${view.col}px・表 ${Math.round(view.table)}px・横に送る ${view.scrolls})`)
    const lines = async (html) => {
      await probe.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`)
      return probe.evaluate(() => Math.max(...[...document.querySelectorAll("td")].map((td) => td.getBoundingClientRect().height)))
    }
    const wparts = await wp.evaluate(() => window.__devviewCapture.list().map((p) => p.name))
    const ci = wparts.findIndex((n) => n.includes("グラフの節"))
    if (ci < 0) fail(`グラフの部品が画像にできる部品の一覧にない(${wparts.join(", ")})`)
    for (const [what, run] of [
      ["ページ", "() => window.__devviewCapture.page()"],
      ["節", `() => window.__devviewCapture.section("表の節")`],
      ["グラフの部品", `() => window.__devviewCapture.image(${ci})`],
    ]) {
      if (what === "グラフの部品" && ci < 0) continue
      const got = await shoot(run, wp)
      const w = got.imgs[0].w / 2 - 48
      if (!(w >= view.col - 1)) fail(`列を ${view.col}px に広げた${what}の画像の幅 ${w}px が列の幅より狭い`)
      if (what === "グラフの部品") continue
      if ((await inside(got.html, w, ["WIDEEND"])).WIDEEND !== "入る") fail(`列を広げた${what}の画像で表の右端(WIDEEND)が入らない`)
      // セルの高さが画面と同じ(1行のまま。折り返せば行の高さの分だけ高くなる)
      const h = await lines(got.html)
      if (Math.abs(h - view.td) > 2) fail(`画面で折り返さずに出ている表が、列を広げた${what}の画像ではセルの中で折り返す(セルの高さ 画面 ${view.td}px・画像 ${h}px)`)
    }
    await wctx.close()
  }
  // 見出しの右クリックのメニュー: この節を画像で保存で <id>-<見出し>.webp。チップでも地の文でもない h2〜h4 だけ
  const head = page.locator("main article h3", { hasText: "広い表の節" })
  await head.scrollIntoViewIfNeeded()
  await head.click({ button: "right" })
  const menu = page.locator("[data-section-menu]")
  if (!(await menu.isVisible().catch(() => false))) fail("見出しを右クリックしても節の画像のメニューが出ない")
  else {
    const look = await menu.evaluate((m) => ({ shadow: getComputedStyle(m).boxShadow, items: [...m.querySelectorAll("[data-section]")].map((e) => e.textContent.trim()) }))
    if (look.items.join(",") !== "この節を画像で保存,この節の画像をコピー,この節へのリンクをコピー") fail(`節のメニューの項目が違う(${look.items.join(",")})`)
    if (look.shadow !== "none" && !/^(rgba\(0, 0, 0, 0\) 0px 0px 0px 0px,? ?)+$/.test(look.shadow) && !/0px 0px 0px 1px/.test(look.shadow))
      fail(`節のメニューに影がある(${look.shadow})`)
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), menu.locator('[data-section="save"]').click()]).catch(() => [])
    if (!dl || dl.suggestedFilename() !== "wideimage-広い表の節.webp") fail(`この節を画像で保存のファイル名が wideimage-広い表の節.webp でない(${dl?.suggestedFilename()})`)
    await page.keyboard.press("Escape")
  }
  // キーボード: 見出しは Tab では止まらない(tabindex -1)。目次の項目を Enter で押すと着いた見出しへフォーカスが移り、Shift+F10 で同じメニュー
  await until(async () => !(await menu.count()) || !(await menu.isVisible()), 2000)
  const tabs = await page.evaluate(() => [...document.querySelectorAll("main article [data-heading]")].map((h) => h.getAttribute("tabindex")))
  if (tabs.some((t) => t !== null && t !== "-1")) fail(`本文の見出しが Tab で止まる(tabindex ${tabs.join(",")})`)
  await page.locator('nav[aria-label="目次"] a', { hasText: "次の節" }).focus()
  await page.keyboard.press("Enter")
  if (!(await until(() => page.evaluate(() => document.activeElement?.matches("main article [data-heading]") && document.activeElement.textContent.includes("次の節")), 2000)))
    fail("目次の項目を Enter で押しても、着いた見出しにフォーカスが移らない")
  await page.keyboard.press("Shift+F10")
  if (!(await until(() => menu.isVisible().catch(() => false), 2000))) fail("見出しで Shift+F10 を押しても節の画像のメニューが出ない")
  await page.keyboard.press("Escape")
  await until(async () => !(await menu.isVisible().catch(() => false)), 2000)
  // 地の文の右クリックはブラウザのメニューのまま
  await page.locator("main article p", { hasText: "NEXTSECTION" }).click({ button: "right" })
  await page.waitForTimeout(300)
  if (await menu.isVisible().catch(() => false)) fail("地の文を右クリックしても節の画像のメニューが出る")
  await ctx.close()
  // CLI: --section で節を書き出す。図の指定(見出しの文字で図を選ぶ)とは別の口
  const out = join(dir, "wideimage-cli")
  mkdirSync(out, { recursive: true })
  const [ok, none] = await Promise.all([
    cliAny(["image", join(doc, "wideimage.md"), "--section", "広い表の節", "-o", join(out, "wideimage-広い表の節.webp")]),
    cliAny(["image", join(doc, "wideimage.md"), "--section", "ない節"], { cwd: out }),
  ])
  const f = join(out, "wideimage-広い表の節.webp")
  const size = existsSync(f) ? imgSize(readFileSync(f)) : null
  if (ok.code || size?.type !== "webp" || Math.abs(size.w / 2 - 48 - CAP) > 1)
    fail(`devview image --section で節の画像(上限の幅の WebP)ができない(${ok.out.slice(0, 200)}・${size && `${size.w}×${size.h}`})`)
  if (!none.code || !none.out.includes("広い表の節")) fail(`devview image --section にない見出しを渡しても、失敗して見出しの一覧を出さない(${none.out.slice(0, 200)})`)
}

/**
 * 画像の土台の幅は見えている本文の列の幅で、下限は既定の列の幅: 列を変えていない幅 375・800・1440 の画面で同じ部品を「画像で保存」すると、
 * どれも既定の大きさで揃い(狭い画面でも小さくならない)、本文の既定の列の幅の2倍以上になる(図は 16:10 の枠に入る配置)。
 * 列を広げると、表やグラフの画像も広がる(構成図は等倍のまま。本文の縮図も等倍より大きくしないので、見たとおり)。CLI(devview image)は既定の大きさ
 */
const checkCaptureWidths = async () => {
  const fail = (m) => failures.push(`[画像 幅] ${m}`)
  const seen = []
  // col は読み手が取っ手で広げた列の幅(rem)。最後の組は 1440px の窓で列を 80rem(1280px)に広げる
  for (const [width, col] of [[375], [800], [1440], [1440, 80]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", acceptDownloads: true })
    if (col) await ctx.addInitScript((c) => localStorage.setItem("devview:column", String(c)), col)
    const page = await ctx.newPage()
    await page.goto(base + "catalog.html")
    await page.locator("main article").first().waitFor({ timeout: 10000 })
    await until(() => page.evaluate(() => !!window.__devviewCapture && !document.querySelector("[data-capture-busy], .react-flow.invisible")), 10000)
    const got: { col?: number; chart?: ReturnType<typeof imgSize>; arch?: ReturnType<typeof imgSize> } = {}
    for (const k of ["chart", "arch"]) {
      const part = page.locator(`main [data-block="${k}"]`).first()
      await part.scrollIntoViewIfNeeded()
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), part.locator('[data-capture="save"]').click()]).catch(() => [])
      const size = dl ? imgSize(readFileSync(await dl.path())) : null
      if (!size) fail(`${width}px: ${k} を画像で保存できない`)
      else if (size.w < 2 * CAPTURE_MIN) fail(`${width}px: ${k} の画像の幅 ${size.w}px が、本文の既定の列の幅の2倍(${2 * CAPTURE_MIN}px)より狭い`)
      got[k] = size
    }
    if (col) got.col = await page.evaluate(() => (document.querySelector("main article") as HTMLElement).offsetWidth)
    seen.push([width, got])
    await ctx.close()
  }
  const plain = seen.slice(0, 3)
  const dim = (s) => s && `${s.w}×${s.h}`
  for (const k of ["chart", "arch"]) {
    const sizes = new Set(plain.map(([, g]) => dim(g[k])))
    if (sizes.size > 1) fail(`列を変えていない画面で ${k} の画像の大きさが画面の幅で変わる(${plain.map(([w, g]) => `${w}px: ${dim(g[k])}`).join("・")})`)
  }
  // 列を広げると、グラフの画像は見えている列の幅で描かれて広がる。構成図(16:10 の枠の図)は等倍のまま、既定のときと同じ大きさ
  const [, wide] = seen[3]
  const [, def] = seen[2]
  if (wide.chart && !(wide.chart.w / 2 - 48 >= wide.col - 1)) fail(`列を ${wide.col}px に広げたグラフの画像の幅 ${wide.chart.w / 2 - 48}px が列の幅より狭い`)
  if (wide.chart && def.chart && !(wide.chart.w > def.chart.w)) fail(`列を広げてもグラフの画像が広がらない(${dim(def.chart)} → ${dim(wide.chart)})`)
  if (dim(wide.arch) !== dim(def.arch)) fail(`列を広げると構成図の画像の大きさが変わる(${dim(def.arch)} → ${dim(wide.arch)})`)
}

/**
 * ページ全体の画像: 上のバーの保存のメニューの「ページを画像で保存」で、題から終わりまでの WebP ができる。幅は本文の既定の列の幅の2倍で、上のバー・目次・図の操作のボタンは入らない。
 * 上限(WebP の一辺・canvas の面積)を越える長い文書は、ブロックの境目で何枚かに区切られ(zip で保存)、各枚は上限以下で、図の途中では切れず、
 * 枚の高さの合計がページの高さに合う。狭い画面で作っても同じ大きさになる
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
    { length: 24 },
    (_, i) =>
      `## 節 ${i + 1}\n\n${para}\n\n${para}\n\n${i % 4 === 3 ? "```states\n待機 -> 送信中: 送る\n送信中 -> 済み: 成功\n送信中 -> 待機: 失敗\n```\n\n" : ""}### 小見出し ${i + 1}\n\n${para}\n`,
  ).join("\n")
  writeFileSync(join(doc, "longpage.md"), md)
  writeFileSync(join(doc, "longpage.json"), JSON.stringify({ feature: { id: "longpage", title: "長い文書" } }))
  await Promise.all([
    cli("publish", join(doc, "longpage.md"), "-o", join(dir, "longpage.html")),
    cli("publish", join(root, "examples/infra-multicloud.md"), "-o", join(dir, "pagecase.html")),
  ])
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
    const svg = await page.evaluate(async () => {
      // 画像の中身の文字を確かめるため、写しの SVG を作る直前の DOM を拾う
      const seen = []
      const orig = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = function (n) {
        const s = orig.call(this, n)
        seen.push(s)
        return s
      }
      try {
        await window.__devviewCapture.page()
      } finally {
        XMLSerializer.prototype.serializeToString = orig
      }
      return seen.join("\n")
    })
    if (/data-col-handle|aria-label="目次"|<header[^>]*class="[^"]*border-b/.test(svg)) fail("ページの画像に上のバー・目次・列の幅の取っ手が入る")
    if (/data-capture="(copy|save)"|data-expand/.test(svg)) fail("ページの画像に図の操作のボタンが入る")
    if (!svg.includes("マルチクラウドの構成")) fail("ページの画像に文書の題が入らない")
    await ctx.close()
  }
  // 長い文書: 区切られ、各枚が上限以下で、図の途中で切れず、高さの合計がページに合う。狭い画面でも同じ
  const sizes = []
  for (const width of [1440, 375]) {
    const { ctx, page } = await open(width, "longpage.html")
    const r = await page.evaluate(async () => {
      const imgs = await window.__devviewCapture.page()
      return { imgs: imgs.map(({ name, w, h, type }) => ({ name, w, h, type })), figures: document.querySelectorAll("main article [data-block]").length }
    })
    sizes.push(r.imgs.map((i) => `${i.w}×${i.h}`).join(" "))
    if (width === 1440) {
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
      if (!r.imgs.every((x, k) => x.name === `longpage-${String(k + 1).padStart(2, "0")}`))
        fail(`区切った画像の名前が longpage-01… でない(${r.imgs.map((x) => x.name).join(", ")})`)
      // 図の途中で切れていない: 写しの区切りはブロックの境目だけ。各枚の上下の端に図の枠が切れて残らないことを、写しの組み方(区切った各枚の DOM)で確かめる
      const cut = await page.evaluate(async () => {
        const seen = []
        const orig = XMLSerializer.prototype.serializeToString
        XMLSerializer.prototype.serializeToString = function (n) {
          seen.push((n as HTMLElement).querySelectorAll?.("[data-block]").length ?? 0)
          return orig.call(this, n)
        }
        try {
          await window.__devviewCapture.page()
        } finally {
          XMLSerializer.prototype.serializeToString = orig
        }
        return seen
      })
      const total = cut.reduce((a, b) => a + b, 0)
      if (total !== r.figures) fail(`区切った各枚の図の数の合計(${total})が、文書の図の数(${r.figures})と合わない(図が2枚にまたがるか、抜けている)`)
      // 高さの合計: 各枚の上下の余白(24px ずつ)を除いた中身の合計が、ページの長さに合う(区切った所の上の余白を外す分だけ短くなりうる)
      const { h, rows } = await page.evaluate(pageLength)
      const sum = r.imgs.reduce((a, i) => a + i.h / 2 - 48, 0)
      if (!fits(sum, h, rows, r.imgs.length))
        fail(`区切った画像の高さの合計(${Math.round(sum)}px、余白を除く)が、ページの長さ(${Math.round(h)}px、図の操作のボタンの行 ${rows} つ)と合わない`)
    }
    await ctx.close()
  }
  if (sizes[0] !== sizes[1]) fail(`ページの画像の大きさが画面の幅で変わる(1440px: ${sizes[0]} / 375px: ${sizes[1]})`)
  // select は今選んでいる項目で写る
  await cli("publish", selectDoc(), "-o", join(dir, "selpage.html"))
  {
    const { ctx, page } = await open(1440, "selpage.html")
    const text = await page.evaluate(async () => {
      window.__devviewCapture.choose(0, 1)
      await new Promise((r) => setTimeout(r, 300))
      const seen = []
      const orig = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = function (n) {
        seen.push(n.textContent)
        return orig.call(this, n)
      }
      try {
        await window.__devviewCapture.page()
      } finally {
        XMLSerializer.prototype.serializeToString = orig
      }
      return seen.join(" ")
    })
    if (!text.includes("返金済み") || text.includes("支払い済み")) fail("ページの画像が、select で今選んでいる項目(返品)で写らない")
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

/** 差分の左右の幅と「折り返す」(開き直しても選んだ表示を使う)、照合の件数の色と着く所(order-history.html の組の終わりで) */
const checkLandingReview = async (page, fail) => {
  const arrived = (sel) => arrivedAt(page, sel)
  // 照合の件数: 件数ごとの色で、設計どおりは赤くない。押すとその状態の最初の行に着く
  // 差分: 最初は折り返さず、左右は同じ幅。「折り返す」を押すと折り返す表示になり、左右の行が同じ段に並び、横にはみ出さない。
  // 押して選んだ表示は、開き直しても使う(読み手の好み)
  const fig = page.locator("main article figure:has([data-split-diff])").first()
  if (await fig.count()) {
    const lookOf = () =>
      fig.evaluate((f) => {
        const b = f.querySelector("[data-diff-wrap]")
        return `${getComputedStyle(b).backgroundColor} ${getComputedStyle(b).color}`
      })
    const stateOf = () =>
      fig.evaluate((f) => {
        const btn = f.querySelector("[data-diff-wrap]")
        const hs = [...f.querySelectorAll("[data-diff-hunk]")]
        return {
          look: `${getComputedStyle(btn).backgroundColor} ${getComputedStyle(btn).color}|${btn.getAttribute("aria-label")}|${btn.textContent.trim()}`,
          wrapped: hs.filter((h) => h.matches("[data-wrapped]")).length,
          halves: hs.filter((h) => !h.matches("[data-wrapped]")).map((h) => [...h.querySelectorAll("[data-diff-pane]")].map((p) => p.getBoundingClientRect().width)),
        }
      })
    const plain = await stateOf()
    if (plain.wrapped || !plain.halves.length || plain.look.split("|")[1] !== "折り返さない")
      fail(`差分が最初から折り返さない表示になっていない(折り返す見出し ${plain.wrapped} 個・ボタン ${plain.look.split("|")[1]})`)
    for (const [l, r] of plain.halves) if (!r || Math.abs(l - r) > 1.5) fail(`折り返さない差分の左右の幅が違う(${Math.round(l)}:${Math.round(r ?? 0)})`)
    await fig.locator("[data-diff-wrap]").click()
    // 指を置いたままの見た目(ホバー)で比べない。色は少しかけて変わる(transition)ので、押した状態になってから比べる
    await page.mouse.move(0, 0)
    await until(async () => (await lookOf()) !== plain.look.split("|")[0], 1000)
    const wrapped = await fig.evaluate((f) => {
      const hs = [...f.querySelectorAll("[data-wrapped]")]
      const over = hs.some((h) => h.scrollWidth > h.clientWidth + 1)
      // 段ごとに、左右の行(行番号とコードの組)がそろって並ぶ: 同じ段の上端に、列の数だけの組が乗る
      const bad = hs.some((h) => {
        const cols = getComputedStyle(h).gridTemplateColumns.split(" ").length
        const rows = new Map()
        for (const c of h.children) {
          const span = c.matches(".col-span-2") ? 2 : 1
          const top = Math.round(c.getBoundingClientRect().top)
          rows.set(top, (rows.get(top) ?? 0) + span)
        }
        return [...rows.values()].some((n) => n !== cols)
      })
      const btn = f.querySelector("[data-diff-wrap]")
      return {
        n: hs.length,
        over,
        bad,
        look: `${getComputedStyle(btn).backgroundColor} ${getComputedStyle(btn).color}|${btn.getAttribute("aria-label")}|${btn.textContent.trim()}`,
      }
    })
    if (!wrapped.n || wrapped.look.split("|")[1] !== "折り返す") fail("差分の「折り返す」を押しても、折り返す表示にならない")
    if (wrapped.over) fail("折り返した差分が横にはみ出す")
    if (wrapped.bad) fail("折り返した差分で、左右の行が同じ段に並ばない")
    // 折り返すかは画面の差分で1つの値: 1つを押すと、ほかの差分も揃って変わる
    const others = await page.evaluate(() => [...document.querySelectorAll("main article [data-diff-hunk]")].filter((h) => !h.matches("[data-wrapped]")).length)
    if (others) fail(`差分の「折り返す」を1つ押しても、ほかの差分の ${others} 個の見出しが折り返さないまま`)
    // 折り返すボタンはアイコンだけ(文字を出さない)。押した状態と外した状態は、地の色とアイコンの濃さで違って見え、
    // 読み上げの名前は状態に合わせて「折り返す」「折り返さない」になる(名前が状態を言うので aria-pressed は付けない)
    const [wLook, wName, wText] = wrapped.look.split("|")
    const [pLook, pName, pText] = plain.look.split("|")
    if (wText || pText) fail(`差分の折り返すボタンに文字がある(${wText || pText})`)
    if (wLook === pLook) fail(`差分の折り返すボタンの押した状態が見た目で分からない(押した ${wLook} / 外した ${pLook})`)
    if (wName !== "折り返す" || pName !== "折り返さない") fail(`差分の折り返すボタンの読み上げの名前が状態に合わない(押した ${wName} / 外した ${pName})`)
    if (await fig.locator("[data-diff-wrap][aria-pressed]").count()) fail("差分の折り返すボタンに aria-pressed がある(名前が状態を言うので、読み上げが食い違う)")
    // 差分は図ではないので、図の操作のボタン(画像・大きく見る)を持たない。見出しの右のボタンは折り返すだけ
    if (await fig.locator("xpath=ancestor::*[@data-block][1]").locator("[data-expand], [data-capture]").count()) fail("差分に図の操作のボタンがある")
    // 開き直しても、押して選んだ表示を使う。折り返さない表示に戻して開き直すと、折り返さない表示のまま
    const reopened = async () => {
      await page.reload()
      await fig
        .locator("[data-diff-hunk]")
        .first()
        .waitFor({ timeout: 10000 })
        .catch(() => {})
      await page.evaluate(() => document.fonts.ready)
      return (await stateOf()).wrapped
    }
    if (!(await reopened())) fail("差分を折り返す表示にして開き直すと、折り返さない表示に戻る(選んだ表示を覚えていない)")
    await fig.locator("[data-diff-wrap]").click()
    if (await reopened()) fail("差分を折り返さない表示に戻して開き直すと、折り返す表示になる(戻した表示を覚えていない)")
  } else fail("左右に並べた差分が見つからない")
  // 件数は枠と地の色を付けず、件数の字の色で状態を見分ける(違う=赤・未実装=橙)
  const tones = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("main header [data-review-summary] [data-count]")].map((b) => [
        (b as HTMLElement).dataset.count,
        getComputedStyle(b.querySelector("[data-n]")).color,
      ]),
    ),
  )
  if (!tones.ok || tones.ok === tones.diff) fail(`照合の件数の「設計どおり」が「設計と違う」と同じ色で出る(${JSON.stringify(tones)})`)
  if (tones.diff && tones.diff === tones.missing) fail(`照合の件数の「設計と違う」と「未実装」が同じ色で出る(${JSON.stringify(tones)})`)
  for (const st of ["diff", "missing", "ok"]) {
    const n = Number(
      await page
        .locator(`main header [data-review-summary] [data-count="${st}"] [data-n]`)
        .textContent()
        .catch(() => "0"),
    )
    const row = await page.locator(`main article [data-review-list] [data-review-item="${st}"]`).count()
    if (!n || !row) continue
    await page.locator(`main header [data-review-summary] [data-count="${st}"]`).click()
    const first = await until(() => page.evaluate((st) => document.querySelector(`main article [data-review-list] [data-review-item="${st}"]`)?.hasAttribute("data-landed"), st))
    if (!first || !(await arrived(`[data-review-item="${st}"]`))) fail(`照合の件数「${st}」を押しても、その状態の最初の行に着かないか、着いた印がない`)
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
    [1280, "dark"],
    [375, "light"],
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
  await cli("publish", join(src, "nested.md"), "-o", join(dir, "nested.html"))
  // 前後の比較の中にだけ前提を置いた文書(上の段に置き場所がないので、終わりの前提の節に1回だけ出る)
  writeFileSync(join(src, "compare-only.json"), JSON.stringify({ feature: { id: "compare-only", title: "比較の中の前提" }, assumptions: ["前提の文"] }))
  writeFileSync(join(src, "compare-only.md"), "# 比較の中の前提\n\n````compare 前 | 後\n前の文。\n```devview assumptions\n```\n---\n後の文。\n````\n")
  await cli("publish", join(src, "compare-only.md"), "-o", join(dir, "compare-only.html"))
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "nested.html")
  await page
    .locator("main article [data-reply]")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => fail("レビューへの対応が描かれない"))

  const r = await page.evaluate(() => ({
    hrefs: [...document.querySelectorAll('nav[aria-label="目次"] a')].map((a) => a.getAttribute("href")),
    ids: [...document.querySelectorAll("main article [data-heading]")].map((h) => `#${h.id}`),
    inner: !!document.querySelector("main article [data-reply] h4"),
    cards: document.querySelectorAll('main article [data-ref="D-1"]').length,
    // 対応の中で先に描いたカードは、後の節ではチップにする
    chips: [...document.querySelectorAll("main article [data-drawn-again]")].filter((c) => !c.closest("[data-reply]")).length,
    assumptions: document.querySelectorAll("main article [data-assumptions]").length,
    assumptionsInReply: !!document.querySelector("main article [data-reply] [data-assumptions]"),
  }))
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
      now: Number(document.querySelector("[data-col-handle=right]").getAttribute("aria-valuenow")),
      saved: localStorage.getItem("devview:column"),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    }))
  const handle = page.locator("[data-col-handle=right]")
  await handle.focus()
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-col-handle"))
  if (focused !== "right") fail("本文の列の取っ手にキーボードで移れない")
  else {
    const c0 = await col()
    await page.keyboard.press("ArrowRight")
    await until(async () => (await col()).w > c0.w + 1, 2000)
    const c1 = await col()
    if (!(c1.w > c0.w + 1) || c1.now !== c0.now + 2 || Number(c1.saved) !== c1.now)
      fail(`取っ手で → を押しても本文の列が 2rem 広がらない(${Math.round(c0.w)} → ${Math.round(c1.w)}px・${c0.now} → ${c1.now}・保存 ${c1.saved})`)
    await page.keyboard.press("Enter")
    await until(async () => (await col()).now === c0.now, 2000)
    const c2 = await col()
    if (Math.abs(c2.w - c0.w) > 1 || c2.now !== c0.now) fail(`取っ手で Enter を押しても既定の幅に戻らない(${Math.round(c2.w)}px・${c2.now})`)
    // 狭い枠で既定より狭く描かれた列で「広げる」を押しても、描いた幅 + 2rem(既定より狭い)を保存しない(広い窓で開くと狭い列になる)。
    // 読み上げる値は描いた幅で、aria-valuemax を超えない
    await page.setViewportSize({ width: 820, height: 900 })
    // now と max は同じ瞬間に読む(別々に読むと、間に描き直しが入り、古い now と新しい max を比べてしまう)
    const aria = () =>
      page.evaluate(() => {
        const h = document.querySelector("[data-col-handle=right]")
        return { now: Number(h.getAttribute("aria-valuenow")), max: Number(h.getAttribute("aria-valuemax")) }
      })
    // 列の幅は先に縮み、読み上げる値(aria-valuenow・max)は描き直しの後に追いつくので、両方が揃うまで待つ
    await until(async () => {
      const c = await col()
      const a = await aria()
      return c.w < c0.w - 1 && a.now <= a.max
    }, 5000)
    const n0 = await col()
    const a0 = await aria()
    if (!(a0.now <= a0.max)) fail(`狭い枠で、取っ手の aria-valuenow(${a0.now})が aria-valuemax(${a0.max})を超える`)
    await handle.focus()
    await page.keyboard.press("ArrowRight")
    await until(async () => (await col()).saved !== n0.saved, 1000)
    const n1 = await col()
    if (Number(n1.saved) < c0.now) fail(`狭い枠で取っ手の → を押すと、既定(${c0.now})より狭い幅 ${n1.saved} を保存する`)
    const a1 = await aria()
    if (!(a1.now <= a1.max)) fail(`狭い枠で → を押した後、取っ手の aria-valuenow(${a1.now})が aria-valuemax(${a1.max})を超える`)
    await page.keyboard.press("Enter")
    await page.setViewportSize({ width: 1600, height: 900 })
    await until(async () => Math.abs((await col()).w - c0.w) <= 1, 2000)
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
    await page.keyboard.press("Escape")
    await until(async () => !(await page.locator("[data-overlay]").count()))
    await page.mouse.move(0, 0)
    await page.evaluate(() => (history.replaceState(null, "", location.pathname), document.querySelector("main")?.scrollTo(0, 0)))
  }
  await ctx.close()
}
/**
 * 読む位置と移り方: 読み進めて再読み込み・開き直すと同じ位置(誤差の範囲)、# で来たら # が勝つ、開いた直後に PageDown で本文が動く(輪郭は出ない)、
 * 図の Tab の止まりに同じ動作が重ならない、同じページの中で降りて「戻る」で降りる前の位置、節・要素へのリンクのコピーは http で出て file:// で出ない・中身は今の URL に # を付けたもの
 * (ほかのページに置いた要素なら、そのページの ?page= にしたもの)。
 * 材料はその場で書く長い文書(同じページに全体の図と決済の中身の図を置く)
 */
const checkReadingPlace = async () => {
  const fail = (m) => failures.push(`[読む位置] ${m}`)
  const src = join(dir, "nav-long")
  const para = "決済の与信は注文のたびに一度だけ呼び、同じ注文の ID で二度呼ばれたら前の結果を返す。".repeat(4)
  writeFileSync(
    `${src}.json`,
    JSON.stringify({
      feature: { id: "nav-long", title: "読む位置" },
      components: [
        { id: "web", name: "Web", kind: "browser" },
        { id: "pay", name: "決済", kind: "worker" },
        { id: "pay-api", name: "決済 API", kind: "worker", parent: "pay" },
        { id: "pay-db", name: "決済 DB", kind: "postgres", parent: "pay" },
      ],
      connections: [
        { from: "web", to: "pay-api", label: "与信" },
        { from: "pay-api", to: "pay-db", label: "書く" },
      ],
    }),
  )
  writeFileSync(
    `${src}.md`,
    `# 読む位置\n\n## 全体\n\n\`\`\`devview components\n\`\`\`\n\n${Array.from({ length: 30 }, (_, i) => `## 節 ${i + 1}\n\n${para}\n\n${para}\n\n`).join("")}## 決済の中身\n\n\`\`\`devview pay\n\`\`\`\n`,
  )
  const html = join(dir, "nav-long.html")
  const pub = await cliAny(["publish", `${src}.md`, "-o", html])
  if (pub.code) return fail(`読む位置の文書を publish できない(${pub.out.slice(0, 200)})`)
  const url = base + "nav-long.html"
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] })
  const open = async (to) => {
    const page = await ctx.newPage()
    await page.goto(to)
    await page
      .locator("main .react-flow__node")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    // 図の縮図は配置を終えてから背が伸びる。伸びる前に送ると、ブラウザのスクロールの留め(scroll anchoring)で位置がずれる
    await still(() => page.evaluate(() => document.querySelector("main").scrollHeight), 5000)
    return page
  }
  const top = (page) => page.evaluate(() => document.querySelector("main").scrollTop)
  const near = async (page, want) => until(async () => Math.abs((await top(page)) - want) <= 4, 5000)
  const page = await open(url)

  // 開いた直後: フォーカスは本文にあり、輪郭は出ない。PageDown で本文が動く
  const f = await until(() => page.evaluate(() => document.activeElement?.matches("main article")))
  if (!f) fail(`開いた直後のフォーカスが本文にない(${await page.evaluate(() => document.activeElement?.tagName)})`)
  else if (
    await page.evaluate(() => {
      const a = document.activeElement
      return a.matches(":focus-visible") || getComputedStyle(a).outlineStyle !== "none"
    })
  )
    fail("開いた直後に本文へ置いたフォーカスの輪郭が出る")
  await page.evaluate(() => document.querySelector("main").addEventListener("scrollend", () => document.querySelector("main").setAttribute("data-scrolled", ""), { once: true }))
  await page.keyboard.press("PageDown")
  if (!(await until(async () => (await top(page)) > 100))) fail(`開いた直後に PageDown で本文が動かない(${await top(page)}px)`)
  // キーの送りはなめらかに動くので、止まってから次へ(動いている間に位置を決めると、残りの送りが足される)
  if (!(await until(() => page.evaluate(() => !!document.querySelector("main[data-scrolled]"))))) fail("PageDown のスクロールが完了しない")

  // 読み進めて再読み込み: 同じ位置。開き直し(新しいタブで同じ URL): 同じ位置
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 3000))
  if (!(await until(() => page.evaluate(() => history.state?.devview?.top === 3000)))) fail("スクロールが止まっても、履歴の項目に位置が書かれない")
  await page.reload()
  if (!(await near(page, 3000))) fail(`読み進めて再読み込みすると、読んでいた位置に戻らない(${await top(page)}px・読んでいたのは 3000px)`)
  const again = await open(url)
  if (!(await near(again, 3000))) fail(`読み進めて開き直すと、読んでいた位置に戻らない(${await top(again)}px・読んでいたのは 3000px)`)
  await again.close()
  // # で来たら # が勝つ(覚えている位置があっても)
  const hashed = await open(`${url}#${encodeURIComponent("節-20")}`)
  const head = await until(
    () =>
      hashed.evaluate(() => {
        const r = document.getElementById("節-20")?.getBoundingClientRect()
        return !!r && r.top >= 0 && r.top < 200
      }),
    5000,
  )
  if (!head) fail(`# で来たのに、覚えていた位置(3000px)へ戻り、# の見出しへ着かない(${await top(hashed)}px)`)
  await hashed.close()

  // 図1枚の Tab の止まり: 同じ動作(同じ読み上げの名前)の止まりが2つない。開いた直後から Tab で最初の図の止まりを順に通って確かめる
  const tabbed = await open(url)
  await until(() => tabbed.evaluate(() => document.activeElement?.matches("main article")))
  const stops = []
  for (let i = 0; i < 12; i++) {
    await tabbed.keyboard.press("Tab")
    const s = await tabbed.evaluate(() => {
      const e = document.activeElement
      const b = e.closest('[data-block="arch"]')
      return b && b === document.querySelector('main [data-block="arch"]') ? (e.getAttribute("aria-label") ?? e.textContent.trim()) : null
    })
    if (s !== null) stops.push(s)
    else if (stops.length) break
  }
  const twice = stops.filter((s, i) => stops.indexOf(s) !== i)
  if (!stops.length) fail("開いた直後から Tab で構成図に止まらない")
  if (twice.length) fail(`構成図の Tab の止まりに同じ動作が2つある(${twice.join("・")} / ${stops.join("・")})`)
  await tabbed.close()

  // 同じページの中で降りて「戻る」: 降りる前の図の位置へ戻る(文書から出ない)
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 0))
  await page.locator('main [data-drill-mark="pay"]').first().scrollIntoViewIfNeeded()
  await page.locator("main").evaluate((m) => m.scrollBy(0, 40))
  const before = await top(page)
  const length = await page.evaluate(() => history.length)
  await page.locator('main [data-drill-mark="pay"]').first().click()
  if (!(await until(async () => (await top(page)) > before + 1000, 5000))) fail("同じページの中の降りる印で、中身の図へ移らない")
  if ((await page.evaluate(() => history.length)) !== length + 1) fail("同じページの中で降りても、履歴が積まれない(「戻る」で文書から出る)")
  await page.goBack()
  if (!(await near(page, before)) || !page.url().startsWith(url))
    fail(`同じページの中で降りた後の「戻る」で、降りる前の位置へ戻らない(${page.url()}・${await top(page).catch(() => "文書の外")}px・降りる前は ${before}px)`)

  // 節・要素へのリンクのコピー(http): 中身は今の URL に # を付けたもの
  const menuOf = async (p, target) => {
    await target.scrollIntoViewIfNeeded()
    await target.click({ button: "right" })
    await p
      .locator("[role=menu]")
      .waitFor({ timeout: 3000 })
      .catch(() => {})
    const items = await p.locator("[role=menu] [role=menuitem]").allInnerTexts()
    return items
  }
  const heading = page.locator("main article [data-heading]#" + "節-3".replace(/[^\w-]/g, (c) => `\\${c}`))
  const sec = await menuOf(page, heading)
  if (!sec.includes("この節へのリンクをコピー")) fail(`http で開いた見出しの右クリックのメニューに「この節へのリンクをコピー」がない(${sec.join("・")})`)
  else {
    await page.locator('[data-section="link"]').click()
    const want = `${url}#${encodeURIComponent("節-3")}`
    if (!(await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === want)))
      fail(`節へのリンクのコピーの中身が今の URL に # を付けたものでない(${await page.evaluate(() => navigator.clipboard.readText())} / ${want})`)
  }
  await page.keyboard.press("Escape")
  const node = page.locator('main [data-ref="pay-api"]').first()
  const el = await menuOf(page, node)
  if (!el.includes("この要素へのリンクをコピー")) fail(`http で開いた要素の右クリックのメニューに「この要素へのリンクをコピー」がない(${el.join("・")})`)
  else {
    await page.locator("[role=menu] [data-copy-link]").click()
    if (!(await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === `${url}#pay-api`)))
      fail(`要素へのリンクのコピーの中身が今の URL に #pay-api を付けたものでない(${await page.evaluate(() => navigator.clipboard.readText())})`)
  }
  await page.keyboard.press("Escape")
  // ほかのページに置いた要素のチップから写したリンクは、そのページを開く(?page= 付き)
  const pagesHtml = join(dir, "nav-pages.html")
  const pagesPub = await cliAny(["publish", join(root, "examples/order-payments.md"), "-o", pagesHtml])
  if (pagesPub.code) fail(`examples/order-payments.md を publish できない(${pagesPub.out.slice(0, 200)})`)
  else {
    const pay = await open(base + "nav-pages.html?page=pay")
    const chip = await menuOf(pay, pay.locator('main article button[data-copy="E-1"]').first())
    if (!chip.includes("この要素へのリンクをコピー")) fail(`ほかのページの要素のチップの右クリックのメニューにリンクのコピーがない(${chip.join("・")})`)
    else {
      await pay.locator("[role=menu] [data-copy-link]").click()
      const want = base + "nav-pages.html?page=api#E-1"
      if (!(await until(async () => (await pay.evaluate(() => navigator.clipboard.readText())) === want)))
        fail(`ほかのページの要素へのリンクが、そのページを開く URL でない(${await pay.evaluate(() => navigator.clipboard.readText())} / ${want})`)
    }
    await pay.close()
  }
  // file:// では相手が開けないので出さない
  const local = await open("file://" + html)
  const lsec = await menuOf(local, local.locator("main article [data-heading]").nth(3))
  if (lsec.some((t) => t.includes("リンク"))) fail(`file:// で開いた見出しの右クリックのメニューにリンクのコピーが出る(${lsec.join("・")})`)
  await local.keyboard.press("Escape")
  const lel = await menuOf(local, local.locator('main [data-ref="pay-api"]').first())
  if (!lel.length) fail("file:// で開いた要素の右クリックのメニューが出ない(リンクのコピーが出ないことを確かめられない)")
  if (lel.some((t) => t.includes("リンク"))) fail(`file:// で開いた要素の右クリックのメニューにリンクのコピーが出る(${lel.join("・")})`)
  await ctx.close()
}

/** 図の部品ごとに、Tab で止まる所に同じ動作(同じ読み上げの名前)が2つない(部品カタログの全部の図で) */
const checkFigureStops = async () => {
  const fail = (m) => failures.push(`[Tab の止まり] ${m}`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(base + "catalog.html")
  await page
    .locator("main .react-flow__node")
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {})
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
  await ctx.close()
}
// OS のクリップボードはコンテキストをまたいで1つなので、読み書きする組(画像・runbook)は同時に走らせない(互いの中身を読んで落ちる)
let clipboardFree = Promise.resolve()
const withClipboard = (fn) => () => {
  const run = clipboardFree.then(fn)
  clipboardFree = run.catch(() => {})
  return run
}
// 組の印: full(組) は全部の確かめ(SMOKE_FULL=1、release の前の pnpm verify --full)だけで走らせる重い組。
// push 前の検証(pnpm verify --extended)は、通常の表示のライトと主な幅・テーマだけにする。外すのは、埋め込みの枠と、
// 同じ確かめを別の幅・テーマで繰り返す組(主な幅で見た性質を、ほかの幅でも保つかの確かめ)
const full = (job) => Object.assign(job, { full: true })
const jobs = [
  // 全部の文書を1つの組で順に確かめると長いので、文書を分けて別のコンテキストで並べる。通常の表示のライトは全部の部品を大きく見るなど重いので多めに分ける
  // 文書ごとに図の配置を計算し直すのが重いので、全部の文書を開くのは3通りにする(どの確かめをどこで見るかは checkFrame の頭)
  ...(
    [
      ["top", "light", 10],
      ["frame(same-origin)", "dark", 2],
      ["frame(opaque)", "light", 3],
    ] as const
  ).flatMap(([name, scheme, parts]) =>
    Array.from({ length: parts }, (_, k) =>
      (name === "top" ? (x) => x : full)([`${name} ${scheme} ${k + 1}/${parts}`, () => checkFrame(name, frames[name], scheme, k, parts), smokeHtml]),
    ),
  ),
  // ゾーンのある材料はすべて見る(文字の確かめの文書と、部品カタログのその場で書いた構成図も)
  ...["icon.html", "cloudicon.html", "catalog.html"].flatMap((f) => [1440, 1280, 800].map((w) => (w === 1440 ? (x) => x : full)([`arch ${f} ${w}`, () => checkArch([f, w])]))),
  // 文書ごとの箱の文字・線は、通常の表示の「図の文字」「線のラベル」と重なるので全部の確かめだけ(単独の icon・cloudicon・catalog は速い確かめでも見る)
  ...[1440, 1280].flatMap((w) =>
    [0, 1, 2].map((k) =>
      full([
        `arch ${w} ${k + 1}/3`,
        () =>
          eachDoc(
            "arch",
            { width: w, height: 1000 },
            archDocs.map((f) => join(root, `${f}.json`)),
            k,
            3,
            (f, page) =>
              checkArch(
                [
                  `${f
                    .split("/")
                    .pop()
                    .replace(/\.json$/, "")}.html`,
                  w,
                ],
                page,
              ),
          ),
        smokeHtml,
      ]),
    ),
  ),
  ["saga", checkSaga],
  ...["sso.html", "saga.html", "saga-bus.html"].flatMap((file) => [
    [`flow-layout ${file} 1440`, () => checkFlowLayout(file, 1440, true, file === "saga.html" || (FULL && file === "saga-bus.html"))],
    full([`flow-align ${file} 800`, () => checkFlowLayout(file, 800, true, false)]),
    ...(file === "sso.html" ? [] : [full([`flow-cover ${file} 1280`, () => checkFlowLayout(file, 1280, false, true)])]),
  ]),
  ["文法", checkGrammars],
  ["flow-branch", checkFlowBranch],
  // 吹き出しの置き場所: 速い確かめは、光っていないラベルを隠していた大きさ(1440x1000)と、図の中に置けず枠の下に出す狭い幅だけ。ほかの手順図・幅は全部の確かめで
  ...(
    [
      ["flow-room.html", 1440, 1000],
      ["flow-room.html", 760, 900],
      ["flow-room.html", 1280, 800],
      ["authz.html", 1440, 900],
      ["authz.html", 800, 900],
      ["sso.html", 1440, 900],
      ["saga.html", 1280, 900],
      ["ratelimit.html", 1440, 900],
    ] as const
  ).map((x, k) => (k < 2 ? (y) => y : full)([`flow-room ${x.join(" ")}`, () => checkFlowRoom(x)])),
  // 並びの材料は、箱の文字・線の確かめも広い列の1つだけ
  ...orderFiles
    .map((x) => `${x.split("/").pop()}.html`)
    .map((f) => [
      `arch-order ${f}`,
      async () => {
        await checkArchOrder(f)
        await checkArch([f, 1440])
      },
    ]),
  ["views", checkViews],
  ["view-peek", checkViewPeek],
  ["link-peek", checkLinkPeek],
  ["読む位置", withClipboard(checkReadingPlace)],
  ["Tab の止まり", checkFigureStops],
  ["arch-focus", checkArchFocus],
  ["入れ子", checkNested],
  ["選んで見る", checkSelect],
  ["画像", withClipboard(checkCapture)],
  full(["画像 枠", withClipboard(checkCaptureFrames)]),
  ["画像 CLI", checkImageCli],
  ["画像 幅", checkCaptureWidths],
  ["ページの画像", checkPageImage],
  ["広い画像", checkWideImage],
  ["広い差分", checkWideCode],
  full(["orient", checkOrient]),
  full(["zoom-relayout", checkZoomRelayout]),
  ["serve", checkServe],
  ["ページ", () => checkPages({ browser, base, dir, root, failures, until, cliAny })],
  ["その場の手順図", () => checkInlineFlow({ browser, base, dir, root, failures, until, cliAny })],
  ["試算と数式", () => checkCalc({ browser, dir, failures, until, cliAny })],
  ["HTML で保存", () => checkHtmlSave({ browser, base, dir, root, failures, until, cliAny })],
  ["リンクのアイコン", () => checkLinkIcons({ browser, base, dir, failures, cliAny })],
  ["runbook", withClipboard(checkRunbook)],
  ["order-history", checkOrderHistory],
  ...(
    [
      [1440, "light"],
      [1440, "dark"],
      [800, "light"],
    ] as const
  ).map((w, k) => (k ? full : (x) => x)([`box-diagrams ${w.join(" ")}`, () => checkBoxDiagrams(w)])),
  ["migration", checkMigration],
  ["infra", checkInfra],
  ["decide", checkDecide],
  ["judge", checkJudge],
  ["sso", checkSso],
  ["procedure", checkProcedure],
  ["線の交わり", checkUntangle],
  ["api-migration", checkApiMigration],
  ["極端なデータ", () => checkExtremeData({ browser, base, failures })],
  ["data", checkData],
  ["積み上げ", checkStacked],
  full(["ウォーターフォール dark", () => checkWaterfall("dark")]),
  // catalog.html を同じ大きさで見る確かめは1つのページで順に(ER 図の確かめは別の HTML へ移るので最後)
  ["catalog 1440: metric・layout・スクリーンショット・er", onCatalog({ width: 1440, height: 900 }, [checkMetrics, checkLayout, checkScreenshot, checkErLayout])],
  [
    "catalog 1280: ウォーターフォール light・量と木の図・書き方・レーン",
    onCatalog({ width: 1280, height: 900 }, [
      (p) => checkWaterfall("light", p),
      (p) => checkFigures({ browser, base, failures, until }, 1280, p),
      checkWriter,
      (p) => checkLanes(1280, p),
    ]),
  ],
  [
    "catalog データ 1280",
    onCatalog({ width: 1280, height: 900 }, [
      (p) => checkDataParts({ failures, until }, p),
      (p) => checkCardHeads({ failures }, p),
      (p) => checkFieldTables({ failures }, p),
      (p) => checkRuledTables({ failures }, p),
      (p) => checkCompareCode({ failures }, p),
      (p) => checkErrorRows({ failures }, p),
      (p) => checkRoutes({ failures }, p),
      (p) => checkTableCards({ failures }, p),
      (p) => checkLineCharts({ failures }, p),
      (p) => checkPieLeaders({ failures }, p),
      (p) => checkChartHeads({ failures }, p),
      (p) => checkNumUnits({ failures }, p),
    ]),
  ],
  full([
    "catalog 800: 量と木の図・レーン",
    onCatalog({ width: 800, height: 900 }, [(p) => checkFigures({ browser, base, failures, until }, 800, p), (p) => checkLanes(800, p), (p) => checkLineCharts({ failures }, p)]),
  ]),
  ...["light", "dark"].map((c, k) => (k ? full : (x) => x)([`しきい値 ${c}`, () => checkThreshold(c)])),
  ...[1440, 1280, 800].map((w, k) => (k ? full : (x) => x)([`gateway ${w}`, () => checkGateway(w)])),
  ...(
    [
      [1280, 1],
      [800, 1],
      [1920, 2],
    ] as const
  ).map((w, k) => (k ? full : (x) => x)([`グラフ ${w.join(" ")}`, () => checkChart(w)])),
  ...(
    [
      [1280, 1],
      [1920, 1],
      [2560, 1],
      [3840, 1],
      [1920, 1.5],
      [1920, 2],
    ] as const
  ).map((w, k) => (k ? full : (x) => x)([`幅 ${w.join(" ")}`, () => checkWidth(w), smokeHtml])),
  ...(
    [
      [1280, 1],
      [1920, 1.5],
      [1920, 2],
    ] as const
  ).map((w, k) => (k ? full : (x) => x)([`文字 ${w.join(" ")}`, () => checkText("text.html", w)])),
  ["文字 catalog", () => checkText("catalog.html", [1280, 1])],
  ["目次", checkToc],
  ["印刷", checkPrint],
  ["flow-continue", checkFlowContinue],
  // 構成図の最初の見え方は、画面の大きさごとに材料を4つの組に分け、それぞれ smoke.html の中で文書を切り替えて見る
  // 文書ごとに切り替えて見るので重く、全部の確かめだけ(凡例・置き換え先の札・説明の吹き出しは、ここでしか出ない)
  ...[
    [1440, 600],
    [800, 1000],
  ].flatMap(([w, h]) =>
    [0, 1, 2, 3].map((k) =>
      full([`arch-fit ${w}x${h} ${k + 1}/4`, () => eachDoc("arch-fit", { width: w, height: h }, fitFiles, k, 4, (f, page) => checkArchFit([f, w, h], page)), smokeHtml]),
    ),
  ),
]
{
  // SMOKE_ONLY=<正規表現> で、名前の合う組だけを走らせる(遅い所・落ちる所を調べるため。全部を見たかの確かめは落ちる)
  // 速い確かめでは、全部の確かめだけの組を外す(全部の確かめだけの組を調べるときは SMOKE_FULL=1 SMOKE_ONLY=...)
  if (!FULL) jobs.splice(0, jobs.length, ...jobs.filter((j) => !j.full || (skipped.push(j[0]), false)))
  if (process.env.SMOKE_ONLY) jobs.splice(0, jobs.length, ...jobs.filter(([l]) => new RegExp(process.env.SMOKE_ONLY).test(l)))
  // 前回かかった時間の長い組から始める。並べた順のままだと、後ろにある長い組が最後に1つだけ残り、その間ほかが空く。
  // 時間は組の名前ごとに覚える(組を足しても書き換える所がない。初めての組は 0 秒として最後に回す)
  const timesFile = join(root, "node_modules/.cache/devview-smoke-times.json")
  const times = (() => {
    try {
      return JSON.parse(readFileSync(timesFile, "utf8"))
    } catch {
      return {}
    }
  })()
  jobs.sort((a, b) => (times[b[0]] ?? 0) - (times[a[0]] ?? 0))
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      // 組は、開く HTML の書き出し(既定は全部の書き出しと check)を待ってから始める
      const [label, fn, ready = prep] = jobs[next++]
      await ready
      const t = performance.now()
      await timed(label, fn)
      times[label] = Math.round(performance.now() - t)
    }
  }
  await Promise.all(Array.from({ length: JOBS }, worker))
  mkdirSync(dirname(timesFile), { recursive: true })
  writeFileSync(timesFile, JSON.stringify(times))
  await Promise.all([prep, cwdCheck])
}

// 構成図の最初の見え方(arch-fit、全部の確かめだけ)でしか見ない部品。速い確かめでは「出てこなかった」にしない
// 実装レビューの「設計と違う」「未実装」の印のある構成図(examples/devview)は、構成図の確かめを全部の文書で行う全部の確かめだけで開く
const archFitOnly = new Set(["legend", "replaced", "tip", "review-legend"])
if (!fitSeen.oneSided) failures.push("[diff] 追加だけ・削除だけの差分が見つからない(左右に並ぶことを確かめられていない)")
if (!diffSeen.more) failures.push("[diff] 折り返さない表示で横にはみ出している差分の枠が見つからない(端で切れた行に何も重ならないことを確かめられていない)")
if (!fitSeen.doc) failures.push("[diff] 最初の表示の差分の見出しが見つからない(境目と行の頭を確かめられていない)")
if (!fitSeen.wrapped) failures.push("[diff] 折り返す表示の差分の見出しが見つからない(はみ出さないこと・左右の行の高さ・続きの字下げを確かめられていない)")
for (const [k, what] of Object.entries({
  chain: "短い経路の API の1行の流れ",
  graph: "分岐のある API の手順図",
  same: "手順図と同じ経路の API の1行の流れとリンク",
  sameApi: "前の API と同じ経路の API のリンク",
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
  if (!seen.has(k) && (FULL || !archFitOnly.has(k))) failures.push(`[部品] ${what}がどの文書にも出てこず、確かめられなかった`)

await browser.close()
server.close()
rmSync(dir, { recursive: true, force: true })

if (failures.length) {
  console.error(`✗ スモークテストで ${failures.length} 件の失敗`)
  for (const f of [...new Set(failures)].slice(0, 40)) console.error("  " + f)
  process.exit(1)
}
if (skipped.length) console.log(`✓ スモークテスト(速い確かめ): 通常の表示のライトと主な幅・テーマで通った。外した組(SMOKE_FULL=1 で走る): ${skipped.join("・")}`)
else console.log("✓ スモークテスト: すべての文書・部品・要素・コードを通常の表示と埋め込みの枠(ライト/ダーク)で開け、serve での編集中の保存でも落ちなかった")
