import { Check, ClipboardCopy, ImageDown } from "lucide-react"
import { useEffect, useState, type ReactNode, type Ref } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useCaptureStage } from "@/components/CaptureStage"
import { capturePart, captureParts, download, inFrame, type CaptureOrient } from "@/lib/capture"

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
  return (
    <>
      {stage}
      {/* 大きく見るボタン(right-3、1.5rem)の左に、0.25rem 空けて並べる。部品が画面より高いときは、大きく見るボタンと一緒に画面の中へ下げる(--part-tools-y。Expand) */}
      <CaptureActions
        ref={ref}
        label={label}
        part={(button) => button.parentElement?.parentElement ?? null}
        className="absolute right-[calc(0.75rem+1.75rem)] bottom-[calc(100%+1px)] z-10 flex translate-y-[var(--part-tools-y,0px)] gap-1 opacity-0 transition-opacity group-hover/part:opacity-100 group-focus-within/part:opacity-100"
      />
    </>
  )
}

/**
 * 画像をコピー・画像で保存のボタンと、断られたときの画像のダイアログ。部品の上のボタン(CaptureButtons)と大きく見る画面(Expand)で使う。
 * part: 写す文書の中の部品の要素(押したボタンから求める)。orient: 大きく見る画面で読み手が選んだ向き(画像の配置もそれに揃える)。className: ボタンの並びの置き場所
 */
export function CaptureActions({ label, part: partOf, orient, className, ref }: { label: string; part: (button: HTMLElement) => HTMLElement | null; orient?: CaptureOrient; className: string; ref?: Ref<HTMLDivElement> }) {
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

  const target = (button: HTMLElement) => {
    const part = partOf(button)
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
  const save = (button: HTMLElement) => {
    void (async () => {
      const t = target(button)
      const blob = await capturePart(t.part, label, { orient })
      // 枠の中では、ダウンロードが止められても知る手段がないので、画像を出して右クリックで保存してもらう
      if (inFrame()) show(blob, t.name, "埋め込みの枠の中では、ここから保存できないことがあります。画像を右クリックして保存してください。")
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
      <div ref={ref} data-capture-hide data-capture-done={last} className={className}>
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
