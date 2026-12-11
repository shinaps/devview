import type { Pt, Rect } from "./geom"

/**
 * 吹き出しの置き場所。隠してはいけないもの(いま光っている線・その両端の箱・その線のラベル・指している要素)を避け、
 * ほかの箱との重なりも減らし、図の枠からはみ出さない場所を、指す要素の上下左右の候補から選ぶ。
 * 吹き出しが線や箱に被さると、説明している当のものが読めなくなるため。
 */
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
  /** ゾーンの見出し。ほかのコンポーネントより重く数える(見出しが隠れると、図のどの範囲の話か・そのコンポーネントがどこにあるかが読めなくなる) */
  titles?: Rect[]
  /** 尾と指す要素の間に挟みたくない箱(コンポーネントの説明で、ほかのコンポーネント)。場面の説明は線をたどって指すので使わない */
  across?: Rect[]
  /** なるべく隠したくない箱(ほかのコンポーネント) */
  others?: Rect[]
  /** なるべく隠したくない線。コンポーネントの説明の吹き出しは、光っている線よりコンポーネントを避ける(線は一部が隠れてもたどれるが、コンポーネントは名前ごと隠れる) */
  softLines?: Pt[][]
  /** 図の外枠。はみ出す候補は選ばない */
  bounds?: Rect
  /**
   * 指すものに接する所だけに置く(コンポーネントの説明)。離した候補は使わず、尾が指すものの幅(高さ)の外を指す候補も使わない。
   * 離して置くと、吹き出しとコンポーネントの間に別のコンポーネントや線が入り、別のコンポーネントの説明に読めた。接する所がどこも何かに被るなら、被ってでも接する所に出す
   * (吹き出しは指を置いた間だけ重なって出るものなので、下の線やラベルを一時隠してよい)
   */
  near?: boolean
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

/** 尾の位置(at)が、指すものの辺(lo から size の長さ)の上にあるか。角の丸みの分(6px)は内側に見る */
const tailOn = (at: number, lo: number, size: number) => at >= lo + Math.min(6, size / 4) && at <= lo + size - Math.min(6, size / 4)

/** 枠の中へ押し戻すときの最大のずれ(図の座標)。これより大きく押し戻すと、指すものを大きく隠す */
const FIT_SHIFT = 64

