import { useRef, useState } from "react"
import { createPortal, flushSync } from "react-dom"
import { DocContent } from "@/doc/Doc"
import { capturePage, fileName } from "@/lib/capture"
import { outline } from "@/lib/doc"
import { imageWidth } from "@/lib/measure"
import { pageModel, type Model } from "@/lib/model"
import { StagedCtx, STAGE_SCREEN_H } from "@/lib/overlay"
import { ScopedModel } from "@/lib/store"

export function useDocumentCapture(model: Model) {
  const [job, setJob] = useState<{ model: Model; width: number }>()
  const root = useRef<HTMLDivElement>(null)
  const capture = async (example?: string | null) => {
    const { pages } = model
    if (example || pages.length <= 1)
      return { ...(await capturePage("webp", example ?? undefined, example ? (document.querySelector<HTMLElement>("main [data-site-page]") ?? undefined) : undefined)), folder: "" }
    const width = imageWidth()
    const name = fileName(model.spec.feature.id).replace(/^\.+/, "") || "devview"
    const digits = Math.max(2, String(pages.length).length)
    const title = (index: number) => String(index + 1).padStart(digits, "0") + "-" + Array.from(pages[index].title).slice(0, 50).join("")
    // 表示中のページは選択状態を保ったまま先に写す。他はメモリを抑えるため1ページずつ画面外に描く。
    const current = pages.findIndex((p) => p.id === model.page)
    const results: Awaited<ReturnType<typeof capturePage>>[] = []
    results[current] = await capturePage("webp", title(current), undefined, width)
    try {
      for (const [index, page] of pages.entries()) {
        if (index === current) continue
        flushSync(() => setJob({ model: pageModel(model, page.id), width }))
        const article = root.current?.querySelector<HTMLElement>("article[data-doc-id]")
        if (!article) throw new Error("ページを描画できませんでした")
        results[index] = await capturePage("webp", title(index), article, width)
      }
      return { name, folder: name + "/", images: results.flatMap((r) => r.images) }
    } finally {
      setJob(undefined)
    }
  }
  const stage =
    job &&
    createPortal(
      <div ref={root} inert aria-hidden="true" className="@container/doc" style={{ position: "fixed", left: "-100000px", top: 0, width: job.width }}>
        <ScopedModel model={job.model}>
          <StagedCtx value={STAGE_SCREEN_H}>
            <DocContent heads={outline(job.model)} />
          </StagedCtx>
        </ScopedModel>
      </div>,
      document.body,
    )
  return { capture, stage }
}
