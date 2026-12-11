import type { ImageNote } from "@shinaps/devview-schema"
import { useLayoutEffect, useRef, useState } from "react"
import { useFontsVersion } from "@/lib/measure"
import { useSpecData } from "@/lib/store"
import { cn } from "@/lib/utils"
import { ExpandOverlay } from "./Expand"
import { ImageFrame, imageTitle } from "./parts"
import { ZoomPane } from "./ZoomPane"

type Img = { src: string; w: number; h: number }

/**
 * 注釈の色。既定はツールチップと同じ暗い面、言葉を書けば差分のピルと同じ意味の色(新規は緑・変更は橙・問題は赤)。
 * 色の付いた吹き出しの文字は地の色(ライトでは白、ダークでは黒に近い色)にし、どちらのテーマでも色の上で読める
 */
const TONE: Record<string, { fill: string; text: string; border: string; bg: string }> = {
  新規: { fill: "fill-new", text: "text-bg", border: "border-new", bg: "bg-new" },
  変更: { fill: "fill-mod", text: "text-bg", border: "border-mod", bg: "bg-mod" },
  問題: { fill: "fill-err", text: "text-bg", border: "border-err", bg: "bg-err" },
}
const PLAIN = { fill: "fill-tip", text: "text-tip-ink", border: "border-tip", bg: "bg-tip" }
const toneOf = (n: ImageNote) => (n.tone && TONE[n.tone]) || PLAIN
type Box = { x0: number; y0: number; x1: number; y1: number }
type Side = "right" | "left" | "below" | "above"
/**
 * 吹き出しの置き場所。anchor は口の先が指す所の、吹き出しの辺に沿った位置(吹き出しの左上から)。
 * w・h は置き場所を決めたときに測った吹き出しの大きさ。吹き出しの形はこの大きさで描く(形だけ別に測ると、列の幅で折り返しが変わったとき、置き場所と形と文字が別々の大きさになる)
 */
type Place = { x: number; y: number; side: Side; anchor: number; w: number; h: number }

/** 吹き出しと指す所の間(口の長さ)。口の先がちょうど指す所に届く */
const GAP = 10
/** 口の付け根が辺へなめらかに広がる幅(片側) */
const FLARE = 4
/** 口(付け根の広がりまで)を吹き出しの角の丸みに掛けない */
const CORNER = 8 + 4 + FLARE
/** 吹き出しどうしの間 */
const APART = 6
/** 点を指す注釈の、ほかの吹き出しに隠させない範囲(指す所の周り) */
const POINT = 8
/** 画像の上・下に吹き出しを出せる広さ。出したぶんだけ図の上下を空ける */
const EXT = 160

/**
 * 注釈の吹き出しを付けた画像(```image)。画面のどこに何があるか・何が変わったかを、画像の上の吹き出しで、指す所の隣に書く。
 * 注釈を画像の下に箇条書きで並べると、読み手が文と画面の場所を目で突き合わせることになるため。
 * 吹き出しは本文の文字の大きさのまま(画像と一緒に縮めると、列の幅で文字が読めない大きさになる)。画像は列の幅に収め、中央に置く。
 * 吹き出しは、指す所の右・左・下・上のうち、本文の列の幅からはみ出さず、ほかの吹き出しにも、どの指す所にも重ならない所に置く。
 * 画像の中身を隠す面積と、画像の上下にはみ出して図を高くする分の少ない所を選ぶ(横の余白に出せればそこ、出せなければ画像の上下)。
 * どれか1つでも置けないとき(狭い列・注釈が多い画像)は、吹き出しをやめ、指す所に番号を付けて、注釈を番号つきで画像の下に並べる
 * (一部だけ番号にすると、読み手が2つの読み方を行き来する)。
 * 吹き出しの地は、ツールチップと同じ、ライトでもダークでも暗い面(tip)。どんな色のスクリーンショットの上でも文字が読める。影は付けない
 */
export function ImageNotes({ alt, path, notes }: { alt: string; path: string; notes: ImageNote[] }) {
  const img = useSpecData().model.images[path]
  const [open, setOpen] = useState(false)
  if (!img) return null
  return (
    <figure data-block="image-notes" data-image-notes className="mt-7 mb-4">
      <NotesView alt={alt} img={img} notes={notes} onOpen={() => setOpen(true)} />
      <figcaption className="mt-2 text-sm text-muted-foreground">{alt}</figcaption>
      <ExpandOverlay label={imageTitle(alt)} open={open} onOpenChange={setOpen}>
        <NotesZoom alt={alt} img={img} notes={notes} />
      </ExpandOverlay>
    </figure>
  )
}

