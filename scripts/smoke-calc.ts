// 試算(```calc)と数式(```math・文の中の $…$)の確かめ。smoke.ts から呼ぶ。
// 読み方・計算・check は schema で、描かれ方(前提を変えると結果が変わり戻せる・指を置いても行の明るさが変わらない・試算の字が同じ大きさ・割り算が ÷ の1行・
// 細い列でもはみ出さない・数式が MathML で組まれる・
// 値段の $ が式にならない・長い式はその式だけ横に送る・ライトとダークで片側の縁取りと影がない・画像と HTML に描かれる)は publish した HTML で確かめる
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { calcValue, evalCalc, inlineMaths, parseDoc, validate } from "../packages/schema/src/index.ts"

/** 設計文書(D1 の容量)の試算を書き直したもの。結果は元の文書で手で計算していた数と同じになる */
const D1 = `\`\`\`calc
DAU = 10万人 | 実測
WAU倍率 = 2倍 | 未実測
投稿率 = 10%・50% | 仮定
週の投稿頻度 = 1件 | 仮定
1件あたり容量 = 5.72 KB | 実測
観測容量 = 304 MB | 実測
仮枠 = 1 GB | 仮定
見直す容量 = 8 GB | 仮定
写真の枚数 = 2.68枚 | 実測
写真1枚の容量 = 1 MB | 仮定
1日の要求 = 15要求 | 未実測
ピーク倍率 = 12倍 | 仮定
初期容量 = 観測容量 + 仮枠 | GB
週の投稿数 = DAU × WAU倍率 × 投稿率 × 週の投稿頻度 | 件
年の投稿数 = 週の投稿数 × 52 | 件 | 52週で数える
8GBまでの週 = (見直す容量 − 初期容量) ÷ (週の投稿数 × 1件あたり容量) | 週
1年後のD1 = 初期容量 + 年の投稿数 × 1件あたり容量 | GB
R2の年増分 = 年の投稿数 × 写真の枚数 × 写真1枚の容量 | TB
検索・一覧のピーク = DAU × 1日の要求 ÷ 86400 × ピーク倍率 | 要求/秒
\`\`\``

const MATH = `二次方程式 $ax^2 + bx + c = 0$ の解は次の式です。料金は $320 と $450、幅は $5-$10 のままです。

\`\`\`math
x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a} \\tag{1}

A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}

|x| = \\begin{cases} x & (x \\ge 0) \\\\ -x & (x < 0) \\end{cases}

\\begin{aligned} (a + b)^2 &= a^2 + 2ab + b^2 \\\\ a^2 - b^2 &= (a + b)(a - b) \\end{aligned}

f(x) = a_0 + a_1 x + a_2 x^2 + a_3 x^3 + a_4 x^4 + a_5 x^5 + a_6 x^6 + a_7 x^7 + a_8 x^8 + a_9 x^9 + a_{10} x^{10} + a_{11} x^{11} + a_{12} x^{12} + a_{13} x^{13} + a_{14} x^{14} + a_{15} x^{15} + a_{16} x^{16}
\`\`\``

