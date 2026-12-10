import { ClipboardCopy, ImageDown, Maximize2 } from "lucide-react"
import { useEffect, useState } from "react"
import { ButtonGroup } from "@/components/ui/button-group"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { ToolButton } from "@/components/PartTools"
import { capturePart, captureParts, download, inFrame, type CaptureOrient } from "@/lib/capture"
import { cn } from "@/lib/utils"

type Done = "copy" | "save"
/** 押した後に、ツールチップの位置に短く出す結果(右クリックのメニューのコピーと同じ言い方) */
const DONE_TEXT: Record<Done, string> = { copy: "コピーしました", save: "保存しました" }
/** 結果を出しておく時間。読み終えられて、次の操作の邪魔にならない長さ */
const DONE_MS = 1200

/**
 * 図の操作のボタンのまとまり: 画像をコピー・画像で保存と、あれば大きく見る(onExpand)。文書の中の図(部品の包みが置き場所に渡す)と、大きく見る画面の右上で使う。
 * 画像をコピーは GitHub の PR やコメントの欄にそのまま貼れ、画像で保存はファイルにする。
 * part: 写す文書の中の部品の要素。orient: 大きく見る画面で読み手が選んだ向き(画像の配置もそれに揃える)。
 *
 * 埋め込みの枠(サンドボックスの iframe)では、クリップボードへの書き込みやダウンロードが止められることがある。
 * コピーが断られたとき、と枠の中で保存するときは、画像をダイアログに出す。ブラウザの右クリックのメニューでのコピー・保存は、枠の中でも働くため
 */
export function FigureActions({ label, part: partOf, orient, onExpand, className }: { label: string; part: () => HTMLElement | null; orient?: CaptureOrient; onExpand?: () => void; className?: string }) {
  const [done, setDone] = useState<Done>()
  // 最後に済んだ操作。結果の知らせはすぐ消えるので、済んだかどうかを後から確かめられるよう残す(smoke が読む)
  const [last, setLast] = useState<Done>()
  const finish = (k: Done) => (setDone(k), setLast(k))
  const [shown, setShown] = useState<{ url: string; name: string; reason: string }>()
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(undefined), DONE_MS)
    return () => clearTimeout(t)
  }, [done])
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown.url)), [shown])

  const target = () => {
    const part = partOf()
    if (!part) throw new Error("部品が見つかりません")
    const name = captureParts().find((p) => p.el === part)?.name ?? "devview"
    return { part, name }
  }
  const show = (blob: Blob, name: string, reason: string) => setShown({ url: URL.createObjectURL(blob), name, reason })
  const failed = (e: unknown) => setShown({ url: "", name: "", reason: (e as Error).message || "画像にできませんでした" })

  const copy = () => {
    let t: ReturnType<typeof target>
    try {
      t = target()
    } catch (e) {
      return failed(e)
    }
    const png = capturePart(t.part, label, { orient })
    // ClipboardItem には作りかけの画像(Promise)を渡し、押した処理の中ですぐ書く。描き終わるのを待ってから書くと、Safari では押した操作の扱いが切れて断られる
    let wrote: Promise<void>
    try {
      wrote = navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
    } catch (e) {
      wrote = Promise.reject(e)
    }
    wrote.then(
      () => finish("copy"),
      () => png.then((blob) => show(blob, t.name, inFrame() ? "ここではクリップボードに書き込めません。画像を右クリックして、コピーか保存を選んでください。" : "ここではクリップボードに書き込めません。画像を右クリックしてコピーするか、下のリンクから保存してください。"), failed),
    )
  }
  const save = () => {
    void (async () => {
      const t = target()
      const blob = await capturePart(t.part, label, { orient })
      // 枠の中では、ダウンロードが止められても知る手段がないので、画像を出して右クリックで保存してもらう
      if (inFrame()) show(blob, t.name, "埋め込みの枠の中では、ここから保存できないことがあります。画像を右クリックして保存してください。")
      else {
        download(blob, t.name)
        finish("save")
      }
    })().catch(failed)
  }

  return (
    <>
      <ButtonGroup data-capture-hide data-part-tools data-capture-done={last} aria-label={`${label}の操作`} className={cn("rounded-lg bg-panel", className)}>
        <ToolButton lead={`${label}の`} tip="画像をコピー" icon={ClipboardCopy} notice={done === "copy" ? DONE_TEXT.copy : undefined} onClick={copy} data-capture="copy" />
        <ToolButton lead={`${label}の`} tip="画像で保存" icon={ImageDown} notice={done === "save" ? DONE_TEXT.save : undefined} onClick={save} data-capture="save" />
        {onExpand && <ToolButton lead={`${label}を`} tip="大きく見る" icon={Maximize2} onClick={onExpand} data-expand="" />}
      </ButtonGroup>
      {/* 結果のツールチップは読み上げられないので、同じ文言を読み上げにも渡す */}
      <span role="status" className="sr-only">
        {done && DONE_TEXT[done]}
      </span>
      <Dialog open={!!shown} onOpenChange={(o) => !o && setShown(undefined)}>
        <DialogContent data-capture-preview className="w-[min(960px,calc(100vw-32px))]">
          <DialogTitle>{shown?.url ? "画像" : "画像にできませんでした"}</DialogTitle>
          <DialogDescription>{shown?.reason}</DialogDescription>
          {shown?.url && (
            <>
              {/* 画面に入る大きさで全体を見せる(等倍だと縦横に送らないと全体が見えない)。右クリックで保存・コピーされるのは原寸(等倍の2倍)の画像 */}
              {/* 画像は等倍の2倍で描いてあるので、小さな部品は等倍(幅の半分)より大きく見せない */}
              <img src={shown.url} alt={label} data-capture-image className="mx-auto block max-h-[70dvh] max-w-full rounded-lg border border-line object-contain" onLoad={(e) => (e.currentTarget.style.width = `${e.currentTarget.naturalWidth / 2}px`)} />
              {/* 埋め込みの枠の中では、保存のリンク(download)が止められて押しても何も起きないので出さない(案内の文で右クリックを勧める) */}
              {!inFrame() && (
                <a href={shown.url} download={`${shown.name}.png`} className="self-end text-sm font-medium text-primary underline-offset-4 hover:underline">
                  {shown.name}.png を保存
                </a>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
