import type { Pt } from "./place"

/** ELK が引いた線の区間を、始点・曲がり角・終点の点の並びにする */
export const sectionPoints = (s: { startPoint: Pt; endPoint: Pt; bendPoints?: Pt[] }): Pt[] => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]

/** ELK が引いた直交ルートを、角を丸めたパスにする(構成図・手順図・ER図で同じ線の描き方にする) */
export function roundedPath(pts: Pt[], r = 14) {
  if (pts.length < 2) return ""
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]
    const d1 = Math.hypot(b.x - a.x, b.y - a.y)
    const d2 = Math.hypot(c.x - b.x, c.y - b.y)
    if (!d1 || !d2) continue
    const k = Math.min(r, d1 / 2, d2 / 2)
    const p1 = { x: b.x + ((a.x - b.x) / d1) * k, y: b.y + ((a.y - b.y) / d1) * k }
    const p2 = { x: b.x + ((c.x - b.x) / d2) * k, y: b.y + ((c.y - b.y) / d2) * k }
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`
  }
  const last = pts[pts.length - 1]
  return d + ` L${last.x},${last.y}`
}
