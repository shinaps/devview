import { Check, Download, FileCode, ImageDown, LoaderCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useDocumentCapture } from "./DocumentCapture"
import { download, extOf, inFrame } from "@/lib/capture"
import { originalHtml } from "@/lib/original"
import type { Loaded, Model } from "@/lib/model"
import { zip } from "@/lib/zip"
import { failedOf, ImageDialog, shownOf, type Shown } from "./CaptureButtons"

/** 検索(コマンドパレット)の「ページを画像で保存」「HTML で保存」が、上のバーの保存のボタンに頼む知らせ(作っている間の印と結果は、ボタンが出す) */
const SAVE_PAGE = "devview:save-page"
const SAVE_HTML = "devview:save-html"
export const savePage = () => dispatchEvent(new Event(SAVE_PAGE))
export const saveHtml = () => dispatchEvent(new Event(SAVE_HTML))

/** 保存した印を出しておく時間(図の画像のボタンと同じ) */
const DONE_MS = 1200
const TIP = "保存"
export const imageSaveLabel = (model: Model) => (model.pages.length <= 1 ? "ページを画像で保存" : inFrame() ? "全ページの画像を表示" : "全ページを画像で保存（ZIP）")
export function htmlSaveLabel({ guide, source, specs }: Pick<Loaded, "guide" | "source" | "specs">) {
  if (guide && specs.length > 1 && source === "embedded") return "全文書を HTML で保存"
  if (specs.length === 1) return "文書を HTML で保存"
  return source === "embedded" ? `全${specs.length}文書を HTML で保存` : "この文書を HTML で保存"
}

/** HTML を保存できなかったときのダイアログ(題と、代わりにできること) */
type Note = { title: string; reason: string }
const FRAME_NOTE: Note = {
  title: "この枠では HTML を保存できません",
  reason: "埋め込みの枠の中ではダウンロードが止められます。枠の外(新しいタブ)でこのページを開いて保存するか、文書を devview publish で書き出してください。",
}

