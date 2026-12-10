import { ArrowDownFromLine, ArrowRightFromLine, Maximize2, Sparkles } from "lucide-react"
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { CaptureButtons } from "@/components/CaptureButtons"
import { ButtonGroup } from "@/components/ui/button-group"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { OrientCtx, OrientKeyCtx, OverlayCtx, type Orient } from "@/lib/overlay"
import { storage } from "@/lib/storage"
import { cn } from "@/lib/utils"

/**
 * 部品を画面いっぱいのオーバーレイで大きく見るボタン。すべての部品にあるので、いつも出すとうるさい。部品にマウスを載せたときと、キーボードで選んだときだけ出す。
 * 部品の枠のすぐ上(右寄せ)の、部品の上の余白に置く(中身の文字や図に重ねない。枠の縁にまたがせると、枠線がボタンを横切って切れて見える)。置く側に枠線があっても縁にかからないよう、1px 離す。
 * 置く側は上の余白をボタンの高さ(1.5rem)以上取る。ボタンは置く側の子なので、ボタンにマウスを移しても部品の上にいる扱いのまま消えない。
 * 押すと children をもう一度オーバーレイの中に描く。文書の中の部品はそのまま残るので、図の倍率や位置は閉じても変わらない。
 * 置く側の要素は relative にし、このボタンを最後の子に置く
 */
export function Expand({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <>
    {/* 画像をコピー・画像で保存のボタン。大きく見るボタンの左に並ぶ */}
    <CaptureButtons label={label} className={className}>
      {children}
    </CaptureButtons>
    <Dialog>
      {/* 札(ツールチップ)は付けない。Esc で閉じるとボタンにフォーカスが戻り、札が出て部品の上に重なるため */}
      <DialogTrigger
        render={
          <Button
            variant="outline"
            size="icon-xs"
            aria-label={`${label}を大きく見る`}
            title="大きく見る"
            data-expand
            className="absolute right-3 bottom-[calc(100%+1px)] z-10 opacity-0 transition-opacity group-hover/part:opacity-100 group-focus-within/part:opacity-100 focus-visible:opacity-100 bg-raised text-muted-foreground shadow-xs hover:text-foreground [&_svg]:size-3.5"
          />
        }
      >
        <Maximize2 aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        data-overlay
        className="top-4 left-4 h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 gap-0 p-0 motion-reduce:transition-none"
      >
        {/* 題は読み上げにだけ渡す。開いた部品を見れば何かわかり、見出しの帯は図の場所を削るだけなので画面には出さない */}
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <Body className={className}>{children}</Body>
      </DialogContent>
    </Dialog>
    </>
  )
}

const ORIENTS: { v: Orient; label: string; icon: typeof ArrowDownFromLine }[] = [
  { v: "auto", label: "自動", icon: Sparkles },
  { v: "down", label: "縦", icon: ArrowDownFromLine },
  { v: "right", label: "横", icon: ArrowRightFromLine },
]

/**
 * オーバーレイの中身。測った高さを図に渡し(図は枠をこの高さにする)、入りきらない分は縦にスクロールする。
 * 向きを変えられる図(OrientCtx の register を呼ぶ図)があれば、左上に縦・横の切り替えを出す。
 * 向きは開くたびに保存先から読む(ダイアログは閉じると中身を外すので、ここは開くたびに作られる。同じ文書のほかの図で選んだ向きも次に開いたときに効く)
 */
function Body({ className, children }: { className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | null>(null)
  const key = useContext(OrientKeyCtx)
  const [orient, setOrient] = useState<Orient>(() => {
    const v = storage.getItem(key)
    return v === "down" || v === "right" ? v : "auto"
  })
  const [orientable, setOrientable] = useState(false)
  const register = useCallback(() => setOrientable(true), [])
  const ctx = useMemo(() => ({ orient, register }), [orient, register])
  const choose = (v: Orient) => {
    setOrient(v)
    try {
      storage.setItem(key, v)
    } catch {
      // 保存できなくても、今開いている画面の向きは変わる
    }
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setH(Math.round(e.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <>
      {orientable && (
        <ButtonGroup data-orient-toggle className="absolute top-3 left-6 z-10" aria-label="図の向き">
          {ORIENTS.map((o) => (
            <Button
              key={o.v}
              variant="outline"
              size="sm"
              aria-pressed={orient === o.v}
              data-orient={o.v}
              className="text-xs aria-pressed:border-line-2 aria-pressed:bg-accent aria-pressed:text-foreground"
              onClick={() => choose(o.v)}
            >
              <o.icon aria-hidden="true" />
              {o.label}
            </Button>
          ))}
        </ButtonGroup>
      )}
      {/* 上は閉じるボタン(右上に重なる)と向きの切り替え(左上)の分だけ空ける */}
      <div ref={box} className="min-h-0 flex-1 overflow-auto p-6 pt-12">
        {h !== null && (
          <OverlayCtx value={h}>
            <OrientCtx value={ctx}>
              <div className={cn("text-base leading-[1.8]", className)}>{children}</div>
            </OrientCtx>
          </OverlayCtx>
        )}
      </div>
    </>
  )
}
