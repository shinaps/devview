import { useState } from "react"
import { useSpecData } from "@/lib/store"
import { ExpandOverlay } from "./Expand"

/**
 * 文書に貼った画像(スクリーンショット)。CLI が埋め込んだ data URI だけを描き、書いたパスをそのまま src にしない(1枚の HTML の外を読まない)。
 * 本文の幅に収め、小さい画像は原寸のまま(拡大するとぼやけて、実物の見え方と違ってしまう)。幅と高さは CLI が読んだ寸法で先に決め、読み込みで本文がずれないようにする。
 * 枠は濃いほうの罫(暗い画面のスクリーンショットをダークの地に置いても境目が見える)。枠は画像の外側に付け、画像そのものの幅を枠の分だけ削らない(Retina の画像が半端な倍率で縮んでぼやける)。説明はキャプションとして下に出す。
 * 押すと大きく見る画面で、本文で縮めた画像を描く大きさ(Retina の画像は半分の寸法)まで広げて見せる(画像そのものが入口なので、図の操作のボタンは付けない)
 */
export function DocImage({ alt, path }: { alt: string; path: string }) {
  const img = useSpecData().model.images[path]
  const [open, setOpen] = useState(false)
  if (!img) return null
  return (
    <figure data-image className="relative mt-7 mb-4">
      <button type="button" onClick={() => setOpen(true)} aria-label={`${alt}を大きく見る`} className="block max-w-full cursor-zoom-in overflow-hidden rounded-lg border border-line-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <img src={img.src} alt={alt} width={img.w} height={img.h} decoding="async" className="block h-auto max-w-full" />
      </button>
      <figcaption className="mt-2 text-sm text-muted-foreground">{alt}</figcaption>
      <ExpandOverlay label="スクリーンショット" open={open} onOpenChange={setOpen}>
        <div className="mx-auto w-fit overflow-hidden rounded-lg border border-line-2">
          <img src={img.src} alt={alt} width={img.w} height={img.h} className="block h-auto max-w-none" />
        </div>
      </ExpandOverlay>
    </figure>
  )
}
