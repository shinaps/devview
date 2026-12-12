// API・データ・量のグラフ・計画の表・変更(差分・変更前後)の描かれ方の確かめ。smoke.ts から呼ぶ。
// 部品カタログの見本(節の見出し h4 の id がカタログのキー)と、極端なデータの材料(scripts/fixtures/data-extreme)で見る

/** カタログの節(h4#key)から次の見出しまでの要素。ブラウザの中で動かす */
const SECTION = `(key) => {
  const h = document.getElementById(key)
  // 節がなければ黙って空にせず落とす(キーを変えたときに、確かめが何も見ないまま通らないように)
  if (!h) throw new Error("部品カタログの節 #" + key + " がありません")
  const out = []
  for (let e = h?.nextElementSibling; e && !/^H[34]$/.test(e.tagName); e = e.nextElementSibling) out.push(e)
  return out
}`

/** 部品カタログ(catalog.html)を開いたページで確かめる */
export async function checkDataParts({ failures, until }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  await page.evaluate(`window.__section = ${SECTION}`)
  await page.evaluate(() => document.fonts.ready)

  // 差分の見出しの行番号が指す行: 足した行・消した行なら、行の地と行番号の色は区分のまま(灰の地で上書きしない)。折り返さない表示(最初)と折り返す表示の両方
  const here = () =>
    page.evaluate(() => {
      const out = []
      let n = 0
      for (const f of window.__section("diff").flatMap((e) => [...e.querySelectorAll("[data-split-diff]")])) {
        for (const at of f.querySelectorAll("[data-at-line]")) {
          const kind = (at as HTMLElement).dataset.line
          if (kind === " ") continue
          n++
          const other = [...f.querySelectorAll(`[data-line="${kind}"]:not([data-at-line])`)][0]
          const bg = (e) => getComputedStyle(e).backgroundColor
          const num = (e) => getComputedStyle(e.previousElementSibling).color
          if (!other) continue
          if (bg(at) !== bg(other)) out.push(`指す行の地が区分の地と違う(${kind} ${bg(at)} / ${bg(other)})`)
          if (num(at) !== num(other)) out.push(`指す行の行番号の色が区分の色と違う(${kind} ${num(at)} / ${num(other)})`)
          if (Number(getComputedStyle(at.previousElementSibling).fontWeight) < 700) out.push("指す行の行番号が太くない")
        }
      }
      return { out, n }
    })
  const plain = await here()
  if (!plain.n) fail("差分の節に、足した行か消した行を指す見出しの行番号がない(確かめられない)")
  for (const m of plain.out) fail(`差分(折り返さない): ${m}`)
  // 折り返すかは画面の差分で1つの値なので、ボタンは1つだけ押す(全部押すと押した数だけ行き来する)。表示が変わったのを見てから確かめる
  const flip = async (want) => {
    await page.locator("#diff ~ * [data-diff-wrap]").first().click()
    const done = () =>
      page.evaluate(
        (want) =>
          window
            .__section("diff")
            .flatMap((e) => [...e.querySelectorAll("[data-diff-hunk]")])
            .every((h) => h.matches("[data-wrapped]") === want),
        want,
      )
    if (!(await until(done, 2000))) fail(`差分の「折り返す」を押しても、${want ? "折り返す" : "折り返さない"}表示にならない`)
  }
  await flip(true)
  for (const m of (await here()).out) fail(`差分(折り返す): ${m}`)
  await flip(false)
}

/** API・テーブルのカードの見出し: 照合は違うもの(設計と違う・未実装)だけ、並べた API で同じ認証の方式は並びの頭に1回 */
export async function checkCardHeads({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const keys = ["api-2", "table"]
    const cards = keys
      .flatMap((k) => window.__section(k).flatMap((e) => [...e.querySelectorAll("[data-ref]")].filter((c) => c.querySelector(":scope > [data-slot=card-head], :scope > div"))))
      .filter((c) => !c.parentElement.closest("[data-ref]"))
    const heads = cards.map((c) => c.firstElementChild)
    const groups = window
      .__section("api-2")
      .map((e) => ({
        cards: e.querySelectorAll("[data-ref]:has([data-auth]), [data-ref]").length,
        auth: e.querySelectorAll("[data-auth]").length,
        shared: e.querySelectorAll("[data-shared-auth]").length,
      }))
      .filter((g) => g.cards > 1)
    return {
      ok: heads.filter((h) => h.querySelector('[data-review="ok"]')).map((h) => (h.closest("[data-ref]") as HTMLElement).dataset.ref),
      issues: heads.filter((h) => h.querySelector('[data-review="diff"], [data-review="missing"]')).length,
      groups,
    }
  })
  if (r.ok.length) fail(`API・テーブルのカードの見出しに「設計どおり」が出る(${r.ok.join(", ")})`)
  if (!r.issues) fail("API・テーブルのカードの見出しに「設計と違う」「未実装」が1つもない(確かめられない)")
  for (const g of r.groups) if (g.auth || g.shared !== 1) fail(`並べた API で同じ認証の方式が、頭に1回ではなくカードごとに出る(カード ${g.auth} 枚・頭 ${g.shared} 回)`)
}