export function calcSchemaChecks(fail) {
  const run = (doc) => validate({ feature: { id: "x", title: "x" }, doc })
  const said = (doc) => [...run(doc).errors, ...run(doc).warnings].map((w) => w.message).join(" / ")
  if (said(D1)) fail(`正しい試算を check が知らせる(${said(D1)})`)
  if (said(MATH)) fail(`正しい数式を check が知らせる(${said(MATH)})`)
  const b = parseDoc(D1)[0]
  if (b.type !== "figure" || b.figure.kind !== "calc") return fail("```calc が試算として読まれない")
  const c = b.figure.calc
  const unit = new Map(c.lines.map((x) => [x.name, x.unit]))
  const shown = (vals, name) =>
    vals
      .get(name)
      .map((v) => calcValue(v, unit.get(name)))
      .join(" / ")
  // 計算が正しい: 元の文書で手で計算していた数(投稿率 10% / 50%)
  const base = evalCalc(c).values
  const want = {
    週の投稿数: "2万件 / 10万件",
    年の投稿数: "104万件 / 520万件",
    "8GBまでの週": "58.5週 / 11.7週",
    "1年後のD1": "7.25 GB / 31 GB",
    R2の年増分: "2.79 TB / 13.9 TB",
    "検索・一覧のピーク": "208要求/秒 / 208要求/秒",
  }
  for (const [k, v] of Object.entries(want)) if (shown(base, k) !== v) fail(`試算の「${k}」が ${shown(base, k)}(${v} のはず)`)
  // 丸めずに計算する(出すときだけ丸める)
  if (Math.abs(base.get("1年後のD1")[0] - 7.2528e9) > 1) fail(`試算の計算が途中で丸められている(${base.get("1年後のD1")[0]})`)
  // 前提を変えると結果が変わり、戻すと元に戻る
  const doubled = evalCalc(c, new Map([["WAU倍率", [4]]])).values
  if (shown(doubled, "週の投稿数") !== "4万件 / 20万件") fail(`WAU倍率を倍にしても週の投稿数が倍にならない(${shown(doubled, "週の投稿数")})`)
  if (shown(evalCalc(c).values, "週の投稿数") !== want.週の投稿数) fail("前提の上書きをやめても結果が元に戻らない")
  // 書き間違い
  const bad: [string, string, boolean?][] = [
    ["```calc\nA = 1件 | 実測\n```", "結果を求める式", true],
    ["```calc\nA = 1件 | 実測\nB = A + C | 件\n```", "「C」は、前提にも式にもありません", true],
    ["```calc\nA = 1件 | 実測\nB = C + A | 件\nC = B × 2 | 件\n```", "輪になっています", true],
    ["```calc\nA = 1件 | 実測\nB = A × 2\n```", "単位がありません", true],
    ["```calc\nA = 1 | 実測\nB = A × 2 | 件\n```", "単位がありません", true],
    ["```calc\nA = 1件\nB = A × 2 | 件\n```", "出どころ", true],
    ["```calc\nA = 2 KB | 実測\nB = 3件 | 実測\nC = A + B | KB\n```", "バイトの単位", false],
    ["```calc\nA = 1件 | 実測\nB = A × 2 | GB\n```", "合いません", false],
    ["```calc\nA = 1件・2件 | 仮定\nB = 3件・4件 | 仮定\nC = A + B | 件\n```", "1つだけ", true],
    ["```calc\nA = 1件 | 実測\nB = 2件 | 実測\nC = A × 2 | 件\n```", "どの式にも使われていません", false],
    ["```calc\nWAU / DAU = 2倍 | 仮定\n```", "空白・演算子", true],
    ["```calc\nA = 1件 | 実測\nB = sqrt(A) | 件\n```", "min・max", true],
    ["```math\n\\frac{1}{\n```", "数式が読めません", true],
    ["式 $\\frac{1}{$ を書く", "が読めません", false],
  ]
  for (const [d, w, error] of bad) {
    const r = run(d)
    const list = error ? r.errors : r.warnings
    if (!list.some((x) => x.message.includes(w))) fail(`書き間違い ${JSON.stringify(d)} を check が${error ? "エラー" : "注意"}の「${w}」で知らせない(${said(d) || "知らせない"})`)
  }
  // 値段の $ は式にならない。式の $…$ は式になる
  const found = inlineMaths("$320 と $450、$5-$10、US$5 and US$6、$5 and x$ と $x^2$ と $2^{10}$").map((m) => m.tex)
  if (found.join() !== "x^2,2^{10}") fail(`文の中の式の見分けが違う(${found.join(" / ")})`)
}

