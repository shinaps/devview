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
  /** 隠したくない文字(ゾーンの見出し・光っていない線のラベル)。小さいので、文字の面積で割って数える(丸ごと隠しても軽く数えられないように) */
  marks?: Rect[]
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

/** 枠の中へ押し戻すときの最大のずれ(図の座標)。これより大きく押し戻すと、指すものを大きく隠す */
const FIT_SHIFT = 64

export function placeBubble(size: { w: number; h: number }, target: Rect, gap: number, o: Obstacles, prev?: string): Placement {
  const { w, h } = size
  const cx = target.x + target.w / 2
  const cy = target.y + target.h / 2
  // inside: 真ん中に置いた位置を、図の外枠の中へずらしたもの。指す要素が枠の端にかかっている(一部が枠の外にある)とき、
  // ほかの揃え方はどれも枠をはみ出し、隣の部品の上へ置くしかなくなるため
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const b = o.bounds
  // right・left: 吹き出しを指す所(真ん中)から右へ・左へ伸ばし、尾を吹き出しの端の近くに付ける置き方。指すものが枠の真ん中にあり、
  // 左右どちらかに光っている部品があるとき、真ん中・端揃えではどれも部品に被るが、反対の側へ伸ばせば被らないことがある
  const into = (v: number, lo: number, size: number, hi: number) => (b ? clamp(v, lo, hi - size) : v)
  const xs = { center: cx - w / 2, start: target.x - gap, end: target.x + target.w - w + gap, inside: into(cx - w / 2, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)), right: into(cx - 16, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)), left: into(cx - w + 16, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)) }
  const ys = { center: cy - h / 2, start: target.y - gap, end: target.y + target.h - h + gap, inside: into(cy - h / 2, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)), right: into(cy - 16, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)), left: into(cy - h + 16, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)) }
  const cands: Placement[] = []
  // 上・下を先に(文は横に長いので、上下に置くほうが線をまたぎにくい)。同じ点なら先の候補を選ぶ。
  // すぐそばに隠さない場所がなければ、少しずつ離した所も候補にする(線や箱に被さるより、少し離れても見えるほうがよい)。
  // いちばん遠い候補は、ラベルが部品の間の狭い所にあるとき、隣の部品の高さ(約 80px)を越えた先まで届く距離にする
  for (const far of [0, 1, 2.5, 4.5, 6.5])
    for (const side of ["top", "bottom", "right", "left"] as const)
      for (const align of ["center", "start", "end", "inside", "right", "left"] as const) {
        const vertical = side === "top" || side === "bottom"
        const d = gap + far * 32
        const x = vertical ? xs[align] : side === "right" ? target.x + target.w + d : target.x - d - w
        const y = vertical ? (side === "top" ? target.y - d - h : target.y + target.h + d) : ys[align]
        // 枠の中へずらして、尾が吹き出しの端から外れる(指すものを指せない)置き方は使わない
        if ((align === "right" || align === "left") && (vertical ? cx - x < 12 || cx - x > w - 12 : cy - y < 12 || cy - y > h - 12)) continue
        const tail = vertical ? Math.min(w - 12, Math.max(12, cx - x)) : Math.min(h - 12, Math.max(12, cy - y))
        cands.push({ x, y, side, tail, key: `${side}:${align}:${far}` })
        // 枠を少しはみ出す置き方は、指すものから離れる向き(左右なら横、上下なら縦)に枠の中へ押し戻した置き方も試す。
        // 枠の端の近くのラベルでは、ぴったり脇に置くと少しだけはみ出し、その代わりに光っている部品の上へ置いていた。押し戻すと指すものに少し被るが、
        // 被るのはラベルの端だけで、部品を隠すより読める
        // 押し戻して指すものに横から被るときは、指すものの上か下の行へずらした置き方も試す(ラベルの文字を隠さないように)
        if (b && far === 0) {
          const fx = vertical ? x : clamp(x, b.x, b.x + b.w - w)
          const fy = vertical ? clamp(y, b.y, b.y + b.h - h) : y
          if ((fx !== x || fy !== y) && Math.abs(fx - x) + Math.abs(fy - y) <= FIT_SHIFT)
            for (const [k, py] of (vertical ? [fy] : [fy, target.y + target.h + 4, target.y - h - 4]).entries())
              cands.push({ x: fx, y: py, side, tail: vertical ? Math.min(w - 12, Math.max(12, cx - fx)) : Math.min(h - 12, Math.max(12, cy - py)), key: `${side}:${align}:fit${k}` })
        }
      }
  const score = (p: Placement, i: number) => {
    const r = { x: p.x, y: p.y, w, h }
    const a = area(r)
    let s = 0
    // 隠してはいけないもの(光っている線・両端の箱)と、枠の外(見えない)は、ほかの箱との重なりより桁違いに重く数える。
    // 同じ重さだと、ほかの箱を避けるために大事な線の上へ乗ることがあった
    // 隠した割合でも数える(ほかの部品を隠した割合の重さ(4)より必ず重くする。小さな箱を丸ごと隠しても、吹き出しの面積で割ると軽く見えるため)
    for (const v of o.avoid ?? []) s += (100 * cut(r, v)) / a + (40 * cut(r, v)) / Math.max(1, area(v))
    for (const l of o.lines ?? []) s += (100 * inside(r, l)) / Math.max(w, h)
    // ラベルは吹き出しより小さいので、吹き出しの面積で割ると丸ごと隠しても軽く数えられる。ラベルの面積で割った分も足す。
    // ただし部品や線より重くはしない(ラベルを避けるために光っている部品の上へ乗るほうが、説明しているものを隠すので悪い)
    for (const v of o.labels ?? []) s += (100 * cut(r, v)) / a + (10 * cut(r, v)) / Math.max(1, area(v))
    // ほかの部品・見出し・ラベルは、隠した割合で数える(吹き出しの面積で割ると、小さな部品や見出しを丸ごと隠しても軽く数えられた)。
    // 光っている線・部品(100 の重さ)よりは軽くし、隠さずに置けないときは、ほかの部品の上に置く
    for (const v of o.marks ?? []) s += (3 * cut(r, v)) / Math.max(1, area(v))
    for (const v of o.others ?? []) s += (4 * cut(r, v)) / Math.max(1, area(v))
    for (const l of o.softLines ?? []) s += inside(r, l) / Math.max(w, h)
    // 枠の外は見えない(文が切れて読めない)ので、少しでもはみ出す候補は、ほかの部品や見出しを隠す候補より重く数える
    if (o.bounds) s += (300 * (a - cut(r, o.bounds))) / a
    // 場面が変わっても、同じ置き方で済むならそのままにする(吹き出しが飛び回らないように)
    return s + i * 0.002 - (p.key === prev ? 0.05 : 0)
  }
  return cands.reduce((b, p, i) => (score(p, i) < score(b.p, b.i) ? { p, i } : b), { p: cands[0], i: 0 }).p
}
