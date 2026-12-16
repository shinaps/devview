import { zoomEvents } from "./pr-zoom.js"
import { prStyles } from "./pr-styles.js"
import { compareImages, notes, escapeText, figure } from "./pr-figures.js"
import { launchBrowser } from "./image-browser.js"

export const marker = '<!doctype html>\n<html lang="ja" data-devview-pr>'

// 通常版の描画結果を使い、ソース表示の重いプレビューにはビューア本体を埋め込まない。
export async function prHtml(html: string, title: string) {
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 1000 }, colorScheme: "light" })
    await page.route("**/*", (route) =>
      route.request().isNavigationRequest() && route.request().frame() === page.mainFrame() ? route.fulfill({ contentType: "text/html", body: html }) : route.abort(),
    )
    await page.goto("https://devview.invalid/")
    await page.addStyleTag({
      content:
        "article [data-capture-hide], article [data-play-open], article [data-player], article [data-expand], article [data-copy-code], article [data-part-tools]{display:none!important}article *{animation:none!important;transition:none!important}",
    })
    const article = page.locator("main article")
    await article.waitFor({ timeout: 15000 })
    const ready = async () => {
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
      await page.waitForFunction("!!window.__devviewCapture && !document.querySelector('[data-capture-busy], .react-flow.invisible')")
    }
    await ready()
    const parts = article.locator(":scope > *")
    const header =
      marker +
      "\n" +
      `<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeText(title)}</title>
<style>
${prStyles}
</style><body><h1>${escapeText(title)}</h1>`
    const output: string[] = []
    for (const item of await page.locator("main header:has(> h1) > h1 ~ *").all()) {
      const value = await item.innerText()
      if (value.trim()) output.push(`<p>${escapeText(value)}</p>`)
    }
    if ((await article.locator("[data-select-count]").count()) !== (await article.locator(":scope > [data-select-count]").count()))
      throw new Error("PR用の切り替えは本文直下の select・deck・directory だけに対応しています。")
    // タブ内の見出しは表示中の項目に依存するため、本文直下だけ目次に載せる。
    const names = await parts.evaluateAll((nodes) => nodes.map((node) => (node.matches("h2,h3,h4") ? (node.getAttribute("data-heading-text") ?? node.textContent?.trim()) : null)))
    const headings: string[] = []
    let select = 0
    for (const [index, part] of (await parts.all()).entries()) {
      if (await part.getAttribute("data-select-count")) {
        const kind = await part.getAttribute("data-block")
        output.push("<div class=\"choices\" onchange=\"const range=this.querySelector('nav input');if(range)range.value=this.querySelector('input[type=radio]:checked').value\">")
        const count = Number(await part.getAttribute("data-select-count"))
        for (let i = 0; i < count; i++) {
          if (!(await page.evaluate(`window.__devviewCapture.choose(${select},${i})`))) throw new Error("選択肢を表示できません")
          await ready()
          if (await part.locator("[data-select-count]").count()) throw new Error("PR用には選択肢を入れ子にしないでください。")
          const label = await part.getAttribute("data-select-item")
          output.push(`<label><input type="radio" value="${i}" name="group-${select}" ${i === 0 ? "checked" : ""}>${escapeText(label ?? String(i + 1))}</label><section>`)
          const children =
            kind === "directory"
              ? part.locator(":scope > div > div > section > :not(h3)")
              : kind === "deck"
                ? part.locator(":scope > :last-child")
                : part.locator(":scope > :last-child > *")
          if (!(await children.count())) throw new Error("項目を出力できません: " + label)
          for (const child of await children.all()) output.push(await snapshot(child))
          output.push("</section>")
        }
        if (count > 1) {
          const step = (by: number) => `const r=this.parentElement.querySelector('input');r.value=Number(r.value)+(${by});r.oninput()`
          output.push(
            `<nav aria-label="項目の切り替え"><button aria-label="前へ" onclick="${step(-1)}">←</button><input type="range" min="0" max="${count - 1}" value="0" aria-label="表示位置" oninput="this.closest('.choices').querySelectorAll('input[type=radio]')[this.value].click()"><button aria-label="次へ" onclick="${step(1)}">→</button></nav>`,
          )
        }
        output.push("</div>")
        select++
      } else {
        const html = await snapshot(part)
        const name = names[index]
        if (html && name) {
          // 数式入りの見出しは画像になるので、変換後のタグ名に依存しない。
          const id = "heading-" + index
          headings.push(`<option value="${id}">${escapeText(name)}</option>`)
          output.push(`<div id="${id}">${html}</div>`)
        } else output.push(html)
      }
    }
    const toc =
      headings.length > 1
        ? `<nav class="toc"><select aria-label="目次" onchange="document.getElementById(this.value).scrollIntoView();this.selectedIndex=0"><option disabled selected>目次</option>${headings.join("")}</select></nav>`
        : ""
    return header + `<main ${zoomEvents}>${toc}${output.join("\n")}</main></body></html>`
  } finally {
    await browser.close()
  }
}

async function snapshot(part: import("playwright-core").Locator): Promise<string> {
  if (await part.evaluate((el) => getComputedStyle(el).display === "contents")) {
    const items = []
    for (const child of await part.locator(":scope > *").all()) items.push(await snapshot(child))
    return items.join("\n")
  }
  if (!(await part.isVisible())) return ""
  if (await part.evaluate((el) => el.matches("[data-capture-live]:not([data-trace])") || !!el.querySelector("[data-capture-live]:not([data-trace])")))
    throw new Error("PRでは操作デモを自動実行しません。確認済みの各状態の画像を select で並べてください。")
  if ((await part.getAttribute("data-block")) === "trace") {
    const breakdown = part.locator("[data-trace] [role=group] button").filter({ hasText: "内訳" })
    if ((await breakdown.count()) === 1) {
      const timeline = await figure(part)
      await breakdown.evaluate((el) => (el as HTMLButtonElement).click())
      await part.locator("[data-trace][data-capture-live]").waitFor({ timeout: 3000 })
      return `<div class="trace"><label><input type="checkbox"> 内訳を長い順で見る</label>${timeline}${await figure(part)}</div>`
    }
  }
  if ((await part.getAttribute("data-block")) === "compare") {
    const comparison = await compareImages(part)
    if (comparison) return comparison
  }
  if ((await part.getAttribute("data-block")) === "code") {
    const code = part.locator("pre")
    if ((await code.count()) === 1) return `<pre><code>${escapeText(await code.innerText())}</code></pre>`
  }
  if ((await part.getAttribute("data-block")) === "image-notes") {
    const marks = await notes(part)
    if (marks) return marks
  }
  // 本文と表は選択・検索できる状態で残す。図だけ描画済みの画像にする。
  const text = await part.evaluate((el) => {
    if (!el.matches("p,h1,h2,h3,h4,h5,h6,ul,ol,dl,blockquote,[data-table]") || el.querySelector("img,canvas,iframe, .katex")) return null
    const copy = el.cloneNode(true) as HTMLElement
    copy.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((node) => node.replaceWith(node.checked ? "☑ " : "☐ "))
    copy.querySelectorAll("svg,script,style").forEach((node) => node.remove())
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      for (const attr of [...node.attributes]) {
        if (attr.name === "href" && node.tagName === "A" && /^https?:\/\//i.test(attr.value)) continue
        if (!["rowspan", "colspan", "start"].includes(attr.name)) node.removeAttribute(attr.name)
      }
    }
    return copy.outerHTML
  })
  if (text !== null) return text
  return figure(part)
}
