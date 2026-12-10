// 量の図(```quadrant・```sankey・```pie・```block)の確かめ。smoke.mjs から呼ぶ。
// 読み方と check は schema で、描かれ方の性質(ラベルが重ならない・はみ出さない・面積や幅が量に比例する・指を置くと値が出る・検索で引ける)は部品カタログの見本で確かめる
import { parseDoc, sankeyLabel, validate } from "../packages/schema/src/index.ts"

/** 読み方と check: 正しい見本は警告なし、書き間違いは知らせる */
export function figureSchemaChecks(fail) {
  const run = (doc) => validate({ feature: { id: "x", title: "x" }, doc })
  const warn = (doc) => [...run(doc).errors, ...run(doc).warnings].map((w) => w.message).join(" / ")
  const fig = (doc) => parseDoc(doc)[0]
  const ok = {
    quadrant: "```quadrant\n横 | 工数 | 小 | 大\n縦 | 効果 | 低 | 高\n右上 | 計画\nA | 0.2 | 0.8\n```",
    sankey: "```sankey\n元 | 先 | 費用(万円)\nA | B | 10\nB | C | 6\n```",
    pie: "```pie donut\n項目 | 費用(万円)\nA | 10\nB | 20\n```",
    block: "```block\nA | B\n| C\nA -> B: 呼ぶ\nB -> C\n```",
  }
  for (const [k, d] of Object.entries(ok)) {
    const w = warn(d)
    if (w) fail(`正しい ${k} を check が知らせる(${w})`)
    if (fig(d).type !== "figure" || fig(d).figure.kind !== k) fail(`\`\`\`${k} が図として読まれない`)
  }
  const s = fig(ok.sankey).figure
  if (s.unit !== "万円" || s.links.length !== 2) fail(`サンキーの見出しの単位・流れの読み方が違う(${JSON.stringify(s)})`)
  // 「元の節の名前/名前」は同じ名前の別の節(図には / の後ろを出す)。前がどの節でもない「CI/CD」はそのまま
  const sep = "```sankey\nR | A | 2\nR | B | 2\nA | A/計算 | 1\nB | B/計算 | 1\nR | CI/CD | 1\n```"
  if (warn(sep)) fail(`元ごとに分けたサンキーの行き先を check が知らせる(${warn(sep)})`)
  const sepNodes = ["R", "A", "B", "A/計算", "B/計算", "CI/CD"]
  const shown = sepNodes.map((n) => sankeyLabel(n, sepNodes)).join()
  if (shown !== "R,A,B,計算,計算,CI/CD") fail(`サンキーの節の出す名前が違う(${shown})`)
  const p = fig(ok.pie).figure
  if (!p.donut || p.unit !== "万円" || p.slices.length !== 2) fail(`割合の見出し・donut の読み方が違う(${JSON.stringify(p)})`)
  const b = fig(ok.block).figure
  if (JSON.stringify(b.rows) !== '[["A","B"],[null,"C"]]') fail(`ブロック図の空きのセルの読み方が違う(${JSON.stringify(b.rows)})`)
  // 書き間違いの例と、check が出すはずの言葉
  const bad = [
    ["```pie\nA | 40%\nB | 50%\n```", "100% になりません"],
    ["```pie\nA | 40%\nB | 50\n```", "混ざっています"],
    ["```pie\nA | -1\nB | 2\n```", "0 より大きく"],
    ["```pie dount\nA | 1\n```", '"dount" は読めません'],
    ["```sankey\nA | B | 10\nB | A | 5\n```", "輪になります"],
    ["```sankey\nA | B | 10\nB | C | 15\n```", "入る量"],
    ["```sankey\nR | A | 2\nR | B | 2\nA | 計算 | 1\nB | 計算 | 1\n```", "「A/計算」"],
    ["```quadrant\n横 | 工数 | 小 | 大\nA | 1.4 | 0.2\n```", "0〜1 の外"],
    ["```quadrant\n横 | 工数 | 小 | 大\nA | 0.4 | 0.2\n```", "縦の軸"],
    ["```block\nA | A\n```", "2つあります"],
    ["```block\nA | B\nA -> C\n```", "ありません"],
  ]
  for (const [d, want] of bad) if (!warn(d).includes(want)) fail(`書き間違い ${JSON.stringify(d)} を check が「${want}」と知らせない(${warn(d) || "知らせない"})`)
  // 描けない中身(空)はエラーにする
  for (const k of Object.keys(ok)) if (run("```" + k + "\n```").ok) fail(`中身のない \`\`\`${k} を check がエラーにしない`)
}

