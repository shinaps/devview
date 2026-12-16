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
    const article = page.locator("main article")
    await article.waitFor({ timeout: 15000 })
    const ready = () => page.waitForFunction("!!window.__devviewCapture && !document.querySelector('[data-capture-busy], .react-flow.invisible')")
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
img{max-width:100%;height:auto}pre{white-space:pre-wrap}
</style><body><h1>${escapeText(title)}</h1>`,
    ]
    for (const item of await page.locator("main header:has(> h1) > h1 ~ *").all()) {
      const value = await item.innerText()
      if (value.trim()) output.push(`<p>${escapeText(value)}</p>`)
    }
    if ((await article.locator("[data-select-count]").count()) !== (await article.locator(':scope > [data-block="select"]').count()))
      throw new Error("PR用の切り替えは本文直下の select だけに対応しています。")
    let select = 0
    for (const part of await parts.all()) {
      if ((await part.getAttribute("data-block")) === "select") {
        const count = Number(await part.getAttribute("data-select-count"))
        for (let i = 0; i < count; i++) {
          if (!(await page.evaluate(`window.__devviewCapture.choose(${select},${i})`))) throw new Error("選択肢を表示できません")
          await ready()
          if (await part.locator("[data-select-count]").count()) throw new Error("PR用には選択肢を入れ子にしないでください。")
          const label = await part.getAttribute("data-select-item")
          output.push(`<details${i === 0 ? " open" : ""}><summary>${escapeText(label ?? "")}</summary>`)
          for (const child of await part.locator(":scope > :last-child > *").all()) output.push(await snapshot(child))
          output.push("</details>")
        }
        select++
      } else output.push(await snapshot(part))
    }
    return output.join("\n") + "\n</body></html>"
  } finally {
    await browser.close()
  }
}

const escapeText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

async function snapshot(part: import("playwright-core").Locator) {
  if (!(await part.isVisible())) return ""
  // 本文と表は選択・検索できる状態で残す。図だけ描画済みの画像にする。
  const text = await part.evaluate((el) => {
    if (!el.matches("p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,[data-table]") || el.querySelector("img,canvas,iframe, .katex")) return null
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
  const image = await part.screenshot({ animations: "disabled" })
  return `<img alt="${escapeText(await part.innerText())}" src="data:image/png;base64,${image
    .toString("base64")
    .match(/.{1,1024}/g)
    ?.join("\n")}">`
}