/**
 * 大きく見る画面。画像を描く大きさ(Retina の画像は半分の寸法)で吹き出しを置いた全体を1枚の絵として、ほかの図と同じ枠(ZoomPane)で拡大縮小・移動する
 * (吹き出しは本文の文字の大きさで測って置くので、置いた後の全体を拡大縮小すれば、吹き出しと指す所の位置がずれない)。
 * 枠の大きさは、置いた全体を描いてから測る(吹き出しの上下にはみ出す分と、一覧にしたときの一覧の高さを含む)
 */
function NotesZoom({ alt, img, notes }: { alt: string; img: Img; notes: ImageNote[] }) {
  const [frame, setFrame] = useState({ w: img.w, h: img.h })
  return (
    <ZoomPane width={frame.w} height={frame.h} label={imageTitle(alt)} whole>
      <NotesView alt={alt} img={img} notes={notes} full onFrame={setFrame} />
    </ZoomPane>
  )
}

/** 大きく見る画面で、画像の左右に吹き出しを出せる幅(吹き出しの幅の上限と口の長さ)。置いた後は、使わなかった分を切り詰める */
const SIDE = 352 + GAP

/**
 * full: 大きく見る画面。画像を描く大きさ(Retina の画像は半分の寸法)のまま、左右に吹き出しを出せる幅(SIDE)を空けて置き、
 * 置いた後は画像と吹き出しの範囲だけの大きさにして onFrame で知らせる(ZoomPane に渡す1枚の絵の大きさ)
 */
