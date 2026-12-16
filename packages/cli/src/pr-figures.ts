import type { Locator } from "playwright-core"

export const escapeText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

// GitHub は最初にソースを表示する。長い data URL を一行のまま構文強調させない。
const wrap = (data: string) => data.match(/.{1,1024}/g)?.join("\n")

export async function compareImages(part: Locator) {
  const sides = await part.locator("[data-side]").all()
  if (sides.length !== 2) return
  const [left, right] = await Promise.all(
    sides.map((side) =>
      side.evaluate(async (el) => {
        const imgs = el.querySelectorAll("img")
        const img = imgs[0]
        if (imgs.length !== 1 || !img || el.querySelector("[data-image-notes]") || !/^data:image\/(png|webp|jpeg|gif);base64,/i.test(img.src)) return
        await img.decode()
        const title = el.querySelector("h4")?.textContent ?? ""
        const extra = (el as HTMLElement).innerText.trim()
        if (extra !== title && extra !== [title, img.alt].filter(Boolean).join("\n")) return
        return { data: img.src, alt: img.alt, title, width: img.naturalWidth, height: img.naturalHeight }
      }),
    ),
  )
  if (!left || !right || left.width !== right.width || left.height !== right.height) return
  const images = [left, right]
  return `<figure class="compare"><figcaption>${images.map((img, i) => escapeText(img.title || ["変更前", "変更後"][i])).join(" ／ ")}</figcaption>
<label><input type="checkbox"> 並べて見る</label>
<div>${images.map((img) => `<img alt="${escapeText(img.alt)}" src="${wrap(img.data)}">`).join("\n")}</div>
<input aria-label="比較位置" type="range" value="50" oninput="this.parentElement.style.setProperty('--split',this.value+'%')">
${images.map((img) => `<p>${escapeText(img.alt)}</p>`).join("")}</figure>`
}

export async function notes(part: Locator) {
  const { src, alt, points } = await part.evaluate((el) => {
    const img = el.querySelector("img")
    return {
      src: img?.src,
      alt: img?.alt,
      points: [...el.querySelectorAll<HTMLElement>("[data-image-notes-note]")].map((n) => {
        const [x, y, w = 0, h = 0] = n.dataset.at!.split(" ").map(Number)
        return { x: x + w / 2, y: y + h / 2, text: n.querySelector("[data-image-notes-text]")?.textContent }
      }),
    }
  })
  if (!src || !/^data:image\/(png|webp|jpeg|gif);base64,/i.test(src) || !points.length || points.some((p) => !p.text)) return
  return `<figure class="pins"><div><img alt="${escapeText(alt ?? "")}" src="${wrap(src)}">
  ${points.map((p, i) => `<button type="button" style="left:${p.x}%;top:${p.y}%" onclick="this.closest('figure').querySelectorAll('details')[${i}].open=true">${i + 1}</button>`).join("")}</div>
  ${points.map((p, i) => `<details><summary>注釈 ${i + 1}</summary>${escapeText(p.text ?? "")}</details>`).join("")}</figure>`
}

// 図は SVG 画像として隔離する。埋め込むのは描画済みの要素と使われたスタイルだけで、文書の JS は実行しない。
export async function figure(part: Locator) {
  const alt = escapeText(await part.innerText())
  const vector = await part.evaluate((el) => {
    if (!el.querySelector(".react-flow,svg:not(.lucide),[data-block=chart]") || el.querySelector("img,canvas,iframe")) return
    const { width, height } = el.getBoundingClientRect()
    if (!width || !height) return
    const clone = el.cloneNode(true) as HTMLElement
    clone.querySelectorAll("script,style,[data-play-open],[data-expand],[data-capture-hide],[data-player],[data-part-tools]").forEach((n) => n.remove())
    clone.style.margin = "0"
    clone.style.width = width + "px"
    const rules = (list: CSSRuleList): string =>
      Array.from(list, (r) => {
        if (r instanceof CSSStyleRule) {
          try {
            if (!el.matches(r.selectorText) && !el.querySelector(r.selectorText) && !document.documentElement.matches(r.selectorText) && !r.selectorText.includes("::")) return ""
          } catch {
            return ""
          }
        } else if (r instanceof CSSGroupingRule) {
          const body = rules(r.cssRules)
          return body ? r.cssText.split("{")[0] + "{" + body + "}" : ""
        } else if (r instanceof CSSFontFaceRule || r instanceof CSSKeyframesRule) return ""
        return r.cssText
      }).join("")
    const css = Array.from(document.styleSheets, (s) => rules(s.cssRules))
      .join("")
      .replaceAll("]]>", "]]\\>")
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-theme="light">
<style><![CDATA[${css} *{animation:none!important;transition:none!important}]]></style>
<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" class="text-base text-ink bg-bg" style="container:doc / inline-size">${new XMLSerializer().serializeToString(clone)}</div></foreignObject></svg>`
    return svg
  })
  if (vector) return `<img alt="${alt}" src="data:image/svg+xml;base64,${wrap(Buffer.from(vector).toString("base64"))}">`
  const image = await part.screenshot({ animations: "disabled" })
  return `<img alt="${alt}" src="data:image/png;base64,${wrap(image.toString("base64"))}">`
}
