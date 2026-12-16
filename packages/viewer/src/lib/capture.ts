import { theme } from "./utils"
import type { CaptureOrient, ImageType, Encoded } from "./capture-api"
export type { CaptureOrient, ImageType } from "./capture-api"
import { findHeading } from "./doc"
import { figureBase, figureDoc, fileName, numbered } from "./figures"
import { COLUMN_REM, imageWidth, REM, wideCap } from "./measure"
import { chooseItem } from "./select"
import { tableLayout, type TableCol } from "./tableWidths"

/**
 * 部品(図・グラフ・表など)と、ページ全体を画像にする。PR やコメントに貼れるよう、ブラウザの中だけで作り、外へは送らない。
 *
 * 文書に見えている部品をそのまま写さず、画像のためにもう一度、画面の外に描き直してから写す(写し台。components/CaptureStage):
 * - 読み手のマウスの強調(線やコンポーネントのホバーで、ほかを薄くした見た目)や拡大・移動は、図ごとの React の状態なので、見えている DOM を写すと一緒に写る。
 *   描き直した図はその状態を持たない
 * - 拡大・移動できる図(data-capture-box を持つ部品)は、本文の縮図と同じく、16:10 の枠(WIDE)にいちばん大きく入る配置で描く(lib/fit の landscape)。
 *   PR やスライドに貼って読める形にする。orient で縦・横に決めたときは、大きく見る画面でその向きを選んだときと同じ組み方で描く
 *   本文の縮図は等倍より大きくしない(列を広げても図は等倍のまま真ん中に置かれる)ので、16:10 の枠の図は列の幅によらず等倍で、幅は図の範囲に合わせる(見たとおり。列に合わせて広げても右が空くだけ)
 * - それ以外の部品(表・グラフなど)とページ・節の画像は、土台の幅(lib/measure の imageWidth。今見えている本文の列の幅で、下限は既定の列の幅)で描き直す。
 *   列を広げて見ていればその幅のまま(見たとおり)、狭い画面では既定の幅に広げる(スマホで作っても画像が小さくならない)
 * 手順図も描き直すので、再生の途中の場面ではなく、最初の見え方が写る。
 *
 * 写した DOM は、今の CSS のまま組み直してから、SVG の foreignObject に入れて canvas に描く。
 * 計算した値(computed style)を要素ごとに書き込む方式にしないのは、押した瞬間に部品の上にあるマウスのホバーの見た目まで写ってしまうため。
 * スタイルシートの文をそのまま入れれば、ホバーしていない写しには、ホバーの見た目が付かない。
 * 組み直しと寸法の測りは、画面の外の測り台(同じ CSS を入れた iframe。openSheet)の中で行う。SVG の中の CSS の画面の幅による切り替え(md: など)は
 * SVG の幅で決まるので、見ている画面の中で測ると、狭い画面では測った寸法と描かれる見た目が食い違う(下が切れる・空く)。測り台の幅を画像の幅にして揃える。
 *
 * 写しの直し方(図の全体を切らずに、等倍で入れる):
 * - 拡大・移動できる枠は data-capture-box="x y w h"(中身の座標での範囲)を持つ。写しでは枠を中身の大きさに合わせ、中身を等倍にして範囲の左上から描く。
 *   動かす層は [data-capture-view]、React Flow ならその viewport と同じ transform を持つ層(線のラベル・吹き出しの層)すべて。
 *   data-capture-extra は枠の下に足す高さ(凡例の場所)。新しく足す図も、この印を付ければ同じ仕組みで全体が写る
 * - 横・縦にスクロールする所(横に長い表やコード)と Markdown の表は、画像の幅の規則(fitWide)で広げる。どの画像でも切らない
 * - [data-capture-busy] は配置を計算している間の枠。これがなくなるまで待ってから写す
 * - [data-capture-hide](拡大縮小のボタンなど)・大きく見るボタン・再生やコピーの操作(HIDE)は写さない
 * - 構成図の凡例([data-legend])は、見えている所に合わせて置いた角ではなく、左下の決まった所に置く(全体を写すと、ほかの角はコンポーネントに重なりうる)
 * 画像は等倍の2倍(retina)にし、今の配色の背景・余白・見出しを付ける。
 *
 * 形式は WebP(encode)。画像をコピーだけは PNG にする(クリップボードに書ける画像は image/png だけのため)
 */

const PAD = 24
/** 広げた枠の中で、図の範囲の周りに空ける余白 */
const VIEW_PAD = 16
/**
 * 画像の倍率。端末の devicePixelRatio によらず2倍にする(どの端末で作っても同じ画像になるように。1倍の画面で作った画像を retina の画面や、
 * 縮めて出すチャットのプレビューで見ても文字がにじまない)
 */
export const SCALE = 2
/** 写さない操作。手順図の再生の操作とコードのコピーのボタン、題の上の前のページへ戻るボタン(履歴を積めない枠で出る)は、中身ではないので外す */
const HIDE = "[data-expand], [data-capture-hide], [data-part-tools], [data-player], [data-copy-code], [data-copy-status], [data-page-back]"

/** 本文の既定の列の幅(px)。画像の幅の下限(lib/measure の COLUMN_REM) */
export const columnWidth = () => COLUMN_REM * REM

/**
 * 写し台: 部品をもう一度、画面の外に描いて、描けた部品の要素を返す(components/CaptureStage が部品ごとに登録する)。
 * frame があれば 16:10 の枠の幅で描く。向きが auto なら本文の縮図と同じ配置、down・right なら大きく見る画面でその向きを選んだときの配置。
 * null なら本文と同じ見え方で、width(既定は土台の幅 imageWidth)の幅で描く。done で描いた写しを外す
 */
export type Stage = (frame: { orient: CaptureOrient } | null, width?: number) => Promise<{ el: HTMLElement; done: () => void }>
const stages = new WeakMap<HTMLElement, Stage>()
export function registerStage(part: HTMLElement, stage: Stage) {
  stages.set(part, stage)
  return () => {
    if (stages.get(part) === stage) stages.delete(part)
  }
}

type PartInfo = { el: HTMLElement; name: string; ids: string[]; title: string; heading: string; item: string }

/**
 * 画像のファイル名の頭。文書の id で、続きのページでは <id>.<page>(ページのファイル <id>.<page>.md と同じ名前の付け方。
 * ほかのページの同じ題の図・ページ全体の画像が同じ名前にならないように)
 */
