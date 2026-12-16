import { zoomToggle } from "./pr-zoom.js"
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
  // 表示用の差分。大きい画像でも比較用バッファが原寸に比例しないようにする。
  const diff = await part.evaluate((el) => {
    const [a, b] = el.querySelectorAll<HTMLImageElement>("[data-side] img")
    const scale = Math.min(1, 1280 / Math.max(a.naturalWidth, a.naturalHeight))
    const canvas = document.createElement("canvas")
    const w = (canvas.width = Math.max(1, Math.round(a.naturalWidth * scale)))
    const h = (canvas.height = Math.max(1, Math.round(a.naturalHeight * scale)))
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    function pixels(img: HTMLImageElement) {
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      return ctx.getImageData(0, 0, w, h)
    }
    const before = pixels(a).data
    const mask = pixels(b)
    const after = mask.data
    let changed = 0
    for (let i = 0; i < before.length; i += 4) {
      let delta = 0
      for (let k = i; k < i + 4; k++) delta = Math.max(delta, Math.abs(before[k] - after[k]))
      // 縮小や圧縮による小さな色ぶれで画面全体を塗らない。
      const visible = delta > 16
      if (visible) changed++
      after[i] = 242
      after[i + 1] = 35
      after[i + 2] = 105
      after[i + 3] = visible ? 155 : 0
    }
    if (!changed) return
    ctx.putImageData(mask, 0, 0)
    return canvas.toDataURL()
  })
  const images = [left, right]
  const sync = `onscroll="const other=this.nextElementSibling||this.previousElementSibling;if(other.scrollLeft!==this.scrollLeft)other.scrollLeft=this.scrollLeft;if(other.scrollTop!==this.scrollTop)other.scrollTop=this.scrollTop"`
  return `<figure class="compare inspect"><figcaption>${images.map((img, i) => escapeText(img.title || ["変更前", "変更後"][i])).join(" ／ ")}</figcaption>
<div class="tools"><label><input class="pair" type="checkbox"> 並べて見る</label>
${diff ? `<label><input class="delta" type="checkbox"> 差分を強調</label>` : "<span>目立つ差分なし</span>"}${zoomToggle}</div>
<div class="panes">${images.map((img, i) => `<div class="scroll" ${sync}><div class="canvas"><img draggable="false" alt="${escapeText(img.alt)}" src="${wrap(img.data)}">${i && diff ? `<img class="mask" draggable="false" alt="" src="${wrap(diff)}">` : ""}</div></div>`).join("")}</div>
<input aria-label="比較位置" type="range" value="50" oninput="this.parentElement.style.setProperty('--split',this.value+'%')">
${images.map((img) => `<p>${escapeText(img.alt)}</p>`).join("")}</figure>`
}

export async function notes(part: Locator) {
  const { src, alt, points, ratio } = await part.evaluate(async (el) => {
    const img = el.querySelector("img")
    await img?.decode()
    return {
      ratio: img?.naturalWidth ? img.naturalHeight / img.naturalWidth : 0,
      src: img?.src,
      alt: img?.alt,
      points: [...el.querySelectorAll<HTMLElement>("[data-image-notes-note]")].map((n) => {
        const [x, y, w = 0, h = 0] = n.dataset.at!.split(" ").map(Number)
        return { x: x + w / 2, y: y + h / 2, text: n.querySelector("[data-image-notes-text]")?.textContent }
      }),
    }
  })
  if (!src || !ratio || !/^data:image\/(png|webp|jpeg|gif);base64,/i.test(src) || !points.length || points.some((p) => !p.text)) return
  // 番号は外枠の高さで等分し、始点は中央揃えの画像幅と縦横比から求める。
  return `<figure class="pins"><div style="min-height:${points.length * 32}px"><img alt="${escapeText(alt ?? "")}" src="${wrap(src)}">
  <svg width="100%" height="100%" aria-hidden="true">
  ${points.map((p, i) => `<line x1="${p.x}%" y1="calc(50% + ${(p.y - 50) * ratio}cqw)" x2="100%" y2="${((i + 0.5) * 100) / points.length}%" vector-effect="non-scaling-stroke"/>`).join("")}</svg>
  ${points.map((_, i) => `<button type="button" aria-label="注釈 ${i + 1}" style="top:${((i + 0.5) * 100) / points.length}%" onclick="const d=this.closest('figure').querySelectorAll('details')[${i}];d.open=!d.open">${i + 1}</button>`).join("")}</div>
  ${points.map((p, i) => `<details><summary>注釈 ${i + 1}</summary>${escapeText(p.text ?? "")}</details>`).join("")}</figure>`
}