/** publish した HTML で、描かれ方を確かめる */
export async function checkCalc({ browser, dir, failures, until, cliAny }) {
  const fail = (m) => failures.push(`[試算と数式] ${m}`)
  const md = join(dir, "calc-math.md")
  writeFileSync(md, `# 試算と数式\n\n## 試算\n\n${D1}\n\n## 数式\n\n${MATH}\n`)
  const html = join(dir, "calc-math.html")
  const pub = await cliAny(["publish", md, "-o", html])
  if (pub.code || !existsSync(html)) return fail(`試算と数式の文書を publish できない(${pub.out.slice(0, 200)})`)
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e)))
    await page.goto("file://" + html)
    const calc = page.locator('main article [data-figure="calc"]')
    if (!(await until(async () => (await calc.count()) === 1, 8000))) {
      fail(`${scheme}: HTML に試算が描かれない`)
      await ctx.close()
      continue
    }
    const result = (name, i = 0) => calc.locator(`[data-calc-result="${name}"]`).nth(i).innerText()
    if ((await result("週の投稿数")) !== "2万件" || (await result("週の投稿数", 1)) !== "10万件") fail(`${scheme}: 試算の結果が場合ごとの列に出ない(${await result("週の投稿数")})`)
    const formula = calc.locator("[data-calc-filled]").first()
    if (await formula.isVisible()) fail("試算の初期表示で式が結果に混ざる")
    await calc.locator("[data-calc-toggle]").click()
    if (!(await formula.isVisible())) fail("計算式を表示しても値を入れた式が出ない")
    // 式は本文の字の1行で組み、割り算は分数に積まず ÷、掛け算は ×(分数は行の高さを式ごとにばらつかせる)
    const typeset = await calc.evaluate((e) => ({
      stacked: e.querySelectorAll("math, mfrac").length,
      div: e.querySelector('[data-calc-row="8GBまでの週"]')?.textContent.replace(/\s+/g, " ").includes("(見直す容量 − 初期容量) ÷ (週の投稿数 × 1件あたり容量)"),
      times: e.textContent.includes("×"),
      filled: e.querySelector('[data-calc-row="週の投稿数"] [data-calc-filled]')?.textContent.replace(/\s+/g, ""),
      // 字はどれも同じ大きさ(出どころの札だけは、どの部品でも札の大きさ)。名前・結果は太さ、値を入れた形・メモは色で分ける
      sizes: [
        ...new Set(
          [...e.querySelectorAll("*")]
            .filter((x) => !x.closest("[data-calc-source]") && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
            .map((x) => getComputedStyle(x).fontSize),
        ),
      ],
      note: !!e.querySelector('[data-calc-row="年の投稿数"] [data-calc-note]'),
    }))
    if (typeset.stacked || !typeset.div || !typeset.times) fail(`${scheme}: 試算の式が ÷・× の1行で組まれない(${JSON.stringify(typeset)})`)
    if (typeset.sizes.length !== 1) fail(`${scheme}: 試算の字の大きさがそろわない(${typeset.sizes.join(" / ")})`)
    if (!typeset.note) fail(`${scheme}: 式のメモが出ない`)
    if (typeset.filled !== "=10万人×2倍×10%×1件") fail(`${scheme}: 値を入れた形が違う(${typeset.filled})`)
    if (scheme === "light") {
      // 前提を変えると結果が全部計算し直され、元の値が添えられ、戻すと元に戻る
      await calc.locator('[data-calc-row="DAU"] [data-calc-value]').click()
      await calc.locator("[data-calc-input]").fill("20万")
      await calc.locator("[data-calc-input]").press("Enter")
      if (!(await until(async () => (await result("週の投稿数")) === "4万件", 3000))) fail(`DAU を 20万 にしても週の投稿数が 4万件 にならない(${await result("週の投稿数")})`)
      if ((await result("年の投稿数")) !== "208万件") fail(`DAU を変えても、その先の年の投稿数が計算し直されない(${await result("年の投稿数")})`)
      if (!(await calc.locator('[data-calc-row="週の投稿数"] [data-calc-was]').first().innerText()).includes("2万件")) fail("前提を変えた結果に元の値が添えられない")
      await calc.locator('[data-calc-row="DAU"] [data-calc-reset]').click()
      if (!(await until(async () => (await result("週の投稿数")) === "2万件", 3000)) || (await calc.locator("[data-calc-was]").count())) fail("前提を元に戻しても結果が戻らない")
      // 読めない値は確定しない
      await calc.locator('[data-calc-row="DAU"] [data-calc-value]').click()
      await calc.locator("[data-calc-input]").fill("たくさん")
      await calc.locator("[data-calc-input]").press("Enter")
      if ((await calc.locator("[data-calc-input][aria-invalid]").count()) !== 1) fail("読めない前提の値を打っても、誤りの印が出ない")
      await calc.locator("[data-calc-input]").press("Escape")
      // 列の見出しを押すと、値を入れた形がその場合になる
      await calc.locator('[data-calc-case="1"]').click()
      const filled = (await calc.locator('[data-calc-row="週の投稿数"] [data-calc-filled]').innerText()).replace(/\s+/g, "")
      if (!filled.includes("50%")) fail(`場合の列を選んでも、値を入れた形がその場合にならない(${filled})`)
      // 行に指を置いても、どの行の明るさも変わらない(関わりは式の中の名前で読む。明暗が動くとちらつく)
      const looks = () =>
        calc.evaluate((e) =>
          [...e.querySelectorAll("[data-calc-row], [data-calc-row] *")].map((r) => `${getComputedStyle(r).opacity} ${getComputedStyle(r).backgroundColor}`).join(),
        )
      const still = await looks()
      await calc.locator('[data-calc-row="検索・一覧のピーク"]').hover()
      await page.waitForTimeout(300)
      if ((await looks()) !== still) fail("試算の行に指を置くと、行の明るさか地の色が変わる")
      await page.mouse.move(0, 0)
    }
    // 本文の列が細くても、試算は列からはみ出さず、名前と結果が同じ行に残る
    await page.setViewportSize({ width: 390, height: 900 })
    const narrow = await until(
      async () =>
        calc.evaluate((e) => {
          const row = e.querySelector('[data-calc-row="1年後のD1"]')
          const name = row.firstElementChild.getBoundingClientRect(),
            res = row.querySelector("[data-calc-result]").getBoundingClientRect()
          return (
            e.scrollWidth <= e.clientWidth + 1 &&
            e.getBoundingClientRect().right <= document.querySelector("main article").getBoundingClientRect().right + 1 &&
            Math.abs(name.top - res.top) < 8
          )
        }),
      3000,
    )
    if (!narrow) fail(`${scheme}: 本文の列が細いと、試算がはみ出すか、名前と結果が別の行になる`)
    await page.setViewportSize({ width: 1440, height: 900 })
    // 数式: MathML で組まれ、行列・場合分け・揃え・番号が描かれ、文の中の式も式になり、値段の $ は文字のまま
    const m = await page.evaluate(() => {
      const art = document.querySelector("main article")
      const block = art.querySelector('[data-figure="math"]')
      const items = [...(block?.querySelectorAll("[data-math-item]") ?? [])]
      const col = art.getBoundingClientRect()
      const long = items.at(-1)
      return {
        vertical: items.some((x) => x.parentElement.scrollHeight > x.parentElement.clientHeight),
        items: items.length,
        maths: items.filter((x) => x.querySelector("math")).length,
        frac: !!block?.querySelector("mfrac msqrt"),
        tag: block?.querySelector("[data-math-tag]")?.textContent === "(1)",
        tagRight: (() => {
          const t = block?.querySelector("[data-math-tag]")
          return t ? col.right - t.getBoundingClientRect().right < 40 : false
        })(),
        matrix: !!block?.querySelector("mtable"),
        inline: art.querySelectorAll("[data-inline-math] math").length,
        price: art.textContent.includes("$320 と $450") && art.textContent.includes("$5-$10"),
        // 長い式はその式の枠だけが横に送れ、本文の列からはみ出さない
        longScroll: long ? long.parentElement.scrollWidth > long.parentElement.clientWidth + 10 : false,
        longFits: long ? long.parentElement.getBoundingClientRect().right <= col.right + 1 : false,
        // ライトでもダークでも、文字と地の色がはっきり違う
        ink: getComputedStyle(block).color,
      }
    })
    if (m.items !== 5 || m.maths !== 5) fail(`${scheme}: 数式が5つとも MathML で描かれない(${m.maths}/${m.items})`)
    if (!m.frac || !m.tag || !m.matrix) fail(`${scheme}: 解の公式の分数と根号・番号・行列が描かれない(${JSON.stringify(m)})`)
    if (!m.tagRight) fail(`${scheme}: \\tag の番号が式の右端に出ない`)
    if (m.inline !== 1) fail(`${scheme}: 文の中の式が式にならないか、値段の $ が式になる(${m.inline} 個)`)
    if (!m.price) fail(`${scheme}: 値段の $ が文字のまま残らない`)
    if (m.vertical) fail(`${scheme}: 数式の横送りの枠に縦スクロールが出る`)
    if (!m.longScroll || !m.longFits) fail(`${scheme}: 長い式が、その式だけ横に送れる形にならない(${JSON.stringify(m)})`)
    // 片側だけの色の縁取りと影がない(smoke の layout と同じ見方を、試算と数式の中で)
    const decorated = await page.evaluate(() => {
      const out = []
      for (const e of document.querySelectorAll(
        'main article [data-figure="calc"], main article [data-figure="calc"] *, main article [data-figure="math"] *, main article [data-inline-math] *',
      )) {
        const s = getComputedStyle(e)
        const l = parseFloat(s.borderLeftWidth),
          r = parseFloat(s.borderRightWidth),
          t = parseFloat(s.borderTopWidth),
          b = parseFloat(s.borderBottomWidth)
        const one = [l, r, t, b].filter((x) => x > 0).length
        // 区切りの線(試算の前提と式の間の上の線)は、線の色(line)の構造の線なので、線の色でない片側の縁だけを数える
        const probe = document.createElement("i")
        document.body.append(probe)
        probe.style.color = "var(--color-line)"
        const line = getComputedStyle(probe).color
        probe.remove()
        const colors = [s.borderLeftColor, s.borderRightColor, s.borderTopColor, s.borderBottomColor]
        if (one > 0 && one < 4 && !(l === 0 && r === 0 && b === 0 && colors[2] === line)) out.push(`縁 ${e.tagName}`)
        if (s.boxShadow !== "none" || s.filter.includes("drop-shadow") || s.textShadow !== "none") out.push(`影 ${e.tagName}`)
      }
      return out
    })
    if (decorated.length) fail(`${scheme}: 試算・数式に片側だけの縁取りか影がある(${[...new Set(decorated)].slice(0, 6).join(" / ")})`)
    if (errors.length) fail(`${scheme}: 描く間にエラー(${errors.join(" | ")})`)
    await ctx.close()
  }
}
