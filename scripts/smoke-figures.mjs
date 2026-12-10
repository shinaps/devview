// 量と木の図(```mindmap・```wbs・```quadrant・```sankey・```pie・```treemap・```radar・```packet・```block)の確かめ。smoke.mjs から呼ぶ。
// 読み方と check は schema で、描かれ方の性質(ラベルが重ならない・はみ出さない・面積や幅が量に比例する・指を置くと値が出る・検索で引ける)は部品カタログの見本で確かめる
import { parseDoc, sankeyLabel, validate } from "../packages/schema/src/index.ts"

/** 読み方と check: 正しい見本は警告なし、書き間違いは知らせる */
export function figureSchemaChecks(fail) {
  const run = (doc) => validate({ feature: { id: "x", title: "x" }, doc })
  const warn = (doc) => [...run(doc).errors, ...run(doc).warnings].map((w) => w.message).join(" / ")
  const fig = (doc) => parseDoc(doc)[0]
  const ok = {
    mindmap: "```mindmap\n中心\n  枝\n    葉\n  枝2\n```",
    wbs: "```wbs\n全体\n  設計 | 田中\n    API\n```",
    quadrant: "```quadrant\n横 | 工数 | 小 | 大\n縦 | 効果 | 低 | 高\n右上 | 計画\nA | 0.2 | 0.8\n```",
    sankey: "```sankey\n元 | 先 | 費用(万円)\nA | B | 10\nB | C | 6\n```",
    pie: "```pie donut\n項目 | 費用(万円)\nA | 10\nB | 20\n```",
    treemap: "```treemap\n項目 | 費用(万円)\n本番\n  計算 | 3\n  DB | 2\n開発 | 1\n```",
    radar: "```radar\n観点 | A | B\n速さ | 1 | 2\n費用 | 2 | 3\n安全 | 3 | 1\n手間 | 2 | 2\n= 5\n```",
    packet: "```packet\n0-15 | a\n+16 | b\n32 | c\n```",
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
  const pk = fig(ok.packet).figure.fields.map((x) => `${x.from}-${x.to}`).join()
  if (pk !== "0-15,16-31,32-32") fail(`パケット図の「+16」の範囲の読み方が違う(${pk})`)
  const b = fig(ok.block).figure
  if (JSON.stringify(b.rows) !== '[["A","B"],[null,"C"]]') fail(`ブロック図の空きのセルの読み方が違う(${JSON.stringify(b.rows)})`)
  // 書き間違いの例と、check が出すはずの言葉
  const bad = [
    ["```mindmap\n中心\n   ずれ\n```", "2文字ずつ"],
    ["```mindmap\n中心\n  枝\n      深すぎ\n```", "2段以上深く"],
    ["```wbs\n全体\n別の根\n```", "1つだけ"],
    ["```pie\nA | 40%\nB | 50%\n```", "100% になりません"],
    ["```pie\nA | 40%\nB | 50\n```", "混ざっています"],
    ["```pie\nA | -1\nB | 2\n```", "0 より大きく"],
    ["```pie dount\nA | 1\n```", '"dount" は読めません'],
    ["```sankey\nA | B | 10\nB | A | 5\n```", "輪になります"],
    ["```sankey\nA | B | 10\nB | C | 15\n```", "入る量"],
    ["```sankey\nR | A | 2\nR | B | 2\nA | 計算 | 1\nB | 計算 | 1\n```", "「A/計算」"],
    ["```treemap\n本番 | 10\n  計算 | 3\n  DB | 2\n```", "合いません"],
    ["```treemap\n本番\n  計算\n```", "量を"],
    ["```quadrant\n横 | 工数 | 小 | 大\nA | 1.4 | 0.2\n```", "0〜1 の外"],
    ["```quadrant\n横 | 工数 | 小 | 大\nA | 0.4 | 0.2\n```", "縦の軸"],
    ["```radar\n観点 | A\n速さ | 1\n費用 | 2\n安全 | 3\n```", "4〜8 本"],
    ["```radar\n観点 | A | B | C | D\n速さ | 1 | 1 | 1 | 1\n費用 | 2 | 2 | 2 | 2\n安全 | 3 | 3 | 3 | 3\n手間 | 1 | 1 | 1 | 1\n```", "3 つまで"],
    ["```packet\n0-15 | a\n20-31 | b\n```", "空いています"],
    ["```packet\n0-15 | a\n8-31 | b\n```", "重なっています"],
    ["```packet 12\n0-15 | a\n```", '"12" は読めません'],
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
    for (const k of ["mindmap", "wbs", "quadrant", "sankey", "pie", "treemap", "radar", "packet", "block"]) if (!kinds.has(k)) bad.push(`カタログに ${k} の図がない`)
    // どの図も本文の列の幅に収まる(SVG の図は枠の幅で描き、横に送らない)
    const col = box(document.querySelector("main [data-column]"))
    for (const f of figs) {
      const b = box(f)
      if (b.left < col.left - 1 || b.right > col.right + 1) bad.push(`${f.dataset.figure} の枠が本文の列からはみ出す`)
      // 箱を HTML で並べる図(マインドマップ・WBS・ブロック図)は、下限の幅に入らなければ横に送る(縮小しない)。SVG で描く図は枠の幅で描く
      const scrolls = ["mindmap", "wbs", "block"].includes(f.dataset.figure)
      const svg = scrolls ? null : f.querySelector(":scope > div > svg")
      if (svg && box(svg).right > b.right + 0.5) bad.push(`${f.dataset.figure} の図が枠より広い`)
      // 広い列(1280)では、横に送らずに収まる
      const sc = f.querySelector("[data-hscroll]")
      if (scrolls && !sc) bad.push(`${f.dataset.figure} に横に送る枠がない`)
      if (sc && innerWidth >= 1280 && sc.scrollWidth > sc.clientWidth + 1) bad.push(`${f.dataset.figure} が広い列でも横にはみ出す(${sc.scrollWidth} / ${sc.clientWidth}px)`)
      // SVG の図の文字は、どれも図の中に収まる
      if (svg) bad.push(...inside([...svg.querySelectorAll("text")], svg, `${f.dataset.figure} の文字`))
    }
    // 横に送る枠(マインドマップ・WBS・ブロック図・タイミング図・かんばん): はみ出す向きの端だけをフェードさせる(差分の枠と同じ印)。最初は左端なので右だけ
    for (const sc of art.querySelectorAll("[data-hscroll]")) {
      const name = sc.closest("[data-figure]")?.dataset.figure ?? (sc.closest("[data-timing]") ? "タイミング図" : sc.closest("[data-kanban]") ? "かんばん" : "?")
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
      // 点は枠の中に収まる(端の 0・1 の点も半分が枠の外に出ない)。象限の名前は点・点からの線に重ならない(名前と線がつながって1つのラベルに読めないように)
      for (const d of q.querySelectorAll("[data-quadrant-point]")) {
        const b = box(d)
        if (b.left < plot.left - 0.5 || b.right > plot.right + 0.5 || b.top < plot.top - 0.5 || b.bottom > plot.bottom + 0.5) bad.push(`象限図の点「${d.dataset.quadrantPoint}」が枠からはみ出す`)
        for (const n of names) if (overlap(b, box(n), 0.5)) bad.push(`象限図の点「${d.dataset.quadrantPoint}」が象限の名前「${n.textContent}」に重なる`)
      }
      for (const ln of q.querySelectorAll("[data-quadrant-leader]")) {
        const s = box(q.querySelector("svg"))
        const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((a) => Number(ln.getAttribute(a)))
        for (const n of names) {
          const b = box(n)
          const hit = [...Array(21).keys()].some((t) => { const x = s.left + x1 + ((x2 - x1) * t) / 20; const y = s.top + y1 + ((y2 - y1) * t) / 20; return x > b.left && x < b.right && y > b.top && y < b.bottom })
          if (hit) bad.push(`象限図の「${ln.dataset.quadrantLeader}」の点からの線が象限の名前「${n.textContent}」を横切る`)
        }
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
      // 区切りのラベルに名前が出るので、同じ名前を並べる凡例は出さない
      if (p.querySelector("[data-figure-legend]")) bad.push("割合に、区切りのラベルと同じ名前の凡例が出る")
      // 割合の小数の桁は、図の中でそろえる(8% と 5.7% を並べない)
      const digits = new Set([...p.querySelectorAll("[data-pie-label]")].flatMap((l) => [...l.textContent.matchAll(/([\d.]+)%/g)].map((m) => (m[1].split(".")[1] ?? "").length)))
      if (digits.size > 1) bad.push(`割合の小数の桁がそろわない(${[...p.querySelectorAll("[data-pie-label]")].map((l) => l.textContent).join(" / ")})`)
      // 引き出し線は円の上を通らない(小さな区切りが続いてラベルを下へずらしても、線が円を横切らない)
      const svg = p.querySelector("svg")
      const [cx, cy, r] = (svg.dataset.pieCircle ?? "").split(",").map(Number)
      if (!r) bad.push("割合の円の中心と半径(data-pie-circle)がない")
      else
        for (const pl of p.querySelectorAll("[data-pie-leader]")) {
          const pts = pl.getAttribute("points").trim().split(/\s+/).map((q) => q.split(",").map(Number))
          const inside = pts.slice(1).some(([x, y], i) => [...Array(11).keys()].some((t) => { const [px, py] = pts[i]; return Math.hypot(px + ((x - px) * t) / 10 - cx, py + ((y - py) * t) / 10 - cy) < r - 1 }))
          if (inside) bad.push(`割合の「${pl.dataset.pieLeader}」の引き出し線が円の上を通る`)
        }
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
      // 帯は、つなぐ2つの節のほかの節の棒の裏を通らない(列を飛ばす帯が途中の節を経由したように読めないように)。
      // ラベルは帯に重ならない(交差する帯に潰されない)。帯の面の中かを、棒とラベルの中の格子の点で確かめる
      const svg = s.querySelector("svg")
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
    // ツリーマップ: 区画の面積が量に比例し、名前は区画の中に収まり、入らない区画の名前は図の下に出る
    for (const t of art.querySelectorAll('[data-figure="treemap"]')) {
      const leaves = [...t.querySelectorAll("[data-treemap-leaf]")]
      const area = leaves.map((l) => (Number(l.getAttribute("width")) * Number(l.getAttribute("height"))) / Number(l.dataset.value))
      if (!flat(area, 0.001)) bad.push(`ツリーマップの区画の面積が量に比例しない(${area.map((x) => x.toFixed(1)).join(", ")})`)
      for (const g of t.querySelectorAll("[data-treemap-label]")) {
        const leaf = leaves.find((l) => l.dataset.treemapLeaf === g.dataset.treemapLabel)
        const a = box(g)
        const c = box(leaf)
        if (a.left < c.left || a.right > c.right || a.top < c.top || a.bottom > c.bottom) bad.push(`ツリーマップの「${g.dataset.treemapLabel}」の名前が区画からはみ出す`)
      }
      const named = new Set([...t.querySelectorAll("[data-treemap-label]")].map((g) => g.dataset.treemapLabel))
      const rest = t.querySelector("[data-treemap-rest]")?.textContent ?? ""
      for (const l of leaves) if (!named.has(l.dataset.treemapLeaf) && !rest.includes(l.dataset.treemapLeaf.split("/").at(-1))) bad.push(`ツリーマップの「${l.dataset.treemapLeaf}」の名前がどこにも出ない`)
    }
    // レーダー: 軸の名前どうしが重ならない、系列ごとに面がある
    for (const rd of art.querySelectorAll('[data-figure="radar"]')) {
      bad.push(...pairs([...rd.querySelectorAll("[data-radar-axis]")], "レーダーの軸の名前"))
      if (rd.querySelectorAll("[data-radar-series]").length !== rd.querySelectorAll("[data-figure-legend] > span").length) bad.push("レーダーの面の数が凡例の系列の数と合わない")
    }
    // パケット図: フィールドの名前は箱からはみ出さない(縦書きにしても全部の字が出る)、箱の幅がビット数に比例する
    for (const pk of art.querySelectorAll('[data-figure="packet"]')) {
      const fields = [...pk.querySelectorAll("[data-packet-field]")]
      for (const f of fields) if (f.scrollWidth > f.clientWidth + 1 || f.scrollHeight > f.clientHeight + 1) bad.push(`パケット図の「${f.dataset.packetField}」の名前が箱からはみ出す`)
      const per = fields.map((f) => { const [a, b] = f.dataset.bits.split("-").map(Number); return box(f).width / (b - a + 1) })
      if (!flat(per, 0.08)) bad.push(`パケット図の箱の幅がビット数に比例しない(${per.map((x) => x.toFixed(1)).join(", ")})`)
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
    // マインドマップ・WBS: 箱どうしが重ならない。マインドマップの線は、中心以外の箱の数だけある
    for (const m of art.querySelectorAll('[data-figure="mindmap"]')) {
      const nodes = [...m.querySelectorAll("[data-mind-node]")]
      bad.push(...pairs(nodes, "マインドマップの箱"))
      if (m.querySelectorAll("[data-mind-edge]").length !== nodes.length - 1) bad.push(`マインドマップの線が箱の数に合わない(線 ${m.querySelectorAll("[data-mind-edge]").length}・箱 ${nodes.length})`)
      const root = box(m.querySelector('[data-mind-id="root"]'))
      if (!nodes.some((n) => box(n).right < root.left) || !nodes.some((n) => box(n).left > root.right)) bad.push("マインドマップの枝が中心の左右に広がらない")
      // 左の枝も、箱の中の字は左揃え(折り返した行の頭が揃う)
      for (const n of nodes) if (n.dataset.mindId !== "root" && getComputedStyle(n).textAlign !== "left") bad.push(`マインドマップの「${n.textContent}」の字が左揃えでない`)
    }
    for (const w of art.querySelectorAll('[data-figure="wbs"]')) {
      const nodes = [...w.querySelectorAll("[data-wbs-node]")]
      bad.push(...pairs(nodes, "WBS の箱"))
      if (!nodes.some((n) => n.dataset.wbsNode === "2.3")) bad.push("WBS に番号 2.3 の作業がない")
    }
    return bad
  })
  for (const m of r) fail(m)

  // 指を置くと値が出る: 割合の区切り・サンキーの帯・レーダーの軸・象限図の点・ツリーマップの区画・パケット図のフィールド
  for (const [sel, want] of [
    ['[data-figure="pie"] [data-pie-slice="計算"]', "380万円"],
    ['[data-figure="sankey"] [data-sankey-link="売上→原価"]', "420万円"],
    ['[data-figure="quadrant"] [data-quadrant-point="ダークモード"]', "工数: 0.45"],
    ['[data-figure="treemap"] [data-treemap-leaf="本番/計算"]', "本番 / 計算"],
    ['[data-figure="packet"] [data-packet-field="宛先ポート"]', "16 ビット"],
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

  // 図の中の文字は検索で引ける(象限の名前・パケットのフィールド・マインドマップの枝・サンキーの節)
  if (width === 1280) {
    const key = process.platform === "darwin" ? "Meta+k" : "Control+k"
    for (const w of ["計画してやる", "シーケンス番号", "再試行で二重に払わせない", "決済の手数料"]) {
      await page.keyboard.press(key)
      await page.locator("[cmdk-input]").fill(w)
      const found = await until(() => page.evaluate(() => document.querySelectorAll("[cmdk-item][data-value^='txt:']").length > 0), 2000)
      if (!found) fail(`図の中の「${w}」を検索しても見つからない`)
      await page.keyboard.press("Escape")
    }
  }
  await ctx?.close()
}