/**
 * 項目・列の表(API・テーブルのカード): 名前と型は途中で折れない(識別子の途中・「前 → 今」の矢印の前で折らない)。
 * 説明の列は 14rem 以上か、説明を名前の下の行に回している。root は表を探す範囲(既定はカタログの API・データの節)
 */
export const fieldTableIssues = (root) => {
  const out = []
  const lines = (el) => new Set([...el.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size
  const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const tables = (root ? [root] : ["api-2", "table"].flatMap((k) => window.__section(k))).flatMap((e) => [...e.querySelectorAll("[data-ref] [data-slot=table-container]")])
  for (const t of tables) {
    const where = t.closest("[data-ref]")?.dataset.ref ?? ""
    for (const tr of t.querySelectorAll("tr")) {
      const [name, type] = tr.querySelectorAll("td")
      const id = name?.querySelector("code")
      if (id && lines(id) > 1) out.push(`${where}: 名前が途中で折れる(${id.textContent})`)
      const rn = name?.querySelector("[data-renamed-from]")
      if (rn && id && Math.abs(rn.getBoundingClientRect().top - id.getBoundingClientRect().top) > 4 && !t.closest("[data-stacked]"))
        out.push(`${where}: 前の名前と今の名前が別の行に分かれる(${id.textContent})`)
      for (const w of type?.querySelectorAll("[data-was]") ?? []) {
        const [a, b] = [...w.children].map((c) => c.getBoundingClientRect())
        // 縦に積んだ表で、前と今を並べると行の幅に入らない長い型(Record<…> など)だけは、矢印の所で2行に分けてよい
        const fits = !t.closest("[data-stacked]") || (a && b && a.width + b.width + 24 < tr.clientWidth)
        if (a && b && fits && b.top >= a.bottom - 2) out.push(`${where}: 型の「前 → 今」が折れる(${w.textContent})`)
      }
      for (const c of type?.querySelectorAll("code") ?? []) if (lines(c) > 1) out.push(`${where}: 型が途中で折れる(${c.textContent})`)
      const desc = tr.querySelector("td:last-child")
      if (!t.closest("[data-stacked]") && getComputedStyle(t.querySelector("tbody")).display === "grid" && desc && desc.getBoundingClientRect().width < 14 * remPx - 1)
        out.push(`${where}: 説明の列が 14rem より狭い(${Math.round(desc.getBoundingClientRect().width)}px)`)
    }
    if (t.scrollWidth > t.clientWidth + 1) out.push(`${where}: 表が横にはみ出す`)
  }
  return out
}

export async function checkFieldTables({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  if (!(await page.locator("[data-ref] [data-slot=table-container]").count())) fail("項目・列の表がない")
  await page.evaluate(`window.__fieldTableIssues = ${fieldTableIssues}`)
  for (const m of [...new Set(await page.evaluate(() => window.__fieldTableIssues()))]) fail(m)
}

/**
 * API の項目とテーブルの列は罫線の表: 列を並べる幅では、行の間に横線、列の間に縦線(どの行でも同じ位置に1本に通る)。
 * API は受け取る・返す・エラーをカードの端まで広げた1つの表に載せ、区切りごとに地の色の帯の行から始める(左の列の見出しが行の間に浮かないように)
 */
export async function checkRuledTables({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const out = []
    let ruled = 0
    let apiRuled = 0
    const cards = ["api-2", "table"].flatMap((k) => window.__section(k).flatMap((e) => [...e.querySelectorAll("[data-ref]")])).filter((c) => c.querySelector("[data-field-table]"))
    for (const c of cards) {
      const id = (c as HTMLElement).dataset.ref
      const api = id.startsWith("E-")
      const tables = c.querySelectorAll("[data-field-table]")
      if (api && tables.length !== 1) out.push(`${id}: 項目の表が ${tables.length} 個に分かれる(受け取る・返す・エラーを1つの表に載せる)`)
      const t = tables[0]
      if (api) {
        const cr = c.getBoundingClientRect()
        const tr = t.getBoundingClientRect()
        if (tr.left - cr.left > 2 || cr.right - tr.right > 2)
          out.push(`${id}: 項目の表がカードの端まで広がらない(左 ${Math.round(tr.left - cr.left)}px・右 ${Math.round(cr.right - tr.right)}px)`)
        for (const b of t.querySelectorAll("tbody")) {
          const head = b.querySelector("tr")
          if (!head?.matches("[data-section]")) out.push(`${id}: 区切りが帯の行から始まらない(${b.textContent.slice(0, 20)})`)
          else if (getComputedStyle(head.querySelector("td")).backgroundColor === "rgba(0, 0, 0, 0)") out.push(`${id}: 区切りの帯の行に地の色がない(${head.textContent})`)
        }
      }
      if (t.matches("[data-stacked]") || getComputedStyle(t.querySelector("tbody")).display !== "grid") continue
      ruled++
      if (api) apiRuled++
      const rows = [...t.querySelectorAll("tr:not([data-section])")]
      const all = [...t.querySelectorAll("tr")]
      const lefts = new Map()
      for (const row of rows) {
        const tds = [...row.querySelectorAll(":scope > td")]
        tds.forEach((td, i) => {
          if (!i) return
          if (parseFloat(getComputedStyle(td).borderLeftWidth) < 1) out.push(`${id}: 列の間に縦線がない(${i + 1} 列目 ${row.textContent.slice(0, 20)})`)
          ;(lefts.get(i) ?? lefts.set(i, new Set()).get(i)).add(Math.round(td.getBoundingClientRect().left))
        })
        if (row !== all.at(-1) && tds.some((td) => parseFloat(getComputedStyle(td).borderBottomWidth) < 1)) out.push(`${id}: 行の間に横線がない(${row.textContent.slice(0, 20)})`)
      }
      for (const [i, xs] of lefts) if (xs.size > 1) out.push(`${id}: ${i + 1} 列目の縦線が行ごとにずれる(${[...xs].join(", ")})`)
    }
    return { out, ruled, apiRuled, api: cards.filter((c) => (c as HTMLElement).dataset.ref.startsWith("E-")).length }
  })
  if (!r.api) fail("項目の表のある API のカードがない(罫線を確かめられない)")
  if (!r.apiRuled) fail("列を並べた API の項目の表がない(縦線を確かめられない)")
  if (!r.ruled) fail("列を並べた項目・列の表がない(縦線を確かめられない)")
  for (const m of [...new Set(r.out)]) fail(m)
}

/** 左右の比較の中のコード: 行末まで見える(横にはみ出さない)。枠の中の枠にしない(コードの外枠を付けない) */
export async function checkCompareCode({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() =>
    window
      .__section("compare")
      .flatMap((e) => [...e.querySelectorAll("[data-code]")])
      .map((c) => {
        const pre = c.querySelector("pre")
        const text = pre.textContent
        return { text: text.trim().split("\n").pop().slice(-30), over: pre.scrollWidth > pre.clientWidth + 1, border: parseFloat(getComputedStyle(c).borderTopWidth) }
      }),
  )
  if (!r.length) fail("比較の中のコードがない(確かめられない)")
  const inner = await page.evaluate(() => {
    const sec = window.__section("compare")
    return {
      stats: sec
        .flatMap((e) => [...e.querySelectorAll("[data-stat-tone], [data-stat-value]")])
        .map((v) => v.closest("[data-stat-row] > div"))
        .filter((d) => d && parseFloat(getComputedStyle(d).borderTopWidth) > 0).length,
      bullets: sec.flatMap((e) => [...e.querySelectorAll("[data-compare-rows] [data-row] > ul")]).filter((u) => getComputedStyle(u).listStyleType !== "none").length,
    }
  })
  if (inner.stats) fail(`比較の中の数のカードに枠が付く(枠の中の枠 ${inner.stats} 枚)`)
  if (inner.bullets) fail(`行の線で区切った比較の項目に、箇条書きの点も付く(${inner.bullets} か所)`)
  for (const c of r) {
    if (c.over) fail(`比較の中のコードの行末が切れる(…${c.text})`)
    if (c.border) fail(`比較の中のコードに外枠が付く(枠の中の枠。…${c.text})`)
  }
}

/**
 * API のエラーの行: 受け取る・返す項目と同じ表の列に載り(名前・説明の列の左端が項目の表とそろう)、足した・消したエラーにも区分の地が敷かれる。
 * 消したエラーの数字は赤くしない(削除の印はピルと取り消し線)。色の地の上の faint の文字は 4.5:1 を割らない
 */
export async function checkErrorRows({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const out = []
    const cards = ["api-2"].flatMap((k) => window.__section(k).flatMap((e) => [...e.querySelectorAll("[data-ref^='E-']")]))
    let rows = 0
    for (const c of cards) {
      const errs = [...c.querySelectorAll("[data-error]")]
      rows += errs.length
      const lefts = (sel) => new Set([...c.querySelectorAll(sel)].map((x) => Math.round(x.getBoundingClientRect().left)))
      for (const i of [1, 3])
        if (errs.length && lefts(`[data-fields] tr > td:nth-child(${i}), [data-error] > td:nth-child(${i})`).size > 1)
          out.push(`${(c as HTMLElement).dataset.ref}: エラーの行の${i === 1 ? "名前" : "説明"}の列が項目の表とそろわない`)
      for (const e of c.querySelectorAll("[data-error][data-change], [data-error-header][data-change]")) {
        const clear = (x) => !x || getComputedStyle(x).backgroundColor === "rgba(0, 0, 0, 0)"
        if (clear(e) && clear(e.querySelector("td"))) out.push(`${(c as HTMLElement).dataset.ref}: 区分のあるエラーの行に地の色がない(${e.textContent.slice(0, 20)})`)
        if ((e as HTMLElement).dataset.change === "removed" && e.matches("[data-error]")) {
          const code = e.querySelector("code") ?? e
          const err = getComputedStyle(document.documentElement).getPropertyValue("--color-err").trim()
          const probe = document.createElement("span")
          probe.style.color = err
          document.body.append(probe)
          const red = getComputedStyle(probe).color
          probe.remove()
          if (getComputedStyle(code).color === red) out.push(`${(c as HTMLElement).dataset.ref}: 消したエラーの数字が赤い(削除の赤と見分けられない)`)
        }
      }
      // 色の地の行の faint(任意・省略あり・NULL・→・└)は faint のままにしない
      const faint = getComputedStyle(document.documentElement).getPropertyValue("--color-faint").trim()
      const p = document.createElement("span")
      p.style.color = faint
      document.body.append(p)
      const faintRgb = getComputedStyle(p).color
      p.remove()
      for (const t of c.querySelectorAll("tr[data-change] .text-faint"))
        if (getComputedStyle(t).color === faintRgb) out.push(`${(c as HTMLElement).dataset.ref}: 色の地の行の faint の文字が薄いまま(${t.textContent})`)
    }
    return { out, rows }
  })
  if (!r.rows) fail("API のエラーの行がない(確かめられない)")
  for (const m of [...new Set(r.out)]) fail(m)
}

/** API のたどる部品の1行の流れは経路ごとに行を分ける。イベントのカードは同じ部品のチップを2回出さず、経路は左の列の見出しの右に並べる */
export async function checkRoutes({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const out = []
    let restarts = 0
    for (const c of window.__section("api-2").flatMap((e) => [...e.querySelectorAll("[data-chain]")])) {
      const kids = [...c.querySelectorAll("[data-chain-route]")]
      if (kids.length > 1) restarts++
      // 経路の行どうしは、折り返しの行の間より広く空く
      for (let i = 1; i < kids.length; i++)
        if (kids[i].getBoundingClientRect().top - kids[i - 1].getBoundingClientRect().bottom < 10)
          out.push(`${(c.closest("[data-ref]") as HTMLElement)?.dataset.ref}: 経路の行の間が詰まり、折り返しと見分けられない`)
    }
    for (const card of window
      .__section("api-2")
      .flatMap((e) => [...e.querySelectorAll("[data-ref^='E-']")])
      .filter((x) => x.querySelector("[data-event-route]"))) {
      const pub = (card.querySelector("[data-publisher]") as HTMLElement)?.dataset.publisher
      const inHead = [...card.firstElementChild.querySelectorAll("[data-copy]")].map((x) => (x as HTMLElement).dataset.copy)
      if (inHead.includes(pub)) out.push(`${(card as HTMLElement).dataset.ref}: 発行する部品のチップが見出しと経路の2回出る`)
      const head = card.querySelector("[data-event-route]").closest(".grid")?.firstElementChild?.textContent
      if (head !== "経路") out.push(`${(card as HTMLElement).dataset.ref}: イベントの経路に左の列の見出し「経路」がない(${head})`)
      if (/発行|受ける/.test(card.querySelector("[data-event-route]").textContent))
        out.push(`${(card as HTMLElement).dataset.ref}: 経路の矢印の間に「発行」「受ける」の見出しが挟まる`)
    }
    return { out, restarts }
  })
  if (!r.restarts) fail("始め直す経路のある API の1行の流れがない(確かめられない)")
  for (const m of r.out) fail(m)
}