const docId = () => {
  const a = document.querySelector<HTMLElement>("main article[data-doc-id]")
  return figureDoc(a?.dataset.docId ?? "devview", a?.dataset.page ?? "")
}

/**
 * 写せる部品(図。部品の包みが data-figure-part を付ける。lib/docPlan の FIGURES)を、文書の上から順に。名前は図の題: 1つの要素の部品はその題、いくつもの要素を並べた部品(構成図など)は
 * 画像の題と同じ前の見出し(部品の名前を並べると長いファイル名になる)。なければ要素の ID、部品の種類。
 * 選んで見る部品(```select)の項目の中の図は、項目の名前(item)を後ろに付ける(項目ごとに同じ見出しの図が並ぶので)
 */
export function captureParts(): PartInfo[] {
  const doc = docId()
  const els = [...document.querySelectorAll<HTMLElement>("main article [data-figure-part]")]
  // 名前の付け方は、描かずに図を求める lib/figures と同じ(devview image --list の名前と、画面で保存した画像の名前をそろえる)
  return numbered(
    els.map((el) => {
      const heading = headingOf(el)
      const p = {
        el,
        ids: (el.dataset.partId ?? "").split(/\s+/).filter(Boolean),
        title: el.dataset.partTitle ?? "",
        heading: heading?.dataset.headingText ?? heading?.textContent?.trim() ?? "",
        item: el.closest<HTMLElement>("[data-select-item]")?.dataset.selectItem ?? "",
        block: el.dataset.block ?? "",
      }
      return { ...p, base: figureBase(doc, p) }
    }),
  ).map(({ el, name, ids, title, heading, item }) => ({ el, name, ids, title, heading, item }))
}

export { fileName }

/** 部品の前にある、いちばん近い見出し */
function headingOf(el: HTMLElement): HTMLElement | undefined {
  const hs = [...document.querySelectorAll<HTMLElement>("main article [data-heading]")]
  return hs.filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
}