export function placeBubble(size: { w: number; h: number }, target: Rect, gap: number, o: Obstacles, prev?: string): Placement {
  const { w, h } = size
  const cx = target.x + target.w / 2
  const cy = target.y + target.h / 2
  // inside: 真ん中に置いた位置を、図の外枠の中へずらしたもの。指す要素が枠の端にかかっている(一部が枠の外にある)とき、
  // ほかの揃え方はどれも枠をはみ出し、隣のコンポーネントの上へ置くしかなくなるため
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const b = o.bounds
  // right・left: 吹き出しを指す所(真ん中)から右へ・左へ伸ばし、尾を吹き出しの端の近くに付ける置き方。指すものが枠の真ん中にあり、
  // 左右どちらかに光っているコンポーネントがあるとき、真ん中・端揃えではどれもコンポーネントに被るが、反対の側へ伸ばせば被らないことがある
  const into = (v: number, lo: number, size: number, hi: number) => (b ? clamp(v, lo, hi - size) : v)
  const xs = { center: cx - w / 2, start: target.x - gap, end: target.x + target.w - w + gap, inside: into(cx - w / 2, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)), right: into(cx - 16, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)), left: into(cx - w + 16, b?.x ?? 0, w, (b?.x ?? 0) + (b?.w ?? 0)) }
  const ys = { center: cy - h / 2, start: target.y - gap, end: target.y + target.h - h + gap, inside: into(cy - h / 2, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)), right: into(cy - 16, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)), left: into(cy - h + 16, b?.y ?? 0, h, (b?.y ?? 0) + (b?.h ?? 0)) }
  const cands: Placement[] = []
  // 上・下を先に(文は横に長いので、上下に置くほうが線をまたぎにくい)。同じ点なら先の候補を選ぶ。
  // すぐそばに隠さない場所がなければ、少しずつ離した所も候補にする(線や箱に被さるより、少し離れても見えるほうがよい)。
  // いちばん遠い候補は、ラベルがコンポーネントの間の狭い所にあるとき、隣のコンポーネントの高さ(約 80〜110px)を越えた先、そのコンポーネントと次のコンポーネントの間まで届く距離にする
  for (const far of o.near ? [0] : [0, 1, 2.5, 4.5, 6.5, 8.5])
    for (const side of ["top", "bottom", "right", "left"] as const)
      for (const align of ["center", "start", "end", "inside", "right", "left"] as const) {
        const vertical = side === "top" || side === "bottom"
        const d = gap + far * 32
        const x = vertical ? xs[align] : side === "right" ? target.x + target.w + d : target.x - d - w
        const y = vertical ? (side === "top" ? target.y - d - h : target.y + target.h + d) : ys[align]
        // 枠の中へずらして、尾が吹き出しの端から外れる(指すものを指せない)置き方は使わない
        if ((align === "right" || align === "left") && (vertical ? cx - x < 12 || cx - x > w - 12 : cy - y < 12 || cy - y > h - 12)) continue
        const tail = vertical ? Math.min(w - 12, Math.max(12, cx - x)) : Math.min(h - 12, Math.max(12, cy - y))
        if (o.near && !tailOn(vertical ? x + tail : y + tail, vertical ? target.x : target.y, vertical ? target.w : target.h)) continue
        cands.push({ x, y, side, tail, key: `${side}:${align}:${far}` })
        // 上下に離して置くと枠の上端・下端をはみ出すときは、枠の端に揃えた置き方も試す(背の高い吹き出しは、離す段の間の距離に
        // ちょうど収まる段がなく、1段手前では指すものの隣のコンポーネントに被り、1段先では枠をはみ出していた)。指すものの向こう側へは回り込ませない
        if (b && vertical && far > 0) {
          const iy = clamp(y, b.y, b.y + b.h - h)
          if (iy !== y && (side === "top" ? iy + h <= target.y - gap : iy >= target.y + target.h + gap)) cands.push({ x, y: iy, side, tail, key: `${side}:${align}:${far}:in` })
        }
        // 左右に置くと枠を少しはみ出すときは、枠の中へ押し戻し、指すものの上か下の行へずらした置き方も試す。枠の端の近くのラベルでは、
        // ぴったり脇に置くと少しだけはみ出し、その代わりに光っているコンポーネントの上へ置いていた(行をずらすのは、押し戻した分で指すものの文字を隠さないため)
        if (b && far === 0 && !vertical) {
          const fx = clamp(x, b.x, b.x + b.w - w)
          if (fx !== x && Math.abs(fx - x) <= FIT_SHIFT)
            for (const [row, py] of [["bottom", target.y + target.h + gap], ["top", target.y - gap - h]] as const) {
              const t = Math.min(w - 12, Math.max(12, cx - fx))
              if (!o.near || tailOn(fx + t, target.x, target.w)) cands.push({ x: fx, y: py, side: row, tail: t, key: `${side}:${align}:fit-${row}` })
            }
        }
      }
  // 接する所だけに置くとき(コンポーネントの説明)は、隠してはいけない箱のすぐ外まで吹き出しを辺に沿ってずらした所も候補にする。
  // 揃え方(真ん中・端)の候補だけでは、背の高い吹き出し(手順図・API のチップを並べた説明)が、つながる箱の角にかかる所と、
  // そこを避けて薄いコンポーネントを大きく隠す所しかなく、つながる箱の角にかかる方を選んでいた。その間の、どちらも避ける所を拾う
  if (o.near)
    for (const side of ["top", "bottom", "right", "left"] as const) {
      const vertical = side === "top" || side === "bottom"
      const fixed = vertical ? (side === "top" ? target.y - gap - h : target.y + target.h + gap) : side === "right" ? target.x + target.w + gap : target.x - gap - w
      for (const [k, v] of (o.avoid ?? []).entries())
        for (const [edge, at] of (vertical ? [["after", v.x + v.w + gap], ["before", v.x - gap - w]] : [["after", v.y + v.h + gap], ["before", v.y - gap - h]]) as [string, number][]) {
          const tail = vertical ? Math.min(w - 12, Math.max(12, cx - at)) : Math.min(h - 12, Math.max(12, cy - at))
          if (!tailOn(at + tail, vertical ? target.x : target.y, vertical ? target.w : target.h)) continue
          cands.push(vertical ? { x: at, y: fixed, side, tail, key: `${side}:clear-${edge}:${k}` } : { x: fixed, y: at, side, tail, key: `${side}:clear-${edge}:${k}` })
        }
    }
  const score = (p: Placement, i: number) => {
    const r = { x: p.x, y: p.y, w, h }
    const a = area(r)
    let s = 0
    // 隠してはいけないもの(光っている線・両端の箱)と、枠の外(見えない)は、ほかの箱との重なりより桁違いに重く数える。
    // 同じ重さだと、ほかの箱を避けるために大事な線の上へ乗ることがあった
    // 隠した割合でも数える(ほかのコンポーネントを隠した割合の重さ(4)より必ず重くする。小さな箱を丸ごと隠しても、吹き出しの面積で割ると軽く見えるため)
    // 縁に少しかかるだけでも、箱の枠線が吹き出しの下に消えて読み違えるので、かかれば一定の重さも足す(線を少し隠すほうがよい)
    for (const v of o.avoid ?? []) s += (100 * cut(r, v)) / a + (40 * cut(r, v)) / Math.max(1, area(v)) + (cut(r, v) > 0 ? 5 : 0)
    for (const l of o.lines ?? []) s += (100 * inside(r, l)) / Math.max(w, h)
    // ラベルは吹き出しより小さいので、吹き出しの面積で割ると丸ごと隠しても軽く数えられる。ラベルの面積で割った分も足す。
    // ただしコンポーネントや線より重くはしない(ラベルを避けるために光っているコンポーネントの上へ乗るほうが、説明しているものを隠すので悪い)
    for (const v of o.labels ?? []) s += (100 * cut(r, v)) / a + (10 * cut(r, v)) / Math.max(1, area(v))
    // ほかのコンポーネント・見出し・ラベルは、隠した割合で数える(吹き出しの面積で割ると、小さなコンポーネントや見出しを丸ごと隠しても軽く数えられた)。
    // 光っている線・コンポーネント(100 の重さ)よりは軽くし、隠さずに置けないときは、ほかのコンポーネントの上に置く
    for (const v of o.marks ?? []) s += (3 * cut(r, v)) / Math.max(1, area(v))
    // 見出しは、ほかのコンポーネント(4)より重く、光っている線・コンポーネント(100)より軽く数える。少しでもかかると読めないので、わずかに触れる所も重く数える
    for (const v of o.titles ?? []) s += cut(r, v) > 0 ? 10 + (10 * cut(r, v)) / Math.max(1, area(v)) : 0
    // ほかのコンポーネントの大半を隠すと、名前ごと読めず、図のその部分の流れが途切れる(枝・並列の場面の大きな吹き出しが、隣のコンポーネントを丸ごと隠していた)。
    // 4分の3を超えて隠す分は、光っている線を少しまたぐより重く数える(線は一部が隠れてもたどれる)。そこまでは軽いまま(狭い図では、光っているコンポーネントの角にかかるより、暗いコンポーネントに半分ほどかかるほうがよい)
    for (const v of o.others ?? []) {
      const k = cut(r, v) / Math.max(1, area(v))
      s += 4 * k + 40 * Math.max(0, k - 0.75)
    }
    for (const l of o.softLines ?? []) s += inside(r, l) / Math.max(w, h)
    // 尾と指す要素の間に別のコンポーネント(across)が挟まると、吹き出しがそのコンポーネントの説明に見える(離れた候補で起きる)。コンポーネントを少し隠すより重く数える
    const tx = p.side === "top" || p.side === "bottom" ? p.x + p.tail : p.side === "right" ? p.x : p.x + w
    const ty = p.side === "left" || p.side === "right" ? p.y + p.tail : p.side === "bottom" ? p.y : p.y + h
    const gx = p.side === "left" ? target.x : p.side === "right" ? target.x + target.w : tx
    const gy = p.side === "top" ? target.y : p.side === "bottom" ? target.y + target.h : ty
    const between = { x: Math.min(tx, gx) - 1, y: Math.min(ty, gy) - 1, w: Math.abs(gx - tx) + 2, h: Math.abs(gy - ty) + 2 }
    for (const v of o.across ?? []) if (cut(between, v) > 0) s += 20
    // 枠の外は見えない(文が切れて読めない)ので、少しでもはみ出す候補は、ほかのコンポーネントや見出しを隠す候補より重く数える
    if (o.bounds) s += (300 * (a - cut(r, o.bounds))) / a
    // 場面が変わっても、同じ置き方で済むならそのままにする(吹き出しが飛び回らないように)
    return s + i * 0.002 - (p.key === prev ? 0.05 : 0)
  }
  // 点は候補ごとに1度だけ数える(候補は百数十あり、比べるたびに数え直すと倍かかる)
  return cands.map((p, i) => ({ p, s: score(p, i) })).reduce((b, c) => (c.s < b.s ? c : b)).p
}
