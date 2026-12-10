import { ArrowDownFromLine, ArrowRightFromLine, Maximize2, Sparkles } from "lucide-react"
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { CaptureActions, CaptureButtons } from "@/components/CaptureButtons"
import { ButtonGroup } from "@/components/ui/button-group"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { OrientCtx, OrientKeyCtx, OverlayCtx, type Orient } from "@/lib/overlay"
import { InLayer, useLayer, useScope } from "@/lib/share"
import { storage } from "@/lib/storage"
import { cn } from "@/lib/utils"

/**
 * 部品を画面いっぱいのオーバーレイで大きく見るボタン。すべての部品にあるので、いつも出すとうるさい。部品にマウスを載せたときと、キーボードで選んだときだけ出す。
 * 部品の枠のすぐ上(右寄せ)の、部品の上の余白に置く(中身の文字や図に重ねない。枠の縁にまたがせると、枠線がボタンを横切って切れて見える)。置く側に枠線があっても縁にかからないよう、1px 離す。
 * 置く側は上の余白をボタンの高さ(1.5rem)以上取る。ボタンは置く側の子なので、ボタンにマウスを移しても部品の上にいる扱いのまま消えない。
 * 押すと children をもう一度オーバーレイの中に描く。文書の中の部品はそのまま残るので、図の倍率や位置は閉じても変わらない。
 * 再生の状態や差分の折り返しのような読み手の選んだ状態は、部品の包み(SharedScope)で文書の中の部品と分け合う(開くと引き継ぎ、閉じると文書へ戻る)。
 * 開いている間は、包みを持ち主として重ねたものに数え(useLayer)、文書の中の手順図はそれを見て再生を進めない。
 * 部品が画面より高く、上端が画面の上に隠れているときは、ボタンを画面の中(上の端)へ下げる(useFollow)。図の途中にマウスを置いても、ボタンに届くように。
 * 置く側の要素は relative にし、このボタンを最後の子に置く
 */
export function Expand({ label, className, open: given, onOpenChange, children }: { label: string; className?: string; open?: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null)
  useFollow(trigger)
  // 大きく見る画面の画像のボタンは、文書の中の部品(このボタンの親)を写す。文書の中のボタンと同じ画像にするため
  const part = useCallback(() => trigger.current?.parentElement ?? null, [])
  // 部品そのものを押して開く部品(画像)は、開くかどうかを自分で持って渡す
  const [own, setOwn] = useState(false)
  const open = given ?? own
  const setOpen = onOpenChange ?? setOwn
  const scope = useScope()
  useLayer(open, scope)
  return (
    <>
    {/* 画像をコピー・画像で保存のボタン。大きく見るボタンの左に並ぶ */}
    <CaptureButtons label={label} className={className}>
      {children}
    </CaptureButtons>
    <Dialog open={open} onOpenChange={(o) => setOpen(o)}>
      {/* 札(ツールチップ)は付けない。Esc で閉じるとボタンにフォーカスが戻り、札が出て部品の上に重なるため */}
      <DialogTrigger
        render={
          <Button
            ref={trigger}
            variant="outline"
            size="icon-xs"
            aria-label={`${label}を大きく見る`}
            title="大きく見る"
            data-expand
            className="absolute right-3 bottom-[calc(100%+1px)] z-10 translate-y-[var(--part-tools-y,0px)] opacity-0 transition-opacity group-hover/part:opacity-100 group-focus-within/part:opacity-100 focus-visible:opacity-100 bg-raised text-muted-foreground shadow-xs hover:text-foreground [&_svg]:size-3.5"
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
        <InLayer owner={scope}>
          <Body label={label} part={part} className={className}>
            {children}
          </Body>
        </InLayer>
      </DialogContent>
    </Dialog>
    </>
  )
}

/** ボタンを画面の中へ下げたときの、画面の上の端・部品の下の端からの間 */
const FOLLOW_GAP = 8

/**
 * 部品の上のボタン(画像をコピー・画像で保存・大きく見る)を、画面の中へ下げる量を部品の --part-tools-y に書く(ボタンはその分だけ下へずらして描く)。
 * 部品の上端が画面の上(上のバーの下)より上に隠れているときだけ下げ、部品の下の端は越えない。
 * 測るのは、部品にマウスを載せている間とキーボードで中にいる間(ボタンが見えている間)だけで、そのときだけスクロールを聞く
 */
function useFollow(trigger: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const button = trigger.current
    const part = button?.parentElement
    if (!button || !part) return
    let frame = 0
    let on = false
    const place = () => {
      frame = 0
      const r = part.getBoundingClientRect()
      // 上のバーが画面に残っていれば(広い画面は文書だけを送り、狭い画面は上に貼り付く)、その下を画面の上の端とする
      const top = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0) + FOLLOW_GAP
      const size = button.offsetHeight
      const y = Math.max(0, Math.min(top - (r.top - size - 1), r.height - size - FOLLOW_GAP))
      part.style.setProperty("--part-tools-y", `${Math.round(y)}px`)
    }
    const queue = () => void (frame ||= requestAnimationFrame(place))
    const enter = () => {
      if (on) return
      on = true
      place()
      document.addEventListener("scroll", queue, { capture: true, passive: true })
    }
    // 離れたかは次のフレームで見る(フォーカスが部品の中の別の要素へ移る途中は、まだ外にあるように見える)
    const leave = () =>
      requestAnimationFrame(() => {
        if (!on || part.matches(":hover, :focus-within")) return
        on = false
        document.removeEventListener("scroll", queue, { capture: true })
        // 見えなくなったら元の置き場所(部品の枠のすぐ上)に戻す。下げたまま残すと、次に部品の上端から指を入れたときに、ボタンが部品の途中から現れる
        cancelAnimationFrame(frame)
        frame = 0
        part.style.removeProperty("--part-tools-y")
      })
    part.addEventListener("pointerenter", enter)
    part.addEventListener("focusin", enter)
    part.addEventListener("pointerleave", leave)
    part.addEventListener("focusout", leave)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("scroll", queue, { capture: true })
      part.removeEventListener("pointerenter", enter)
      part.removeEventListener("focusin", enter)
      part.removeEventListener("pointerleave", leave)
      part.removeEventListener("focusout", leave)
    }
  }, [trigger])
}

const ORIENTS: { v: Orient; label: string; icon: typeof ArrowDownFromLine }[] = [
  { v: "auto", label: "自動", icon: Sparkles },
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
          <o.icon aria-hidden="true" />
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
function Body({ label, part, className, children }: { label: string; part: () => HTMLElement | null; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | null>(null)
  const { orient, orientable, choose, ctx } = useOrientChoice()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setH(Math.round(e.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <>
      {orientable && <OrientToggle orient={orient} choose={choose} className="absolute top-3 left-6 z-10" />}
      {/* 閉じるボタン(right-3、1.75rem)の左に、0.5rem 空けて並べる。高さは閉じるボタンの真ん中に揃える */}
      {/* 写すのは文書の中の部品(ダイアログは body の直下にあるので、Expand から渡す)。向きは読み手が選んだもの(画像の配置も揃える) */}
      <CaptureActions label={label} part={part} orient={orient} className="absolute top-3.5 right-[calc(0.75rem+2.25rem)] z-10 flex gap-1" />
      {/* 上は閉じるボタン・画像のボタン(右上)と向きの切り替え(左上)の分だけ空ける */}
      <div ref={box} data-overlay-scroll className="min-h-0 flex-1 overflow-auto p-6 pt-12">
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
