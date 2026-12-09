/**
 * 図を枠に入れるときの倍率と枠の高さ。ER図・状態遷移図・構成図で同じ決め方にする。
 *
 * - 文書の中では、図の全体が1画面(枠の高さの上限)に入る倍率にする。等倍より大きくはしない(図の文字をほかの部品の文字と揃える)
 * - 1画面では文字が読めないほど小さくなるなら、列の幅に入る倍率にし、枠を図の高さまで縦に伸ばす(画面の高さの TALL 倍まで。ページを送って全体を読む)
 * - それでも読めないほど小さくなるなら、ふつうの向きを等倍で1画面の枠に入れ、中を動かして見る
 * - オーバーレイでは画面いっぱいに入れる(大きく見るために開くので、等倍より大きくしてよい)
 * 配置の候補(横に流す・縦に流す・折り返すなど)があれば、いちばん大きく入るものを選ぶ。並びが同じ大きさなら先の候補(ふつうの向き)にする
 */
/** 配置の求め方。dir は流す向き、aspect は枠の横÷縦(離れた塊の並べ方の目安)、width は枠の幅 */
export type Aim = { dir: "RIGHT" | "DOWN"; aspect: number; width: number }

export type Fit = { index: number; scale: number; frameH: number; whole: boolean }

/** 文字が読める最小の倍率。これより小さくなるなら、全体を入れるのをやめる */
export const READABLE = 0.7
/**
 * 全体が1画面に入らない図で、枠を伸ばしてよい高さ(画面の高さに対する倍数)。列の幅に読める大きさで入るなら、ページを送って全体を読めるよう縦には大きく伸ばす。
 * これより高い図は、伸ばしても全体をたどれないので中を動かして見る
 */
const TALL = 4
/** オーバーレイでの最大の倍率。小さな図が巨大にならないよう止める */
export const OVERLAY_MAX = 2

/** 文書の中の枠の高さの上限。見出しや上のバーの分を引いた、1画面の高さ */
export const screenFrame = () => Math.max(360, window.innerHeight - 160)

export function chooseFit(cands: { width: number; height: number }[], frameW: number, opts: { pad: number; overlay?: number | null; extra?: number }): Fit {
  const { pad, overlay } = opts
  // 枠の下に足す分(右下の操作ボタンと図が重ならないように)
  const extra = opts.extra ?? 0
  const room = (h: number) => h - 2 * pad - extra
  const wfit = (c: { width: number }) => (frameW - 2 * pad) / Math.max(1, c.width)
  const best = (score: (c: { width: number; height: number }) => number) =>
    // 先の候補(ふつうの向き)を優先し、後の候補は1割以上大きく入るときだけ選ぶ(わずかな差で向きが変わらないように)
    cands.reduce((b, c, i) => (score(c) > b.s * 1.1 ? { i, s: score(c) } : b), { i: 0, s: score(cands[0]) })
  const frame = (c: { height: number }, s: number, cap: number) => Math.round(Math.min(cap, Math.max(160, c.height * s + 2 * pad + extra)))
  if (overlay) {
    const b = best((c) => Math.min(OVERLAY_MAX, wfit(c), room(overlay) / Math.max(1, c.height)))
    return { index: b.i, scale: Math.max(0.2, b.s), frameH: overlay, whole: true }
  }
  const screen = screenFrame()
  const one = best((c) => Math.min(1, wfit(c), room(screen) / Math.max(1, c.height)))
  if (one.s >= READABLE) return { index: one.i, scale: one.s, frameH: frame(cands[one.i], one.s, screen), whole: true }
  const tall = screen * TALL
  const wide = best((c) => Math.min(1, wfit(c), room(tall) / Math.max(1, c.height)))
  if (wide.s >= READABLE) return { index: wide.i, scale: wide.s, frameH: frame(cands[wide.i], wide.s, tall), whole: true }
  // 全体を読める大きさで入れられない。ふつうの向き(左から右)を等倍で、1画面の高さの枠に入れ、中を動かして見る
  // (縦に流す配置は縦にも横にもはみ出しやすく、かえって追いにくい)
  return { index: 0, scale: 1, frameH: frame(cands[0], 1, screen), whole: false }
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

