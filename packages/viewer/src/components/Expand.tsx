import { ArrowDownFromLine, ArrowRightFromLine, Sparkles } from "lucide-react"
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { FigureActions } from "@/components/CaptureButtons"
import { useCaptureStage } from "@/components/CaptureStage"
import { NoTools, ToolsProvider } from "@/components/PartTools"
import { ButtonGroup } from "@/components/ui/button-group"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { OrientCtx, OrientKeyCtx, OverlayCtx, type Orient } from "@/lib/overlay"
import { InLayer, useLayer, useScope } from "@/lib/share"
import { storage } from "@/lib/storage"
import { cn } from "@/lib/utils"

/**
 * 図の包み(部品の包み Part が、図の部品にだけ使う)。図の操作のボタン(画像をコピー・画像で保存・大きく見る)を作って置き場所(PartTools)に渡し、
 * 写し台(画像のための描き直し)と大きく見る画面を持つ。part は部品の要素(写す対象)。
 * ボタンは図が自分の枠の内側の一番上の行に置く(components/PartTools)。いつも見えている
 */
export function FigureTools({ label, className, part, children }: { label: string; className?: string; part: RefObject<HTMLElement | null>; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const stage = useCaptureStage(part, children, className)
  const partEl = useCallback(() => part.current, [part])
  return (
    <>
      {stage}
      <ToolsProvider value={<FigureActions label={label} part={partEl} onExpand={() => setOpen(true)} />}>{children}</ToolsProvider>
      <ExpandOverlay label={label} className={className} open={open} onOpenChange={setOpen} part={partEl}>
        {children}
      </ExpandOverlay>
    </>
  )
}

/**
 * 部品を画面いっぱいのオーバーレイで大きく見る画面。開くのは図の操作のボタン(FigureTools)か、部品そのもの(スクリーンショットは押して開く)。
 * children をもう一度オーバーレイの中に描く。文書の中の部品はそのまま残るので、図の倍率や位置は閉じても変わらない。
 * 再生の状態のような読み手の選んだ状態は、部品の包み(SharedScope)で文書の中の部品と分け合う(開くと引き継ぎ、閉じると文書へ戻る)。
 * 開いている間は、包みを持ち主として重ねたものに数え(useLayer)、文書の中の手順図はそれを見て再生を進めない。
 * part: 大きく見る画面の画像のボタンが写す、文書の中の部品(文書の中のボタンと同じ画像にするため)。図でないもの(スクリーンショット)は渡さず、画像のボタンを出さない
 */
export function ExpandOverlay({ label, className, open, onOpenChange, part, children }: { label: string; className?: string; open: boolean; onOpenChange: (open: boolean) => void; part?: () => HTMLElement | null; children: ReactNode }) {
  const scope = useScope()
  useLayer(open, scope)
  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent
        // 閉じたら、開いた大きく見るボタンへフォーカスを戻す。ボタンはダイアログの Trigger ではない(図の枠の中の行に置く)ので、戻す先を自分で渡す
        finalFocus={() => (part && [...(part()?.querySelectorAll<HTMLElement>("[data-expand]") ?? [])].find((b) => b.closest("[data-figure-part]") === part())) || true}
        data-overlay
        className="top-4 left-4 h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 gap-0 p-0 motion-reduce:transition-none"
      >
        {/* 題は読み上げにだけ渡す。開いた部品を見れば何かわかり、見出しの帯は図の場所を削るだけなので画面には出さない */}
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <InLayer owner={scope}>
          <Body label={label} part={part} className={className}>
            {children}
          </Body>
        </InLayer>
      </DialogContent>
    </Dialog>
  )
}

const ORIENTS: { v: Orient; label: string; icon: typeof ArrowDownFromLine }[] = [
  { v: "auto", label: "自動", icon: Sparkles },
  { v: "down", label: "縦", icon: ArrowDownFromLine },
  { v: "right", label: "横", icon: ArrowRightFromLine },
]

/**
 * オーバーレイの中身。測った高さを図に渡し(図は枠をこの高さにする)、入りきらない分は縦にスクロールする。
 * 向きを変えられる図(OrientCtx の register を呼ぶ図)があれば、左上に縦・横の切り替えを出す。右上(閉じるボタンの左)には、画像をコピー・画像で保存を出す。
 * 向きは開くたびに保存先から読む(ダイアログは閉じると中身を外すので、ここは開くたびに作られる。同じ文書のほかの図で選んだ向きも次に開いたときに効く)
 */
function Body({ label, part, className, children }: { label: string; part?: () => HTMLElement | null; className?: string; children: ReactNode }) {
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
      {/* 閉じるボタン(right-3、1.75rem)の左に、0.5rem 空けて並べる。図の中の操作のボタン(NoTools で外す)の代わり。大きく見るボタンは要らない */}
      {/* 写すのは文書の中の部品(ダイアログは body の直下にあるので、Expand から渡す)。向きは読み手が選んだもの(画像の配置も揃える) */}
      {part && <FigureActions label={label} part={part} orient={orient} className="absolute top-3 right-[calc(0.75rem+2.25rem)] z-10" />}
      {/* 上は閉じるボタン・画像のボタン(右上)と向きの切り替え(左上)の分だけ空ける */}
      <div ref={box} data-overlay-scroll className="min-h-0 flex-1 overflow-auto p-6 pt-12">
        {h !== null && (
          <OverlayCtx value={h}>
            <OrientCtx value={ctx}>
              <div className={cn("text-base leading-[1.8]", className)}>
                <NoTools>{children}</NoTools>
              </div>
            </OrientCtx>
          </OverlayCtx>
        )}
      </div>
    </>
  )
}
