/**
 * 部品(図・グラフ・表など)を PNG にする。PR やコメントに貼れるよう、ブラウザの中だけで作り、外へは送らない。
 *
 * 文書に見えている部品をそのまま写さず、画像のためにもう一度、画面の外に描き直してから写す(写し台。components/CaptureStage):
 * - 読み手のマウスの強調(線や部品のホバーで、ほかを薄くした見た目)や拡大・移動は、図ごとの React の状態なので、見えている DOM を写すと一緒に写る。
 *   描き直した図はその状態を持たない
 * - 拡大・移動できる図(data-capture-box を持つ部品)は、大きく見る画面と同じ組み方で、16:10 の枠(CANVAS)に入る配置を選ぶ。
 *   本文の列の幅のまま写すと縦に長く(構成図で 1760×6404 など)、PR に貼ると読めない。本文の図の見た目は変えない。
 *   向きを変えられる図は、縦(本文と同じ配置)と横に流す配置を両方描き、16:10 の枠に大きく入るほうを使う(orient で縦・横に決めることもできる)
 * - それ以外の部品(表・グラフなど)は、本文と同じ幅で描き直す(見た目は本文と同じ)
 * 手順図も描き直すので、再生の途中の場面ではなく、最初の見え方が写る。
 *
 * 写した DOM は、今の CSS のまま組み直してから、SVG の foreignObject に入れて canvas に描く。
 * 計算した値(computed style)を要素ごとに書き込む方式にしないのは、押した瞬間に部品の上にあるマウスのホバーの見た目まで写ってしまうため。
 * スタイルシートの文をそのまま入れれば、ホバーしていない写しには、ホバーの見た目が付かない。
 *
 * 写しの直し方(図の全体を切らずに、等倍で入れる):
 * - 拡大・移動できる枠は data-capture-box="x y w h"(中身の座標での範囲)を持つ。写しでは枠を中身の大きさに合わせ、中身を等倍にして範囲の左上から描く。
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
/**
 * 拡大・移動できる図を描き直す枠(大きく見る画面の代わり)。PR やスライドに貼って読める横長(16:10)。
 * 画面の大きさによらず決めておく(画面のボタン・CLI のどちらで作っても同じ画像になる)
 */
export const CANVAS = { width: 1600, height: 1000 }
const PARTS = "[data-block], [data-table]"
/** 写さない操作。手順図の再生の操作とコードのコピーのボタンは、図の中身ではないので外す */
const HIDE = "[data-expand], [data-capture-hide], [data-player], [data-copy-code], [data-copy-status]"

/** 画像の向き。auto は縦・横のうち 16:10 の枠に大きく入るほう。down は本文と同じ縦に流す配置、right は横に流す配置 */
export type CaptureOrient = "auto" | "down" | "right"

/**
 * 写し台: 部品をもう一度、画面の外に描いて、描けた部品の要素を返す(components/CaptureStage が部品ごとに登録する)。
 * frame があれば大きく見る画面と同じ組み方で 16:10 の枠に、その向きで描く。null なら本文と同じ幅で描く。
 * oriented は描いた図が向きを変えられる図か(大きく見る画面で縦・横の切り替えを出させる図か)。done で描いた写しを外す
 */
export type Stage = (frame: { orient: "down" | "right" } | null) => Promise<{ el: HTMLElement; oriented: () => boolean; done: () => void }>
const stages = new WeakMap<HTMLElement, Stage>()
export function registerStage(part: HTMLElement, stage: Stage) {
  stages.set(part, stage)
  return () => {
    if (stages.get(part) === stage) stages.delete(part)
  }
}

export type PartInfo = { el: HTMLElement; name: string; ids: string[]; title: string; heading: string }

/**
 * 写せる部品(大きく見るボタンのある部品)を、文書の上から順に。名前は図の題: 1つの要素の部品はその題、いくつもの要素を並べた部品(構成図など)は
 * 画像の題と同じ前の見出し(部品の名前を並べると長いファイル名になる)。なければ要素の ID、部品の種類
 */
export function captureParts(): PartInfo[] {
  const doc = document.querySelector<HTMLElement>("main article[data-doc-id]")?.dataset.docId ?? "devview"
  const els = [...document.querySelectorAll<HTMLElement>(`main article :is(${PARTS})`)].filter((el) => el.querySelector(":scope > [data-expand]"))
  const used = new Map<string, number>()
  return els.map((el) => {
    const ids = (el.dataset.partId ?? "").split(/\s+/).filter(Boolean)
    const title = el.dataset.partTitle ?? ""
    const heading = headingOf(el)
    const headText = heading?.dataset.headingText ?? heading?.textContent?.trim() ?? ""
    const name = ids.length > 1 ? headText || title : title
    const base = fileName(`${doc}-${name || (ids.length ? ids.join("-") : headText || el.dataset.block || "table")}`)
    // 同じ名前の部品が複数あるときは、2つ目から番号を付けて上書きしない
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    return { el, name: n > 1 ? `${base}-${n}` : base, ids, title, heading: headText }
  })
}

/** ファイル名に使えない文字と空白を - にする。題の終わりの句点は外す */
const fileName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-").replace(/[-。.]+$|^-/g, "")

