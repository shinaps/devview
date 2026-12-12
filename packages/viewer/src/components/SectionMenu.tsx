import { Check, ClipboardCopy, ImageDown, Link, LoaderCircle, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel } from "@/components/ui/context-menu"
import { captureSection, download, extOf, inFrame, sectionable } from "@/lib/capture"
import { copyText } from "@/lib/clipboard"
import { shareUrl } from "@/lib/nav"
import { zip } from "@/lib/zip"
import { failedOf, ImageDialog, shownOf, type Shown } from "./CaptureButtons"

type Act = "save" | "copy"
const LABEL: Record<Act, string> = { save: "この節を画像で保存", copy: "この節の画像をコピー" }
const DONE: Record<Act, string> = { save: "保存しました", copy: "コピーしました" }
/** 済んだ知らせを項目の中に出しておく時間(要素のコピーのメニューと同じく、読めたら閉じる) */
const DONE_MS = 600

/**
 * 本文の見出し(h2〜h4)を右クリックするか、見出しにフォーカスして Shift+F10・メニューキーを押すと、その節(見出しから次の同じ段以上の見出しの前まで)を
 * 画像で保存・コピーするメニューと、その節へのリンクのコピー(相手も開ける所で開いているときだけ。lib/nav の shareUrl)を出す。写し方と長いときの区切りはページの画像と同じ(lib/capture の captureSection)。
 * 見出しの中のチップ(要素のコピーのメニューを持つ)の上や、文字を選んでいるときは何もせず、外の CopyMenu・ブラウザのメニューに任せる
 */
export function SectionMenu({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<{ heading: HTMLElement; at: { x: number; y: number } }>()
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<Shown>()
  const headingOf = (t: EventTarget | null) => {
    const el = t as HTMLElement | null
    if (!el?.closest || el.closest("[data-copy], [data-ref]")) return undefined
    const h = el.closest("[data-heading]")
    return sectionable(h) ? h : undefined
  }
  const show = (heading: HTMLElement, at: { x: number; y: number }) => {
    setMenu({ heading, at })
    setOpen(true)
  }
  return (
    <div
      className="contents"
      onContextMenu={(e) => {
        const h = headingOf(e.target)
        if (!h || getSelection()?.toString().trim()) return
        e.preventDefault()
        show(h, { x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return
        const h = headingOf(e.target)
        if (!h) return
        // キーで開くときは見出しの左下に出す(ブラウザの contextmenu も重ねて出さない)
        e.preventDefault()
        const r = h.getBoundingClientRect()
        show(h, { x: r.left, y: r.bottom })
      }}
    >
      {children}
      {menu && (
        <ContextMenu open={open} onOpenChange={setOpen}>
          <ContextMenuContent at={menu.at} data-section-menu="">
            <ContextMenuGroup>
              <ContextMenuLabel className="max-w-80">{menu.heading.dataset.headingText ?? menu.heading.textContent}</ContextMenuLabel>
              {(["save", "copy"] as const).map((k) => (
                <SectionItem key={k} act={k} heading={menu.heading} onDone={() => setOpen(false)} onShow={setShown} />
              ))}
              <LinkItem heading={menu.heading} onDone={() => setOpen(false)} />
            </ContextMenuGroup>
          </ContextMenuContent>
        </ContextMenu>
      )}
      <ImageDialog shown={shown} label="節" onClose={() => setShown(undefined)} />
    </div>
  )
}

/**
 * 節の画像の項目。作っている間は回る印を出し、メニューは閉じずに済んだ知らせまで出す。
 * 何枚かに分かれた節は、保存は1つの zip にまとめ、コピーはクリップボードに1枚しか書けないので画像のダイアログに並べる。
 * 埋め込みの枠の中の保存と、コピーが断られたときも、ページの画像・図の画像と同じく画像のダイアログに出す(右クリックで保存・コピーできる)
 */
function SectionItem({ act, heading, onDone, onShow }: { act: Act; heading: HTMLElement; onDone: () => void; onShow: (s: Shown) => void }) {
  const [state, setState] = useState<"busy" | "done">()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const finish = () => {
    setState("done")
    timer.current = setTimeout(onDone, DONE_MS)
  }
  const fail = (e: unknown) => {
    onDone()
    onShow(failedOf(e))
  }
  const save = async () => {
    const { name, images } = await captureSection(heading)
    if (inFrame()) {
      onDone()
      onShow(shownOf(images, "埋め込みの枠の中では、ここから保存できないことがあります。画像を右クリックして保存してください。"))
      return
    }
    download(images.length > 1 ? await zip(images.map((i) => ({ name: `${i.name}.${extOf(i.blob)}`, blob: i.blob }))) : images[0].blob, name)
    finish()
  }
  const copy = () => {
    const made = captureSection(heading, "png")
    // ClipboardItem には作りかけの画像(Promise)を渡し、押した処理の中ですぐ書く(描き終わるのを待つと、Safari では押した操作の扱いが切れて断られる)
    const one = made.then(({ images }) => (images.length === 1 ? images[0].blob : Promise.reject(new Error("many"))))
    let wrote: Promise<void>
    try {
      wrote = navigator.clipboard.write([new ClipboardItem({ "image/png": one })])
    } catch (e) {
      wrote = Promise.reject(e)
    }
    wrote.then(finish, () =>
      made.then(({ images }) => {
        onDone()
        onShow(
          shownOf(
            images,
            images.length > 1
              ? `長い節なので ${images.length} 枚に分けました。画像を右クリックして、1枚ずつコピーか保存をしてください。`
              : "ここではクリップボードに書き込めません。画像を右クリックして、コピーか保存を選んでください。",
          ),
        )
      }, fail),
    )
  }
  const Icon = state === "busy" ? LoaderCircle : state === "done" ? Check : act === "save" ? ImageDown : ClipboardCopy
  return (
    <ContextMenuItem
      closeOnClick={false}
      data-section={act}
      aria-busy={state === "busy" || undefined}
      onClick={() => {
        if (state) return
        setState("busy")
        if (act === "copy") copy()
        else save().catch(fail)
      }}
    >
      <Icon aria-hidden="true" className={state === "busy" ? "text-muted-foreground motion-safe:animate-spin" : state === "done" ? "text-new" : "text-muted-foreground"} />
      {state === "done" ? DONE[act] : LABEL[act]}
    </ContextMenuItem>
  )
}

/** その節へのリンク(いまの URL の # を見出しの id にしたもの)をコピーする項目。相手が開けない所(file://・埋め込みの枠)では出さない */
function LinkItem({ heading, onDone }: { heading: HTMLElement; onDone: () => void }) {
  const [result, setResult] = useState<"ok" | "ng">()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const url = heading.id ? shareUrl(heading.id) : undefined
  if (!url) return null
  const Icon = result === "ok" ? Check : result === "ng" ? X : Link
  return (
    <ContextMenuItem
      closeOnClick={false}
      data-section="link"
      onClick={() =>
        void copyText(url).then((ok) => {
          setResult(ok ? "ok" : "ng")
          timer.current = setTimeout(onDone, ok ? DONE_MS : 1200)
        })
      }
    >
      <Icon aria-hidden="true" className={result === "ok" ? "text-new" : result === "ng" ? "text-err" : "text-muted-foreground"} />
      {result === "ok" ? DONE.copy : result === "ng" ? "コピーできませんでした" : "この節へのリンクをコピー"}
    </ContextMenuItem>
  )
}
