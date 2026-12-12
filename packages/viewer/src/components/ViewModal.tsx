import { viewSequence, type View } from "@shinaps/devview-schema"
import { ChevronLeft, ChevronRight, Layers } from "lucide-react"
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { createHoverCardHandle, HoverCard, HoverCardArrow, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { OrientToggle, useOrientChoice } from "@/components/Expand"
import { onLeaveOverlays, OrientCtx, OverlayCtx } from "@/lib/overlay"
import { InLayer, useLayer } from "@/lib/layers"
import { cn } from "@/lib/utils"
import { DRILL_EVENT, useSpecData } from "../lib/store"
import { LinkPeekBody, type LinkTarget } from "./LinkPeek"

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
 * 添付した図の印。図のアイコンと題。押すとモーダルでその図を開き、指を置いて待つとその図の縮図を吹き出しで出す(ViewPeek)。図の中(React Flow)でも押せるよう、図を動かす操作には渡さない。
 * 手順図のラベルとコンポーネントの箱は、この印の幅を文字から測って場所を取る(ArchCanvas の attachWidth)。見た目を変えるときはそちらも合わせる
 * (縮図を出している間の地の色は、同じ色の輪郭線(outline)で文字の周りへ広げる。余白で広げると測った幅が変わり、呼ぶ側の ml-1 などとも重なる)
 */
export function AttachMark({ id, title, seq, className }: { id: string; title: string; seq?: string[]; className?: string }) {
  const open = () => openView(id, seq)
  return (
    <ViewPeek
      id={id}
      open={open}
      render={
        <button
          type="button"
          data-attach={id}
          onClick={(e: MouseEvent) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            "nodrag nopan pointer-events-auto rounded-sm align-[0.5px] text-fine leading-[1.15] data-popup-open:bg-accent data-popup-open:decoration-ink data-popup-open:outline-3 data-popup-open:outline-accent",
            LINK_MARK,
            className,
          )}
        />
      }
    >
      <Layers strokeWidth={2.25} aria-hidden="true" className="size-3 flex-none" />
      {title}
    </ViewPeek>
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

/**
 * 段階の図の縮図の吹き出し(ViewPeek)。印やチップに指を置いて待つと、その図を本文の縮図と同じ描き方で小さく出し、全画面を開かずに形を確かめられる。
 * 文の中のリンクの行き先(ほかのページ・見出し・要素)も、同じ吹き出しで出す(LinkPeek)。
 * 吹き出しは文書に1つだけ置き(ViewHost)、印は持ち手(peek)で頼む。印は図の部品・大きく見る画面・モーダルの中にもあり、その中で描くと
 * 大きく見る画面の描き方・図の操作のボタン・その場の構成図のデータを引き継いでしまうので、モーダルと同じ文書の根元の文脈で描く。
 * open はその引き金を押したときの動き(吹き出しの中を押しても同じに動く)
 */
export type Peek = { kind: "view"; id: string; open: () => void } | ({ kind: "link"; open: () => void } & LinkTarget)
const peek = createHoverCardHandle<Peek>()
/**
 * 指を置いてから吹き出しを出すまでの待ち。表の上を指が通り過ぎるだけでは出ず(通り過ぎる指は 1 つのチップに 300ms ほどしか留まらない)、
 * 見たくて止めたときは待たされたと感じないうちに出る長さ。持ち主の「1秒ぐらい」より少し短くした
 */
const PEEK_DELAY = 800

/** 吹き出しを閉じてから、押したときの動き(全画面で開く・リンクの行き先へ移る)をする。開いたモーダルの裏に吹き出しが残らないように */
function closePeek(then: () => void) {
  peek.close()
  then()
}

/**
 * Base UI の開くまでの待ちは使わない。同じ持ち手の引き金すべてで1つのタイマーを共有し、どれか1つの引き金が消えるたびに取り消されるため
 * (大きく見る画面の手順図では、指の動きで手順の吹き出しの印が出入りし続け、待っても出なかった)。待ちは引き金ごとに持ち(PEEK_DELAY)、Base UI には開かせない。
 * 閉じる待ちも同じタイマーなので 0 にする(取り消されると、指を外しても閉じなくなる)。吹き出しへ指を移す間は safePolygon が開いたままにする
 */
const NEVER = 2 ** 31 - 1

/**
 * 文書に1つの吹き出しを出す引き金。render の要素(印・チップ・リンク)をそのまま使う。
 * マウスの指を置いて PEEK_DELAY 待つと開く(タッチでは出さない。押すとその要素の動きをする)。
 * 押したときは吹き出しを閉じてから click をする(引き金の要素の動き。リンクは ⌘ を押しながらの新しいタブもそのまま)。
 * 吹き出しを出している間は data-popup-open が付く(地の色で、どの印の吹き出しかを示す)
 */
export function PeekTrigger({ payload, click, render, children }: { payload: Peek; click?: (e: MouseEvent) => void; render: ReactElement; children: ReactNode }) {
  const trigger = useId()
  const wait = useRef(0)
  const stop = () => clearTimeout(wait.current)
  useEffect(() => stop, [])
  return (
    <HoverCardTrigger
      id={trigger}
      handle={peek}
      payload={payload}
      delay={NEVER}
      closeDelay={0}
      render={render}
      onPointerEnter={(e) => {
        stop()
        if (e.pointerType === "mouse" || e.pointerType === "pen") wait.current = window.setTimeout(() => peek.open(trigger), PEEK_DELAY)
      }}
      onPointerLeave={stop}
      onClick={(e: MouseEvent) => {
        stop()
        peek.close()
        click?.(e)
      }}
    >
      {children}
    </HoverCardTrigger>
  )
}

/** 段階の図の縮図を出す引き金。押すと open(全画面で開く)をする */
export function ViewPeek({ id, open, render, children }: { id: string; open: () => void; render: ReactElement; children: ReactNode }) {
  return (
    <PeekTrigger payload={{ kind: "view", id, open }} click={open} render={render}>
      {children}
    </PeekTrigger>
  )
}

/**
 * 吹き出しを開いている間の見張り。スクロールしたら閉じ(吹き出しが引き金から離れて、どの印のものか分からなくなる)、
 * Esc は吹き出しだけを閉じる。大きく見る画面・モーダルの中の印から出したとき、その Esc の見張りより先に受けて止める
 * (止めないと、1回の Esc で吹き出しと下の画面が一緒に閉じる。吹き出しはダイアログの外に描くので、Base UI の入れ子の扱いに入らない)
 */
function usePeekWatch(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const off = (e: Event) => {
      if (!(e.target instanceof Node && box.current?.closest("[data-slot=hover-card-content]")?.contains(e.target))) peek.close()
    }
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      peek.close()
    }
    addEventListener("scroll", off, true)
    addEventListener("keydown", esc, true)
    return () => (removeEventListener("scroll", off, true), removeEventListener("keydown", esc, true))
  }, [box])
}

