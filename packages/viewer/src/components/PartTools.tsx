import { Check, type LucideIcon } from "lucide-react"
import { createContext, useContext, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/**
 * 図の操作のボタン(画像をコピー・画像で保存・大きく見る)の置き場所。
 * ボタンは部品の包み(Part → FigureTools)が作り、図は自分の枠の内側の一番上の行(見出しの行か FigureBar)にこの置き場所を置く。
 * 枠の外や図の上に重ねず、枠の中の行に入れるので、図の箱・線・ラベルを隠さない。図の中身を縮めて見せる部品になっても、枠の上の行に置けば同じ形で使える。
 * 文書の中の部品だけがボタンを持つ。大きく見る画面と画像の写し台では NoTools で外す(ボタンが画像や大きく見る画面に入らない)
 */
const ToolsCtx = createContext<ReactNode>(null)

export const ToolsProvider = ToolsCtx

/** ボタンを置かない範囲。1つの部品に見出しの行が複数あるとき(ストーリーの手順図・並べた要素)は、最初の行だけにボタンを置く */
export function NoTools({ children }: { children: ReactNode }) {
  return <ToolsCtx value={null}>{children}</ToolsCtx>
}

/** 見出しの行の右端に置くボタンのまとまり。ボタンを持たない所では何も描かない */
export function PartTools({ className }: { className?: string }) {
  const tools = useContext(ToolsCtx)
  if (!tools) return null
  // 印刷では出さない(紙の上では押せない)
  return <div className={cn("ml-auto flex-none print:hidden", className)}>{tools}</div>
}

/**
 * 余白(px-4・pt-3)を持つ枠の図に置く FigureBar の置き方。ボタンを枠の右上の角へ少し寄せ、図との間を空ける。
 * 横に送る枠(overflow-x-auto)でも、送っても行が枠の左に留まるよう sticky にする
 */
export const FIGURE_BAR = "sticky left-0 -mt-1 -mr-2 mb-2"

/**
 * 見出しのない図の、枠の内側の一番上の行。左に図が置きたいもの(なければ空)、右にボタン。
 * ボタンも左の中身もなければ行ごと描かない(大きく見る画面と画像では行が消え、図の上に空きが残らない)
 */
export function FigureBar({ className, children }: { className?: string; children?: ReactNode }) {
  const tools = useContext(ToolsCtx)
  if (!tools && !children) return null
  return (
    <div data-figure-bar className={cn("flex items-start gap-3", className)}>
      <div className="min-w-0 flex-1">{children}</div>
      <PartTools />
    </div>
  )
}

type Data = Record<`data-${string}`, string | undefined>

/**
 * アイコンだけの操作のボタン1つ(図の操作のボタン・差分の折り返し)。ツールチップは待たずに出す(アイコンだけなので、何のボタンかを指を置いたらすぐ読めるように)。
 * 続けて隣のボタンに移ったときも待たない。押した後の結果(notice。「コピーしました」など)は、同じツールチップの位置に出す。
 * 読み上げの名前は、ツールチップの文言の前に部品の名前(lead。「構成図の」など)を付けたもの。
 * quiet は、同じ動作を外側の要素(押すと開く縮図)が持つときに、Tab の止まりと読み上げから外す(マウスでは押せる)。
 * 印刷では出さない(紙の上では押せない)
 */
export function ToolButton({
  lead = "",
  tip,
  icon: Icon,
  notice,
  quiet,
  className,
  onClick,
  ...data
}: { lead?: string; tip: string; icon: LucideIcon; notice?: string; quiet?: boolean; className?: string; onClick: () => void } & Data) {
  const [hover, setHover] = useState(false)
  // 押したら名前の札は閉じる(結果の札 notice は別に出す)。開いたダイアログの裏に札が開いたまま残ると、
  // 次に開いたダイアログ(⌘K など)の Esc が先にその札を閉じて、ダイアログが1回で閉じない
  const press = () => {
    setHover(false)
    onClick()
  }
  return (
    <Tooltip
      open={hover || !!notice}
      onOpenChange={(open, d) => {
        // ダイアログ(大きく見る画面・画像のダイアログ)が開いて中へ、閉じて外へフォーカスを移しただけのときは出さない。
        // 出すと、読み手が何もしていないのに札が図の上に残り、次の Esc が札を閉じるのに使われてダイアログが閉じない。同じ所の中を Tab で移ってきたときは出す
        if (open && d.reason === "trigger-focus") {
          const e = d.event as FocusEvent | undefined
          const from = e?.relatedTarget
          const here = e?.target instanceof Element ? e.target.closest('[role="dialog"]') : null
          if (!(from instanceof Element) || from.closest('[role="dialog"]') !== here) return
        }
        setHover(open)
      }}
    >
      <TooltipTrigger
        delay={0}
        closeDelay={0}
        render={
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={`${lead}${tip}`}
            tabIndex={quiet ? -1 : undefined}
            aria-hidden={quiet || undefined}
            onClick={press}
            className={cn("bg-panel [&_svg]:size-3.5 print:hidden", className)}
            {...data}
          />
        }
      >
        {notice ? <Check className="text-new" aria-hidden="true" /> : <Icon aria-hidden="true" />}
      </TooltipTrigger>
      <TooltipContent side="top" data-tool-tip>
        {notice ?? tip}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * 押した状態を持つアイコンだけのボタン(差分の折り返す)。押した状態は、地の色とアイコンの濃さで示す(枠や印を足さない)。
 * tip は今の状態の文言(「折り返す」「折り返さない」)で、ツールチップと読み上げの名前に使う。名前が状態を言うので、aria-pressed は付けない(「折り返す、押されていない」のように名前と食い違って読まれる)
 */
export function ToolToggle({ tip, pressed, icon, onClick, ...data }: { tip: string; pressed: boolean; icon: LucideIcon; onClick: () => void } & Data) {
  return (
    <ToolButton
      tip={tip}
      icon={icon}
      onClick={onClick}
      className={cn("size-6 border-transparent bg-transparent hover:border-transparent hover:bg-hover", pressed ? "bg-primary-soft text-primary" : "text-faint")}
      {...data}
    />
  )
}
