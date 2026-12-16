import { compareImages, notes, escapeText, figure } from "./pr-figures.js"
import { launchBrowser } from "./image-browser.js"

export const marker = '<!doctype html>\n<html lang="ja" data-devview-pr>'

// GitHub は最初にソースを表示する。ビューア全体の構文強調とプレビュー内の JS 実行を避ける。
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
    const output = [
      marker,
      `<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeText(title)}</title>
<style>
:root{color-scheme:light dark;font:16px/1.7 system-ui,sans-serif;overflow-wrap:anywhere}
body{margin: auto;max-width:54rem;padding:1.5rem}
h1{font-size:1.45rem}h2,h3{font-size:1.15rem;margin-top:2rem}
summary{cursor:pointer;font-weight:600}details{padding:.8rem 0;border-bottom:1px solid #8886}
table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.5rem;border:1px solid #8886}
img{max-width:100%;height:auto;display:block;margin:1rem auto;border-radius:6px}pre{white-space:pre-wrap;background:#8881;padding:1rem;border-radius:6px}
a{color:light-dark(#115dc0,#80bbff)}figure{margin:1rem 0}figcaption{font-weight:600}
.compare>div{display:grid;margin:.5rem auto;position:relative}.compare img{grid-area:1/1;width:100%;margin:0}
.compare img+img{clip-path:inset(0 0 0 var(--split,50%))}
.compare>div:after{content:"";position:absolute;inset:0 auto 0 var(--split,50%);border-left:2px solid #2985fa}
.compare input[type=range]{width:100%;margin:0}.compare:has(:checked) img+img{grid-column:2;clip-path:none}
.compare:has(:checked)>div{grid-template-columns:1fr 1fr;gap:.5rem}.compare:has(:checked)>div:after,.compare:has(:checked)>input{display:none}
.pins>div{position:relative;width:fit-content;max-width:100%;margin:auto}.pins button{cursor:pointer;position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#1658bd;color:white;border:2px solid white}.choices{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.25rem 0;align-items:center}
.choices>label{cursor:pointer;padding:.3rem .75rem;border:1px solid #8886;border-radius:.5rem}
.choices>label:has(:checked){background:#287ae222;border-color:#287ae2}
.choices>label>input{position:absolute;opacity:0;width:1px;height:1px}
.choices>label:focus-within{outline:2px solid #287ae2}
.choices>section{order:1;width:100%;min-width:0}.choices>label:not(:has(:checked))+section{display:none}
</style><body><h1>${escapeText(title)}</h1>`,
    ]
    for (const item of await page.locator("main header:has(> h1) > h1 ~ *").all()) {
      const value = await item.innerText()
      if (value.trim()) output.push(`<p>${escapeText(value)}</p>`)
    }
    if ((await article.locator("[data-select-count]").count()) !== (await article.locator(":scope > [data-select-count]").count()))
      throw new Error("PR用の切り替えは本文直下の select・deck・directory だけに対応しています。")
    let select = 0
    for (const part of await parts.all()) {
      if (await part.getAttribute("data-select-count")) {
        const kind = await part.getAttribute("data-block")
        output.push('<div class="choices">')
        const count = Number(await part.getAttribute("data-select-count"))
        for (let i = 0; i < count; i++) {
          if (!(await page.evaluate(`window.__devviewCapture.choose(${select},${i})`))) throw new Error("選択肢を表示できません")
          await ready()
          if (await part.locator("[data-select-count]").count()) throw new Error("PR用には選択肢を入れ子にしないでください。")
          const label = await part.getAttribute("data-select-item")
          output.push(`<label><input type="radio" name="group-${select}" ${i === 0 ? "checked" : ""}>${escapeText(label ?? String(i + 1))}</label><section>`)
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
        output.push("</div>")
        select++
      } else output.push(await snapshot(part))
    }
    return output.join("\n") + "\n</body></html>"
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
  if (await part.evaluate((el) => el.matches("[data-capture-live]") || !!el.querySelector("[data-capture-live]")))
    throw new Error("PRでは操作デモを自動実行しません。確認済みの各状態の画像を select で並べてください。")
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