/**
 * テーブルのカード: バケットにもテーブルと同じく置き場所の名前が出る。押すと移る外部キーの札は枠の形(点線の下線は説明だけの印)。
 * 分割・クラスタの要約の見出しは札にしない。消した索引は取り消し線を列の並びにだけ引く
 */
export async function checkTableCards({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const sec = ["table"].flatMap((k) => window.__section(k))
    const q = (sel) => sec.flatMap((e) => [...e.querySelectorAll(sel)])
    const removed = q("[data-index][data-change=removed]")
    return {
      bucket: q("[data-ref='uploads']").map((c) => c.firstElementChild.querySelector("[data-store]")?.textContent ?? ""),
      links: q("[data-key^='→'] button, button[data-key-link]").map((b) => ({
        line: [b, ...b.querySelectorAll("*")].some((x) => getComputedStyle(x).textDecorationLine.includes("underline")),
        border: parseFloat(getComputedStyle(b).borderTopWidth),
        text: b.textContent.trim(),
        lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)),
      })),
      layoutTags: q("[data-layout-key] [data-slot=badge]").length,
      layouts: q("[data-layout-key]").length,
      removed: removed.map((x) => ({
        tag: getComputedStyle(x.querySelector("[data-slot=badge] span, [data-slot=badge]")).textDecorationLine,
        name: x.querySelector("[data-index-name]") ? getComputedStyle(x.querySelector("[data-index-name]")).textDecorationLine : "none",
        cols: getComputedStyle(x.querySelector("[data-index-cols]")).textDecorationLine,
      })),
    }
  })
  if (!r.bucket.length || r.bucket.some((t) => !t)) fail(`バケットのカードの見出しに置き場所の名前が出ない(${r.bucket.join(" / ")})`)
  if (!r.links.length) fail("押すと移る外部キーの札がない(確かめられない)")
  for (const l of r.links) if (l.line || !l.border) fail(`押すと移る外部キーの札が、点線の下線か枠なしで出る(下線 ${l.line}・枠 ${l.border}px)`)
  // 外部キーは「FK 参照先」の1行で読む(「→」だけでは何を指す矢印か分からず、札の列の幅で矢印と参照先が2行に割れていた)
  for (const l of r.links) if (!l.text.startsWith("FK ") || l.lines > 1) fail(`外部キーの札が「FK 参照先」の1行で出ない(${l.text}・${l.lines}行)`)
  if (!r.layouts) fail("分割・クラスタの要約がない(確かめられない)")
  if (r.layoutTags) fail(`分割・クラスタの要約の見出しが、列のキーと同じ札の形で出る(${r.layoutTags} 個)`)
  if (!r.removed.length) fail("消した索引がない(確かめられない)")
  for (const x of r.removed)
    if (x.tag.includes("line-through") || x.name.includes("line-through") || !x.cols.includes("line-through"))
      fail(`消した索引の取り消し線が列の並びだけでない(札 ${x.tag}・名前 ${x.name}・列 ${x.cols})`)
}

