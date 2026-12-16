import type { Page } from "playwright-core"
import { escapeText } from "./pr-figures.js"
import { zoomEvents } from "./pr-zoom.js"

// 旧版は不活性なテンプレートで読み取り、HTML・イベント・リンクを新版に移植しない。
export async function sections(page: Page, body: string, previous?: string) {
  const { items, removed } = await page.evaluate(
    ({ body, previous }) => {
      function read(html: string) {
        const template = document.createElement("template")
        template.innerHTML = html
        const root = template.content.querySelector("main") ?? template.content
        const groups: { name: string; parts: string[]; content: string[] }[] = []
        for (const el of root.querySelectorAll(":scope > section[data-part]").length ? root.querySelectorAll(":scope > section[data-part] > *") : root.children) {
          if (el.matches("h1,.toc,.removed,meta,style,title")) continue
          if (el.matches("h2,h3,h4") || !groups.length) groups.push({ name: el.matches("h2,h3,h4") ? el.textContent!.trim() : "冒頭", parts: [], content: [] })
          const group = groups[groups.length - 1]
          group.parts.push(el.outerHTML)
          if (!previous) continue
          el.querySelectorAll(".tools,.source,output,nav").forEach((n) => n.remove())
          group.content.push(el.outerHTML)
        }
        return groups
      }
      const old = previous ? read(previous) : []
      const items = read(body).map(({ name, parts, content }) => {
        const i = old.findIndex((s) => s.name === name)
        const prior = i < 0 ? undefined : old.splice(i, 1)[0]
        const change = previous === undefined ? "" : !prior ? "追加" : prior.content.join("") === content.join("") ? "" : "変更"
        return { name, html: parts.join("\n"), change }
      })
      return { items, removed: old.map((s) => s.name) }
    },
    { body, previous },
  )
  const choices = items.map(({ name, change }, i) => `<option class="${change ? "changed" : "unchanged"}" value="${i}">${escapeText(name)}${change ? " · " + change : ""}</option>`)
  const count = items.filter((item) => item.change).length
  const filter = previous
    ? !count && !removed.length
      ? "<span>変更なし</span>"
      : `<label><input class="only" type="checkbox" onchange="for(const o of this.closest('nav').querySelectorAll('option.unchanged'))o.hidden=this.checked"> 変更のみ（${count}節）</label>`
    : ""
  const nav =
    items.length > 1 || previous
      ? `<nav class="toc"><select aria-label="目次" onchange="this.closest('main').querySelector('[data-part=&quot;'+this.value+'&quot;]').scrollIntoView();this.selectedIndex=0"><option disabled selected>目次</option>${choices.join("")}</select>${filter}</nav>`
      : ""
  const deleted = removed.length ? `<p class="removed">削除　${removed.map(escapeText).join("、")}</p>` : ""
  return `<main ${zoomEvents}>${nav}${deleted}${items.map(({ html, change }, i) => `<section data-part="${i}" class="${change ? "changed" : "unchanged"}">${html}</section>`).join("\n")}</main>`
}