function NotesView({ alt, img, notes, full, onOpen, onFrame }: { alt: string; img: Img; notes: ImageNote[]; full?: boolean; onOpen?: () => void; onFrame?: (size: { w: number; h: number }) => void }) {
  const outer = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const tips = useRef<(HTMLDivElement | null)[]>([])
  const [width, setWidth] = useState(0)
  // null: まだ測っていない。"list": 吹き出しを置けないので、番号と画像の下の一覧にする
  const [placed, setPlaced] = useState<{ places: Place[]; top: number; bottom: number } | "list" | null>(null)
  const places = placed && placed !== "list" ? placed.places : placed
  const iw = full ? img.w : Math.min(img.w, width || img.w)
  const ih = (img.h * iw) / img.w
  const W = full ? img.w + 2 * SIDE : Math.max(width, iw)
  const ix = (W - iw) / 2
  // 指す所(本文の列の中の位置)。点は大きさ 0 の範囲
  const targets: Box[] = notes.map((n) => {
    const x0 = ix + (n.x / 100) * iw
    const y0 = (n.y / 100) * ih
    return n.w !== undefined && n.h !== undefined ? { x0, y0, x1: x0 + (n.w / 100) * iw, y1: y0 + (n.h / 100) * ih } : { x0, y0, x1: x0, y1: y0 }
  })

  useLayoutEffect(() => {
    const el = box.current
    // 大きく見る画面では列の幅を測らない(幅は画像の大きさから決める)
    if (!el || full) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [full])

  // 吹き出しの大きさを測ってから置き場所を決める(文の長さで大きさが決まるので、描いてみないと分からない)。
  // 文字の形を読み終えたときも測り直す(読み込む前の字形で測った大きさのままだと、文字が吹き出しからはみ出す)
  const fonts = useFontsVersion()
  const key = `${W}:${ih}:${fonts}`
  useLayoutEffect(() => {
    if (!full && !width) return
    const sizes = tips.current.slice(0, notes.length).map((t) => ({ w: t?.offsetWidth ?? 0, h: t?.offsetHeight ?? 0 }))
    setPlaced(placeAll(targets, sizes, { W, H: ih, image: { x0: ix, y0: 0, x1: ix + iw, y1: ih } }) ?? "list")
    // targets は key(幅と高さ)と notes から決まる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, notes])

  const list = places === "list"
  // 画像の上・下にはみ出した吹き出しの分だけ、図の上下を空ける(画像の上端を 0 とした置き場所を、空けた分だけ下げて描く)
  const top = placed && placed !== "list" ? placed.top : 0
  const bottom = placed && placed !== "list" ? placed.bottom : 0
  // 大きく見る画面で切り詰める左右の範囲: 画像と、置いた吹き出し
  const shown = places && !list ? places : []
  const x0 = Math.min(ix, ...shown.map((p) => p.x))
  const x1 = Math.max(ix + iw, ...shown.map((p) => p.x + p.w))
  useLayoutEffect(() => {
    const el = outer.current
    if (!el || !onFrame) return
    const report = () => onFrame({ w: el.offsetWidth, h: el.offsetHeight })
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [onFrame])
  return (
    <div ref={outer} style={full ? { width: x1 - x0 } : undefined}>
      <div ref={box} data-image-notes-box={list ? "list" : places ? "bubbles" : undefined} className="relative" style={full ? { height: top + ih + bottom, width: W, marginLeft: -x0 } : { height: top + ih + bottom }}>
        <ImageFrame alt={alt} onOpen={onOpen} className="absolute top-0" style={{ left: ix, top, width: iw }}>
          {/* 大きく見る画面ではドラッグで絵を動かすので、画像そのものをドラッグで持ち出させない */}
          <img src={img.src} alt={alt} width={img.w} height={img.h} decoding="async" draggable={!full} className="block h-auto w-full" />
        </ImageFrame>
        {notes.map((n, i) => {
          const t = targets[i]
          const p = places && !list ? places[i] : undefined
          return (
            <div key={i} className="contents">
              {/* 範囲の注釈は、その範囲を枠で囲む。暗い線と明るい線を重ね、明るい画面でも暗い画面でも見える */}
              {n.w !== undefined && (
                <span
                  aria-hidden
                  data-image-notes-area
                  className={cn("pointer-events-none absolute rounded-sm border-2 outline-1 outline-tip-ink", toneOf(n).border)}
                  style={{ left: t.x0 - 2, top: top + t.y0 - 2, width: t.x1 - t.x0 + 4, height: t.y1 - t.y0 + 4 }}
                />
              )}
              {/* 番号は、範囲なら枠の左上の角に、点ならその点に置く(範囲の真ん中に置くと、指している中身を番号が隠す) */}
              {list && (
                <span aria-hidden data-image-notes-mark className={cn("pointer-events-none absolute flex size-6 items-center justify-center rounded-full text-xs font-semibold outline-1 outline-tip-ink", toneOf(n).bg, toneOf(n).text)} style={{ left: t.x0 - 12, top: top + t.y0 - 12 }}>
                  {i + 1}
                </span>
              )}
              {/* 一覧にしたときも吹き出しは隠して描いておく(列の幅が広がったら、測り直して吹き出しに戻す) */}
              {(
                <div
                  ref={(el) => {
                    tips.current[i] = el
                  }}
                  data-image-notes-note={i + 1}
                  data-side={p?.side}
                  className={cn("pointer-events-none absolute isolate w-max px-3 py-1.5 text-sm leading-normal whitespace-pre-line", toneOf(n).text, (!p || list) && "invisible")}
                  style={{ left: p?.x ?? 0, top: top + (p?.y ?? 0), maxWidth: Math.min(352, W * 0.45) }}
                >
                  {p && !list && <Bubble place={p} fill={toneOf(n).fill} />}
                  <span data-image-notes-text>{n.text}</span>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {list && (
        <ol data-image-notes-list className="mt-3 grid gap-1.5">
          {notes.map((n, i) => (
            <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-2">
              <span className={cn("flex size-6 items-center justify-center self-start rounded-full text-xs font-semibold", toneOf(n).bg, toneOf(n).text)}>{i + 1}</span>
              <span className="whitespace-pre-line">{n.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** 吹き出しの角の丸み */
const RADIUS = 8
/** 角を円に近い3次曲線で描く制御点の位置 */
const K = 0.5523

/**
 * 吹き出しの形。体と口を1つの線で描き、1つの地の色で塗って、1つの細い明るい縁で囲む
 * (口を別の形で重ねると、暗い画面の上では体と口の境目や、口だけ縁のない所が見える)。
 * 口の付け根は辺に沿う向きから始まって先へ細くなり、辺と口の間に角が立たない。
 * 縁は暗い画面の上で吹き出しの形を見せるため(明るい画面の上では地の暗さで見える)。at は吹き出しの辺に沿った口の先の位置
 */
function Bubble({ place: { w, h, side, anchor }, fill }: { place: Place; fill: string }) {
  return (
    <svg aria-hidden data-image-notes-shape className="absolute inset-0 -z-10 size-full overflow-visible">
      <path d={bubblePath(w, h, side, anchor)} className={cn(fill, "stroke-tip-ink/45")} strokeWidth={1} />
    </svg>
  )
}

/** 口を左の辺に置いた形を描き、置く向きに合わせて写す(左右は鏡に、上下は縦横を入れ替える) */
function bubblePath(w: number, h: number, side: Side, a: number) {
  const across = side === "right" || side === "left"
  // 写す前の形の幅と高さ(口は左の辺)
  const [W, H] = across ? [w, h] : [h, w]
  const map = (x: number, y: number): [number, number] =>
    side === "right" ? [x, y] : side === "left" ? [w - x, y] : side === "below" ? [y, x] : [y, h - x]
  const r = RADIUS
  const k = K * r
  const s = 8 + FLARE
  const P = (...xy: number[]) => {
    const out: string[] = []
    for (let i = 0; i < xy.length; i += 2) out.push(map(xy[i], xy[i + 1]).map((v) => +v.toFixed(2)).join(" "))
    return out.join(" ")
  }
  return [
    `M${P(r, 0)}`,
    `L${P(W - r, 0)}`,
    `C${P(W - r + k, 0, W, r - k, W, r)}`,
    `L${P(W, H - r)}`,
    `C${P(W, H - r + k, W - r + k, H, W - r, H)}`,
    `L${P(r, H)}`,
    `C${P(r - k, H, 0, H - r + k, 0, H - r)}`,
    `L${P(0, a + s)}`,
    `C${P(0, a + s - 5, -6, a + 2.5, -GAP + 1.2, a + 0.8)}`,
    `Q${P(-GAP, a, -GAP + 1.2, a - 0.8)}`,
    `C${P(-6, a - 2.5, 0, a - s + 5, 0, a - s)}`,
    `L${P(0, r)}`,
    `C${P(0, r - k, r - k, 0, r, 0)}`,
    "Z",
  ].join("")
}

const overlaps = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad
const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/**
 * 吹き出しを注釈の順に1つずつ置く。指す所の右・左・下・上のうち、幅 W の中に収まり、画像の上下には EXT までしかはみ出さず、口が角に掛からず、
 * 置いた吹き出しにもどの指す所にも重ならない所を選ぶ。そのうち、画像に重なる面積と、画像の上下にはみ出す高さ × 吹き出しの幅の和が小さい所を先にする。
 * 1つでも置けなければ undefined(番号と一覧にする)。top・bottom は、画像の上・下にはみ出した高さ(図の上下を空ける分)
 */
export function placeAll(targets: Box[], sizes: { w: number; h: number }[], { W, H, image }: { W: number; H: number; image: Box }): { places: Place[]; top: number; bottom: number } | undefined {
  const keep = targets.map((t) => ({ x0: t.x0 - (t.x1 === t.x0 ? POINT : 0), y0: t.y0 - (t.y1 === t.y0 ? POINT : 0), x1: t.x1 + (t.x1 === t.x0 ? POINT : 0), y1: t.y1 + (t.y1 === t.y0 ? POINT : 0) }))
  const placed: Box[] = []
  const out: Place[] = []
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    const { w, h } = sizes[i]
    if (!w || !h) return undefined
    const cx = (t.x0 + t.x1) / 2
    const cy = (t.y0 + t.y1) / 2
    const cands: (Place & { box: Box })[] = []
    for (const side of ["right", "left", "below", "above"] as Side[]) {
      const across = side === "right" || side === "left"
      const x = side === "right" ? t.x1 + GAP : side === "left" ? t.x0 - GAP - w : clamp(cx - w / 2, 0, W - w)
      // 横に置くときは、なるべく画像の高さの中に(はみ出させるのは、画像より背の高い吹き出しか、端の近くを指すときだけ)
      const y = side === "below" ? t.y1 + GAP : side === "above" ? t.y0 - GAP - h : clamp(cy - h / 2, Math.min(0, cy - h + CORNER), Math.max(H - h, cy - CORNER))
      const anchor = across ? cy - y : cx - x
      const box = { x0: x, y0: y, x1: x + w, y1: y + h }
      if (x < 0 || box.x1 > W || y < -EXT || box.y1 > H + EXT) continue
      if (anchor < CORNER || anchor > (across ? h : w) - CORNER) continue
      if (placed.some((b) => overlaps(b, box, APART)) || keep.some((k) => overlaps(k, box))) continue
      cands.push({ x, y, side, anchor, w, h, box })
    }
    if (!cands.length) return undefined
    // はみ出す高さは、今までに置いた吹き出しが空けた分を超える所だけ数える(一度空けた上下の余白は、ほかの吹き出しも使える)
    const top = Math.max(0, ...placed.map((b) => -b.y0))
    const bottom = Math.max(0, ...placed.map((b) => b.y1 - H))
    const cost = (c: { box: Box }) => area(c.box, image) + (Math.max(0, -c.box.y0 - top) + Math.max(0, c.box.y1 - H - bottom)) * (c.box.x1 - c.box.x0)
    const best = cands.reduce((a, b) => (cost(b) < cost(a) ? b : a))
    placed.push(best.box)
    out.push({ x: best.x, y: best.y, side: best.side, anchor: best.anchor, w, h })
  }
  return { places: out, top: Math.max(0, ...placed.map((b) => -b.y0)), bottom: Math.max(0, ...placed.map((b) => b.y1 - H)) }
}
