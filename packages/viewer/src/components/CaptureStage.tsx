import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { CANVAS, registerStage, type Stage } from "@/lib/capture"
import { OrientCtx, OverlayCtx, type Orient } from "@/lib/overlay"
import { Unshared } from "@/lib/share"
import { cn } from "@/lib/utils"

type Job = { id: number; width: number; overlay: number | null; orient: { orient: Orient; register: () => void } }
const noop = () => {}
const DOC_ORIENT = { orient: "auto" as Orient, register: noop }
let seq = 0

/**
 * 写し台(lib/capture の Stage)。部品の中身(children)を、画像にする間だけ画面の外(body の直下)にもう一度描く。
 * createPortal で描くので、文書の中と同じ React の文脈(スペックのデータなど)をそのまま受け継ぐ。main の外に置くので、写せる部品の一覧(captureParts)には入らない。
 * 拡大・移動できる図は、大きく見る画面と同じく OverlayCtx(枠の高さ)と OrientCtx(向き)を渡し、16:10 の枠(CANVAS)の幅で描く。ほかの部品は本文と同じ幅で描く。
 * ref は部品の要素の子に付ける(部品の要素に、この部品の写し台として登録する)。大きく見る画面のボタンなど、ほかの所からは capturePart(部品の要素) で呼べる
 */
export function useCaptureStage(children: ReactNode, className?: string) {
  const ref = useRef<HTMLDivElement>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const mounted = useRef(new Map<number, (el: HTMLElement) => void>())
  useEffect(() => {
    const part = ref.current?.parentElement
    if (!part) return
    const stage: Stage = async (frame) => {
      let oriented = false
      const job: Job = {
        id: ++seq,
        width: frame ? CANVAS.width : part.offsetWidth,
        overlay: frame ? CANVAS.height : null,
        // 向きを変えられる図は、大きく見る画面と同じく register を呼ぶ(切り替えを出す代わりに、向きを変えられる図だと覚える)
        orient: frame ? { orient: frame.orient, register: () => void (oriented = true) } : DOC_ORIENT,
      }
      const el = new Promise<HTMLElement>((ok) => mounted.current.set(job.id, ok))
      setJobs((js) => [...js, job])
      const done = () => {
        mounted.current.delete(job.id)
        setJobs((js) => js.filter((j) => j !== job))
      }
      return { el: await el, oriented: () => oriented, done }
    }
    return registerStage(part, stage)
  }, [])
  const stage =
    jobs.length > 0 &&
    createPortal(
      jobs.map((j) => (
        // 読み上げ・フォーカス・クリックの対象にしない(画面の外の写しなので)
        <div key={j.id} data-capture-stage inert aria-hidden="true" className="text-base leading-[1.8] text-ink" style={{ position: "fixed", left: "-100000px", top: 0, width: j.width }}>
          <OverlayCtx value={j.overlay}>
            <OrientCtx value={j.orient}>
              <div ref={(el) => void (el && mounted.current.get(j.id)?.(el))} className={cn("relative", className)}>
                <Unshared>{children}</Unshared>
              </div>
            </OrientCtx>
          </OverlayCtx>
        </div>
      )),
      document.body,
    )
  return { ref, stage }
}
