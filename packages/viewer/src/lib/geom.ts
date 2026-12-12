/** 図の配置で使う点と矩形(左上と幅・高さ) */
export type Pt = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

/** 2つの矩形が重なるか。m は余白(m より近ければ重なるとみなす) */
export const overlap = (a: Rect, b: Rect, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m

/** 折れ線の区間ごとの外接矩形(直交の線なら、幅か高さが 0 の矩形) */
export const segRects = (pts: Pt[]): Rect[] =>
  pts.slice(1).map((b, i) => ({ x: Math.min(pts[i].x, b.x), y: Math.min(pts[i].y, b.y), w: Math.abs(b.x - pts[i].x), h: Math.abs(b.y - pts[i].y) }))