const BUSY = "[data-capture-busy], .react-flow.invisible"
/** 図の配置(非同期に計算する)が済むまで待つ。構成図は最初の見え方に合わせるまで隠してある(.react-flow.invisible)。boxes は描き終えたときにあるはずの枠の数 */
async function settled(el: HTMLElement, boxes: number) {
  // 配置は数十msで済むことが多く、確かめる間隔がそのまま画像の待ち時間に足される(図ごと・ページの部品ごとに重なる)ので、1フレームほどの間隔で見る
  const deadline = performance.now() + 30_000
  while (el.querySelector(BUSY) || el.querySelectorAll("[data-capture-box]").length < boxes) {
    if (performance.now() > deadline) throw new Error("図の配置が終わらないため、画像にできません")
    await new Promise((r) => setTimeout(r, 16))
  }
  // 配置が決まった後の位置の反映を待つ
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

/**
 * 部品を画像にする(画像をコピー・画像で保存・devview image の共通の入口。大きく見る画面のボタンからも呼べる)。
 * part は文書の中の部品の要素([data-block] か [data-table])。label は題にする見出しも図の題もないときの題(部品の種類)。
 * 大きすぎて canvas に描けないときは、縮めずに失敗にする(縮めると図の文字が読めなくなる)
 */
export async function capturePart(part: HTMLElement, label: string, opts: { orient?: CaptureOrient; type?: ImageType } = {}): Promise<Blob> {
  const title = headingOf(part)?.textContent?.trim() || part.dataset.partTitle || label
  // 拡大・移動できる図かは、文書の中の部品の配置が済んでから数える。待つのは配置の途中のときだけ: 済んだ図の位置はもう画面に出ていて、
  // 待つと図ごとに2フレーム(約33ms)が足される(devview image は、ページの配置が済んでから撮る)
  if (part.querySelector(BUSY)) await settled(part, 0)
  const boxes = part.querySelectorAll("[data-capture-box]").length
  const stage = stages.get(part)
  const type = opts.type ?? "webp"
  if (!stage) return encode(await drawPart(part, title), type)
  const shoot = async (frame: { orient: CaptureOrient } | null) => {
    const s = await stage(frame)
    try {
      await settled(s.el, boxes)
      return await drawPart(s.el, title)
    } finally {
      s.done()
    }
  }
  const orient = opts.orient ?? "auto"
  let canvas = await shoot(boxes ? { orient } : null)
  // 向きを決めていない図が、横に流す配置でとても横長の画像になったときは、縦に流す配置も描いて 16:10 に近いほうにする。
  // 貼った先(チャット・Slack・GitHub のコメント)はプレビューを幅 400〜700px ほどに縮めて出すので、横に長い画像ほど文字が小さくなって読めない
  if (boxes && orient === "auto" && canvas.width / canvas.height > WIDE_MAX) {
    const down = await shoot({ orient: "down" })
    const off = (c: HTMLCanvasElement) => Math.abs(Math.log(c.width / c.height / (16 / 10)))
    const vertical = off(down) < off(canvas)
    releaseCanvas(vertical ? canvas : down)
    if (vertical) canvas = down
  }
  return encode(canvas, type)
}

/** 図の画像の横と縦の比の上限(これより横長なら縦に流す配置も試す。capturePart) */
const WIDE_MAX = 2

/**
 * 測り台: 今のページの CSS と配色を入れた、画面の外の iframe。写しをこの中で組み、寸法を測る。
 * width は画像の幅(CSS の画面の幅による切り替えを、描く SVG と同じにする)
 */
type Sheet = { doc: Document; win: Window; style: (el: Element) => CSSStyleDeclaration; done: () => void; inPage?: boolean; boxes: HTMLElement[] }
async function openSheet(width: number): Promise<Sheet> {
  const f = document.createElement("iframe")
  f.setAttribute("aria-hidden", "true")
  f.tabIndex = -1
  Object.assign(f.style, { position: "fixed", left: "-100000px", top: "0", width: `${Math.ceil(width)}px`, height: "100px", border: "0" })
  document.body.append(f)
  const doc = f.contentDocument
  const win = f.contentWindow
  if (!doc || !win) {
    // 同一オリジンのないサンドボックスの枠(アーティファクトの枠など)では、子の iframe も別のオリジンになり、中に触れない。
    // そのときは今のページの中(画面の外)で組んで測る(画面の幅による切り替えは今の画面のものになるが、そうした枠はふつう広い画面で開かれる)
    f.remove()
    const boxes: HTMLElement[] = []
    return { doc: document, win: window, style: (el) => getComputedStyle(el), done: () => boxes.forEach((b) => b.remove()), inPage: true, boxes }
  }
  doc.open()
  doc.write("<!doctype html><html><head></head><body></body></html>")
  doc.close()
  doc.documentElement.dataset.theme = theme()
  const st = doc.createElement("style")
  st.textContent = css(win)
  doc.head.append(st)
  return { doc, win, style: (el) => win.getComputedStyle(el), done: () => f.remove(), boxes: [] }
}

/** 画像の地の箱(今の配色の背景・余白・文字の設定)。width は中身の幅 */
function sheetBox(s: Sheet, width: number): HTMLElement {
  const scheme = theme()
  const body = getComputedStyle(document.body)
  const wrap = s.doc.createElement("div")
  wrap.dataset.theme = scheme
  // 閲覧用の減光はコピー・ダウンロードする画像には反映しない。
  wrap.className = "[&_[data-reader-image]]:filter-none!"
  Object.assign(wrap.style, {
    // 今のページの中で組むときは、画面の外に置く(測り台の iframe の中なら左上)
    position: s.inPage ? "fixed" : "absolute",
    left: s.inPage ? "-100000px" : "0",
    top: "0",
    boxSizing: "border-box",
    padding: `${PAD}px`,
    width: `${Math.ceil(width) + 2 * PAD}px`,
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
  s.doc.body.append(wrap)
  s.boxes.push(wrap)
  return wrap
}

/**
 * 描けた部品の DOM を写して canvas に描く。幅は土台の幅(imageWidth)より狭くしない(図のほかの文やカードが細く折り返さないように)。広い表・コードの所は fitWide で広げる。
 * 16:10 の枠の図は等倍で描くので、下限は既定の列の幅にして、幅を図の範囲に合わせる(列を広げていても右が空かない)
 */
async function drawPart(part: HTMLElement, titleText: string): Promise<HTMLCanvasElement> {
  const minWidth = part.querySelector("[data-capture-box]") ? columnWidth() : imageWidth()
  const s = await openSheet(Math.max(minWidth, part.offsetWidth) + 2 * PAD)
  try {
    const wrap = sheetBox(s, Math.max(minWidth, part.offsetWidth))
    // 画像の題は、部品の前のいちばん近い見出し(なければ図の題、部品の種類)
    const title = s.doc.createElement("div")
    title.className = "mb-4 text-lg font-semibold text-ink"
    title.textContent = titleText
    const clone = s.doc.importNode(part, true)
    await prepareCopy(part, clone)
    clone.style.margin = "0"
    wrap.append(title, clone)
    // 本文の縮図(components/ZoomPane の Thumb)は、縮める層を等倍に戻し、枠を中身の高さにする
    clone.querySelectorAll<HTMLElement>("[data-thumb-box]").forEach((t) => (t.style.height = "auto"))
    clone
      .querySelectorAll<HTMLElement>("[data-thumb-scale]")
      .forEach((t) => Object.assign(t.style, { transform: "none", position: "relative", left: "auto", width: "auto", height: "auto" }))
    const frames = [...clone.querySelectorAll<HTMLElement>("[data-capture-box]")].map((frame) => {
      const [x, y, w, h] = frame.dataset.captureBox!.split(" ").map(Number)
      const extra = Number(frame.dataset.captureExtra ?? 0)
      const rf = frame.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform
      const views = [...frame.querySelectorAll<HTMLElement>("[data-capture-view], [style*='transform']")].filter(
        (v) => v.hasAttribute("data-capture-view") || (rf && v.style.transform === rf),
      )
      views.forEach((v) => (v.style.transform = `translate(${VIEW_PAD - x}px, ${VIEW_PAD - y}px) scale(1)`))
      frame.style.height = `${Math.ceil(h + 2 * VIEW_PAD + extra)}px`
      frame.querySelectorAll<HTMLElement>("[data-legend]").forEach((l) => {
        l.classList.remove("top-0", "right-0")
        l.classList.add("bottom-0", "left-0")
      })
      // 図の範囲を収める箱。縮図(Thumb)の中の枠は、縮める層が中身の幅なので、列の幅を持つ縮図の枠(data-thumb-box)で比べる
      return { frame: frame.closest<HTMLElement>("[data-thumb-box]") ?? frame, w: w + 2 * VIEW_PAD }
    })
    // 枠のある図は、全体の幅を図の範囲にちょうど合わせる(描き直した枠は 16:10 の幅なので、小さな図では左右が空く)。本文の既定の列の幅より狭くはしない
    if (frames.length) {
      const fit = Math.max(...frames.map((f) => f.w - f.frame.clientWidth))
      wrap.style.width = `${Math.max(minWidth, clone.offsetWidth + fit) + 2 * PAD}px`
    }
    // 縦にスクロールする所(高さの上限のある中身)は全部を出す
    for (const e of clone.querySelectorAll<HTMLElement>("*")) if (/auto|scroll/.test(s.style(e).overflowY)) Object.assign(e.style, { overflowY: "visible", maxHeight: "none" })
    // 広い表・コード・横にはみ出す所は、ページの画像と同じ規則で広げる(fitWide)
    const w = fitWide(s, [clone], clone.offsetWidth)
    wrap.style.width = `${Math.max(clone.offsetWidth, w) + 2 * PAD}px`
    // 図の範囲が、広げた後の組み方でまだ枠からはみ出すなら、その分だけ足す(折り返しが変わると枠の幅も変わる)
    for (let i = 0; i < 4; i++) {
      const need = Math.max(0, ...frames.map((f) => f.w - f.frame.clientWidth))
      if (need < 1) break
      wrap.style.width = `${wrap.offsetWidth + Math.ceil(need)}px`
    }
    return await paint(s, wrap, SCALE)
  } finally {
    s.done()
  }
}

/**
 * 画像の幅の規則(部品・ページ・節の画像で同じ)。units は写しの一番上の段のブロック(ページと節ならブロック、部品なら部品)で、土台の幅(imageWidth)で組んである。
 * 画像の幅 = max(土台の幅, いちばん広い表・コード・横にはみ出す部品の本来の幅)で、上限は wideCap(土台の幅は下回らない)。
 * 広げるのは、はみ出すブロックだけ。地の文は列の幅のまま折り返す(左に揃い、広い表の横だけ文の右が空く)。
 * - Markdown の表(data-cols): 列の幅に途中で折らない語(識別子・値)が入らない表は、1行に収める幅まで広げる。どの表も、置かれた幅で列を配り直す
 *   (写しは画面の DOM なので、画面で本文の幅を変えていても、画像の幅で組み直す)。列の幅に入る表は画面と同じく、列の幅でセルの中で折り返す
 * - 横にスクロールする所(コード・差分・横に送る図): はみ出した分だけブロックを広げる
 * - 上限でも入らないとき: 表はセルの中で、コードは行を折り返す(white-space: pre-wrap)。差分は写し台で折り返す表示に描き替えてある(components/parts の SplitDiff)。
 *   折り返すと形の崩れる横に送る図は、上限を越えて広げる
 * どの場合も、はみ出しを切らない。返すのは中身の幅(px)
 */
function fitWide(s: Pick<Sheet, "style" | "doc">, units: HTMLElement[], base: number): number {
  const cap = Math.max(base, wideCap())
  const unitOf = (e: Element) => units.find((u) => u.contains(e))!
  const grow = (u: HTMLElement, by: number, limit = cap) => {
    const w = Math.min(limit, u.offsetWidth + Math.ceil(by))
    if (w <= u.offsetWidth) return false
    Object.assign(u.style, { width: `${w}px`, maxWidth: "none" })
    return true
  }
  const tables = units
    .flatMap((u) => [...u.querySelectorAll<HTMLTableElement>("table[data-cols]")])
    .map((t) => {
      const d = JSON.parse(t.dataset.cols!) as { total: boolean; cols: [number, number][] }
      const cols: TableCol[] = d.cols.map(([min, max]) => ({ min, max }))
      return { t, total: d.total, cols, min: cols.reduce((a, c) => a + c.min, 0), max: cols.reduce((a, c) => a + c.max, 0) }
    })
  // 表の枠(MdTable の外の箱)の、枠線の内側の幅
  const room = (t: HTMLTableElement) => (t.parentElement?.parentElement?.clientWidth ?? 0) - 2
  const relayout = ({ t, total, cols, min }: (typeof tables)[number]) => {
    const { snug, natural, widths } = tableLayout(cols, room(t), total)
    t.parentElement?.classList.toggle("w-fit", snug)
    t.classList.toggle("w-auto", snug)
    t.classList.toggle("w-full", !snug)
    t.classList.add("table-fixed")
    t.style.width = snug ? `${Math.ceil(natural)}px` : ""
    const group = t.querySelector(":scope > colgroup") ?? t.insertBefore(s.doc.createElement("colgroup"), t.firstChild)
    group.replaceChildren(...widths.map((w) => Object.assign(s.doc.createElement("col"), { style: `width:${Math.floor(w)}px` })))
    t.querySelectorAll<HTMLElement>("th").forEach((c) => (c.style.minWidth = ""))
    // 上限でも途中で折らない語が入らない表は、語の途中でも折る(セルからはみ出させない)
    if (min > room(t) + 0.5) t.querySelectorAll<HTMLElement>("th, td").forEach((c) => (c.style.overflowWrap = "anywhere"))
  }
  for (const x of tables) if (x.min > room(x.t)) grow(unitOf(x.t), x.max - room(x.t))
  tables.forEach(relayout)
  const scrollers = units.flatMap((u) => [u, ...u.querySelectorAll<HTMLElement>("*")]).filter((e) => /auto|scroll/.test(s.style(e).overflowX))
  // はみ出しがなくなるか上限に着くまで広げる。広げると折り返しが変わってはみ出しも変わり、差分の左右のように列を分け合う所は、
  // ブロックを広げた分の一部(半分)しか広がらないので、1回では届かない(半分ずつ近づくので、数十回で 1px 未満になる)
  const widen = (limit: number) => {
    for (let i = 0; i < 24; i++) {
      let grew = false
      for (const e of scrollers) if (e.scrollWidth - e.clientWidth >= 1 && grow(unitOf(e), e.scrollWidth - e.clientWidth, limit)) grew = true
      if (!grew) break
      tables.forEach(relayout)
    }
  }
  widen(cap)
  // 上限でもはみ出すコードは、行を折り返す(コードの囲み CodeFence の、前後の比較の中での折り返しと同じ組み方)
  for (const e of scrollers) if (e.scrollWidth - e.clientWidth >= 1 && e.closest("[data-code]")) wrapCode(s, e)
  // 折り返すと形の崩れる横に送る図は、上限を越えて広げる(切ることも、隣に重ねることもしない)
  widen(Infinity)
  scrollers.forEach((e) => Object.assign(e.style, { overflowX: "visible" }))
  return Math.ceil(Math.max(base, ...units.map((u) => Math.max(u.offsetWidth, u.scrollWidth))))
}

/**
 * コードを折り返して組む(CodeFence の、前後の比較の中での折り返す組み方に揃える)。行の字は pre-wrap と語の途中の折り返しで、
 * 1行の高さに決めた行の箱は高さを中身に合わせ(1行の高さは下限に残す)、行の格子(行番号の列と行の列)は行の列を残りの幅にする
 */
function wrapCode(s: Pick<Sheet, "style">, pre: HTMLElement) {
  for (const e of [pre, ...pre.querySelectorAll<HTMLElement>("*")]) {
    const cs = s.style(e)
    if (cs.whiteSpace === "pre") e.style.whiteSpace = "pre-wrap"
    e.style.overflowWrap = "anywhere"
    e.style.minWidth = "0"
    if (e.matches("[data-code-line]")) e.style.display = "block"
    if (cs.display === "flex" && cs.height !== "auto") Object.assign(e.style, { minHeight: cs.height, height: "auto" })
    if (cs.display === "grid") {
      const tracks = cs.gridTemplateColumns.split(" ")
      tracks[tracks.length - 1] = "minmax(0,1fr)"
      e.style.gridTemplateColumns = tracks.join(" ")
    }
  }
}

/** 測り台の中の写しを、SVG の foreignObject に入れて canvas に描く */
async function paint(s: Sheet, wrap: HTMLElement, scale: number): Promise<HTMLCanvasElement> {
  return draw(await vector(s, wrap), scale)
}

type Vector = { img: HTMLImageElement; w: number; h: number }
/** 写しを SVG の画像にして読み込む(まだ canvas には描かない。SVG の文字列と中の画像は持つが、canvas の画素は持たない) */
async function vector(s: Sheet, wrap: HTMLElement): Promise<Vector> {
  await inlineImages(wrap)
  await s.doc.fonts.ready
  const w = Math.ceil(wrap.offsetWidth)
  const h = Math.ceil(wrap.offsetHeight)
  const out = wrap.cloneNode(true) as HTMLElement
  Object.assign(out.style, { position: "", left: "", top: "" })
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-theme="${theme()}" style="font-size:${getComputedStyle(document.documentElement).fontSize}">` +
    `<style><![CDATA[${css(s.win)}]]></style><foreignObject x="0" y="0" width="${w}" height="${h}">${new XMLSerializer().serializeToString(out)}</foreignObject></svg>`
  const img = new Image()
  // blob: の URL ではなく data: にする。サンドボックスの枠(opaque な origin)でも canvas が汚れず、画像を取り出せる
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  return { img, w, h }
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
/**
 * 今のページの CSS(同梱のフォントは data URL のまま入る)。動きは止め、最後の見た目で写す。
 * @media の条件は、写しを組んで測る所(win。測り台の iframe か、使えないときは今のページ)で決めて all・not all に書き換える。
 * SVG の中の @media は SVG の幅で決まるので、そのままでは測り台と描いた画像で組み方が変わりうる(狭い枠で測ると下が空く・切れる)
 */
function css(win: Window = window): string {
  cssCache ??= [...document.styleSheets]
    .map((s) => {
      try {
        return [...s.cssRules].map((r) => r.cssText).join("\n")
      } catch {
        return ""
      }
    })
    .join("\n")
  const seen = new Map<string, boolean>()
  const fixed = cssCache.replace(/@media\s+([^{;]+)\{/g, (_, cond: string) => {
    const c = cond.trim()
    if (!seen.has(c)) seen.set(c, win.matchMedia(c).matches)
    return `@media ${seen.get(c) ? "all" : "not all"} {`
  })
  return `${fixed}\n*,::before,::after{animation:none!important;transition:none!important}`.replaceAll("]]>", "]]\\>")
}

function draw({ img, w, h }: Vector, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error(TOO_BIG)
  ctx.scale(canvas.width / w, canvas.height / h)
  ctx.drawImage(img, 0, 0, w, h)
  return canvas
}

const TOO_BIG = "図が大きすぎて、このブラウザでは画像にできません"

/** WebP の一辺の上限(形式の上限。これを越える画像は WebP にできない) */
export const WEBP_MAX = 16383
/**
 * WebP の品質。0.9 は、小さな色の文字(ピル・「元に戻せない」の赤・差分の赤と緑の行)を拡大して見てもふちが崩れず、同じ画像の PNG の約3分の1になる値。
 * 0.8 は拡大すると色の文字のふちにむらが出始め、0.95 は見分けられる差がないまま2割大きくなる。1.0 は Chrome では可逆の WebP になり、PNG より大きくなる
 */
const WEBP_QUALITY = 0.9

/**
 * canvas を画像のファイルにする(部品・ページ・CLI の共通の入口)。WebP にできないとき(Safari などで toBlob が WebP を作れず PNG を返す・一辺が WEBP_MAX を越える)は PNG にする。
 * 形式は返した Blob の type で分かる(拡張子は extOf)
 */
async function encode(canvas: HTMLCanvasElement, type: ImageType): Promise<Blob> {
  try {
    const blob = (t: string, q?: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, t, q))
    const webp = type === "webp" && canvas.width <= WEBP_MAX && canvas.height <= WEBP_MAX ? await blob("image/webp", WEBP_QUALITY) : null
    const out = webp ?? (await blob("image/png"))
    if (!out) throw new Error(TOO_BIG)
    return out
  } finally {
    releaseCanvas(canvas)
  }
}

// 長い文書を分割するとき、前の画像の画素を次の描画まで保持しない。
function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

/** 保存する Blob の拡張子(画像は、WebP を作れなかったブラウザでは PNG なので作れた形式に合わせる。zip・HTML も) */
export const extOf = (b: Blob) => (b.type === "image/webp" ? "webp" : b.type === "application/zip" ? "zip" : b.type.startsWith("text/html") ? "html" : "png")

/**
 * canvas の面積の上限(px)。Safari は約 16.7M(4096×4096)で、これを越える canvas は描けない(Chrome は 268M)。
 * 枚数が少ないほど保存・貼り付けが楽なので、ページの画像は今のブラウザで描ける大きさまで1枚に入れる。
 * 上限はブラウザの名前では決めず、その大きさの canvas の隅に描いて読み戻せるかで確かめる(描けない canvas は黙って空になるため)
 */
const SAFE_AREA = 16_777_216
let areaCache: number | undefined
function canvasArea(w: number): number {
  if (areaCache && (areaCache === SAFE_AREA || areaCache >= Math.ceil(w) * WEBP_MAX)) return areaCache
  const c = document.createElement("canvas")
  c.width = Math.ceil(w)
  c.height = WEBP_MAX
  let ok = false
  try {
    // 描く canvas(draw)と同じ既定の作り方で試す。willReadFrequently を付けると CPU の canvas になり、隅の1画素のためにも
    // 幅×16383 の全画素(幅 3500px で約230MB)を確保するうえ、実際に描く canvas と違う作りの上限を試すことになる
    const g = c.getContext("2d")
    if (g) {
      g.fillRect(c.width - 1, c.height - 1, 1, 1)
      ok = g.getImageData(c.width - 1, c.height - 1, 1, 1).data[3] === 255
    }
  } catch {
    ok = false
  }
  // 確かめに使った大きな canvas のメモリをすぐ返す
  releaseCanvas(c)
  areaCache = ok ? Math.ceil(w) * WEBP_MAX : SAFE_AREA
  return areaCache
}

/**
 * ページ全体(文書の題から最後まで。目次・上のバーは入れない)を縦長の画像にする。今の配色。幅は土台の幅(imageWidth)で、広い表・コードがあれば fitWide の規則で広げる。
 * 部品は写し台で描き直して入れる(図は本文の縮図の見え方。読み手のホバーや拡大の状態、手順図の再生の途中は写さない)。地の文は今の DOM を写す(CSS だけで組まれるので、幅を変えても同じに組み直る)。
 * 1枚が上限(WebP の一辺 WEBP_MAX と 今のブラウザの canvas の面積の上限)を越える長い文書は、倍率を下げずに縦に区切って何枚かにする(倍率を下げると文字が読めなくなる)。
 * 区切るのはブロックの境目だけ(図・表・コードの途中では切らない)。区切りは見出しの前(上の段の見出しほど先)を選び、見出しの直後では切らない。
 * 1つのブロックだけで上限を越えるときは、その1枚だけ倍率を下げて収める
 */
export async function capturePage(type: ImageType = "webp", name = docId(), article = docArticle(), width = imageWidth()): Promise<Captured> {
  const header = article.parentElement?.querySelector<HTMLElement>(":scope > header") ?? undefined
  return captureBlocks(article, [...article.children] as HTMLElement[], header, fileName(name), type, width)
}

/** 節の画像にできる見出し(本文の h2〜h4。# 〜 ###)。見出しが本文の一番上の段のブロックか、その頭にあるとき(節の範囲をブロックの境目で決められる) */
export function sectionable(h: Element | null | undefined): h is HTMLElement {
  if (!(h instanceof HTMLElement) || !h.matches("main article[data-doc-id] [data-heading]") || Number(h.dataset.level) > 3) return false
  const top = topBlock(h)
  return !!top && (top === h || top.firstElementChild === h)
}
const topBlock = (el: Element) => [...docArticle().children].find((c) => c.contains(el)) as HTMLElement | undefined

/**
 * 見出しの節(その見出しから、次の同じ段以上の見出しの前まで)を画像にする。写し方・幅の規則・長いときの区切りはページの画像と同じ。
 * 名前は <id>-<見出しの文字>(区切ったら -01・-02…)
 */
export async function captureSection(heading: HTMLElement, type: ImageType = "webp"): Promise<Captured> {
  if (!sectionable(heading)) throw new Error("この見出しの節は画像にできません")
  const article = docArticle()
  const kids = [...article.children] as HTMLElement[]
  const level = Number(heading.dataset.level)
  const a = kids.indexOf(topBlock(heading)!)
  const b = kids.findIndex((k, i) => i > a && blockLevel(k) > 0 && blockLevel(k) <= level)
  const text = heading.dataset.headingText ?? heading.textContent?.trim() ?? ""
  return captureBlocks(article, kids.slice(a, b < 0 ? undefined : b), undefined, fileName(`${docId()}-${text}`), type)
}

type Captured = { name: string; images: { name: string; blob: Blob }[] }
const docArticle = () => {
  const a = document.querySelector<HTMLElement>("main article[data-doc-id]")
  if (!a) throw new Error("文書が見つかりません")
  return a
}
/** ブロックの頭の見出しの段(見出しで始まらないブロックは 0) */
const blockLevel = (n: Element) =>
  Number((n.matches("[data-level]") ? n : n.firstElementChild?.matches("[data-level]") ? n.firstElementChild : null)?.getAttribute("data-level") ?? 0)

/** 文書のブロック(blocks。header は頭に置く文書の題)を縦長の画像にする(ページと節の共通の作り方) */
async function captureBlocks(article: HTMLElement, blocks: HTMLElement[], header: HTMLElement | undefined, name: string, type: ImageType, width = imageWidth()): Promise<Captured> {
  // 配置の途中のときだけ待つ(済んだ部品の位置はもう画面に出ている。待つと2フレーム足される。capturePart と同じ)
  if (article.querySelector(BUSY)) await settled(article, 0)
  await Promise.all([...article.querySelectorAll("img")].map((i) => i.decode().catch(() => {})))
  const ratio = width / Math.max(1, article.offsetWidth)
  // 部品は写し台で、土台の幅の中で占める幅で描き直す
  // 部品ごとに写し台で描いて配置と2フレームの描画を待つので、順に待つと部品の数だけ待ちが重なる。写し台は同時に開けるので数個ずつ並べて待つ。
  // 同時に開く写し台は、部品の React の木と配置の計算を丸ごと持ち、配置の計算(ELK)は同じスレッドで順に進む。
  // 全部を一度に開くと、図の多い長い文書でメモリが膨らみ、配置を待つ上限(settled)にも届きやすくなるので、同時に開く数を抑える
  const units = await limited(
    [...(header ? [() => restage(header, () => width)] : []), ...blocks.map((child) => () => restage(child, (el) => (el === child ? width : Math.round(el.offsetWidth * ratio))))],
    STAGES_AT_ONCE,
  )
  // 測り台は列の幅で開く(CSS の画面の幅による切り替えを、本文の列の見え方に揃える)。広げた画像は測り台より広くてよい(写しは絶対位置の箱)
  const s = await openSheet(width + 2 * PAD)
  /** 次の枚の準備(前の枚の符号化と並べる)。測り台を閉じる前に、終わるのを待つ */
  let next: Promise<unknown> | undefined
  // 地の文は列の幅のまま組む。広い表・コードのブロックだけが列の右へはみ出して広がる
  const shellOf = () => {
    const a = s.doc.importNode(article.cloneNode(false), true) as HTMLElement
    a.style.width = `${width}px`
    return a
  }
  try {
    const page = sheetBox(s, width)
    const shell = shellOf()
    const nodes = units.map((u) => s.doc.importNode(u, true))
    if (header) page.append(nodes[0])
    shell.append(...nodes.slice(header ? 1 : 0))
    page.append(shell)
    // 節は見出しから始まるので、頭の余白は要らない
    if (!header && nodes[0]) nodes[0].style.marginTop = "0"
    // 縦にスクロールする所(高さの上限のあるコードなど)は全部を出す
    for (const e of page.querySelectorAll<HTMLElement>("*")) if (/auto|scroll/.test(s.style(e).overflowY)) Object.assign(e.style, { overflowY: "visible", maxHeight: "none" })
    // 広い表・コード・横にはみ出す所は、画像の幅を広げて入れる(切らない)。全部の枚で同じ幅にする
    const W = fitWide(s, nodes, width)
    page.style.width = `${W + 2 * PAD}px`
    await inlineImages(page)
    await s.doc.fonts.ready
    const sheetW = W + 2 * PAD
    // 短い節の保存に最大高の試し描きは不要。実際の出力が安全な面積を超えるときだけ調べる。
    const pixels = Math.ceil(sheetW * SCALE) * Math.ceil(page.getBoundingClientRect().height) * SCALE
    const area = pixels <= SAFE_AREA ? SAFE_AREA : canvasArea(sheetW * SCALE)
    const cap = Math.floor(Math.min(WEBP_MAX, area / (sheetW * SCALE)) / SCALE)
    const slices = planSlices(nodes, page, cap - 2 * PAD)
    const images: { name: string; blob: Blob }[] = []
    page.remove()
    // 枚ごとに、写しを SVG の画像にするところまでを前の枚の符号化と並べる。canvas に描くのは前の枚の符号化が済んでから
    // (canvas を2枚同時に持つと、高さの上限の枚ではメモリの山が数百MB増える。符号化も1枚ずつ)
    const prepare = async (k: number) => {
      const [a, b] = slices[k]
      const box = sheetBox(s, W)
      const part = shellOf()
      const own = nodes.slice(a, b).map((n) => n.cloneNode(true) as HTMLElement)
      // 区切った2枚目からは、前の枚の続きのブロックで始まる。上の余白(前のブロックとの間)は要らないので外す
      if (k > 0) own[0].style.marginTop = "0"
      const head = header && a === 0 ? own.shift() : undefined
      if (head) box.append(head)
      part.append(...own)
      box.append(part)
      const h = box.offsetHeight
      const scale = Math.min(SCALE, Math.min(WEBP_MAX, area / (sheetW * SCALE)) / Math.max(1, h))
      try {
        return { v: await vector(s, box), scale }
      } finally {
        box.remove()
      }
    }
    let ready = prepare(0)
    for (let k = 0; k < slices.length; k++) {
      const { v, scale } = await ready
      const encoding = encode(draw(v, scale), type)
      if (k + 1 < slices.length) {
        ready = prepare(k + 1)
        // 符号化が失敗して抜けたときは、準備の失敗を finally で捨てる(続けるときは次の周で受け取る)
        next = ready.catch(() => {})
      }
      images.push({ name: slices.length > 1 ? `${name}-${String(k + 1).padStart(2, "0")}` : name, blob: await encoding })
    }
    return { name, images }
  } finally {
    await next
    s.done()
  }
}

async function prepareCopy(live: HTMLElement, clone: HTMLElement) {
  const frames = live.querySelectorAll<HTMLIFrameElement>("iframe[data-live-frame]")
  const copies = clone.querySelectorAll("iframe[data-live-frame]")
  for (const [i, frame] of frames.entries()) copies[i].replaceWith(await captureDemo(frame))
  clone.querySelectorAll(HIDE).forEach((e) => e.remove())
}

// 要求ごとのポートで、実行中のフレームから得た PNG だけを写しに入れる。
// 停止・リセットと重なっても待ち続けず、不完全な画像を保存しない。
async function captureDemo(frame: HTMLIFrameElement) {
  const { port1, port2 } = new MessageChannel()
  const error = new Error("操作デモを画像にできません。デモを停止してからもう一度保存してください。")
  let timeout: number | undefined
  try {
    const src = await new Promise<string>((resolve, reject) => {
      timeout = window.setTimeout(() => reject(error), 4000)
      port1.onmessage = ({ data }) => {
        if (typeof data === "string" && data.startsWith("data:image/png;base64,") && data.length <= 48_000_000) resolve(data)
        else reject(error)
      }
      frame.contentWindow?.postMessage("snapshot", "*", [port2])
    })
    const image = new Image()
    image.src = src
    image.style.width = "100%"
    await image.decode()
    return image
  } finally {
    clearTimeout(timeout)
    port1.close()
  }
}

/**
 * 同時に開く写し台の数。写し台ごとに配置と2フレームの描画を待つので、少ないと待ちが部品の数だけ重なる(4 では写真資料の
 * ページ画像で約120ms長い)。8 でも部品カタログのページ画像で JS ヒープの最大は約3MB 増えるだけで、開いている写しの量は部品の数によらない
 */
const STAGES_AT_ONCE = 8
/** jobs を n 個ずつ並べて走らせ、結果を jobs の順で返す。1つが失敗したら、残りは始めない */
async function limited<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = []
  let next = 0
  let failed = false
  const worker = async () => {
    while (!failed && next < jobs.length) {
      const i = next++
      try {
        out[i] = await jobs[i]()
      } catch (e) {
        failed = true
        throw e
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, worker))
  return out
}

/**
 * ブロックを写す。中の部品(部品の包みが写し台を登録した [data-block])は、写し台で描き直したものに差し替える(図は縮図の最初の見え方、
 * 図でない部品も今の列の幅ではなく決まった幅で組み直す。表の積み方のように、部品が自分の幅を測って組み方を変えるため)。widthOf はその部品を描く幅。
 * 読み手が選んだ状態を写したい部品(部品の中の React の状態は描き直すと初めに戻る)は、data-capture-live を付けると今の見え方のまま写す
 */
async function restage(live: HTMLElement, widthOf: (el: HTMLElement) => number): Promise<HTMLElement> {
  const clone = live.cloneNode(true) as HTMLElement
  const all = [live, ...live.querySelectorAll<HTMLElement>("[data-block]")]
  const cloned = [clone, ...clone.querySelectorAll<HTMLElement>("[data-block]")]
  const picked = new Set<HTMLElement>()
  for (const [i, el] of all.entries()) {
    if (!stages.has(el) || el.matches("[data-capture-live]") || el.querySelector("[data-capture-live]")) continue
    // 描き直す部品の中の部品は、外の部品と一緒に描き直される
    if ([...picked].some((p) => p.contains(el))) continue
    picked.add(el)
    const boxes = el.querySelectorAll("[data-capture-box]").length
    const s = await stages.get(el)!(null, widthOf(el))
    try {
      await settled(s.el, boxes)
      cloned[i].replaceChildren(...[...s.el.childNodes].map((n) => n.cloneNode(true)))
    } finally {
      s.done()
    }
  }
  await prepareCopy(live, clone)
  return clone
}

/**
 * ページを区切る所を決める。nodes は上から並んだブロック、cap は1枚に入れる中身の高さ(px)。返すのは [始め, 終わり) の並び。
 * 1枚に入る所までのうち、半分より下で、## の前 > ### の前 > #### の前… > ブロックの境目の順に、いちばん下の所で区切る(見出しで区切ると、各枚が節の頭から始まる)。
 * 見出しの直後では切らない(見出しだけが前の枚の終わりに残る)
 */
function planSlices(nodes: HTMLElement[], page: HTMLElement, cap: number): [number, number][] {
  const top0 = page.getBoundingClientRect().top + PAD
  const edges = nodes.map((n) => n.getBoundingClientRect().top - top0)
  const end = page.getBoundingClientRect().height - 2 * PAD
  const edge = (i: number) => (i < nodes.length ? edges[i] : end)
  const level = blockLevel
  // 見出しの前を先に選ぶ。上の段の見出し(## > ### > ####…)ほど先(## のない文書でも、### や #### の前で区切る)
  const rank = (i: number) => level(nodes[i]) || 9
  const out: [number, number][] = []
  for (let a = 0; a < nodes.length;) {
    let b = a + 1
    while (b < nodes.length && edge(b + 1) - edge(a) <= cap) b++
    if (b < nodes.length) {
      const cands = []
      for (let c = a + 1; c <= b; c++) if (edge(c) - edge(a) >= cap / 2 && !level(nodes[c - 1])) cands.push(c)
      if (cands.length) b = cands.reduce((x, c) => (rank(c) < rank(x) || (rank(c) === rank(x) && c > x) ? c : x))
    }
    out.push([a, b])
    a = b
  }
  return out
}

/** ダウンロードさせる。拡張子は Blob の形式から。サンドボックスの枠で止められても、ここでは知ることができない */
export function download(blob: Blob, name: string) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = `${name}.${extOf(blob)}`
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

/**
 * 文書の一番外の選んで見る部品(```select。選んだ項目だけを描く)。中の select は外の項目と一緒に入れ替わるので、外のものだけを番号で選ぶ。
 * devview image は、これを順に選んで、選ばれていない項目の中の図も集める
 */
const topSelects = () => [...document.querySelectorAll<HTMLElement>("main article [data-select-count]")].filter((e) => !e.parentElement?.closest("[data-select-count]"))
/** 部品が入っている一番外の select と、その項目("<select の番号>:<項目の番号>")。select の外なら "" */
const pickOf = (el: HTMLElement) => {
  const sel = topSelects().find((s) => s.contains(el))
  return sel ? `${topSelects().indexOf(sel)}:${sel.dataset.selectIndex ?? 0}` : ""
}

/** 部品の種類(大きく見るボタンの読み上げの名前は「<種類か図の題>を大きく見る」)。画面のボタンと同じ */
const partLabel = (part: HTMLElement) =>
  [...part.querySelectorAll("[data-expand]")]
    .find((b) => b.closest("[data-figure-part]") === part)
    ?.getAttribute("aria-label")
    ?.replace(/を大きく見る$/, "") ?? "図"
/**
 * 画像のバイト列を base64 にする。Uint8Array の toBase64 は、文字列を経てから btoa するより写真の先頭ページの PNG(約4.5MB)で約60ms速く、
 * 画像と同じ大きさの途中の文字列を持たない。CLI は手元の Chrome・Playwright の headless shell・Cloudflare のブラウザのどれかで撮り、
 * toBase64 のない古い版もあるので、そのときは 32KB ずつ文字列にしてから btoa する(区切るのは、引数の数の上限を超えないため)
 */
const base64 = (bytes: Uint8Array) => {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64?.()
  if (native !== undefined) return native
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const encoded = async (name: string, blob: Blob): Promise<Encoded> => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { name, data: base64(bytes), type: blob.type, ...(sizeOf(bytes) ?? (await decodedSize(blob))) }
}
/**
 * 作った画像(PNG・WebP)の大きさを、頭の数十バイトから読む。画像を復号し直して測ると、長いページの画像では1枚に 50〜100ms かかる。
 * 読めない形式なら undefined(復号して測る)
 */
function sizeOf(b: Uint8Array): { w: number; h: number } | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) }
  if (b.length <= 30 || tag(0) !== "RIFF" || tag(8) !== "WEBP") return undefined
  // VP8(非可逆)・VP8L(可逆)・VP8X(透明を含むなど)
  const chunk = tag(12)
  if (chunk === "VP8 ") return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff }
  if (chunk === "VP8L") {
    const bits = v.getUint32(21, true)
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (chunk === "VP8X") return { w: (v.getUint32(24, true) & 0xffffff) + 1, h: (v.getUint32(27, true) & 0xffffff) + 1 }
  return undefined
}
async function decodedSize(blob: Blob) {
  const bmp = await createImageBitmap(blob)
  const size = { w: bmp.width, h: bmp.height }
  bmp.close()
  return size
}
export const captureApi: Window["__devviewCapture"] = {
  // CLI の書き出し専用ページでも画像保存と同じ幅に広げる。表示中の文書には適用しない。
  fit: async (el) => {
    const width = el.offsetWidth
    const fitted = fitWide({ doc: document, style: (node) => getComputedStyle(node) }, [el], width)
    // 幅が変わった図は ResizeObserver による再配置を待ってから座標を読む。
    if (fitted > width) await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  },
  list: () =>
    captureParts().map(({ name, ids, title, heading, item, el }) => ({
      name,
      ids,
      title,
      heading,
      item,
      width: el.offsetWidth,
      pick: pickOf(el),
      shell: el.matches("[data-capture-shell]") || !!el.querySelector("[data-capture-shell]"),
    })),
  selects: () => topSelects().map((e) => Number(e.dataset.selectCount ?? 1)),
  choose: (select, item) => {
    const el = topSelects()[select]
    return !!el && chooseItem(el, item)
  },
  image: async (index, orient, type) => {
    const p = captureParts()[index]
    return encoded(p.name, await capturePart(p.el, partLabel(p.el), { orient, type }))
  },
  page: async (type) => Promise.all((await capturePage(type)).images.map((i) => encoded(i.name, i.blob))),
  sections: () => [...document.querySelectorAll<HTMLElement>("main article [data-heading]")].filter(sectionable).map((h) => h.dataset.headingText ?? h.textContent?.trim() ?? ""),
  section: async (target, type) => {
    const h = findHeading(target)
    return sectionable(h) ? Promise.all((await captureSection(h, type)).images.map((i) => encoded(i.name, i.blob))) : null
  },
}
