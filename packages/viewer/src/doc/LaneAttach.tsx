import { AttachMark, viewTitle } from "../components/ViewModal"
import { useSpecData } from "../lib/store"

/**
 * ガントの作業・ジャーニーの行動・かんばんのカードに添付した図(「attach V-1」)の印。手順や部品の添付と同じ印で、押すとその図を開く。
 * 前後の移りは囲みの中の書いた順(schema の laneAttachments のまとまり)
 */
export function LaneAttach({ ids, className = "ml-1.5" }: { ids: string[]; className?: string }) {
  const { model } = useSpecData()
  if (!ids.length) return null
  return ids.map((id) => <AttachMark key={id} id={id} title={viewTitle(model.spec.views ?? [], id)} className={className} />)
}