/**
 * 部品カタログ(catalog.html)の見本で、描かれ方の性質を確かめる。width は画面の幅(本文の列の幅が変わる)
 */
export async function checkFigures({ browser, base, failures, until }, width, shared) {
  const tag = `[量と木の図 幅 ${width}]`
  const fail = (m) => failures.push(`${tag} ${m}`)
  // shared は同じ大きさで catalog.html を開いているページ(ほかの確かめと使い回す)
  const ctx = shared ? null : await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
  const page = shared ?? (await ctx.newPage())
  if (!shared) await page.goto(base + "catalog.html")
  // 矢印は水平・垂直の線だと高さか幅が 0 で「見える」にならないので、置かれたこと(attached)を待つ
  await page.locator('main article [data-block="block"] [data-block-arrow]').first().waitFor({ state: "attached", timeout: 10000 }).catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  const r = await page.evaluate(() => {
    const art = document.querySelector("main article")
    const box = (e) => e.getBoundingClientRect()
    const overlap = (a, b, gap = 0) => a.left < b.right - gap && b.left < a.right - gap && a.top < b.bottom - gap && b.top < a.bottom - gap
    const pairs = (els, name) => {
      const out = []
      const bs = els.map((e) => ({ e, b: box(e) }))
      bs.forEach((p, i) => bs.slice(i + 1).forEach((q) => overlap(p.b, q.b, 0.5) && out.push(`${name}「${p.e.textContent.trim()}」と「${q.e.textContent.trim()}」が重なる`)))
      return out
    }
    const inside = (els, frame, name) => {
      const f = box(frame)
      return els.filter((e) => { const b = box(e); return b.left < f.left - 0.5 || b.right > f.right + 0.5 || b.top < f.top - 0.5 || b.bottom > f.bottom + 0.5 }).map((e) => `${name}「${e.textContent.trim()}」が枠からはみ出す`)
    }
    /** 比が一定か(最大と最小の比の差が tol まで) */
    const flat = (xs, tol = 0.02) => xs.length > 0 && Math.max(...xs) / Math.min(...xs) - 1 <= tol
    const bad = []
    const figs = [...art.querySelectorAll("[data-figure]")]
    const kinds = new Set(figs.map((f) => f.dataset.figure))
    for (const k of ["quadrant", "sankey", "pie", "block"]) if (!kinds.has(k)) bad.push(`カタログに ${k} の図がない`)
    // どの図も本文の列の幅に収まる(SVG の図は枠の幅で描き、横に送らない)
    const col = box(document.querySelector("main [data-column]"))
    for (const f of figs) {
      const b = box(f)
      if (b.left < col.left - 1 || b.right > col.right + 1) bad.push(`${f.dataset.figure} の枠が本文の列からはみ出す`)
      // 箱を HTML で並べる図(ブロック図)は、下限の幅に入らなければ横に送る(縮小しない)。SVG で描く図は枠の幅で描く
      const scrolls = f.dataset.figure === "block"
      const svg = scrolls ? null : f.querySelector(":scope > div > svg")
      if (svg && box(svg).right > b.right + 0.5) bad.push(`${f.dataset.figure} の図が枠より広い`)
      // 広い列(1280)では、横に送らずに収まる
      const sc = f.querySelector("[data-hscroll]")
      if (scrolls && !sc) bad.push(`${f.dataset.figure} に横に送る枠がない`)
      if (sc && innerWidth >= 1280 && sc.scrollWidth > sc.clientWidth + 1) bad.push(`${f.dataset.figure} が広い列でも横にはみ出す(${sc.scrollWidth} / ${sc.clientWidth}px)`)
      // SVG の図の文字は、どれも図の中に収まる
      if (svg) bad.push(...inside([...svg.querySelectorAll("text")], svg, `${f.dataset.figure} の文字`))
    }
    // 横に送る枠(ブロック図・ガントチャート): はみ出す向きの端だけをフェードさせる(差分の枠と同じ印)。最初は左端なので右だけ
    for (const sc of art.querySelectorAll("[data-hscroll]")) {
      const name = sc.closest("[data-figure]")?.dataset.figure ?? sc.closest("[data-block]")?.dataset.block ?? "?"
      const fade = (side) => sc.parentElement.querySelector(`:scope > [data-more="${side}"]`)?.classList.contains("opacity-100")
      const over = sc.scrollWidth > sc.clientWidth + 1
      if (fade("right") !== over) bad.push(`${name} の右端の続きの印が${over ? "出ない" : "はみ出さないのに出る"}`)
      if (fade("left")) bad.push(`${name} の左端の続きの印が、左端にいるのに出る`)
    }
    // 象限図: 点のラベルどうし・象限の名前・ほかの点に重ならず、図の中に収まる
    for (const q of art.querySelectorAll('[data-figure="quadrant"]')) {
      const labels = [...q.querySelectorAll("[data-quadrant-label]")]
      const names = [...q.querySelectorAll("[data-quadrant-name]")]
      bad.push(...pairs([...labels, ...names], "象限図のラベル"))
      for (const l of labels)
        for (const d of q.querySelectorAll("[data-quadrant-point]"))
          if (d.dataset.quadrantPoint !== l.dataset.quadrantLabel && overlap(box(l), box(d), 0.5)) bad.push(`象限図のラベル「${l.textContent}」が点「${d.dataset.quadrantPoint}」に重なる`)
      if (labels.length !== q.querySelectorAll("[data-quadrant-point]").length) bad.push("象限図の点とラベルの数が合わない")
      // ラベルは点のある象限の中に置き、区切りの線をまたがない
      const plot = box(q.querySelector("[data-quadrant-plot]"))
      const mx = (plot.left + plot.right) / 2
      const my = (plot.top + plot.bottom) / 2
      for (const l of labels) {
        const d = box(q.querySelector(`[data-quadrant-point="${CSS.escape(l.dataset.quadrantLabel)}"]`))
        const b = box(l)
        const cx = (d.left + d.right) / 2
        const cy = (d.top + d.bottom) / 2
        if ((cx < mx ? b.right > mx : b.left < mx) || (cy < my ? b.bottom > my : b.top < my)) bad.push(`象限図のラベル「${l.textContent}」が点の象限の外に出る`)
      }
    }
    // 割合: 区切りの角度が量に比例し、6つまで(超えた分は「その他」)、ラベルどうしが重ならない、凡例がある
    for (const p of art.querySelectorAll('[data-figure="pie"]')) {
      const total = Number(p.dataset.pieTotal)
      const slices = [...p.querySelectorAll("[data-pie-slice]")]
      const ratio = slices.map((s) => (Number(s.dataset.a1) - Number(s.dataset.a0)) / (2 * Math.PI) / (Number(s.dataset.value) / total))
      if (!flat(ratio, 0.001)) bad.push(`割合の区切りの角度が量に比例しない(${ratio.map((x) => x.toFixed(3)).join(", ")})`)
      if (slices.length > 6) bad.push(`割合の区切りが ${slices.length} 個ある(6つまで)`)
      bad.push(...pairs([...p.querySelectorAll("[data-pie-label]")], "割合のラベル"))
      const legend = p.querySelectorAll("[data-figure-legend] > span").length
      if (legend !== slices.length) bad.push(`割合の凡例が区切りの数だけない(凡例 ${legend}・区切り ${slices.length})`)
    }
    const pies = [...art.querySelectorAll('[data-figure="pie"]')]
    const seven = pies.find((p) => p.textContent.includes("監視"))
    if (!seven || !seven.querySelector('[data-pie-slice="その他"]') || !seven.textContent.includes("監視・ログ")) bad.push("7つの区切りの割合で、小さい2つが「その他(監視・ログ)」にまとまらない")
    if (!pies.some((p) => p.textContent.includes("46%"))) bad.push("% で書いた割合の値が出ない")
    // サンキー: 帯の太さと節の高さが、どの列でも量に比例する。ラベルは重ならず、図の中に収まる
    for (const s of art.querySelectorAll('[data-figure="sankey"]')) {
      const links = [...s.querySelectorAll("[data-sankey-link]")].map((l) => Number(l.dataset.width) / Number(l.dataset.value))
      const nodes = [...s.querySelectorAll("[data-sankey-node]")].map((n) => box(n).height / Number(n.dataset.value))
      if (!flat(links, 0.01)) bad.push(`サンキーの帯の太さが量に比例しない(${links.map((x) => x.toFixed(3)).join(", ")})`)
      if (!flat(nodes, 0.02)) bad.push(`サンキーの節の高さが量に比例しない(${nodes.map((x) => x.toFixed(3)).join(", ")})`)
      if (Math.abs(links[0] - nodes[0]) / nodes[0] > 0.02) bad.push("サンキーの帯の太さと節の高さの比が違う")
      bad.push(...pairs([...s.querySelectorAll("[data-sankey-label]")], "サンキーのラベル"))
    }
    // ブロック図: 矢印は、つなぐ2つのほかのブロックを横切らない。ラベルはブロックに重ならない
    for (const bk of art.querySelectorAll('[data-figure="block"]')) {
      const blocks = [...bk.querySelectorAll("[data-block-node]")].map((n) => ({ name: n.dataset.blockNode, b: box(n) }))
      const svg = box(bk.querySelector("svg"))
      for (const pl of bk.querySelectorAll("[data-block-arrow]")) {
        const pts = pl.getAttribute("points").split(" ").map((p) => p.split(",").map(Number)).map(([x, y]) => [x + svg.left, y + svg.top])
        const ends = blocks.filter((n) => [pts[0], pts.at(-1)].some(([x, y]) => x >= n.b.left - 2 && x <= n.b.right + 2 && y >= n.b.top - 2 && y <= n.b.bottom + 2))
        for (let i = 1; i < pts.length; i++)
          for (let t = 0.05; t < 1; t += 0.05) {
            const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t
            const y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t
            const hit = blocks.find((n) => !ends.includes(n) && x > n.b.left + 1 && x < n.b.right - 1 && y > n.b.top + 1 && y < n.b.bottom - 1)
            if (hit) {
              bad.push(`ブロック図の矢印がブロック「${hit.name}」を横切る`)
              i = pts.length
              break
            }
          }
      }
      for (const l of bk.querySelectorAll("[data-block-label]")) for (const n of blocks) if (overlap(box(l), n.b, 0.5)) bad.push(`ブロック図の矢印のラベル「${l.textContent}」がブロック「${n.name}」に重なる`)
      if (bk.querySelectorAll("[data-block-arrow]").length !== 5) bad.push(`ブロック図の矢印が5本ない(${bk.querySelectorAll("[data-block-arrow]").length} 本)`)
    }
    return bad
  })
  for (const m of r) fail(m)

  // 指を置くと値が出る: 割合の区切り・サンキーの帯・象限図の点
  for (const [sel, want] of [
    ['[data-figure="pie"] [data-pie-slice="計算"]', "380万円"],
    ['[data-figure="sankey"] [data-sankey-link="売上→原価"]', "420万円"],
    ['[data-figure="quadrant"] [data-quadrant-point="ダークモード"]', "工数: 0.45"],
  ]) {
    const el = page.locator(`main article ${sel}`).first()
    await el.scrollIntoViewIfNeeded().catch(() => {})
    // 線(サンキーの帯)は線の真ん中の点、ほかは箱の真ん中に指を置く
    const at = await el.evaluate((e) => {
      if (e.getAttribute("fill") === "none" && e.getTotalLength) {
        const p = e.getPointAtLength(e.getTotalLength() / 2).matrixTransform(e.getScreenCTM())
        return [p.x, p.y]
      }
      const b = e.getBoundingClientRect()
      return b.width ? [b.left + b.width / 2, b.top + b.height / 2] : null
    }).catch(() => null)
    if (!at) {
      fail(`指を置く所 ${sel} がない`)
      continue
    }
    await page.mouse.move(at[0], at[1])
    const shown = await until(() => page.evaluate((w) => [...document.querySelectorAll('main article [role="tooltip"]')].some((t) => t.textContent.includes(w)), want), 2000)
    if (!shown) fail(`${sel} に指を置いても「${want}」が出ない`)
    await page.mouse.move(0, 0)
  }

  // 図の中の文字は検索で引ける(象限の名前・サンキーの節)
  if (width === 1280) {
    const key = process.platform === "darwin" ? "Meta+k" : "Control+k"
    for (const w of ["計画してやる", "決済の手数料"]) {
      await page.keyboard.press(key)
      await page.locator("[cmdk-input]").fill(w)
      const found = await until(() => page.evaluate(() => document.querySelectorAll("[cmdk-item][data-value^='txt:']").length > 0), 2000)
      if (!found) fail(`図の中の「${w}」を検索しても見つからない`)
      await page.keyboard.press("Escape")
    }
  }
  await ctx?.close()
}
