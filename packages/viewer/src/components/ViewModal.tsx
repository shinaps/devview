import { viewSequence, type View } from "@shinaps/devview-schema"
import { ChevronLeft, ChevronRight, Layers } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { OrientToggle, useOrientChoice } from "@/components/Expand"
import { OrientCtx, OverlayCtx } from "@/lib/overlay"
import { InLayer, useLayer } from "@/lib/layers"
import { cn } from "@/lib/utils"
import { useSpecData } from "../lib/store"

/**
 * 段階に添付した図(view)を、全画面のモーダルで開く。
 * 印は構成図のコンポーネントの箱・手順図の線のラベル(memo した図の部品や portal の中)にもあるので、props ではなく通知で頼み、文書に1つだけ置いた ViewHost が受ける
 * (図の部品に開閉の状態を持たせると、開くたびに図が描き直されて配置がやり直しになる)。
 * seq は「前 / 次」で移る図の並び。渡さなければ、その図が添付されたまとまり(viewSequence)
 */
const VIEW_EVENT = "devview:view"
export const openView = (id: string, seq?: string[]) => dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: { id, seq } }))

/**
 * 図の中の、別の図へ移る・開く印(添付した図・状態遷移図)の見た目。アイコンと墨の太字の下線で押せると示し、枠と地は付けない
 * (図の箱やラベルの中で枠の中の枠にならないように。枠を持てるのは新規・変更・削除のピルだけ)。幅は枠がない前提で測る(attachWidth・statesMarkWidth)
 */
export const LINK_MARK = "inline-flex cursor-pointer items-center gap-1 font-semibold whitespace-nowrap text-ink underline decoration-faint underline-offset-2 hover:decoration-ink"

/** 図の題。データにない ID(check が知らせる)は ID のまま出す */
export const viewTitle = (views: View[], id: string) => views.find((v) => v.id === id)?.title ?? id

/**
 * 添付した図の印。図のアイコンと題。押すとモーダルでその図を開く。図の中(React Flow)でも押せるよう、図を動かす操作には渡さない。
 * 手順図のラベルとコンポーネントの箱は、この印の幅を文字から測って場所を取る(ArchCanvas の attachWidth)。見た目を変えるときはそちらも合わせる
 */
export function AttachMark({ id, title, seq, className }: { id: string; title: string; seq?: string[]; className?: string }) {
  return (
    <button
      type="button"
      data-attach={id}
      title={`${title}を開く`}
      onClick={(e: MouseEvent) => {
        e.stopPropagation()
        openView(id, seq)
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        "nodrag nopan pointer-events-auto align-[0.5px] text-fine leading-[1.15]",
        LINK_MARK,
        className,
      )}
    >
      <Layers strokeWidth={2.25} aria-hidden="true" className="size-3 flex-none" />
      {title}
    </button>
  )
}

/**
 * 文や表の中の図のチップ([[V-1]])を押したときの、前後の移りの並び。同じ表・同じタイムライン・同じ段落にある図のチップの順にする
 * (表の行ごとに段階を書いたとき、表の順に移れるように)。1つしかなければ、添付のまとまり(viewSequence)に任せる
 */
export function chipSequence(el: Element): string[] | undefined {
  const box = el.closest("table, ol, ul, [data-block], p")
  const ids = [...new Set([...(box?.querySelectorAll("[data-view-chip]") ?? [])].map((x) => x.getAttribute("data-view-chip")!))]
  return ids.length > 1 ? ids : undefined
}

/** モーダルの受け口。body はその図の中身を描く(文書の部品の描き方を使うので、文書の側から渡す) */
export function ViewHost({ body }: { body: (v: View) => ReactNode }) {
  const { model } = useSpecData()
  const spec = model.spec
  const [at, setAt] = useState<{ id: string; seq: string[] } | null>(null)
  useEffect(() => {
    const on = (e: Event) => {
      const { id, seq } = (e as CustomEvent<{ id: string; seq?: string[] }>).detail
      setAt({ id, seq: seq?.includes(id) ? seq : viewSequence(spec, id) })
    }
    addEventListener(VIEW_EVENT, on)
    return () => removeEventListener(VIEW_EVENT, on)
  }, [spec])
  const view = at ? spec.views.find((v) => v.id === at.id) : undefined
  // 開いている間は、裏の手順図の再生を止める(lib/layers)。中に描いた手順図(図の ids に手順図を並べたとき)は止めない
  const [owner] = useState(() => ({}))
  useLayer(!!view, owner)
  const i = at ? at.seq.indexOf(at.id) : -1
  const n = at?.seq.length ?? 0
  const move = (d: number) => at && at.seq[i + d] && setAt({ ...at, id: at.seq[i + d] })
  // 左右の矢印キーでも前後へ移る(移り変わりを順に見るとき、ボタンを狙わなくてよいように)。図の中の入力には渡さない
  const keys = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (e.key === "ArrowLeft" && i > 0) move(-1)
    else if (e.key === "ArrowRight" && i < n - 1) move(1)
  }
  return (
    <Dialog open={!!view} onOpenChange={(o) => !o && setAt(null)}>
      <DialogContent
        data-overlay
        data-view-modal={view?.id}
        onKeyDown={keys}
        className="top-4 left-4 h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 gap-0 p-0 motion-reduce:transition-none"
      >
        {view && (
          <Frame key={view.id} title={view.title} i={i} n={n} move={move} owner={owner}>
            {body(view)}
          </Frame>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * 1つの図の題・前後の移りと中身。図ごとに作り直す(key)ので、向きを変えられる図(構成図・クラス図など)のときだけ縦・横の切り替えが出る。
 * 向きは「大きく見る」と同じ保存先から読み書きする(添付の図を開くのは大きく見る画面の中からのことも多く、選んだ向きをそろえる)
 */
function Frame({ title, i, n, move, owner, children }: { title: string; i: number; n: number; move: (d: number) => void; owner: Parameters<typeof InLayer>[0]["owner"]; children: ReactNode }) {
  const { orient, orientable, choose, ctx } = useOrientChoice()
  return (
    <>
      {/* 題と前後の移り・向きの切り替え。閉じるボタン(右上)にかからないよう右を空ける */}
      <div className="flex items-center gap-2 border-b border-line py-2.5 pr-14 pl-4">
        {n > 1 && (
          <>
            <Button variant="outline" size="icon-sm" aria-label="前の図" data-view-prev disabled={i <= 0} onClick={() => move(-1)}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon-sm" aria-label="次の図" data-view-next disabled={i >= n - 1} onClick={() => move(1)}>
              <ChevronRight />
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
              {i + 1} / {n}
            </span>
          </>
        )}
        <Layers strokeWidth={2.25} aria-hidden="true" className="ml-1 size-4 flex-none text-ink" />
        <DialogTitle className="min-w-0">{title}</DialogTitle>
        {orientable && <OrientToggle orient={orient} choose={choose} className="ml-auto flex-none" />}
      </div>
      <InLayer owner={owner}>
        <Body>
          <OrientCtx value={ctx}>{children}</OrientCtx>
        </Body>
      </InLayer>
    </>
  )
}

/** モーダルの中身。測った高さを図に渡し(図は枠をこの高さにする)、入りきらない分は縦にスクロールする(「大きく見る」と同じ作り) */
function Body({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | null>(null)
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
    <div ref={box} data-view-body className="min-h-0 flex-1 overflow-auto p-6">
      {h !== null && (
        <OverlayCtx value={h}>
          <div className="text-sm leading-normal">{children}</div>
        </OverlayCtx>
      )}
    </div>
  )
}
