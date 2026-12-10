/**
 * 部品(図・グラフ・表など)を PNG にする。PR やコメントに貼れるよう、ブラウザの中だけで作り、外へは送らない。
 *
 * 文書の部品の DOM を写し、画面の外に置いて今の CSS のまま組み直してから、SVG の foreignObject に入れて canvas に描く。
 * 計算した値(computed style)を要素ごとに書き込む方式にしないのは、押した瞬間に部品の上にあるマウスのホバーの見た目まで写ってしまうため。
 * スタイルシートの文をそのまま入れれば、ホバーしていない写しには、ホバーの見た目が付かない。
 *
 * 写しの直し方(図の全体を切らずに、等倍で入れる):
 * - 拡大・移動できる枠は data-capture-box="x y w h"(中身の座標での範囲)を持つ。写しでは枠を中身の大きさに広げ、中身を等倍にして範囲の左上から描く。
 *   動かす層は [data-capture-view]、React Flow ならその viewport と同じ transform を持つ層(線のラベル・吹き出しの層)すべて。
 *   data-capture-extra は枠の下に足す高さ(凡例の場所)。新しく足す図も、この印を付ければ同じ仕組みで全体が写る
 * - 横・縦にスクロールする所(横に長い表やコード)は、はみ出した分まで広げる
 * - [data-capture-busy] は配置を計算している間の枠。これがなくなるまで待ってから写す
 * - [data-capture-hide](拡大縮小のボタンなど)・大きく見るボタン・再生やコピーの操作(HIDE)は写さない
 * - 構成図の凡例([data-legend])は、見えている所に合わせて置いた角ではなく、左下の決まった所に置く(全体を写すと、ほかの角は部品に重なりうる)
 * 画像は等倍の2倍(retina)にし、今の配色の背景・余白・見出しを付ける
 */

const PAD = 24
/** 広げた枠の中で、図の範囲の周りに空ける余白 */
const VIEW_PAD = 16
const SCALE = 2
const PARTS = "[data-block], [data-table]"
/** 写さない操作。手順図の再生の操作とコードのコピーのボタンは、図の中身ではないので外す(画像には今の場面だけが写る) */
const HIDE = "[data-expand], [data-capture-hide], [data-player], [data-copy-code], [data-copy-status]"

export type PartInfo = { el: HTMLElement; name: string; ids: string[]; heading: string }

/** 写せる部品(大きく見るボタンのある部品)を、文書の上から順に */
export function captureParts(): PartInfo[] {
  const doc = document.querySelector<HTMLElement>("main article[data-doc-id]")?.dataset.docId ?? "devview"
  const els = [...document.querySelectorAll<HTMLElement>(`main article :is(${PARTS})`)].filter((el) => el.querySelector(":scope > [data-expand]"))
  const used = new Map<string, number>()
  return els.map((el) => {
    const ids = (el.dataset.partId ?? "").split(/\s+/).filter(Boolean)
    const heading = headingOf(el)
    const base = fileName(`${doc}-${ids.length ? ids.join("-") : heading?.dataset.headingText || heading?.textContent?.trim() || el.dataset.block || "table"}`)
    // 同じ見出しの下に部品が複数あるときは、2つ目から番号を付けて上書きしない
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    return { el, name: n > 1 ? `${base}-${n}` : base, ids, heading: heading?.dataset.headingText ?? heading?.textContent?.trim() ?? "" }
  })
}

/** ファイル名に使えない文字と空白を - にする */
const fileName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")

/** 部品の前にある、いちばん近い見出し */
function headingOf(el: HTMLElement): HTMLElement | undefined {
  const hs = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  return hs.filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
}

