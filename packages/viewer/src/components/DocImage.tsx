import { useState } from "react"
import { useSpecData } from "@/lib/store"
import { cn } from "@/lib/utils"
import { ExpandOverlay } from "./Expand"
import { ImageFrame, imageTitle } from "./parts"
import { ZoomPane } from "./ZoomPane"

/**
 * 文書に貼った画像(スクリーンショット)。CLI が埋め込んだ data URI だけを描き、書いたパスをそのまま src にしない(1枚の HTML の外を読まない)。
 * 本文の幅に収め、小さい画像は原寸のまま(拡大するとぼやけて、実物の見え方と違ってしまう)。幅と高さは CLI が読んだ寸法で先に決め、読み込みで本文がずれないようにする。
 * 枠は濃いほうの罫(暗い画面のスクリーンショットをダークの地に置いても境目が見える)。枠は画像の外側に付け、画像そのものの幅を枠の分だけ削らない(Retina の画像が半端な倍率で縮んでぼやける)。説明はキャプションとして下に出す。
 * 押すと大きく見る画面で、画像を描く大きさ(Retina の画像は半分の寸法)を上限に全体を見せ、ほかの図と同じ操作で拡大して細部を見る(画像そのものが入口なので、図の操作のボタンは付けない)
 */
export function DocImage({ alt, path }: { alt: string; path: string }) {
  const img = useSpecData().model.images[path]
  // 埋め込めなかった画像(serve で見つからない・大きすぎるなど。check がエラーで知らせる)は、キャプションも余白も残さない
  if (!img) return null
  return (
    <figure data-image className="relative mt-7 mb-4">
      <ZoomableImage alt={alt} img={img} />
      <figcaption className="mt-2 text-sm text-muted-foreground">{alt}</figcaption>
    </figure>
  )
}

/**
 * 表のセルの画像。1行の画像と同じく押すと大きく見られ、列の幅に収まるよう縮める。
 * キャプションは出さない: 並べた画像が何かは列の見出しや行の頭のセルが示す(同じことを画像ごとに書き添えると、見出しの言い直しになる)。
 * 説明の長さが画像ごとに違うと、キャプションの行数の分だけ画像の下がずれ、並べて比べる表の揃いが崩れる。説明は読み上げ(alt と押す所の名前)に使う。
 * 横の位置はセルの揃え(text-align)に従う(inline-block)。画像の列は既定で中央、区切りの行の :--- / ---: で左・右にも寄せられる
 */
export function CellImage({ alt, path }: { alt: string; path: string }) {
  const img = useSpecData().model.images[path]
  if (!img) return null
  return (
    <span data-image data-cell-image className="inline-block max-w-full align-middle">
      <ZoomableImage alt={alt} img={img} inline />
    </span>
  )
}

function ZoomableImage({ alt, img, inline }: { alt: string; img: { src: string; w: number; h: number }; inline?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ImageFrame alt={alt} onOpen={() => setOpen(true)} className={cn("max-w-full align-middle", inline ? "inline-block" : "block")}>
        <img src={img.src} alt={alt} width={img.w} height={img.h} decoding="async" className="block h-auto max-w-full" />
      </ImageFrame>
      {/* 大きく見る画面は、ほかの図と同じ枠(ZoomPane)で拡大縮小・移動する。開いたときは全体が見える大きさで枠の真ん中に置く。
          絵の大きさは画像を描く大きさに枠線(左右・上下 1px ずつ)を足したもの */}
      <ExpandOverlay label={imageTitle(alt)} open={open} onOpenChange={setOpen}>
        <ZoomPane width={img.w + 2} height={img.h + 2} label={imageTitle(alt)} whole>
          <ImageFrame alt={alt}>
            {/* ドラッグで絵を動かすので、画像そのものをドラッグで持ち出させない */}
            <img src={img.src} alt={alt} width={img.w} height={img.h} draggable={false} className="block max-w-none" />
          </ImageFrame>
        </ZoomPane>
      </ExpandOverlay>
    </>
  )
}