/**
 * 折れ線グラフ: しきい値のラベルは描く所の右の外の列に、値を入れて出す。系列の名前は、凡例か線の右端の札のどちらか1つだけで全系列
 * (積み上げは合計も)に揃える(両方は出さない)。3本以上の折れ線と積み上げの面は、札が列に入るなら札にする。
 * 点の多い系列は印を付けない。範囲の網と信頼区間の縁は、データの線より目立たない
 */
export async function checkLineCharts({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  // full だけの組は checkDataParts を通らずにここへ来るので、節を引く関数もここで入れる
  await page.evaluate(`window.__section = ${SECTION}`)
  const r = await page.evaluate(() =>
    ["chart"]
      .flatMap((k) => window.__section(k))
      .flatMap((e) => [...e.querySelectorAll("figure[data-chart-series]")])
      .map((fig) => {
        const legend = fig.querySelector("[data-chart-legend]")?.textContent ?? ""
        const out = []
        const modes = []
        for (const panel of fig.querySelectorAll("[data-chart-panel]")) {
          const svg = panel.querySelector("svg")
          const plotR = Math.max(...[...svg.querySelectorAll("line.stroke-grid")].map((l) => l.getBoundingClientRect().right))
          for (const g of svg.querySelectorAll("[data-limit-label]")) {
            if (g.getBoundingClientRect().left < plotR) out.push(`しきい値のラベル「${g.textContent}」が描く所の中にある`)
            if (!/\d/.test(g.textContent)) out.push(`しきい値のラベル「${g.textContent}」に値がない`)
          }
          const lines = svg.querySelectorAll("[data-chart-line]").length
          const areas = svg.querySelectorAll("[data-chart-area]").length
          const ends = svg.querySelectorAll("[data-chart-end]").length
          const named = panel.querySelectorAll("[data-chart-legend] > span:not([data-chart-unit])").length
          // 名前を出す系列の数: 折れ線は線の数、積み上げは面と合計
          const want = lines + (areas ? areas + 1 : 0)
          if (named && ends) out.push(`系列の名前が凡例(${named})と右端の札(${ends})の両方に出る`)
          if (named !== want && ends !== want) out.push(`${want} 系列のうち、凡例に ${named}・右端の札に ${ends} しか名前がない`)
          if (want >= 3) modes.push(ends ? "ends" : "legend")
          for (const e of svg.querySelectorAll("[data-chart-end]")) if (e.getBoundingClientRect().left < plotR) out.push(`系列名「${e.textContent}」が描く所の中にある`)
          const pts = svg.querySelectorAll("[data-chart-hit]").length
          if (pts > 8 && svg.querySelector('[data-chart-mark=""]')) out.push(`点が ${pts} ある系列に、全部の点の印が付く`)
          for (const rg of svg.querySelectorAll("[data-chart-range]"))
            if (Number(rg.getAttribute("fill-opacity")) > 0.1) out.push(`範囲の網が濃い(${rg.getAttribute("fill-opacity")})`)
          for (const b of svg.querySelectorAll("[data-chart-band]"))
            if (Number(b.getAttribute("stroke-width")) > 0.75 || Number(b.getAttribute("stroke-opacity")) > 0.5) out.push("信頼区間の縁の線が太いか濃い")
        }
        return { legend, out, modes }
      }),
  )
  if (!r.length) fail("折れ線グラフがない(確かめられない)")
  if (!r.some((c) => c.modes.includes("ends"))) fail("系列の名前を右端の札で出したグラフがない(凡例と札のどちらか1つを確かめられない)")
  for (const c of r) for (const m of c.out) fail(`「${c.legend}」: ${m}`)
}

/** 円グラフの引き出し線: 平行に並ぶ線(縦どうし・横どうし)は 6px 以上離れる(詰まると、どの線がどの区切りか追えない) */
export async function checkPieLeaders({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const out = []
    let n = 0
    for (const svg of window.__section("pie").flatMap((e) => [...e.querySelectorAll('[data-figure="pie"] svg')])) {
      const segs = [...svg.querySelectorAll("[data-pie-leader]")].flatMap((pl) => {
        const pts = pl
          .getAttribute("points")
          .trim()
          .split(/\s+/)
          .map((q) => q.split(",").map(Number))
        return pts.slice(1).map((q, i) => ({ who: (pl as HTMLElement).dataset.pieLeader, a: pts[i], b: q }))
      })
      n += segs.length
      const len = (s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
      const horiz = segs.filter((s) => Math.abs(s.a[1] - s.b[1]) < 0.5 && len(s) > 1)
      const vert = segs.filter((s) => Math.abs(s.a[0] - s.b[0]) < 0.5 && len(s) > 1)
      const overlap = (a0, a1, b0, b1) => Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1)) > 1
      for (let i = 0; i < horiz.length; i++)
        for (let j = i + 1; j < horiz.length; j++) {
          const [p, q] = [horiz[i], horiz[j]]
          if (p.who !== q.who && overlap(p.a[0], p.b[0], q.a[0], q.b[0]) && Math.abs(p.a[1] - q.a[1]) < 5.9)
            out.push(`横の線「${p.who}」と「${q.who}」が ${Math.abs(p.a[1] - q.a[1]).toFixed(1)}px しか離れない`)
        }
      for (let i = 0; i < vert.length; i++)
        for (let j = i + 1; j < vert.length; j++) {
          const [p, q] = [vert[i], vert[j]]
          if (p.who !== q.who && overlap(p.a[1], p.b[1], q.a[1], q.b[1]) && Math.abs(p.a[0] - q.a[0]) < 5.9)
            out.push(`縦の線「${p.who}」と「${q.who}」が ${Math.abs(p.a[0] - q.a[0]).toFixed(1)}px しか離れない`)
        }
    }
    return { out, n }
  })
  if (!r.n) fail("円グラフの引き出し線がない(確かめられない)")
  for (const m of r.out) fail(`円グラフの引き出し線: ${m}`)
}

