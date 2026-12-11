// 量の図(```quadrant・```sankey・```pie)の確かめ。smoke.mjs から呼ぶ。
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
    ["```quadrant\n横 | 工数 | 小 | 大\n縦 | 効果 | 低 | 高\nA | 0.5 | 0.2\n```", "象限の境の上"],
    // ブロック図はなくした(部品と線は構成図で書く)。書いたら check が構成図へ案内する
    ["```block\nA | B\nA -> B\n```", "ブロック図はありません"],
    ["```devview block\n```", "ブロック図はありません"],
  ]
  for (const [d, want] of bad) if (!warn(d).includes(want)) fail(`書き間違い ${JSON.stringify(d)} を check が「${want}」と知らせない(${warn(d) || "知らせない"})`)
  // 描けない中身(空)はエラーにする
  for (const k of Object.keys(ok)) if (run("```" + k + "\n```").ok) fail(`中身のない \`\`\`${k} を check がエラーにしない`)
}

/**
 * 象限図の描かれ方の性質(root の中のすべての象限図)。page.evaluate に文字列で渡すので、この関数の中だけで完結させる。
 * - 象限の名前・点のラベル・軸の句は、どれも互いに重ならない
 * - 横に重なる2つの点のラベルは、縦に 4px 以上あく(あきが狭いと、2つのラベルが2行の1つのラベルに読める)
 * - ラベルはほかの点に重ならず、点のある象限の中に置く(区切りの線をまたぐと、どちらの象限の案か読み違える)
 * - 象限の名前は描画域の外(上下の帯)に置く(中に置くと点や点のラベルとぶつかり、ずらすと置き場の決まりが読めなくなる)
 * - 網・描画域の枠を描かない(rect がない)。点からの線は水平か垂直だけ(斜めの線はどの点の線か読みにくい)
 */