// 図は SVG 画像として隔離する。埋め込むのは描画済みの要素と使われたスタイルだけで、文書の JS は実行しない。
export async function figure(part: Locator) {
  // 一枚の画像は再撮影せず原寸を保つ。キャプション以外の本文があれば部品全体を描画する。
  const photo = await part.evaluate((el) => {
    const img = el.querySelector("img")
    if (!img || el.querySelectorAll("img").length !== 1 || el.querySelector("svg:not(.lucide),canvas,iframe,a") || !/^data:image\/(png|webp|jpeg|gif);base64,/i.test(img.src))
      return
    const caption = (el as HTMLElement).innerText.trim()
    if (!caption || caption === img.alt) return { src: img.src, alt: img.alt, caption }
  })
  const alt = escapeText(photo?.alt ?? (await part.innerText()))
  const vector = await part.evaluate((el) => {
    if (!el.querySelector(".react-flow,svg:not(.lucide),[data-block=chart]") || el.querySelector("img,canvas,iframe")) return
    const { width, height, left, top } = el.getBoundingClientRect()
    if (!width || !height) return
    // 透明なボタンを描画位置に重ねる。画像内のラベルやデータはコードとして扱わない。
    // 比較やスライドの中で複数のグラフが並ぶときは、他のグラフの値を参照しない。
    const charts = el.querySelectorAll("[data-chart-series],[data-waterfall]")
    const table = charts.length === 1 ? charts[0].querySelector("table") : null
    const cells = (row: Element) => Array.from(row.children, (c) => c.textContent ?? "")
    const rows = Array.from(table?.querySelectorAll("tr") ?? [], cells)
    const columns = rows.shift()?.slice(1) ?? []
    const series = el.querySelector("[data-series-index]") && columns.length > 1 ? columns : []
    const bars = Array.from(el.querySelectorAll("[data-wf-bar]"))
    // 同じ名前に複数の行き先があれば推測しない。リンクは本文でも読めるまま残す。
    const sources = new Map<string, string>()
    for (const a of el.closest("article")?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []) {
      if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[a-f0-9]{40}\/.+#L\d+(-L\d+)?$/i.test(a.href)) continue
      const key = a.textContent?.trim() ?? ""
      sources.set(key, sources.has(key) && sources.get(key) !== a.href ? "" : a.href)
    }
    const hits = Array.from(el.querySelectorAll<HTMLElement>(".react-flow__node-comp,[data-chart-hit],[data-wf-bar]")).flatMap((node) => {
      const rect = node.getBoundingClientRect()
      const row = rows[node.dataset.chartHit === undefined ? bars.indexOf(node) : Number(node.dataset.chartHit)]
      const links = node.dataset.id
        ? Array.from(node.closest(".react-flow")?.querySelectorAll<SVGElement>("[data-from][data-to]") ?? [])
            .filter((edge) => edge.dataset.from === node.dataset.id || edge.dataset.to === node.dataset.id)
            .map((edge) => edge.ariaLabel)
        : []
      const label = row ? [row[0], ...columns.map((name, i) => name + " " + row[i + 1])].join("  ·  ") : [node.innerText?.trim(), ...links].filter(Boolean).join("  ·  ")
      if (!label || !rect.width || !rect.height) return []
      const key = row?.[0] ?? node.innerText?.trim().split("\n")[0]
      return [
        {
          label,
          source: sources.get(key),
          x: ((rect.left - left) * 100) / width,
          y: ((rect.top - top) * 100) / height,
          w: (rect.width * 100) / width,
          h: (rect.height * 100) / height,
        },
      ]
    })
    const focus = series.map((_, i) => `svg[data-focus="${i}"] [data-series-index]:not([data-series-index="${i}"]){opacity:.08!important}`).join("")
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
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-focus="">
<style><![CDATA[${css} :root{color-scheme:light dark} ${focus} *{animation:none!important;transition:none!important}]]></style>
<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" class="text-base text-ink bg-bg" style="container:doc / inline-size">${new XMLSerializer().serializeToString(clone)}</div></foreignObject></svg>`
    return { svg, hits, series }
  })
  const src = photo
    ? wrap(photo.src)
    : vector
      ? "data:image/svg+xml;base64," + wrap(Buffer.from(vector.svg).toString("base64"))
      : "data:image/png;base64," + wrap((await part.screenshot({ animations: "disabled" })).toString("base64"))
  const image = `<img draggable="false" alt="${alt}" src="${src}">`
  const buttons =
    vector?.hits
      .map(
        ({ label, source, x, y, w, h }) =>
          `<button ${source ? `data-source="${escapeText(source)}" title="コードを表示"` : ""} aria-label="${escapeText(label)}" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%" onfocus="this.closest('figure').querySelector('output').textContent=this.ariaLabel" onmouseenter="this.closest('figure').querySelector('output').textContent=this.ariaLabel" onclick="this.focus()"></button>`,
      )
      .join("") ?? ""
  // SVGは画像のまま、固定した属性の数値だけを切り替える。系列ごとの画像複製を避ける。
  const filter = vector?.series.length
    ? `<select aria-label="強調する系列" onchange="const img=this.closest('figure').querySelector('img');img.src='data:image/svg+xml;base64,'+btoa(atob(img.getAttribute('src').split(',')[1]).replace(/data-focus=&quot;[0-9]*&quot;/,'data-focus=&quot;'+this.value+'&quot;'))"><option value="">全系列</option>${vector.series.map((name, i) => `<option value="${i}">${escapeText(name)}</option>`).join("")}</select>`
    : ""
  const source = vector?.hits.some((hit) => hit.source)
    ? `<div class="source" hidden><a target="_blank" rel="noopener noreferrer"></a><input readonly aria-label="コードのURL" onclick="this.select()" onfocus="this.select()"></div>`
    : ""
  const select = source
    ? `onclick="const hit=event.target.closest('button[data-source]');const link=this.closest('figure').querySelector('.source');link.hidden=!hit;if(!hit)return;const a=link.firstElementChild;a.href=hit.dataset.source;a.textContent=a.pathname.split('/').slice(5).join('/')+a.hash;link.lastElementChild.value=a.href"`
    : ""
  return `<figure class="inspect"><div class="tools">${filter}${zoomToggle}</div><div class="scroll"><div class="canvas" ${select}>${image}${buttons}</div></div>${photo?.caption ? `<figcaption>${escapeText(photo.caption)}</figcaption>` : ""}${source}${buttons ? "<output></output>" : ""}</figure>`
}
