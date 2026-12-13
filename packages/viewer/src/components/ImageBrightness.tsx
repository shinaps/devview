import { Contrast } from "lucide-react"
import { createContext, useContext, useMemo, useState, type ReactNode, type ComponentProps, type CSSProperties } from "react"
import { documentKey } from "@/lib/model"
import { useSpecData } from "@/lib/store"
import { storage } from "@/lib/storage"
import type { DocImage } from "@shinaps/devview-schema"
import { cn, theme } from "@/lib/utils"
import { Button } from "./ui/button"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./ui/popover"

export type ReaderPhoto = DocImage & { id: string }

// serve の再読込でオブジェクトが入れ替わっても同じ文書・パスの設定を引き継ぎ、古い画像データを保持しない。
export function useReaderPhoto(path: string) {
  const data = useSpecData()
  const id = documentKey(data)
  // 同じ src のまま保存通知を受けるとブラウザは load を発火しない。画像の内容が変わるまでは測定値を共有する。
  const { src, w, h } = data.model.images[path] ?? {}
  return useMemo(() => (src ? { src, w, h, id: JSON.stringify([id, path]) } : undefined), [src, w, h, id, path])
}

const key = "devview:image-brightness"
const minimum = 40
const brightScreen = 65
function initial() {
  const n = Number(storage.getItem(key))
  return Number.isInteger(n) && n >= minimum && n <= 100 ? n : null
}

// 拡大と本文で同じ画像を再解析しない。文書を手放したら結果も解放する。
const estimates = new WeakMap<DocImage, number>()
function measure(el: HTMLImageElement) {
  try {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext("2d")
    if (!ctx) return 100
    ctx.drawImage(el, 0, 0, 32, 32)
    const { data } = ctx.getImageData(0, 0, 32, 32)
    let bright = 0
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      if ((luma * data[i + 3]) / 255 >= 210) bright++
    }
    // 暗い画面の文字・小さなハイライトは無視し、明るい面が4分の3を占める画面で下限に達する。
    const fraction = Math.min(1, Math.max(0, (bright / 1024 - 0.25) / 0.5))
    return Math.round(100 - (100 - brightScreen) * fraction)
  } catch {
    return 100
  }
}

type Preferences = { level: number | null; overrides: Map<string, number>; change: (value: number | null, img?: ReaderPhoto) => void }
const Settings = createContext<Preferences | null>(null)

export function ImageBrightnessProvider({ children }: { children: ReactNode }) {
  const [level, setLevel] = useState(initial)
  // 個別設定は同じ文書内の画像と拡大表示で共有し、別の資料には持ち越さない。
  const [overrides, setOverrides] = useState(() => new Map<string, number>())
  function change(value: number | null, img?: ReaderPhoto) {
    if (img) {
      const next = new Map(overrides)
      if (value === null) next.delete(img.id)
      else next.set(img.id, value)
      setOverrides(next)
      return
    }
    setLevel(value)
    setOverrides(new Map())
    try {
      storage.setItem(key, value === null ? "auto" : String(value))
    } catch {
      /* 保存できない環境でも閲覧中は反映する */
    }
  }
  return <Settings value={{ level, overrides, change }}>{children}</Settings>
}

export function ReaderImage({ img, className, ...props }: ComponentProps<"img"> & { img: ReaderPhoto }) {
  const prefs = useContext(Settings)
  const [sample, setSample] = useState<{ img: ReaderPhoto; value: number }>()
  const estimated = sample?.img === img ? sample.value : estimates.get(img)
  const level = prefs?.overrides.get(img.id) ?? prefs?.level
  // バッチ出力は閲覧設定を持たない。自動時は読み込み直後に白い画面が一瞬光らないよう抑えておく。
  return (
    <img
      data-reader-image
      {...props}
      src={img.src}
      width={img.w}
      height={img.h}
      className={cn(className, prefs && (level == null ? "dark:brightness-(--image-level)" : "brightness-(--image-level)"), "print:filter-none!")}
      style={{ "--image-level": (level ?? estimated ?? brightScreen) / 100 } as CSSProperties}
      onLoad={(e) => {
        if (!prefs) return
        const value = estimates.get(img) ?? measure(e.currentTarget)
        estimates.set(img, value)
        setSample({ img, value })
      }}
    />
  )
}

export function BrightnessControl({ img, expanded = false }: { img?: ReaderPhoto; expanded?: boolean }) {
  const prefs = useContext(Settings)
  const [open, setOpen] = useState(false)
  if (!prefs) return null
  const { level, overrides, change } = prefs
  const label = img ? "この画像の明るさ" : "画像の明るさ"
  const selected = img ? overrides.get(img.id) : level
  const automatic = selected == null
  const autoValue = !open || theme() === "light" ? 100 : img ? (estimates.get(img) ?? brightScreen) : brightScreen
  const value = selected ?? level ?? autoValue
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-image-brightness
        data-capture-hide
        aria-label={label}
        title={label}
        render={
          <Button
            variant={img ? "outline" : "ghost"}
            size="icon-sm"
            className={cn(
              img && "absolute z-10 print:hidden",
              expanded
                ? "top-3 right-12"
                : img && "top-2 right-2 opacity-0 group-hover/shot:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100",
            )}
          />
        }
      >
        <Contrast aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" elevated={expanded} className="max-w-[calc(100vw-1.5rem)] gap-3 p-4 shadow-lg print:hidden">
        <div className="flex items-center justify-between">
          <PopoverTitle className="text-sm text-ink">{label}</PopoverTitle>
          <span className="text-sm tabular-nums text-muted-foreground">{!img && automatic && value < 100 ? value + "〜100" : value}%</span>
        </div>
        <input
          aria-label={label}
          type="range"
          aria-valuetext={automatic && !img ? "自動" : value + "%"}
          min={minimum}
          max={100}
          value={value}
          onChange={(e) => change(e.currentTarget.valueAsNumber, img)}
          className="h-5 w-full cursor-pointer accent-ink"
        />
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="ghost" aria-pressed={automatic} onClick={() => change(null, img)}>
            {img ? "全体に合わせる" : "自動"}
          </Button>
          <Button size="sm" variant="ghost" aria-pressed={selected === 100} onClick={() => change(100, img)}>
            原色で見る
          </Button>
        </div>
        {!img && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {overrides.size ? "全体を変更すると個別の設定が解除されます。" : "自動ではダークモードで明るい画像だけを抑えます。"}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
