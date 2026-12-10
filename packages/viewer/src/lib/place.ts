/**
 * 吹き出しの置き場所。隠してはいけないもの(いま光っている線・その両端の箱・その線のラベル・指している要素)を避け、
 * ほかの箱との重なりも減らし、図の枠からはみ出さない場所を、指す要素の上下左右の候補から選ぶ。
 * 吹き出しが線や箱に被さると、説明している当のものが読めなくなるため。
 */
export type Rect = { x: number; y: number; w: number; h: number }
export type Pt = { x: number; y: number }
type Side = "top" | "bottom" | "left" | "right"
/** x, y は吹き出しの左上。tail は吹き出しの辺に沿った尾の位置(辺の始まりから) */
type Placement = { x: number; y: number; side: Side; tail: number; key: string }

export type Obstacles = {
  /** 隠してはいけない箱 */
  avoid?: Rect[]
  /** 隠してはいけない線(折れ線) */
  lines?: Pt[][]
  /** 隠してはいけない線のラベル(手順の番号とラベル)。吹き出しが説明している当の手順の文が読めなくなるため */
  labels?: Rect[]
  /** 隠したくない文字(光っていない線のラベル)。小さいので、文字の面積で割って数える(丸ごと隠しても軽く数えられないように) */
  marks?: Rect[]
  /** ゾーンの見出し。ほかの部品より重く数える(見出しが隠れると、図のどの範囲の話か・その部品がどこにあるかが読めなくなる) */
  titles?: Rect[]
  /** 尾と指す要素の間に挟みたくない箱(部品の説明で、ほかの部品)。場面の説明は線をたどって指すので使わない */
  across?: Rect[]
  /** なるべく隠したくない箱(ほかの部品) */
  others?: Rect[]
  /** なるべく隠したくない線。部品の説明の吹き出しは、光っている線より部品を避ける(線は一部が隠れてもたどれるが、部品は名前ごと隠れる) */
  softLines?: Pt[][]
  /** 図の外枠。はみ出す候補は選ばない */
  bounds?: Rect
}

const area = (r: Rect) => Math.max(0, r.w) * Math.max(0, r.h)
const cut = (a: Rect, b: Rect) => area({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) })

/** 折れ線のうち、矩形の中を通る長さ(線分を細かく区切って数える。図の線は短く、候補も十数個なので足りる) */
function inside(r: Rect, line: Pt[]) {
  let len = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.max(1, Math.ceil(d / 6))
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      const x = a.x + (b.x - a.x) * t
      const y = a.y + (b.y - a.y) * t
      if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) len += d / n
    }
  }
  return len
}

