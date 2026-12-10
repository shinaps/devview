/**
 * 図を枠に入れるときの倍率と枠の高さ。ER図・状態遷移図・構成図で同じ決め方にする。
 *
 * - 最初の見え方では図を縮めない(等倍より小さくすると、図の文字が本文の最小の文字より小さくなる)。縮めて全体を見るのは「全体を表示」を押したときだけ
 * - 文書の中では、等倍で1画面(枠の高さの上限)に入る配置を選ぶ。入らなければ、列の幅に等倍で入る配置(縦に流す)にし、枠を図の高さまで縦に伸ばす(画面の高さの TALL 倍まで)
 * - それでも入らなければ、はみ出しのいちばん少ない配置を等倍で入れ、中を動かして見る
 * - オーバーレイ(大きく見る画面)は全体を見るための画面なので、読める大きさ(OVERLAY_READABLE)まで縮めてよく、それで全体が入るなら全体を入れる(大きく入るなら等倍より大きくする)。
 *   入らない図は、読める大きさの下限で whole: false にし、図の側でホイールで送れるようにして、端のぼかし(EdgeFades)で続きを示す
 *   (枠はダイアログに収め、再生の操作を押し出さない)
 * 配置の候補(横に流す・縦に流す・折り返すなど)があれば、いちばん大きく入るものを選ぶ。並びが同じ大きさなら先の候補(ふつうの向き)にする
 */
/** 配置の求め方。dir は流す向き、aspect は枠の横÷縦(離れた塊の並べ方の目安)、width は枠の幅 */
export type Aim = { dir: "RIGHT" | "DOWN"; aspect: number; width: number }

export type Fit = { index: number; scale: number; frameH: number; whole: boolean }

/** 最初の見え方の最小の倍率。図の中の小さな字(text-fine)も本文の最小の文字の大きさを保つよう、等倍より縮めない */
const READABLE = 1
/**
 * 全体が1画面に入らない図で、枠を伸ばしてよい高さ(画面の高さに対する倍数)。列の幅に読める大きさで入るなら、ページを送って全体を読めるよう縦には大きく伸ばす。
 * これより高い図は、伸ばしても全体をたどれないので中を動かして見る
 */
const TALL = 4
/**
 * 大きく見る画面の最初の見え方の最小の倍率。図のふつうの文字(1rem)が本文の文字(text-base、1.0625rem)の 0.75倍以上(0.8 × 16px = 12.8px ≥ 0.75 × 17px)になる大きさ。
 * 文書の中は縮めない(READABLE)が、大きく見る画面は全体を見るために開くので、この大きさで全体が入るなら全体を入れる(等倍のままだと、本文より見える量が少なかった)
 */
export const OVERLAY_READABLE = 0.8
/** オーバーレイでの最大の倍率。小さな図が巨大にならないよう止める */
const OVERLAY_MAX = 2

/** 文書の中の枠の高さの上限。見出しや上のバーの分を引いた、1画面の高さ */
export const screenFrame = () => Math.max(360, window.innerHeight - 160)

/**
 * grow: 文書の中で、1画面に入らない図の枠を、画面の高さの TALL 倍で止めずに図の高さまで伸ばす。
 * 構成図は上下の端に外部の帯(利用者・外部のサービス)が来やすく、そこが枠の外に出ると図の入口と出口が読めなくなるため、全体を枠に入れる
 */
export function chooseFit(cands: { width: number; height: number }[], frameW: number, opts: { pad: number; overlay?: number | null; extra?: number; grow?: boolean }): Fit {
  const { pad, overlay } = opts
  // 枠の下に足す分(右下の操作ボタンと図が重ならないように)
  const extra = opts.extra ?? 0
  const room = (h: number) => h - 2 * pad - extra
  const wfit = (c: { width: number }) => (frameW - 2 * pad) / Math.max(1, c.width)
  const best = (score: (c: { width: number; height: number }) => number) =>
    // 先の候補(ふつうの向き)を優先し、後の候補は1割以上大きく入るときだけ選ぶ(わずかな差で向きが変わらないように)
    cands.reduce((b, c, i) => (score(c) > b.s * 1.1 ? { i, s: score(c) } : b), { i: 0, s: score(cands[0]) })
  // 等倍では入らないとき: いちばん幅の狭い配置(先の候補は1割以上狭いときだけ譲る)。横にはみ出す量が少ないほど追いやすい
  const narrowest = () => cands.reduce((b, c, i) => (c.width * 1.1 < cands[b].width ? i : b), 0)
  const frame = (c: { height: number }, s: number, cap: number) => Math.round(Math.min(cap, Math.max(160, c.height * s + 2 * pad + extra)))
  if (overlay) {
    const b = best((c) => Math.min(OVERLAY_MAX, wfit(c), room(overlay) / Math.max(1, c.height)))
    if (b.s >= OVERLAY_READABLE) return { index: b.i, scale: b.s, frameH: overlay, whole: true }
    // 全体は入らない: 横幅が画面に入る配置のうち、いちばん背の低いものを選ぶ(縦に追う量が少なくて済む。
    // 一番幅の狭い配置を選ぶと、広い画面の真ん中に細い列が縦に長く伸び、左右が空いたままになる)
    const fits = cands.map((c, i) => ({ c, i })).filter(({ c }) => c.width * OVERLAY_READABLE <= frameW - 2 * pad)
    const index = fits.length ? fits.reduce((b, x) => (x.c.height < b.c.height ? x : b)).i : narrowest()
    // 倍率は読める大きさの下限にして、できるだけ多くを1画面に見せる(全体を見るための画面なので、等倍で一部だけを見せるより、続きまで見渡せるほうがよい)
    return { index, scale: OVERLAY_READABLE, frameH: overlay, whole: false }
  }
  const screen = screenFrame()
  const one = best((c) => Math.min(1, wfit(c), room(screen) / Math.max(1, c.height)))
  if (one.s >= READABLE) return { index: one.i, scale: one.s, frameH: frame(cands[one.i], one.s, screen), whole: true }
  const tall = opts.grow ? Infinity : screen * TALL
  if (opts.grow) {
    // 枠を図の高さまで伸ばすときは、列の幅に等倍で入る配置のうち、いちばん背の低いものにする(どれも倍率は等倍で同じなので、先の候補を選ぶと
    // 縦に長い配置になりやすい。画面の高さに近いほど全体を追いやすい)。先の候補は、後の候補が1割以上低いときだけ譲る
    const fits = cands.map((c, i) => ({ c, i })).filter(({ c }) => wfit(c) >= READABLE)
    if (fits.length) {
      const i = fits.reduce((b, x) => (x.c.height * 1.1 < b.c.height ? x : b)).i
      return { index: i, scale: 1, frameH: frame(cands[i], 1, tall), whole: true }
    }
  }
  const wide = best((c) => Math.min(1, wfit(c), room(tall) / Math.max(1, c.height)))
  if (wide.s >= READABLE) return { index: wide.i, scale: wide.s, frameH: frame(cands[wide.i], wide.s, tall), whole: true }
  // 全体を等倍で入れられない。はみ出しのいちばん少ない配置を等倍で入れ、中を動かして見る
  const i = narrowest()
  return { index: i, scale: 1, frameH: frame(cands[i], 1, tall), whole: false }
}

