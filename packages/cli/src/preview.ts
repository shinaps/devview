import { allBlocks, specBlocks, type Spec, type SitePreview } from "@shinaps/devview-schema"
import { follow, httpsGet, sniff, type Get } from "./link-icons.js"
import { imageSize } from "./embed-images.js"

// HTMLRewriter は属性内の文字参照をそのまま返す。画像URLのクエリも一度だけ復号する。
function attribute(value: string) {
  const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " }
  return value.replace(/&(amp|quot|apos|lt|gt|nbsp|#(?:x[\da-fA-F]+|[0-9]+));/g, (raw, key: string) => {
    if (named[key]) return named[key]
    const n = key.startsWith("#x") ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw
  })
}

// 本文のリンクを巡回せず、明示されたカードだけをCLIで解決。HTMLを開く端末からは取得しない。
export async function preview(url: string, get: Get = httpsGet): Promise<SitePreview> {
  const result: SitePreview = {}
  try {
    const page = await follow(get, new URL(url), 192 * 1024, (c) => /<\/head>/i.test(c.toString()))
    if (!page) return result
    let image = ""
    const rewriter = new HTMLRewriter().on("meta", {
      element(el) {
        const key = el.getAttribute("property") ?? el.getAttribute("name")
        const value = attribute(el.getAttribute("content") ?? "").trim()
        if (!value) return
        if (key === "og:title") result.title ??= value.slice(0, 160)
        if (key === "og:description") result.description ??= value.slice(0, 320)
        if (key === "og:image" && !image) image = value
      },
    })
    await rewriter.transform(new Response(new Uint8Array(page.got.body))).text()
    if (!image) return result
    const response = await follow(get, new URL(image, page.url), 512 * 1024)
    if (!response || response.got.too) return result
    const bytes = response.got.body
    const mime = bytes[0] === 255 && bytes[1] === 216 ? "image/jpeg" : sniff(bytes)
    const size = imageSize(bytes)
    if (mime && ["image/png", "image/jpeg", "image/webp"].includes(mime) && size && size.w * size.h <= 4000000)
      result.image = "data:" + mime + ";base64," + bytes.toString("base64")
  } catch {
    /* 通信失敗や未対応の画像でも、取得済みの情報と書き手の説明で開ける。 */
  }
  return result
}

export async function previews(specs: Spec[]) {
  if (process.env.DEVVIEW_PREVIEWS !== "1") return
  const urls = [...new Set(specs.flatMap((s) => allBlocks(specBlocks(s)).flatMap((b) => (b.type === "preview" ? [b.url] : []))))]
  if (!urls.length) return
  // 画像は最大12枚（合計6MiB）、同時に3サイトまで。時間切れ後は新しい取得を始めない。
  const pending = urls.slice(0, 12)
  const result: Record<string, SitePreview> = {}
  const deadline = Date.now() + 6000
  async function worker() {
    while (Date.now() < deadline) {
      const url = pending.shift()
      if (!url) return
      const data = await preview(url)
      if (Date.now() <= deadline) result[url] = data
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([Promise.all([worker(), worker(), worker()]), new Promise((resolve) => (timer = setTimeout(resolve, 6000)))])
  clearTimeout(timer)
  return { ...result }
}
