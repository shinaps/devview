import { useSyncExternalStore, useState, useLayoutEffect, type RefObject } from "react"

/**
 * 1rem の px。図の箱や余白は rem で決め、ここで px に直して ELK や SVG に渡す
 * (ブラウザの文字の大きさの設定を変えていても、図の中の文字と箱が同じ比で大きくなる。ブラウザの倍率は px ごと大きくなるので、もとから揃う)。
 * 値は文書を開いたときに一度だけ読む。図の寸法の定数(各図の rem(…))も読み込み時に決まるので、開いたまま文字の大きさを変えた分は、開き直すまで図に効かない
 */
export const REM = (typeof document !== "undefined" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16
export const rem = (n: number) => n * REM
/** 本文の列の既定の幅(rem)。日本語の文が読みやすい行の長さ(1行に約40字)にする */
export const COLUMN_REM = 52
/**
 * 画像(部品・ページ・節)の土台の幅(px): 今見えている本文の列の幅。下限は既定の列の幅。
 * 読み手が広い画面や列の幅の取っ手で列を広げ、表やコードが見切れずに出ているなら、画像もその幅で撮る(画像のときだけ折り返したり縮めたりしない。見たとおり)。
 * 狭い画面(スマホ・狭い窓)では列が既定より狭いので、既定の幅まで広げて撮る(端末によって画像が小さくならない)。
 * devview image は列を変えていない広い窓で開くので、既定の幅になる
 */
export const imageWidth = () => {
  const col = typeof document === "undefined" ? 0 : (document.querySelector<HTMLElement>("main article[data-doc-id]")?.offsetWidth ?? 0)
  return Math.max(COLUMN_REM * REM, col)
}
/**
 * 広い表・コード・差分(土台の幅で横に送る所)のために画像を広げる上限(中身の幅、px)。既定の列の2倍(約 1660px)か、土台の幅の広いほう。
 * 貼った先(PR・チャット)は画像を幅 700〜1000px ほどに縮めて出す。既定の列の2倍までなら、縮めて出されても文字は等倍の半分で、拡大すれば読める。
 * 上限を土台の幅に合わせて伸ばす(土台の2倍など)と、列を広げた読み手の画像がさらに倍に広がり、貼った先では文字が読めない大きさまで縮む。
 * 一方、土台より狭い上限で切ると、画面で見切れずに出ている表まで画像で折り返すので、土台の幅は下回らない
 */
export const wideCap = () => Math.max(2 * COLUMN_REM * REM, imageWidth())

/** 文字の大きさのトークン(styles.css の --text-*)の px。図の文字の幅を測るのに使う */
export const FONT = { fine: rem(0.8125), sm: rem(1), base: rem(1.0625), lg: rem(1.25) }

/** 札(Badge の既定の大きさ)の、文字のほかの幅: 左右の余白(px-1.5)と枠線。文字は text-fine で測る */
export const BADGE_CHROME = rem(0.75) + 2
/** 札の幅(新規・変更のピルなど。text-fine の 600 で測る)。箱の幅や札の置き場所を、描く札と同じ幅で決めるため */
export const badgeWidth = (text: string) => textWidth(text, FONT.fine, 600) + BADGE_CHROME

let ctx: CanvasRenderingContext2D | null = null

/** 文字の幅を実際のフォントで測る(図の箱やラベルの大きさを文字に合わせる)。mono なら等幅のフォントで測る */
export function textWidth(text: string, size: number, weight: number, mono = false) {
  if (typeof document !== "undefined") ctx ??= document.createElement("canvas").getContext("2d")
  if (!ctx) return [...text].length * size
  const font =
    getComputedStyle(document.documentElement)
      .getPropertyValue(mono ? "--font-mono" : "--font-sans")
      .trim() || (mono ? "monospace" : "sans-serif")
  ctx.font = `${weight} ${size}px ${font}`
  return Math.ceil(ctx.measureText(text).width)
}

let probe: HTMLSpanElement | null = null
const cssCache = new Map<string, number>()
// ガイドのページごとに読み込み済みフォントを待つと、図を開くたびに同じ配置を計算し直す。
// 文字の形が変わるときだけ、計測結果と React 側の配置を一緒に更新する。
let fontsVersion = 0
const listeners = new Set<() => void>()
if (typeof document !== "undefined")
  document.fonts?.addEventListener("loadingdone", () => {
    cssCache.clear()
    fontsVersion++
    for (const notify of listeners) notify()
  })

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}
const version = () => fontsVersion

export function useFontsVersion() {
  return useSyncExternalStore(subscribe, version, version)
}

/**
 * 本文と同じ字形の設定(font-feature-settings)で出す文字の幅。tabular なら数字を等幅にする。canvas ではこれらを指定できず、
 * 「2026-01-06」のような目盛りが1割ほど狭く測れて隣の目盛りと重なり、枠の端に寄せた名前がはみ出すので、同じ設定の見えない span を置いて測る
 */
export function cssWidth(text: string, size: number, weight: number, tabular = false) {
  if (typeof document === "undefined") return textWidth(text, size, weight)
  // 測るたびに配置を計算し直すので、同じ文字は覚えておく(グラフはマウスを動かすたびに描き直し、目盛りを全部測る)。
  const key = `${weight} ${size} ${tabular ? 1 : 0} ${text}`
  const hit = cssCache.get(key)
  if (hit !== undefined) return hit
  if (!probe) {
    probe = document.createElement("span")
    probe.setAttribute("aria-hidden", "true")
    Object.assign(probe.style, { position: "absolute", left: "-9999px", top: "0", visibility: "hidden", whiteSpace: "pre", pointerEvents: "none" })
    document.body.append(probe)
  }
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim() || "sans-serif"
  // font の一括指定は font-variant-numeric を戻すので、その後で等幅にする
  probe.style.font = `${weight} ${size}px ${font}`
  probe.style.fontVariantNumeric = tabular ? "tabular-nums" : ""
  probe.textContent = text
  const w = Math.ceil(probe.getBoundingClientRect().width)
  // serve で長時間文書を入れ替えても古い目盛りを保持し続けない。
  if (cssCache.size >= 4096) cssCache.clear()
  cssCache.set(key, w)
  return w
}

// 初回の ResizeObserver 通知は仮の幅で描いた後に来る。描画前に同じ内容幅を測り、
// 縮図の中でも transform で縮小される前の幅を使う。
export function useBoxWidth(ref: RefObject<HTMLElement | null>, min = 0) {
  const [width, setWidth] = useState(760)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const style = getComputedStyle(el)
    const update = (w: number) => setWidth(Math.max(min, Math.round(w)))
    update(el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, min])
  return width
}
