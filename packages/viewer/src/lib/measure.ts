import { useEffect, useState } from "react"

/**
 * 1rem の px。図の箱や余白は rem で決め、ここで px に直して ELK や SVG に渡す
 * (利用者が文字の大きさを変えても、図の中の文字と箱が同じ比で大きくなる。ブラウザの倍率は px ごと大きくなるので、もとから揃う)
 */
export const REM = (typeof document !== "undefined" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16
export const rem = (n: number) => n * REM

/** 文字の大きさのトークン(styles.css の --text-*)の px。図の文字の幅を測るのに使う */
export const FONT = { fine: rem(0.8125), sm: rem(1), base: rem(1.0625), lg: rem(1.25) }

let ctx: CanvasRenderingContext2D | null = null

/** 文字の幅を実際のフォントで測る(図の箱やラベルの大きさを文字に合わせる)。mono なら等幅のフォントで測る */
export function textWidth(text: string, size: number, weight: number, mono = false) {
  ctx ??= document.createElement("canvas").getContext("2d")
  if (!ctx) return [...text].length * size
  const font = getComputedStyle(document.documentElement).getPropertyValue(mono ? "--font-mono" : "--font-sans").trim() || (mono ? "monospace" : "sans-serif")
  ctx.font = `${weight} ${size}px ${font}`
  return Math.ceil(ctx.measureText(text).width)
}

/**
 * 文字の形(Web フォント)を読み終えるたびに増える数。読み終わる前に測った幅は代わりのフォントの幅なので、読み終えたら測り直す。
 * 最初のカードを描く時点ではフォントの読み込みがまだ始まっていない(status が loaded に見える)ことがあるので、
 * 「読み込み済みか」ではなく読み込みが終わった知らせ(loadingdone)を聞く
 */
export function useFontsVersion() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const fonts = typeof document === "undefined" ? undefined : document.fonts
    if (!fonts) return
    let live = true
    const bump = () => live && setN((x) => x + 1)
    fonts.addEventListener("loadingdone", bump)
    fonts.ready.then(bump)
    return () => {
      live = false
      fonts.removeEventListener("loadingdone", bump)
    }
  }, [])
  return n
}