const theme = (): "light" | "dark" => {
  const t = document.documentElement.dataset.theme
  return t === "light" || t === "dark" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

/** 部品を PNG にする。大きすぎて canvas に描けないときは、縮めずに失敗にする(縮めると図の文字が読めなくなる) */
export async function capturePart(part: HTMLElement, label: string): Promise<Blob> {
  // 図の配置(非同期に計算する)が済むまで待つ。構成図は最初の見え方に合わせるまで隠してある(.react-flow.invisible)
  for (let t = 0; part.querySelector("[data-capture-busy], .react-flow.invisible"); t++) {
    if (t > 300) throw new Error("図の配置が終わらないため、画像にできません")
    await new Promise((r) => setTimeout(r, 100))
  }
  const scheme = theme()
  const body = getComputedStyle(document.body)
  const wrap = document.createElement("div")
  wrap.dataset.theme = scheme
  Object.assign(wrap.style, {
    position: "fixed",
    left: "-100000px",
    top: "0",
    boxSizing: "border-box",
    padding: `${PAD}px`,
    width: `${part.offsetWidth + 2 * PAD}px`,
    colorScheme: scheme,
    background: "var(--color-bg)",
    color: "var(--color-ink)",
    // 写しは body の外(SVG の中)で描かれるので、body から受け継ぐ文字の設定を書き込む。font の一括の値は Chrome では空になることがあるので、1つずつ
    fontFamily: body.fontFamily,
    fontSize: body.fontSize,
    lineHeight: body.lineHeight,
    WebkitFontSmoothing: "antialiased",
    fontFeatureSettings: body.fontFeatureSettings,
    lineBreak: "strict",
  })
  // 図の題は、部品の前のいちばん近い見出し(なければ部品の種類)
  const title = document.createElement("div")
  title.className = "mb-4 text-lg font-semibold text-ink"
  title.textContent = headingOf(part)?.textContent?.trim() || label
  const clone = part.cloneNode(true) as HTMLElement
  clone.querySelectorAll(HIDE).forEach((e) => e.remove())
  clone.style.margin = "0"
  wrap.append(title, clone)
  document.body.append(wrap)
  try {
    const frames = [...clone.querySelectorAll<HTMLElement>("[data-capture-box]")].map((frame) => {
      const [x, y, w, h] = frame.dataset.captureBox!.split(" ").map(Number)
      const extra = Number(frame.dataset.captureExtra ?? 0)
      const rf = frame.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform
      const views = [...frame.querySelectorAll<HTMLElement>("[data-capture-view], [style*='transform']")].filter((v) => v.hasAttribute("data-capture-view") || (rf && v.style.transform === rf))
      views.forEach((v) => (v.style.transform = `translate(${VIEW_PAD - x}px, ${VIEW_PAD - y}px) scale(1)`))
      frame.style.height = `${Math.ceil(h + 2 * VIEW_PAD + extra)}px`
      frame.querySelectorAll<HTMLElement>("[data-legend]").forEach((l) => {
        l.classList.remove("top-0", "right-0")
        l.classList.add("bottom-0", "left-0")
      })
      return { frame, w: w + 2 * VIEW_PAD }
    })
    const scrollers = [...clone.querySelectorAll<HTMLElement>("*")].filter((e) => {
      const cs = getComputedStyle(e)
      return /auto|scroll/.test(cs.overflowX) || /auto|scroll/.test(cs.overflowY)
    })
    scrollers.forEach((e) => Object.assign(e.style, { overflow: "visible", maxHeight: "none" }))
    // 広げた分だけ全体の幅を足す。折り返しが変わると幅も変わるので、はみ出しがなくなるまで数回
    for (let i = 0; i < 4; i++) {
      const need = Math.max(0, ...frames.map((f) => f.w - f.frame.clientWidth), ...scrollers.map((e) => e.scrollWidth - e.clientWidth))
      if (need < 1) break
      wrap.style.width = `${wrap.offsetWidth + Math.ceil(need)}px`
    }
    await inlineImages(wrap)
    const w = Math.ceil(wrap.offsetWidth)
    const h = Math.ceil(wrap.offsetHeight)
    const out = wrap.cloneNode(true) as HTMLElement
    Object.assign(out.style, { position: "", left: "", top: "" })
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-theme="${scheme}" style="font-size:${getComputedStyle(document.documentElement).fontSize}">` +
      `<style><![CDATA[${css()}]]></style><foreignObject x="0" y="0" width="${w}" height="${h}">${new XMLSerializer().serializeToString(out)}</foreignObject></svg>`
    return await rasterize(svg, w, h)
  } finally {
    wrap.remove()
  }
}

/** 写しの中の画像を data URL にする(SVG の画像の中からは、外のファイルを読みに行けないため) */
async function inlineImages(root: HTMLElement) {
  await Promise.all(
    [...root.querySelectorAll("img")].map(async (img) => {
      if (!img.src || img.src.startsWith("data:")) return
      try {
        const b = await (await fetch(img.src)).blob()
        img.src = await new Promise<string>((ok) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result))
          r.readAsDataURL(b)
        })
      } catch {
        // 読めない画像は描かれないだけにする(図の残りは写す)
      }
    }),
  )
}

let cssCache: string | undefined
/** 今のページの CSS(同梱のフォントは data URL のまま入る)。動きは止め、最後の見た目で写す */
function css(): string {
  cssCache ??= [...document.styleSheets]
    .map((s) => {
      try {
        return [...s.cssRules].map((r) => r.cssText).join("\n")
      } catch {
        return ""
      }
    })
    .join("\n")
  return `${cssCache}\n*,::before,::after{animation:none!important;transition:none!important}`.replaceAll("]]>", "]]\\>")
}

async function rasterize(svg: string, w: number, h: number): Promise<Blob> {
  const img = new Image()
  // blob: の URL ではなく data: にする。サンドボックスの枠(opaque な origin)でも canvas が汚れず、PNG を取り出せる
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = w * SCALE
  canvas.height = h * SCALE
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error(TOO_BIG)
  ctx.scale(SCALE, SCALE)
  ctx.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"))
  if (!blob) throw new Error(TOO_BIG)
  return blob
}

export const TOO_BIG = "図が大きすぎて、このブラウザでは画像にできません"

/** ダウンロードさせる。サンドボックスの枠で止められても、ここでは知ることができない */
export function download(blob: Blob, name: string) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = `${name}.png`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** 埋め込みの枠の中か(枠ではダウンロードやクリップボードが止められていることがあり、ページの中からは確かめられない) */
export const inFrame = () => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

/** CLI(devview image)とテストが、画面と同じ作り方で PNG を取り出す入口 */
declare global {
  interface Window {
    __devviewCapture?: {
      list: () => { name: string; ids: string[]; heading: string; width: number }[]
      png: (index: number) => Promise<string>
    }
  }
}
window.__devviewCapture = {
  list: () => captureParts().map(({ name, ids, heading, el }) => ({ name, ids, heading, width: el.offsetWidth })),
  png: async (index) => {
    const p = captureParts()[index]
    // 題にする見出しがないときは、部品の種類(大きく見るボタンの読み上げの名前)を題にする。画面のボタンと同じ
    const label = p.el.querySelector(":scope > [data-expand]")?.getAttribute("aria-label")?.replace(/を大きく見る$/, "") ?? "図"
    const blob = await capturePart(p.el, label)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let s = ""
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  },
}
