import { Check, ClipboardCopy, ImageDown } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useCaptureStage } from "@/components/CaptureStage"
import { capturePart, captureParts, download, inFrame } from "@/lib/capture"

/**
 * 部品を画像(PNG)にする2つのボタン。「画像をコピー」は GitHub の PR やコメントの欄にそのまま貼れ、「画像で保存」はファイルにする。
 * 大きく見るボタン(Expand)の左に並べ、同じく部品にマウスを載せたときとキーボードで選んだときだけ出す。
 * 対象は、ボタンを置いた部品([data-block] か [data-table])。Expand を置いた部品にはどれも付くので、新しい部品にも同じく効く。
 *
 * 埋め込みの枠(サンドボックスの iframe)では、クリップボードへの書き込みやダウンロードが止められることがある。
 * コピーが断られたとき、と枠の中で保存するときは、画像をダイアログに出す。ブラウザの右クリックのメニューでのコピー・保存は、枠の中でも働くため
 */
export function CaptureButtons({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  // 画像は、中身(children)を画面の外に描き直して作る(マウスの強調を写さず、図は 16:10 に入る配置にする。components/CaptureStage)
  const { ref, stage } = useCaptureStage(children, className)
  const [done, setDone] = useState<"copy" | "save">()
  // 最後に済んだ操作。チェックの印はすぐ消えるので、済んだかどうかを後から確かめられるよう残す(smoke が読む)
  const [last, setLast] = useState<"copy" | "save">()
  const finish = (k: "copy" | "save") => (setDone(k), setLast(k))
  const [shown, setShown] = useState<{ url: string; name: string; reason: string }>()
  // できた印(チェック)は少しの間だけ出す
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(undefined), 1200)
    return () => clearTimeout(t)
  }, [done])
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown.url)), [shown])

  // 部品は、ボタンの並びの親(Expand を置いた部品の要素)
  const target = (button: HTMLElement) => {
    const part = button.parentElement?.parentElement
    if (!part) throw new Error("部品が見つかりません")
    const name = captureParts().find((p) => p.el === part)?.name ?? "devview"
    return { part, name }
  }
  const show = (blob: Blob, name: string, reason: string) => setShown({ url: URL.createObjectURL(blob), name, reason })
  const failed = (e: unknown) => setShown({ url: "", name: "", reason: (e as Error).message || "画像にできませんでした" })

  const copy = (button: HTMLElement) => {
    let t: ReturnType<typeof target>
    try {
      t = target(button)
    } catch (e) {
      return failed(e)
    }
    const png = capturePart(t.part, label)
    // ClipboardItem には作りかけの画像(Promise)を渡し、押した処理の中ですぐ書く。描き終わるのを待ってから書くと、Safari では押した操作の扱いが切れて断られる
    let wrote: Promise<void>
    try {
      wrote = navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
    } catch (e) {
      wrote = Promise.reject(e)
    }
    wrote.then(
      () => finish("copy"),
      () => png.then((blob) => show(blob, t.name, "ここではクリップボードに書き込めません。画像を右クリックしてコピーするか、保存してください。"), failed),
    )
  }
  const save = (button: HTMLElement) => {
    void (async () => {
      const t = target(button)
      const blob = await capturePart(t.part, label)
      // 枠の中では、ダウンロードが止められても知る手段がないので、画像を出して右クリックでも保存できるようにする
      if (inFrame()) show(blob, t.name, "埋め込みの枠では保存が止められることがあります。保存されないときは、画像を右クリックして保存してください。")
      else {
        download(blob, t.name)
        finish("save")
      }
    })().catch(failed)
  }

  const items = [
    { k: "copy" as const, label: "画像をコピー", icon: ClipboardCopy, run: copy },
    { k: "save" as const, label: "画像で保存", icon: ImageDown, run: save },
  ]
  return (
    <>
      {/* 大きく見るボタン(right-3、1.5rem)の左に、0.25rem 空けて並べる */}
      {stage}
      <div ref={ref} data-capture-hide data-capture-done={last} className="absolute right-[calc(0.75rem+1.75rem)] bottom-[calc(100%+1px)] z-10 flex gap-1 opacity-0 transition-opacity group-hover/part:opacity-100 group-focus-within/part:opacity-100">
        {items.map((it) => (
          <Button
            key={it.k}
            variant="outline"
            size="icon-xs"
            aria-label={`${label}の${it.label}`}
            title={it.label}
            data-capture={it.k}
            onClick={(e) => it.run(e.currentTarget)}
            className="bg-raised text-muted-foreground shadow-xs hover:text-foreground [&_svg]:size-3.5"
          >
            {done === it.k ? <Check className="text-new" aria-hidden="true" /> : <it.icon aria-hidden="true" />}
          </Button>
        ))}
      </div>
      <Dialog open={!!shown} onOpenChange={(o) => !o && setShown(undefined)}>
        <DialogContent data-capture-preview className="w-[min(960px,calc(100vw-32px))]">
          <DialogTitle>{shown?.url ? "画像" : "画像にできませんでした"}</DialogTitle>
          <DialogDescription>{shown?.reason}</DialogDescription>
          {shown?.url && (
            <>
              <div className="max-h-[70dvh] overflow-auto rounded-lg border border-line">
                <img src={shown.url} alt={label} className="block max-w-none" style={{ width: "50%" }} onLoad={(e) => (e.currentTarget.style.width = `${e.currentTarget.naturalWidth / 2}px`)} />
              </div>
              <a href={shown.url} download={`${shown.name}.png`} className="self-end text-sm font-medium text-primary underline-offset-4 hover:underline">
                {shown.name}.png を保存
              </a>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