/** 書き出した HTML のファイル名。devview publish の既定(<id>.html)と同じ作り方 */
const htmlName = (id: string) => id.replace(/[\\/:*?"<>|]|\.\./g, "_")

/**
 * 保存のボタン。上のバーの右に置き、押すとメニューで「ページを画像で保存」「HTML で保存」を選ぶ
 * (保存の仕方ごとにボタンを並べるとバーのボタンが増えるので、1つにまとめる)。作っている間は回る印を出し、もう一度選んでも重ねて作らない。
 *
 * 画像: ページごとに縦長の画像(WebP)にする。複数ページや長い本文で何枚かに分かれたときは、1つの zip にまとめて保存する(ダウンロードを何回も出さない)。
 * 埋め込みの枠の中ではダウンロードが止められることがあるので、図の画像と同じく、画像をダイアログに出して右クリックで保存してもらう。
 *
 * HTML: devview publish と同じ1枚で開ける HTML(全ページ・データ・アイコン・画像入り)を <id>.html で保存する。
 * 書き出した HTML を開いているときは、開いた時点の元の HTML(lib/original)を、serve では serve が publish と同じものを返す。
 * 開いた人の画面の状態(スクロール・モーダル・選んだ項目・テーマ)は入らない。開発中のサンプルには元の HTML がないので出さない。
 * 埋め込みの枠の中では止められても知る手段がなく、画像のように右クリックで保存する代わりもないので、保存せずに代わりの方法を案内する
 */
export function SaveMenu({ data, example }: { data: Pick<Loaded, "model" | "source" | "specs" | "currentId" | "guide">; example?: string | null }) {
  const { source, specs, currentId, guide } = data
  const { capture, stage } = useDocumentCapture(data.model)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [hover, setHover] = useState(false)
  const [shown, setShown] = useState<Shown>()
  const [note, setNote] = useState<Note>()
  const running = useRef(false)
  const canHtml = source !== "sample"
  /** 作っている間は、もう一度選んでも重ねて作らない */
  const once = async (fn: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await fn()
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const image = () =>
    once(async () => {
      try {
        const { name, images, folder } = await capture(example)
        if (inFrame()) setShown(shownOf(images))
        else {
          download(images.length > 1 ? await zip(images.map((i) => ({ name: `${folder}${i.name}.${extOf(i.blob)}`, blob: i.blob }))) : images[0].blob, name)
          setDone(true)
        }
      } catch (e) {
        setShown(failedOf(e))
      }
    })
  const html = () =>
    once(async () => {
      if (!canHtml) return
      if (inFrame()) return setNote(FRAME_NOTE)
      try {
        let text: string
        let id: string
        if (source === "embedded") {
          // 開発サーバーの HTML は HMR に依存するので、配布と同じ自己完結した HTML を渡す。
          text = import.meta.env.DEV && guide ? await fetch("/devview-guide.html").then((r) => (r.ok ? r.text() : "")) : (originalHtml() ?? "")
          if (!text) throw new Error("このページには文書のデータがありません")
          // 何枚かの文書をまとめた HTML は、開くと最初の文書が出るので、publish の既定と同じく最初の文書の名前にする
          id = guide ? guide.title : (specs[0]?.id ?? currentId)
        } else {
          id = currentId
          const res = await fetch(`/api/specs/${encodeURIComponent(id)}/html`)
          if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `serve が HTML を返しませんでした(${res.status})`)
          text = await res.text()
        }
        download(new Blob([text], { type: "text/html" }), htmlName(id))
        setDone(true)
      } catch (e) {
        setNote({ title: "HTML にできませんでした", reason: (e as Error).message || "HTML にできませんでした" })
      }
    })
  // 検索(⌘K)からの知らせは一度だけ聞き、今の文書で動く最新の処理を呼ぶ
  const latest = useRef({ image, html })
  useEffect(() => {
    latest.current = { image, html }
  })
  useEffect(() => {
    const onImage = () => void latest.current.image()
    const onHtml = () => void latest.current.html()
    addEventListener(SAVE_PAGE, onImage)
    addEventListener(SAVE_HTML, onHtml)
    return () => {
      removeEventListener(SAVE_PAGE, onImage)
      removeEventListener(SAVE_HTML, onHtml)
    }
  }, [])
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(false), DONE_MS)
    return () => clearTimeout(t)
  }, [done])
  const Icon = busy ? LoaderCircle : done ? Check : Download
  return (
    <>
      {stage}
      <DropdownMenu>
        <Tooltip open={hover || done} onOpenChange={setHover}>
          <DropdownMenuTrigger
            render={
              <TooltipTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label={TIP} aria-busy={busy || undefined} data-save-menu={busy ? "busy" : done ? "done" : ""} />}
              />
            }
          >
            <Icon aria-hidden="true" className={busy ? "motion-safe:animate-spin" : done ? "text-new" : undefined} />
          </DropdownMenuTrigger>
          <TooltipContent side="bottom">{done ? "保存しました" : TIP}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-auto">
          {example !== null && (
            <DropdownMenuItem data-save="image" onClick={() => void image()}>
              <ImageDown strokeWidth={1.75} aria-hidden="true" />
              {example ? "見本を画像で保存" : imageSaveLabel(data.model)}
            </DropdownMenuItem>
          )}
          {canHtml && (
            <DropdownMenuItem data-save="html" onClick={() => void html()}>
              <FileCode strokeWidth={1.75} aria-hidden="true" />
              {htmlSaveLabel(data)}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <span role="status" className="sr-only">
        {busy ? "保存するものを作っています" : done ? "保存しました" : ""}
      </span>
      <ImageDialog shown={shown} label="ページ" onClose={() => setShown(undefined)} />
      <Dialog open={!!note} onOpenChange={(o) => !o && setNote(undefined)}>
        <DialogContent data-save-note className="w-[min(520px,calc(100vw-32px))]">
          <DialogTitle>{note?.title}</DialogTitle>
          <DialogDescription>{note?.reason}</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  )
}
