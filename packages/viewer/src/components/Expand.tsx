import { ArrowDownFromLine, ArrowRightFromLine } from "lucide-react"
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { FigureActions } from "@/components/CaptureButtons"
import { NoTools, ToolsProvider } from "@/components/PartTools"
import { ButtonGroup } from "@/components/ui/button-group"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { IntentCtx, onLeaveOverlays, OrientCtx, OrientKeyCtx, OverlayCtx, type OpenIntent, type Orient } from "@/lib/overlay"
import { storage } from "@/lib/storage"
import { cn } from "@/lib/utils"

/**
 * 図の包み(部品の包み Part が、図の部品にだけ使う)。図の操作のボタン(画像をコピー・画像で保存・大きく見る)を作って置き場所(PartTools)に渡す。
 * 写し台(画像のための描き直し)は部品の包みが持つ。part は部品の要素(写す対象)。onExpand は大きく見る画面を開く(画面は Part が持つ)。
 * ボタンは図が自分の枠の内側の一番上の行に置く(components/PartTools。縮図なら縮図の枠の一番上の行)。いつも見えている
 */
export function FigureTools({ label, part, onExpand, children }: { label: string; part: RefObject<HTMLElement | null>; onExpand: () => void; children: ReactNode }) {
  const partEl = useCallback(() => part.current, [part])
  return <ToolsProvider value={<FigureActions label={label} part={partEl} onExpand={onExpand} />}>{children}</ToolsProvider>
}

/**
 * 部品を画面いっぱいのオーバーレイで大きく見る画面。開くのは図の操作のボタン(FigureTools)・本文の縮図(部品の包み Part が ExpandCtx で渡す)・部品そのもの(スクリーンショットは押して開く)。
 * children をもう一度オーバーレイの中に描く。intent は開くときに中の図に頼むこと(手順図の再生・手順の選択。IntentCtx で中身に渡す)。
 * 差分の折り返しのような読み手の選んだ状態は、部品の包み(SharedScope)で文書の中の部品と分け合う(開くと引き継ぎ、閉じると文書へ戻る)。
 * part: 大きく見る画面の画像のボタンが写す、文書の中の部品(文書の中のボタンと同じ画像にするため)。図でないものは渡さず、画像のボタンを出さない
 */
export function ExpandOverlay({
  label,
  className,
  open,
  onOpenChange,
  intent = null,
  part,
  children,
}: {
  label: string
  className?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  intent?: OpenIntent | null
  part?: () => HTMLElement | null
  children: ReactNode
}) {
  const leaving = useRef(false)
  useLayoutEffect(() => {
    if (!open) return
    leaving.current = false
    return onLeaveOverlays(() => {
      leaving.current = true
    })
  }, [open])
  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent
        // 閉じたら、開いた大きく見るボタンへフォーカスを戻す。ボタンはダイアログの Trigger ではない(図の枠の中の行に置く)ので、戻す先を自分で渡す
        // 縮図がそれ自体で開くボタンのとき(大きく見るボタンは Tab で止まらない)は、開く前にフォーカスのあった所(押した縮図)へ戻す
        finalFocus={() => {
          // 本文へのリンクで閉じるときは、移動先から元のボタンにフォーカスを奪い返さない。
          if (leaving.current) return false
          const btn = part && [...(part()?.querySelectorAll<HTMLElement>("[data-expand]") ?? [])].find((b) => b.closest("[data-figure-part]") === part())
          return (btn && btn.tabIndex >= 0 && btn) || true
        }}
        // 手順図の再生・手順の選択で開いたときは、初めのフォーカスを手順図の進みバーに置く(FlowSteps が描いたあとに移す)。
        // 既定の最初のボタン(画像をコピー)に置くと、再生/停止のスペースで画像のダイアログが開き、←→ も手順を動かさない
        initialFocus={intent?.flow ? false : true}
        data-overlay
        className="top-4 left-4 h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 gap-0 p-0 motion-reduce:transition-none"
      >
        {/* 題は読み上げにだけ渡す。開いた部品を見れば何かわかり、見出しの帯は図の場所を削るだけなので画面には出さない */}
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <IntentCtx value={intent}>
          <Body label={label} part={part} className={className}>
            {children}
          </Body>
        </IntentCtx>
      </DialogContent>
    </Dialog>
  )
}

// 「自動」はアイコンを付けず文字だけにする(きらきらのアイコンは AI の機能の印として使われ、ここでは意味を持たない飾りになる)
const ORIENTS: { v: Orient; label: string; icon?: typeof ArrowDownFromLine }[] = [
  { v: "auto", label: "自動" },
  { v: "down", label: "縦", icon: ArrowDownFromLine },
  { v: "right", label: "横", icon: ArrowRightFromLine },
]

/**
 * 図を大きく描く画面(大きく見る画面と、段階に添付した図のモーダル)の向きの選択。中の図へ渡す OrientCtx の値と、選ぶボタンを出すかを返す。
 * 向きを変えられる図(OrientCtx の register を呼ぶ図)があるときだけボタンを出す。
 * 向きは開くたびに保存先から読み、選んだら書く(画面は閉じると中身を外すので、開くたびに作られる。同じ文書のほかの図や、添付の図で選んだ向きも次に開いたときに効く)
 */
export function useOrientChoice() {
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
  return { orient, orientable, choose, ctx }
}

/** 図の向き(自動・縦・横)を選ぶボタン */
export function OrientToggle({ orient, choose, className }: { orient: Orient; choose: (v: Orient) => void; className?: string }) {
  return (
    <ButtonGroup data-orient-toggle className={className} aria-label="図の向き">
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
          {o.icon && <o.icon aria-hidden="true" />}
          {o.label}
        </Button>
      ))}
    </ButtonGroup>
  )
}

/**
 * オーバーレイの中身。測った高さを図に渡し(図は枠をこの高さにする)、入りきらない分は縦にスクロールする。
 * 向きを変えられる図があれば、左上に縦・横の切り替えを出す(useOrientChoice)。右上(閉じるボタンの左)には、画像をコピー・画像で保存を出す
 */
function Body({ label, part, className, children }: { label: string; part?: () => HTMLElement | null; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | null>(null)
  const { orient, orientable, choose, ctx } = useOrientChoice()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // 開いた直後に中身を描けるよう、最初の高さはすぐ測る(ResizeObserver の最初の知らせは描いた後に来るので、待つと空の画面が1回出る)。
    // 知らせの contentRect と同じく、余白を除いた中身の高さにする(違う値で始めると、図が2回組み直される)
    const s = getComputedStyle(el)
    setH(Math.round(el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)))
    const ro = new ResizeObserver(([e]) => setH(Math.round(e.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <>
      {orientable && <OrientToggle orient={orient} choose={choose} className="absolute top-3 left-6 z-10" />}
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
