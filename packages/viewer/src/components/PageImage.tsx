import { Check, ImageDown, LoaderCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { capturePage, download, extOf, inFrame } from "@/lib/capture"
import { zip } from "@/lib/zip"
import { failedOf, ImageDialog, shownOf, type Shown } from "./CaptureButtons"

/** 検索(コマンドパレット)の「ページを画像で保存」が、上のバーのボタンに頼む知らせ(作っている間の印と結果は、ボタンが出す) */
const SAVE_PAGE = "devview:save-page"
export const savePage = () => dispatchEvent(new Event(SAVE_PAGE))

/** 保存した印を出しておく時間(図の画像のボタンと同じ) */
const DONE_MS = 1200
const TIP = "ページを画像で保存"

/**
 * ページ全体を縦長の画像(WebP)で保存するボタン。上のバーの右に置く。作っている間は回る印を出し、もう一度押しても重ねて作らない。
 * 長くて何枚かに分かれたときは、1つの zip にまとめて保存する(ダウンロードを何回も出さない)。
 * 埋め込みの枠の中ではダウンロードが止められることがあるので、図の画像と同じく、画像をダイアログに出して右クリックで保存してもらう
 */
export function PageImageButton() {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [hover, setHover] = useState(false)
  const [shown, setShown] = useState<Shown>()
  const running = useRef(false)
  const run = useRef(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const { name, images } = await capturePage()
      if (inFrame()) setShown(shownOf(images, "埋め込みの枠の中では、ここから保存できないことがあります。画像を右クリックして保存してください。"))
      else {
        download(images.length > 1 ? await zip(images.map((i) => ({ name: `${i.name}.${extOf(i.blob)}`, blob: i.blob }))) : images[0].blob, name)
        setDone(true)
      }
    } catch (e) {
      setShown(failedOf(e))
    } finally {
      running.current = false
      setBusy(false)
    }
  })
  useEffect(() => {
    const on = () => void run.current()
    addEventListener(SAVE_PAGE, on)
    return () => removeEventListener(SAVE_PAGE, on)
  }, [])
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(false), DONE_MS)
    return () => clearTimeout(t)
  }, [done])
  const Icon = busy ? LoaderCircle : done ? Check : ImageDown
  return (
    <>
      <Tooltip open={hover || done} onOpenChange={setHover}>
        <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={TIP} aria-busy={busy || undefined} data-page-image={busy ? "busy" : done ? "done" : ""} onClick={() => void run.current()} />}>
          <Icon aria-hidden="true" className={busy ? "motion-safe:animate-spin" : done ? "text-new" : undefined} />
        </TooltipTrigger>
        <TooltipContent side="bottom">{done ? "保存しました" : TIP}</TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">
        {busy ? "ページを画像にしています" : done ? "保存しました" : ""}
      </span>
      <ImageDialog shown={shown} label="ページ" onClose={() => setShown(undefined)} />
    </>
  )
}