/**
 * 拡大縮小したあとの図の位置(横か縦の1つの向き)。構成図・手順図と ZoomPane の図で同じ決め方にする。
 * 図がその向きで枠に入るなら、見えている所の真ん中(mid)に置き、枠からははみ出さない(拡大縮小は枠の真ん中や指の所を中心にするので、
 * 縮めて入ったときに片側だけ空き、反対側が切れて見えていた)。大きく見る画面では枠の全部が見えているので、枠の真ん中になる。
 * 文書の中の枠は画面より高いことがあり、枠の真ん中に置くと画面の外へ出るので、見えている所の真ん中にする。
 * 入らないなら、拡大縮小した所を保ったまま、枠の端に空きが出ないよう寄せる。
 * pos は図の座標 0 を置く位置、lo は図の範囲の始まり(倍率を掛ける前)、size は図の範囲の大きさ、s は倍率、frame は枠の大きさ、mid は見えている所の真ん中(枠の始まりから)。返すのは新しい pos
 */
export function placeAxis(pos: number, lo: number, size: number, s: number, frame: number, mid = frame / 2): number {
  const len = size * s
  if (len <= frame + 0.5) return Math.max(0, Math.min(frame - len, mid - len / 2)) - lo * s
  return Math.min(-lo * s, Math.max(frame - len - lo * s, pos))
}

/**
 * 枠の中の、画面に見えている所の真ん中(枠の左上から)。文書の中の枠は画面より高く、上か下が画面の外にあることがある。
 * h は図を置く部分の高さ(枠の下に操作のボタンの置き場所があれば、それを除く)
 */
export function seenMid(el: Element, h?: number): { x: number; y: number } {
  const r = el.getBoundingClientRect()
  const bottom = h === undefined ? r.bottom : r.top + h
  return { x: (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2 - r.left, y: (Math.max(r.top, 0) + Math.min(bottom, innerHeight)) / 2 - r.top }
}

/**
 * 配置の求め方を ELK の設定にする。離れた塊は枠の縦横の比に合わせて並べる。
 * 上から下へ流すときは、1段に並べる数を枠の幅に入る数までにする(段の横幅で枠をはみ出さないように)。nodeW は箱の幅のめやす、gap は箱の間
 */
export const aimOptions = (aim: Aim, nodeW: number, gap: number): Record<string, string> => ({
  "elk.direction": aim.dir,
  "elk.aspectRatio": String(Math.max(0.3, Math.min(4, aim.aspect))),
  ...(aim.dir === "DOWN"
    ? {
        "elk.layered.layering.strategy": "COFFMAN_GRAHAM",
        "elk.layered.layering.coffmanGraham.layerBound": String(Math.max(1, Math.floor((aim.width - 48) / (nodeW + gap)))),
        // 離れた塊も横に並べず縦に積む(横に並べると、段の数を絞っても枠の幅をはみ出す)
        "elk.aspectRatio": "0.2",
        // 段ごとの箱を左に寄せて置く(線をまっすぐにするために箱を左右にずらすと、段が少なくても横に広がる)
        "elk.layered.nodePlacement.strategy": "SIMPLE",
      }
    : {}),
})

/** 線を目で追う手間の目安で、曲がり角1つを線の長さに換算した量(px)。曲がるたびに、どちらへ折れたかを読み直すため */
const BEND = 48
/**
 * 配置の読みやすさの目安(小さいほど読みやすい)。線の長さの合計に、曲がり角の数を BEND で足したもの。
 * 拡大縮小で縦と横の配置の両方が枠に入るとき、線を短く・曲がり少なくたどれるほうを選ぶのに使う
 */
export function wireCost(lines: { x: number; y: number }[][]): number {
  let cost = 0
  for (const ps of lines)
    for (let i = 1; i < ps.length; i++) {
      cost += Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y)
      if (i > 1) {
        const [a, b, c] = [ps[i - 2], ps[i - 1], ps[i]]
        if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1) cost += BEND
      }
    }
  return cost
}

