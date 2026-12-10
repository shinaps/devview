// API・データ・量のグラフ・計画の表・変更(差分・変更前後)の描かれ方の確かめ。smoke.mjs から呼ぶ。
// 部品カタログの見本(節の見出し h4 の id がカタログのキー)と、極端なデータの材料(scripts/fixtures/data-extreme)で見る

/** カタログの節(h4#key)から次の見出しまでの要素。ブラウザの中で動かす */
const SECTION = `(key) => {
  const h = document.getElementById(key)
  const out = []
  for (let e = h?.nextElementSibling; e && !/^H[34]$/.test(e.tagName); e = e.nextElementSibling) out.push(e)
  return out
}`

/** 部品カタログ(catalog.html)を開いたページで確かめる */
export async function checkDataParts({ failures, until }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  await page.evaluate(`window.__section = ${SECTION}`)
  await page.evaluate(() => document.fonts.ready)

  // 差分の見出しの行番号が指す行: 足した行・消した行なら、行の地と行番号の色は区分のまま(灰の地で上書きしない)。折り返す表示と折り返さない表示の両方
  const here = () =>
    page.evaluate(() => {
      const out = []
      let n = 0
      for (const f of window.__section("diff").flatMap((e) => [...e.querySelectorAll("[data-split-diff]")])) {
        for (const at of f.querySelectorAll("[data-at-line]")) {
          const kind = at.dataset.line
          if (kind === " ") continue
          n++
          const other = [...f.querySelectorAll(`[data-line="${kind}"]:not([data-at-line])`)][0]
          const bg = (e) => getComputedStyle(e).backgroundColor
          const num = (e) => getComputedStyle(e.previousElementSibling).color
          if (!other) continue
          if (bg(at) !== bg(other)) out.push(`指す行の地が区分の地と違う(${kind} ${bg(at)} / ${bg(other)})`)
          if (num(at) !== num(other)) out.push(`指す行の行番号の色が区分の色と違う(${kind} ${num(at)} / ${num(other)})`)
          if (getComputedStyle(at.previousElementSibling).fontWeight < 700) out.push("指す行の行番号が太くない")
        }
      }
      return { out, n }
    })
  const wrapped = await here()
  if (!wrapped.n) fail("差分の節に、足した行か消した行を指す見出しの行番号がない(確かめられない)")
  for (const m of wrapped.out) fail(`差分(折り返す): ${m}`)
  const toggles = page.locator('#diff ~ * [data-diff-wrap]')
  for (let i = 0; i < (await toggles.count()); i++) await toggles.nth(i).click()
  for (const m of (await here()).out) fail(`差分(折り返さない): ${m}`)
  for (let i = 0; i < (await toggles.count()); i++) await toggles.nth(i).click()
}

/** API・テーブルのカードの見出し: 照合は違うもの(設計と違う・未実装)だけ、並べた API で同じ認証の方式は並びの頭に1回 */
export async function checkCardHeads({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const keys = ["api-2", "apierror-headers", "apidiff", "event", "table", "tableindexes"]
    const cards = keys.flatMap((k) => window.__section(k).flatMap((e) => [...e.querySelectorAll("[data-ref]")].filter((c) => c.querySelector(":scope > [data-slot=card-head], :scope > div")))).filter((c) => !c.parentElement.closest("[data-ref]"))
    const heads = cards.map((c) => c.firstElementChild)
    const groups = window.__section("api-2").map((e) => ({ cards: e.querySelectorAll("[data-ref]:has([data-auth]), [data-ref]").length, auth: e.querySelectorAll("[data-auth]").length, shared: e.querySelectorAll("[data-shared-auth]").length })).filter((g) => g.cards > 1)
    return {
      ok: heads.filter((h) => h.querySelector('[data-review="ok"]')).map((h) => h.closest("[data-ref]").dataset.ref),
      issues: heads.filter((h) => h.querySelector('[data-review="diff"], [data-review="missing"]')).length,
      groups,
    }
  })
  if (r.ok.length) fail(`API・テーブルのカードの見出しに「設計どおり」が出る(${r.ok.join(", ")})`)
  if (!r.issues) fail("API・テーブルのカードの見出しに「設計と違う」「未実装」が1つもない(確かめられない)")
  for (const g of r.groups) if (g.auth || g.shared !== 1) fail(`並べた API で同じ認証の方式が、頭に1回ではなくカードごとに出る(カード ${g.auth} 枚・頭 ${g.shared} 回)`)
}