export function quadrantIssues(root) {
  const box = (e) => e.getBoundingClientRect()
  const overlap = (a, b, gap = 0) => a.left < b.right - gap && b.left < a.right - gap && a.top < b.bottom - gap && b.top < a.bottom - gap
  const bad = []
  for (const q of root.querySelectorAll('[data-figure="quadrant"]')) {
    const labels = [...q.querySelectorAll("[data-quadrant-label]")]
    const names = [...q.querySelectorAll("[data-quadrant-name]")]
    const axes = [...q.querySelectorAll("[data-quadrant-axis]")]
    const dots = [...q.querySelectorAll("[data-quadrant-point]")]
    const texts = [...labels, ...names, ...axes].map((e) => ({ e, b: box(e) }))
    texts.forEach((p, i) => texts.slice(i + 1).forEach((o) => overlap(p.b, o.b, 0.5) && bad.push(`象限図の文字「${p.e.textContent.trim()}」と「${o.e.textContent.trim()}」が重なる`)))
    const ls = labels.map((e) => ({ e, b: box(e) }))
    ls.forEach((p, i) =>
      ls.slice(i + 1).forEach((o) => {
        if (p.b.left >= o.b.right || o.b.left >= p.b.right) return
        const gap = Math.max(o.b.top - p.b.bottom, p.b.top - o.b.bottom)
        if (gap > -0.5 && gap < 4 - 0.5) bad.push(`象限図のラベル「${p.e.textContent}」と「${o.e.textContent}」が縦に ${gap.toFixed(1)}px しかあかず、1つのラベルに読める`)
      }),
    )
    for (const l of labels)
      for (const d of dots) if (d.dataset.quadrantPoint !== l.dataset.quadrantLabel && overlap(box(l), box(d), 0.5)) bad.push(`象限図のラベル「${l.textContent}」が点「${d.dataset.quadrantPoint}」に重なる`)
    if (labels.length !== dots.length) bad.push("象限図の点とラベルの数が合わない")
    if ([...q.querySelectorAll("svg rect")].some((r) => !r.closest("[data-figure-bar]"))) bad.push("象限図に網か描画域の枠(rect)がある(区切りは十字の線だけで示す)")
    const plotEl = q.querySelector("[data-quadrant-plot]")
    if (!plotEl) {
      bad.push("象限図の描画域(data-quadrant-plot)がない")
      continue
    }
    const plot = box(plotEl)
    const mx = (plot.left + plot.right) / 2
    const my = (plot.top + plot.bottom) / 2
    for (const l of labels) {
      const d = box(q.querySelector(`[data-quadrant-point="${CSS.escape(l.dataset.quadrantLabel)}"]`))
      const b = box(l)
      const cx = (d.left + d.right) / 2
      const cy = (d.top + d.bottom) / 2
      if ((cx < mx ? b.right > mx : b.left < mx) || (cy < my ? b.bottom > my : b.top < my)) bad.push(`象限図のラベル「${l.textContent}」が点の象限の外に出る`)
    }
    for (const d of dots) {
      const b = box(d)
      if (b.left < plot.left - 0.5 || b.right > plot.right + 0.5 || b.top < plot.top - 0.5 || b.bottom > plot.bottom + 0.5) bad.push(`象限図の点「${d.dataset.quadrantPoint}」が描画域からはみ出す`)
    }
    for (const n of names) if (overlap(box(n), plot, 0.5)) bad.push(`象限図の象限の名前「${n.textContent}」が描画域の中にある`)
    for (const ln of q.querySelectorAll("[data-quadrant-leader]")) {
      const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((a) => Number(ln.getAttribute(a)))
      if (Math.abs(x1 - x2) > 0.5 && Math.abs(y1 - y2) > 0.5) bad.push(`象限図の「${ln.dataset.quadrantLeader}」の点からの線が斜め`)
    }
  }
  return bad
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
    for (const k of ["quadrant", "sankey", "pie"]) if (!kinds.has(k)) bad.push(`カタログに ${k} の図がない`)
    // どの図も本文の列の幅に収まる(SVG の図は枠の幅で描き、横に送らない)
    const col = box(document.querySelector("main [data-column]"))
    for (const f of figs) {
      const b = box(f)
      if (b.left < col.left - 1 || b.right > col.right + 1) bad.push(`${f.dataset.figure} の枠が本文の列からはみ出す`)
      const svg = f.querySelector(":scope > div > svg")
      if (svg && box(svg).right > b.right + 0.5) bad.push(`${f.dataset.figure} の図が枠より広い`)
      // SVG の図の文字は、どれも図の中に収まる
      if (svg) bad.push(...inside([...svg.querySelectorAll("text")], svg, `${f.dataset.figure} の文字`))
    }
    // 横に送る枠(ガントチャート)の端はぼかさない(棒や目盛りが読めなくなる)。続きは端で切れている棒と目盛りで分かる
    for (const sc of art.querySelectorAll("[data-hscroll]")) if (sc.parentElement.querySelector("[data-more]")) bad.push(`${sc.closest("[data-block]")?.dataset.block ?? "?"} の横に送る枠の端がぼかしで隠れる`)
    // 割合: 区切りの角度が量に比例し、6つまで(超えた分は「その他」)、ラベルどうしが重ならない、凡例がある
    for (const p of art.querySelectorAll('[data-figure="pie"]')) {
      const total = Number(p.dataset.pieTotal)
      const slices = [...p.querySelectorAll("[data-pie-slice]")]
      const ratio = slices.map((s) => (Number(s.dataset.a1) - Number(s.dataset.a0)) / (2 * Math.PI) / (Number(s.dataset.value) / total))
      if (!flat(ratio, 0.001)) bad.push(`割合の区切りの角度が量に比例しない(${ratio.map((x) => x.toFixed(3)).join(", ")})`)
      if (slices.length > 6) bad.push(`割合の区切りが ${slices.length} 個ある(6つまで)`)
      bad.push(...pairs([...p.querySelectorAll("[data-pie-label]")], "割合のラベル"))
      // 区切りのラベルに名前が出るので、同じ名前を並べる凡例は出さない
      if (p.querySelector("[data-figure-legend]")) bad.push("割合に、区切りのラベルと同じ名前の凡例が出る")
      // 割合の小数の桁は、図の中でそろえる(8% と 5.7% を並べない)
      const digits = new Set([...p.querySelectorAll("[data-pie-label]")].flatMap((l) => [...l.textContent.matchAll(/([\d.]+)%/g)].map((m) => (m[1].split(".")[1] ?? "").length)))
      if (digits.size > 1) bad.push(`割合の小数の桁がそろわない(${[...p.querySelectorAll("[data-pie-label]")].map((l) => l.textContent).join(" / ")})`)
      // 引き出し線は円の上を通らない(小さな区切りが続いてラベルを下へずらしても、線が円を横切らない)
      const svg = p.querySelector("svg:not([data-figure-bar] *)")
      const [cx, cy, r] = (svg.dataset.pieCircle ?? "").split(",").map(Number)
      if (!r) bad.push("割合の円の中心と半径(data-pie-circle)がない")
      else
        for (const pl of p.querySelectorAll("[data-pie-leader]")) {
          const pts = pl.getAttribute("points").trim().split(/\s+/).map((q) => q.split(",").map(Number))
          const inside = pts.slice(1).some(([x, y], i) => [...Array(11).keys()].some((t) => { const [px, py] = pts[i]; return Math.hypot(px + ((x - px) * t) / 10 - cx, py + ((y - py) * t) / 10 - cy) < r - 1 }))
          if (inside) bad.push(`割合の「${pl.dataset.pieLeader}」の引き出し線が円の上を通る`)
        }
      // 引き出し線どうしは交わらない(小さな区切りが続いてラベルをずらしても、どの線がどのラベルへ行くか追える)
      const cross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0 }
      const leaders = [...p.querySelectorAll("[data-pie-leader]")].map((pl) => ({ n: pl.dataset.pieLeader, pts: pl.getAttribute("points").trim().split(/\s+/).map((q) => q.split(",").map(Number)) }))
      leaders.forEach((a, i) => leaders.slice(i + 1).forEach((b) => {
        if (a.pts.slice(1).some((q, j) => b.pts.slice(1).some((t, k) => cross(a.pts[j], q, b.pts[k], t)))) bad.push(`割合の「${a.n}」と「${b.n}」の引き出し線が交わる`)
      }))
      // まとめた「その他」は、どの区切りの色とも取り違えない灰色(系列の色を付けると、1つの項目に見える)
      const other = p.querySelector('[data-pie-slice="その他"]')
      if (other) {
        const probe = document.createElement("span")
        probe.style.color = "var(--color-faint)"
        p.append(probe)
        if (getComputedStyle(other).fill !== getComputedStyle(probe).color) bad.push(`割合の「その他」が灰色でない(${getComputedStyle(other).fill})`)
        probe.remove()
      }
      if (!p.closest("[data-block]")?.querySelector("table[data-value-table]")) bad.push("円グラフに、値を読み上げで届ける隠した表がない")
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
      // 読み上げの名前は、何の流れかを図の題(見出しの3列目)で言う
      const named = s.querySelector("svg[role=img]")?.getAttribute("aria-label") ?? ""
      if (!/^(?!流れの量).+のサンキー図$/.test(named)) bad.push(`サンキーの読み上げの名前に図の題が入らない(${named})`)
      if (!s.closest("[data-block]")?.querySelector("table[data-value-table]")) bad.push("サンキーに、値を読み上げで届ける隠した表がない")
      // 帯は、つなぐ2つの節のほかの節の棒の裏を通らない(列を飛ばす帯が途中の節を経由したように読めないように)。
      // ラベルは帯に重ならない(交差する帯に潰されない)。帯の面の中かを、棒とラベルの中の格子の点で確かめる
      const svg = s.querySelector("svg:not([data-figure-bar] *)")
      const o = box(svg)
      const bands = [...s.querySelectorAll("[data-sankey-link]")]
      const grid = (b, n = 6) => [...Array(n * n).keys()].map((i) => new DOMPoint(b.left - o.left + (b.width * ((i % n) + 0.5)) / n, b.top - o.top + (b.height * (Math.floor(i / n) + 0.5)) / n))
      for (const nd of s.querySelectorAll("[data-sankey-node]"))
        for (const bd of bands) {
          const [a, z] = bd.dataset.sankeyLink.split("→")
          if (a === nd.dataset.sankeyNode || z === nd.dataset.sankeyNode) continue
          if (grid(box(nd), 3).some((pt) => bd.isPointInFill(pt))) bad.push(`サンキーの帯「${bd.dataset.sankeyLink}」が節「${nd.dataset.sankeyNode}」の棒の裏を通る`)
        }
      for (const lb of s.querySelectorAll("[data-sankey-label]"))
        for (const bd of bands) if (grid(box(lb)).some((pt) => bd.isPointInFill(pt))) bad.push(`サンキーのラベル「${lb.textContent}」が帯「${bd.dataset.sankeyLink}」に重なる`)
    }
    return bad
  })
  for (const m of r) fail(m)
  for (const m of await page.locator("main article").first().evaluate(quadrantIssues)) fail(m)

  // 指を置くと値が出る: サンキーの帯(象限図の点は出さない。位置の 0〜1 は書き手が決めた相対の位置で、読み手の判断材料にならない)。
  // 割合の区切りは、どれにも値のラベルがあるので吹き出しを出さず、ほかの区切りを薄くして強調する
  {
    const slice = page.locator('main article [data-figure="pie"] [data-pie-slice="計算"]').first()
    await slice.scrollIntoViewIfNeeded().catch(() => {})
    const b = await slice.boundingBox()
    if (b) {
      await slice.hover({ timeout: 3000 }).catch((e) => fail(`割合の区切りに指を置けない(${String(e.message).split("\n").find((l) => l.includes("intercepts")) ?? ""})`))
      const dim = await until(() => slice.evaluate((e) => [...e.parentElement.querySelectorAll("[data-pie-slice]")].filter((x) => x !== e).every((x) => Number(x.getAttribute("fill-opacity") ?? 1) < 1)), 2000)
      if (!dim) fail("割合の区切りに指を置いても、ほかの区切りが薄くならない")
      if (await page.evaluate(() => [...document.querySelectorAll('main article [data-figure="pie"] [role="tooltip"]')].some((t) => t.textContent.trim()))) fail("割合の区切りに、ラベルと同じ文の吹き出しが出る")
      await page.mouse.move(0, 0)
    } else fail("割合の区切り「計算」がない")
  }
  for (const [sel, want] of [['[data-figure="sankey"] [data-sankey-link="売上→原価"]', "420万円"]]) {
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