/**
 * 吹き出しの中の図の高さの上限。目安は 24rem・画面の高さの 60%(図の形が分かる大きさで、本文を覆いすぎない)。
 * 引き金の上下どちらに出しても画面からはみ出さないよう、出す側の空き(--available-height)から題の行と余白の分(3.5rem)を引いた高さも上限にする
 */
const PEEK_CAP = "min(24rem, 60vh, calc(var(--available-height, 100vh) - 3.5rem))"

/**
 * 吹き出しの中身を上限の高さに収める。中の縮図(Thumb)は幅に合わせて縮むが、構成図と ER図を重ねた図や要素を並べた図は高さが上限を超えるので、
 * 全体をもう一段縮める(左右の真ん中に寄せる)。上限は CSS で決まる高さを見えない札(probe)で測る(出す側が変わると空きも変わるので、測り続ける)。
 * 中身は押せないようにし(inert)、押した所は吹き出しの地が受けて全画面で開く。中の印に指を置いても、吹き出しの中に吹き出しを出さない
 */
function PeekFit({ children }: { children: ReactNode }) {
  const probe = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [cap, setCap] = useState(0)
  const [h, setH] = useState(0)
  useLayoutEffect(() => {
    const p = probe.current
    const el = inner.current
    if (!p || !el) return
    setCap(p.offsetHeight)
    setH(el.offsetHeight)
    const ro = new ResizeObserver(() => {
      setCap(p.offsetHeight)
      setH(el.offsetHeight)
    })
    ro.observe(p)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  usePeekWatch(inner)
  const s = h && cap ? Math.min(1, cap / h) : 1
  return (
    <div className="relative overflow-hidden" style={{ height: h ? Math.ceil(h * s) : undefined }}>
      <div ref={probe} aria-hidden="true" className="pointer-events-none invisible absolute top-0 left-0 w-px" style={{ height: PEEK_CAP }} />
      <div
        ref={inner}
        inert
        data-peek-scale={s.toFixed(3)}
        className="pointer-events-none origin-top text-sm leading-normal"
        style={{ transform: s < 1 ? `scale(${s})` : undefined }}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * 吹き出しの本体。段階の図なら図の題と縮図、リンクなら行き先(LinkPeekBody)。中を押すと、その引き金を押したときと同じ所へ移る。
 * 段階の図とリンクの吹き出しは同じ形(矢印で引き金につながる、同じ地と細い枠)で、幅だけ中身に合わせる(リンクは文の数行と見出しの並びなので、縮図より狭い)
 */
function PeekCard({ p, body }: { p: Peek | undefined; body: (v: View) => ReactNode }) {
  const { model } = useSpecData()
  const view = p?.kind === "view" ? model.spec.views.find((v) => v.id === p.id) : undefined
  const link = p?.kind === "link" ? p : undefined
  return (
    <HoverCardContent
      data-view-peek={view?.id}
      data-link-peek={link ? (link.page ?? "") + (link.hash ? `#${link.hash}` : "") : undefined}
      side="bottom"
      align="center"
      sideOffset={10}
      // 上下のどちらにも入らないときに左右へ回さない(矢印が横を向くと、表のどのチップかが読みにくい)。高さは PeekFit が空きに合わせて縮める
      collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
      // 大きく見る画面・モーダル(z-61)の中の印からも、その上に出す。ツールチップ(z-70)よりは下
      positionerClassName="z-65"
      className={cn("max-w-none p-0", link ? "w-[min(26rem,90vw)] cursor-pointer" : "w-[min(36rem,90vw)] cursor-zoom-in")}
      onClick={() => p && closePeek(p.open)}
    >
      <HoverCardArrow />
      {view && (
        <>
          <div className="flex items-center gap-2 px-3.5 pt-2.5 pb-2">
            <Layers strokeWidth={2.25} aria-hidden="true" className="size-4 flex-none text-ink" />
            <span data-peek-title className="min-w-0 text-sm font-semibold">
              {view.title}
            </span>
          </div>
          {/* 縮図の枠(Thumb の枠線と地)は外す。吹き出しの枠の中に枠を重ねない */}
          <div className="px-2 pb-2 [&_[data-thumb]]:border-0 [&_[data-thumb]]:bg-transparent">
            <PeekFit key={view.id}>{body(view)}</PeekFit>
          </div>
        </>
      )}
      {link && <LinkPeekFrame key={`${link.page}#${link.hash}`} to={link} />}
    </HoverCardContent>
  )
}

/** リンクの吹き出しの中身。押せないようにし(inert)、押した所は吹き出しの地が受けてリンクの行き先へ移る */
function LinkPeekFrame({ to }: { to: LinkTarget }) {
  const box = useRef<HTMLDivElement>(null)
  usePeekWatch(box)
  return (
    <div ref={box} inert className="px-3.5 pt-2.5 pb-3 text-sm leading-normal">
      <LinkPeekBody to={to} />
    </div>
  )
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
    // 段階の図の親の箱から降りるときは、モーダルと吹き出しを閉じる(降りた先の中身の図は文書の中にあり、開いたままだとその裏で移る)
    const drill = () => {
      peek.close()
      setAt(null)
    }
    addEventListener(DRILL_EVENT, drill)
    // 中の構成図の箱の吹き出しから文書のほかの所へ移るときも閉じる(leaveOverlays)
    const off = onLeaveOverlays(drill)
    return () => {
      removeEventListener(VIEW_EVENT, on)
      removeEventListener(DRILL_EVENT, drill)
      off()
    }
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
    <>
      {/* キーボードで印に来たときは出さない(Enter で全画面が開く。モーダルを閉じてフォーカスが印に戻るたびに吹き出しが出て、次の Esc がそれを閉じるのに使われるのも防ぐ) */}
      <HoverCard handle={peek} onOpenChange={(o, d) => o && d.reason === "trigger-focus" && d.cancel()}>
        {({ payload }) => <PeekCard p={payload} body={body} />}
      </HoverCard>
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
    </>
  )
}

/**
 * 1つの図の題・前後の移りと中身。図ごとに作り直す(key)ので、向きを変えられる図(構成図・クラス図など)のときだけ縦・横の切り替えが出る。
 * 向きは「大きく見る」と同じ保存先から読み書きする(添付の図を開くのは大きく見る画面の中からのことも多く、選んだ向きをそろえる)
 */
function Frame({
  title,
  i,
  n,
  move,
  owner,
  children,
}: {
  title: string
  i: number
  n: number
  move: (d: number) => void
  owner: Parameters<typeof InLayer>[0]["owner"]
  children: ReactNode
}) {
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
