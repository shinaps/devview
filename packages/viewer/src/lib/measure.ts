let ctx: CanvasRenderingContext2D | null = null

/** 文字の幅を実際のフォントで測る(図の箱やラベルの大きさを文字に合わせる)。mono なら等幅のフォントで測る */
export function textWidth(text: string, size: number, weight: number, mono = false) {
  ctx ??= document.createElement("canvas").getContext("2d")
  if (!ctx) return [...text].length * size
  const font = getComputedStyle(document.documentElement).getPropertyValue(mono ? "--font-mono" : "--font-sans").trim() || (mono ? "monospace" : "sans-serif")
  ctx.font = `${weight} ${size}px ${font}`
  return Math.ceil(ctx.measureText(text).width)
}