/** 部品の前にある、いちばん近い見出し */
function headingOf(el: HTMLElement): HTMLElement | undefined {
  const hs = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  return hs.filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
}

const theme = (): "light" | "dark" => {
  const t = document.documentElement.dataset.theme
  return t === "light" || t === "dark" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

const BUSY = "[data-capture-busy], .react-flow.invisible"
/** 図の配置(非同期に計算する)が済むまで待つ。構成図は最初の見え方に合わせるまで隠してある(.react-flow.invisible)。boxes は描き終えたときにあるはずの枠の数 */
async function settled(el: HTMLElement, boxes: number) {
  for (let t = 0; el.querySelector(BUSY) || el.querySelectorAll("[data-capture-box]").length < boxes; t++) {
    if (t > 300) throw new Error("図の配置が終わらないため、画像にできません")
    await new Promise((r) => setTimeout(r, 100))
  }
  // 配置が決まった後の位置の反映を待つ
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

/** 枠の中身の範囲。いくつもあれば縦に積んだ大きさ */
const boxOf = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>("[data-capture-box]")].reduce(
    (a, f) => {
      const [, , w, h] = f.dataset.captureBox!.split(" ").map(Number)
      return { w: Math.max(a.w, w), h: a.h + h }
    },
    { w: 0, h: 0 },
  )

/**
 * 部品を PNG にする(画像をコピー・画像で保存・devview image の共通の入口。大きく見る画面のボタンからも呼べる)。
 * part は文書の中の部品の要素([data-block] か [data-table])。label は題にする見出しも図の題もないときの題(部品の種類)。
 * 大きすぎて canvas に描けないときは、縮めずに失敗にする(縮めると図の文字が読めなくなる)
 */
export async function capturePart(part: HTMLElement, label: string, opts: { orient?: CaptureOrient } = {}): Promise<Blob> {
  const title = headingOf(part)?.textContent?.trim() || part.dataset.partTitle || label
  // 拡大・移動できる図かは、文書の中の部品の配置が済んでから数える
  await settled(part, 0)
  const boxes = part.querySelectorAll("[data-capture-box]").length
  const stage = stages.get(part)
  if (!stage) return draw(part, title, part.offsetWidth)
  const orient = opts.orient ?? "auto"
  const shots: Awaited<ReturnType<Stage>>[] = []
  const render = async (frame: { orient: "down" | "right" } | null) => {
    const s = await stage(frame)
    shots.push(s)
    await settled(s.el, boxes)
  }
  try {
    await render(boxes ? { orient: orient === "auto" ? "down" : orient } : null)
    // 向きを変えられる図(大きく見る画面に縦・横の切り替えが出る図)だけ、横に流す配置も描いて比べる。ほかの図は向きを渡しても同じ配置になる
    if (boxes && orient === "auto" && shots[0].oriented()) await render({ orient: "right" })
    // 16:10 の枠に全体を入れたときの倍率がいちばん大きい配置(同じなら先に描いた縦)
    const score = (el: HTMLElement) => {
      const b = boxOf(el)
      return Math.min(CANVAS.width / Math.max(1, b.w), CANVAS.height / Math.max(1, b.h))
    }
    const best = shots.map((s) => s.el).reduce((a, b) => (score(b) > score(a) * 1.0001 ? b : a))
    // 画像の幅は、本文の部品の幅より狭くしない(図のほかの文やカードが、本文より細く折り返さないように)
    return await draw(best, title, part.offsetWidth)
  } finally {
    shots.forEach((s) => s.done())
  }
}

/** 描けた部品の DOM を写して PNG にする。minWidth は部品の幅の下限 */
async function draw(part: HTMLElement, titleText: string, minWidth: number): Promise<Blob> {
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
  // 画像の題は、部品の前のいちばん近い見出し(なければ図の題、部品の種類)
  const title = document.createElement("div")
  title.className = "mb-4 text-lg font-semibold text-ink"
  title.textContent = titleText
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
    // 枠のある図は、全体の幅を図の範囲にちょうど合わせる(描き直した枠は 16:10 の幅なので、小さな図では左右が空く)。本文の部品の幅より狭くはしない
    if (frames.length) {
      const fit = Math.max(...frames.map((f) => f.w - f.frame.clientWidth))
      wrap.style.width = `${Math.max(minWidth, clone.offsetWidth + fit) + 2 * PAD}px`
    }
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
      list: () => { name: string; ids: string[]; title: string; heading: string; width: number }[]
      png: (index: number, orient?: CaptureOrient) => Promise<string>
    }
  }
}
/** 部品の種類(大きく見るボタンの読み上げの名前は「<種類か図の題>を大きく見る」)。画面のボタンと同じ */
const partLabel = (part: HTMLElement) => part.querySelector(":scope > [data-expand]")?.getAttribute("aria-label")?.replace(/を大きく見る$/, "") ?? "図"
window.__devviewCapture = {
  list: () => captureParts().map(({ name, ids, title, heading, el }) => ({ name, ids, title, heading, width: el.offsetWidth })),
  png: async (index, orient) => {
    const p = captureParts()[index]
    const blob = await capturePart(p.el, partLabel(p.el), { orient })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let s = ""
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  },
}