export function placeBubble(size: { w: number; h: number }, target: Rect, gap: number, o: Obstacles, prev?: string): Placement {
  const { w, h } = size
  const cx = target.x + target.w / 2
  const cy = target.y + target.h / 2
  // inside: 真ん中に置いた位置を、図の外枠の中へずらしたもの。指す要素が枠の端にかかっている(一部が枠の外にある)とき、
  // ほかの揃え方はどれも枠をはみ出し、隣の部品の上へ置くしかなくなるため
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const b = o.bounds
  const xs = { center: cx - w / 2, start: target.x - gap, end: target.x + target.w - w + gap, inside: b ? clamp(cx - w / 2, b.x, b.x + b.w - w) : cx - w / 2 }
  const ys = { center: cy - h / 2, start: target.y - gap, end: target.y + target.h - h + gap, inside: b ? clamp(cy - h / 2, b.y, b.y + b.h - h) : cy - h / 2 }
  const cands: Placement[] = []
  // 上・下を先に(文は横に長いので、上下に置くほうが線をまたぎにくい)。同じ点なら先の候補を選ぶ。
  // すぐそばに隠さない場所がなければ、少しずつ離した所も候補にする(線や箱に被さるより、少し離れても見えるほうがよい)。
  // いちばん遠い候補は、ラベルが部品の間の狭い所にあるとき、隣の部品の高さ(約 80px)を越えた先まで届く距離にする
  for (const far of [0, 1, 2.5, 4.5, 6.5])
    for (const side of ["top", "bottom", "right", "left"] as const)
      for (const align of ["center", "start", "end", "inside"] as const) {
        const vertical = side === "top" || side === "bottom"
        const d = gap + far * 32
        const x = vertical ? xs[align] : side === "right" ? target.x + target.w + d : target.x - d - w
        const y = vertical ? (side === "top" ? target.y - d - h : target.y + target.h + d) : ys[align]
        const tail = vertical ? Math.min(w - 12, Math.max(12, cx - x)) : Math.min(h - 12, Math.max(12, cy - y))
        cands.push({ x, y, side, tail, key: `${side}:${align}:${far}` })
      }
  const score = (p: Placement, i: number) => {
    const r = { x: p.x, y: p.y, w, h }
    const a = area(r)
    let s = 0
    // 隠してはいけないもの(光っている線・両端の箱)と、枠の外(見えない)は、ほかの箱との重なりより桁違いに重く数える。
    // 同じ重さだと、ほかの箱を避けるために大事な線の上へ乗ることがあった
    // 隠した割合でも数える(ほかの部品を隠した割合の重さ(4)より必ず重くする。小さな箱を丸ごと隠しても、吹き出しの面積で割ると軽く見えるため)
    // 縁に少しかかるだけでも、箱の枠線が吹き出しの下に消えて読み違えるので、かかれば一定の重さも足す(線を少し隠すほうがよい)
    for (const v of o.avoid ?? []) s += (100 * cut(r, v)) / a + (40 * cut(r, v)) / Math.max(1, area(v)) + (cut(r, v) > 0 ? 5 : 0)
    for (const l of o.lines ?? []) s += (100 * inside(r, l)) / Math.max(w, h)
    // ラベルは吹き出しより小さいので、吹き出しの面積で割ると丸ごと隠しても軽く数えられる。ラベルの面積で割った分も足す。
    // ただし部品や線より重くはしない(ラベルを避けるために光っている部品の上へ乗るほうが、説明しているものを隠すので悪い)
    for (const v of o.labels ?? []) s += (100 * cut(r, v)) / a + (10 * cut(r, v)) / Math.max(1, area(v))
    // ほかの部品・見出し・ラベルは、隠した割合で数える(吹き出しの面積で割ると、小さな部品や見出しを丸ごと隠しても軽く数えられた)。
    // 光っている線・部品(100 の重さ)よりは軽くし、隠さずに置けないときは、ほかの部品の上に置く
    for (const v of o.marks ?? []) s += (3 * cut(r, v)) / Math.max(1, area(v))
    // 見出しは、ほかの部品(4)より重く、光っている線・部品(100)より軽く数える。少しでもかかると読めないので、わずかに触れる所も重く数える
    for (const v of o.titles ?? []) s += cut(r, v) > 0 ? 10 + (10 * cut(r, v)) / Math.max(1, area(v)) : 0
    for (const v of o.others ?? []) s += (4 * cut(r, v)) / Math.max(1, area(v))
    for (const l of o.softLines ?? []) s += inside(r, l) / Math.max(w, h)
    // 尾と指す要素の間に別の部品(across)が挟まると、吹き出しがその部品の説明に見える(離れた候補で起きる)。部品を少し隠すより重く数える
    const tx = p.side === "top" || p.side === "bottom" ? p.x + p.tail : p.side === "right" ? p.x : p.x + w
    const ty = p.side === "left" || p.side === "right" ? p.y + p.tail : p.side === "bottom" ? p.y : p.y + h
    const gx = p.side === "left" ? target.x : p.side === "right" ? target.x + target.w : tx
    const gy = p.side === "top" ? target.y : p.side === "bottom" ? target.y + target.h : ty
    const between = { x: Math.min(tx, gx) - 1, y: Math.min(ty, gy) - 1, w: Math.abs(gx - tx) + 2, h: Math.abs(gy - ty) + 2 }
    for (const v of o.across ?? []) if (cut(between, v) > 0) s += 20
    // 枠の外は見えない(文が切れて読めない)ので、少しでもはみ出す候補は、ほかの部品や見出しを隠す候補より重く数える
    if (o.bounds) s += (300 * (a - cut(r, o.bounds))) / a
    // 場面が変わっても、同じ置き方で済むならそのままにする(吹き出しが飛び回らないように)
    return s + i * 0.002 - (p.key === prev ? 0.05 : 0)
  }
  return cands.reduce((b, p, i) => (score(p, i) < score(b.p, b.i) ? { p, i } : b), { p: cands[0], i: 0 }).p
}