/** グラフの頭は、1系列・分けたグラフ・増減の内訳でも「単位 X」と系列名の同じ形(単位を系列名の括弧に残さない) */
export async function checkChartHeads({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const heads = await page.evaluate(() =>
    ["chart"]
      .flatMap((k) => window.__section(k))
      .flatMap((e) => [...e.querySelectorAll("[data-chart-legend]")])
      .map((l) => ({ text: l.textContent, unit: !!l.querySelector("[data-chart-unit]") })),
  )
  if (!heads.length) fail("グラフの頭がない(確かめられない)")
  for (const h of heads) {
    if (!h.unit) fail(`グラフの頭「${h.text}」に「単位」がない`)
    else if (/[((][^))]*[))]$/.test(h.text.replace(/[((]見込み[))]/g, ""))) fail(`グラフの頭「${h.text}」の系列名に単位の括弧が残る`)
  }
}

/**
 * 極端なデータ(scripts/fixtures/data-extreme): 48字の名前・長い改名・長い型・30行の API と、長い列の多いテーブルが、
 * 広い画面でも狭い画面でも、列からはみ出さず、識別子を語の途中で折らない
 */
export async function checkExtremeData({ browser, base, failures }) {
  for (const width of [1280, 800, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    await page.goto(base + "data-extreme.html")
    await page.locator("main article [data-ref]").first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    const r = await page.locator("main article").first().evaluate(fieldTableIssues)
    const wide = await page.evaluate(() => {
      const a = document.querySelector("main article").getBoundingClientRect()
      return [...document.querySelectorAll("main article [data-ref] code, main article [data-ref] del")]
        .filter((e) => e.getBoundingClientRect().right > a.right + 1)
        .map((e) => e.textContent)
    })
    for (const m of r) failures.push(`[極端なデータ ${width}] ${m}`)
    if (wide.length) failures.push(`[極端なデータ ${width}] 識別子が本文の列からはみ出す(${wide.slice(0, 3).join(", ")})`)
    await ctx.close()
  }
}

/** 段階の表などのセル: 数と単位(「0件」「1%」「30日」)の間で折らない(どの数も折れない塊に入っていて、1行に収まる) */
export async function checkNumUnits({ failures }, page) {
  const fail = (m) => failures.push(`[データ ${page.viewportSize().width}] ${m}`)
  const r = await page.evaluate(() => {
    const out = []
    let n = 0
    for (const td of window.__section("md-table").flatMap((e) => [...e.querySelectorAll("td")])) {
      const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT)
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const keep = t.parentElement.closest("[data-num-unit]")
        for (const m of t.textContent.matchAll(/\d[\d,.]*(?:%|[一-鿿々]{1,2})/g)) {
          n++
          if (!keep) out.push(`「${m[0]}」が折れる塊に入っていない`)
        }
      }
      for (const k of td.querySelectorAll("[data-num-unit]")) if (k.getClientRects().length > 1) out.push(`「${k.textContent}」が2行に折れる`)
    }
    return { out, n }
  })
  if (!r.n) fail("段階の表に数と単位がない(確かめられない)")
  for (const m of r.out) fail(`段階の表: ${m}`)
}
