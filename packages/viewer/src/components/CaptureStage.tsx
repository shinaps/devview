import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { registerStage, type Stage } from "@/lib/capture"
import { WIDE } from "@/lib/fit"
import { imageWidth } from "@/lib/measure"
import { FigureOnlyCtx, OrientCtx, OverlayCtx, STAGE_SCREEN_H, StagedCtx, type Orient } from "@/lib/overlay"
import { NoTools } from "@/components/PartTools"
import { cn } from "@/lib/utils"

type Job = { figure: boolean; id: number; width: number; overlay: number | null; orient: { orient: Orient; register: () => void } }
const noop = () => {}
const DOC_ORIENT = { orient: "auto" as Orient, register: noop }
let seq = 0

/**
 * 写し台(lib/capture の Stage)。部品の中身(children)を、画像にする間だけ画面の外(body の直下)にもう一度描く。
 * createPortal で描くので、文書の中と同じ React の文脈(文書のデータなど)をそのまま受け継ぐ。main の外に置くので、写せる部品の一覧(captureParts)には入らない。
 * 拡大・移動できる図は 16:10 の枠(WIDE)の幅で描く。向きが auto なら本文と同じく縮図の配置(横長の枠にいちばん大きく入る配置)で、
 * down・right なら大きく見る画面と同じく OverlayCtx(枠の高さ)と OrientCtx(向き)を渡して描く。
 * ほかの部品(と、ページ全体の画像の中の図)は、土台の幅(imageWidth。今見えている列の幅で、下限は既定の列の幅)で描く。下限がないと、
 * スマホや狭い窓で作った画像が小さくなる。縮図の高さの上限も画面の高さではなく決まった高さにする(StagedCtx)。
 * part は部品の要素(この部品の写し台として登録する)。画像のボタン・CLI からは capturePart(部品の要素) で呼べる。
 * 写しには図の操作のボタンを入れない(NoTools)
 */
export function useCaptureStage(part: RefObject<HTMLElement | null>, children: ReactNode, className?: string) {
  const [jobs, setJobs] = useState<Job[]>([])
  const mounted = useRef(new Map<number, (el: HTMLElement) => void>())
  useEffect(() => {
    const root = part.current
    if (!root) return
    const stage: Stage = async (frame, width) => {
      const pinned = frame && frame.orient !== "auto"
      const job: Job = {
        id: ++seq,
        figure: !!frame,
        width: frame ? WIDE.width : (width ?? imageWidth()),
        overlay: pinned ? WIDE.height : null,
        orient: pinned ? { orient: frame.orient, register: noop } : DOC_ORIENT,
      }
      const el = new Promise<HTMLElement>((ok) => mounted.current.set(job.id, ok))
      setJobs((js) => [...js, job])
      const done = () => {
        mounted.current.delete(job.id)
        setJobs((js) => js.filter((j) => j !== job))
      }
      return { el: await el, done }
    }
    return registerStage(root, stage)
  }, [part])
  const stage =
    jobs.length > 0 &&
    createPortal(
      jobs.map((j) => (
        // 読み上げ・フォーカス・クリックの対象にしない(画面の外の写しなので)
        <div
          key={j.id}
          data-capture-stage
          inert
          aria-hidden="true"
          className="text-base leading-[1.8] text-ink"
          style={{ position: "fixed", left: "-100000px", top: 0, width: j.width }}
        >
          <StagedCtx value={STAGE_SCREEN_H}>
            <OverlayCtx value={j.overlay}>
              <OrientCtx value={j.orient}>
                <div ref={(el) => void (el && mounted.current.get(j.id)?.(el))} className={cn("relative", className)}>
                  <FigureOnlyCtx value={j.figure}>
                    <NoTools>{children}</NoTools>
                  </FigureOnlyCtx>
                </div>
              </OrientCtx>
            </OverlayCtx>
          </StagedCtx>
        </div>
      )),
      document.body,
    )
  return stage
}
