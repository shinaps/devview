/** 配置の求め方。dir は流す向き、aspect は枠の横÷縦(離れた塊の並べ方の目安)、width は枠の幅 */
export type Aim = { dir: "RIGHT" | "DOWN"; aspect: number; width: number }

/**
 * 横長(16:10)の枠。本文の縮図と画像の書き出しは、この枠に全体を入れたときにいちばん大きく入る配置を選ぶ(landscape)。
 * 構成図などは縦に流すより横に並べたほうが画面の形に合い、読み手は大きく見る画面で読むので、本文では全体の形が分かる縮図でよい。
 * PR やスライドに貼る画像もこの形にする。画面の大きさによらず決めておく(画面のボタン・CLI のどちらで作っても同じ配置・同じ画像になる)
 */
export const WIDE = { width: 1600, height: 1000 }
/** 横長の枠で配置を求めるときの Aim(離れた塊も枠の縦横の比に合わせて並べる) */
export const wideAim = (dir: Aim["dir"]): Aim => ({ dir, aspect: WIDE.width / WIDE.height, width: WIDE.width })

type Size = { width: number; height: number }
const wideScore = (c: Size) => Math.min(WIDE.width / Math.max(1, c.width), WIDE.height / Math.max(1, c.height))

/**
 * 選ぶ候補の中身の縦横の比(幅 ÷ 高さ)の下限。はっきり縦長(0.4 前後など)の配置は、横長の枠に入れると左右に大きな余白が残り、
 * 枠の高さに合わせて縮むので文字が豆粒になる。この比以上の候補があれば、枠に大きく入るかより先にそれを選ぶ。
 * 0.75〜1 の形は 16:10 の枠にほぼいっぱいに入る。下限を上げる(1 や 1.2)と、その形を捨てて 5:1 のような細長い帯を選び、文字がかえって小さくなる
 */
export const LANDSCAPE_RATIO = 0.75
export const wideEnough = (c: Size) => c.width >= c.height * LANDSCAPE_RATIO

/**
 * 候補のうち、中身がはっきり縦長でない(縦横の比が LANDSCAPE_RATIO 以上)もので、横長の枠(WIDE)に全体を入れたときの倍率がいちばん大きいもの(同じなら先の候補)。
 * そういう候補がなければ、倍率のいちばん大きいもの。本文の縮図と画像の書き出しで同じ選び方にする
 */
export function landscape(cands: Size[]): number {
  return landscapeAll([cands])
}

/**
 * 何枚かの図で同じ候補(向き)を選ぶときの landscape。どの図もはっきり縦長でない候補のうち、横長の枠に入れたときいちばん小さく入る図がいちばん大きくなる候補にする。
 * 長い流れを区切った続きの手順図は、図どうしでコンポーネントの並びを読み比べるので、向きを揃える。groups は図ごとの候補の大きさ(候補の並びは同じ)
 */
/**
 * 縮図で縮める大きさの許し。線のたどりやすさで選ぶ図(landscapeRead)は、いちばん大きく入る候補の 0.85 倍までの大きさで入る候補から、線で選ぶ。
 * 縮図は本文の列の幅に入れるので、大きさを先にする(線がたどりやすくても細長い帯の配置は、列の幅で文字も箱も豆粒になる)。
 * 大きさがほぼ同じ候補どうしなら、線が交わらず短いほうが形を読み取りやすい
 */
const THUMB_SLACK = 0.85

/**
 * 線のたどりやすさ(cost。小さいほど読みやすい)で選ぶ図の landscape。はっきり縦長でない候補のうち、横長の枠にいちばん大きく入る候補の
 * THUMB_SLACK 以上の大きさで入るものの中で、線がいちばんたどりやすいもの
 */
export function landscapeRead(cands: Size[], cost: number[]): number {
  const idx = cands.map((_, i) => i)
  const wide = idx.filter((i) => wideEnough(cands[i]))
  const pool = wide.length ? wide : idx
  const top = Math.max(...pool.map((i) => wideScore(cands[i])))
  return pool.filter((i) => wideScore(cands[i]) >= top * THUMB_SLACK).reduce((b, i) => (cost[i] < cost[b] ? i : b))
}

export function landscapeAll(groups: Size[][]): number {
  const score = (i: number) => Math.min(...groups.map((g) => wideScore(g[i])))
  const idx = groups[0].map((_, i) => i)
  const wide = idx.filter((i) => groups.every((g) => wideEnough(g[i])))
  const pool = wide.length ? wide : idx
  return pool.reduce((b, i) => (score(i) > score(b) * 1.0001 ? i : b), pool[0])
}

/**
 * 本文の縮図の高さの上限。列の幅の 10分の7(16:10 の図が列の幅いっぱいに入る高さ)と、画面の高さの6割の小さいほう。
 * 縦に長い図でも、縮図が1画面を占めて前後の文が読めなくならないようにする(縮図はどこを見る図かを見つけるためのもので、読むのは大きく見る画面)
 */
export const thumbCap = (colW: number, screenH = window.innerHeight) => Math.min(colW * 0.7, screenH * 0.6)
/**
 * 本文の縮図の倍率。列の幅(colW)と高さの上限(thumbCap)に、図の全体(周りの余白 pad を含む)が入る大きさにする。
 * 等倍で入る小さな図は拡大しない(本文の文字より大きくなるだけで、得るものがない)。縮める倍率に下限は設けない(全体が一目で入ることを優先する)
 */
export const thumbScale = (w: number, h: number, colW: number, pad = 0, screenH?: number) => Math.max(0.01, Math.min(1, (colW - 2 * pad) / Math.max(1, w), (thumbCap(colW, screenH) - 2 * pad) / Math.max(1, h)))
/**
 * 何枚かの図を同じ倍率の縮図にするときに、thumbScale に渡す大きさ(候補 i の、図ごとの幅と高さのいちばん大きいもの)。
 * 長い流れを区切った続きの手順図は同じコンポーネントが何枚にも出るので、図ごとに縮めると同じ箱が大きさ違いで並ぶ。
 * 図はどれも同じ列に置くので、thumbScale(最大の幅, 最大の高さ) が図ごとの倍率のいちばん小さいものと等しく、どの図もこの倍率なら列と高さの上限に入る
 */
export const largest = (groups: Size[][], i: number): Size => ({ width: Math.max(...groups.map((g) => g[i].width)), height: Math.max(...groups.map((g) => g[i].height)) })

export type Fit = { index: number; scale: number; frameH: number; whole: boolean }

/**
 * 大きく見る画面の最初の見え方の最小の倍率。等倍。本文は縮図なので、細部(手順のラベル・列の説明)を読むのは大きく見る画面で、
 * ここで等倍より縮めると図の小さな文字(0.8125rem)が 10px 台になって読めない。等倍で全体が入るなら全体を入れ、入らなければ等倍のまま送る
 */
const OVERLAY_READABLE = 1
/** 等倍で画面の幅に入る配置がない図だけに許す、幅に入れるための縮める下限(図のふつうの文字 1rem が本文の文字 1.0625rem の 0.75倍以上) */
const WIDE_FLOOR = 0.8
/** オーバーレイでの最大の倍率。小さな図が巨大にならないよう止める */
const OVERLAY_MAX = 2

/**
 * 大きく見る画面で、図を枠に入れるときの倍率と配置。ER図・状態遷移図・構成図で同じ決め方にする。
 * 全体を見るための画面なので、読める大きさ(OVERLAY_READABLE)まで縮めてよく、それで全体が入るなら全体を入れる(大きく入るなら等倍より大きくする)。
 * 入らない図は、読める大きさの下限で whole: false にし、図の側でホイールとドラッグで送れるようにする(続きは枠の縁で切れた箱で分かる。端はぼかさない)
 * (枠はダイアログに収め、再生の操作を押し出さない)。
 * 配置の候補(横に流す・縦に流すなど)があれば、いちばん大きく入るものを選ぶ。並びが同じ大きさなら先の候補(ふつうの向き)にする。
 * extra は枠の下に足す分(凡例と図が重ならないように)
 */
export function chooseFit(cands: { width: number; height: number }[], frameW: number, opts: { pad: number; overlay: number; extra?: number; cost?: number[] }): Fit {
  const { pad, overlay, cost } = opts
  const room = overlay - 2 * pad - (opts.extra ?? 0)
  const wfit = (c: { width: number }) => (frameW - 2 * pad) / Math.max(1, c.width)
  // 先の候補(ふつうの向き)を優先し、後の候補は1割以上大きく入るときだけ選ぶ(わずかな差で向きが変わらないように)
  const score = (c: { width: number; height: number }) => Math.min(OVERLAY_MAX, wfit(c), room / Math.max(1, c.height))
  if (cost) {
    // 線のたどりやすさ(cost)で選ぶ図: 読める大きさで全体が入る候補があれば、その中で線がいちばんたどりやすいもの。
    // なければ、読める大きさで幅が枠に入る(縦に送るだけで見られる)候補の中で、線がいちばんたどりやすいもの。
    // 大きく入るかより線を先にするのは、読める大きさに入っていれば、それ以上大きいことより線を追いやすいことのほうが読む手間を減らすため
    const all = cands.map((c, i) => ({ c, i }))
    const least = (xs: typeof all) => xs.reduce((b, x) => (cost[x.i] < cost[b.i] ? x : b))
    const whole = all.filter(({ c }) => score(c) >= OVERLAY_READABLE)
    if (whole.length) {
      const b = least(whole)
      return { index: b.i, scale: score(b.c), frameH: overlay, whole: true }
    }
    const one = all.filter(({ c }) => c.width * OVERLAY_READABLE <= frameW - 2 * pad)
    if (one.length) return { index: least(one).i, scale: OVERLAY_READABLE, frameH: overlay, whole: false }
  }
  const b = cands.reduce((b, c, i) => (score(c) > b.s * 1.1 ? { i, s: score(c) } : b), { i: 0, s: score(cands[0]) })
  if (b.s >= OVERLAY_READABLE) return { index: b.i, scale: b.s, frameH: overlay, whole: true }
  // 全体は入らない: 横幅が画面に入る配置のうち、いちばん背の低いものを選ぶ(縦に追う量が少なくて済む。
  // 一番幅の狭い配置を選ぶと、広い画面の真ん中に細い列が縦に長く伸び、左右が空いたままになる)。どれも入らなければ、いちばん幅の狭いもの
  const fits = cands.map((c, i) => ({ c, i })).filter(({ c }) => c.width * OVERLAY_READABLE <= frameW - 2 * pad)
  const index = fits.length ? fits.reduce((b, x) => (x.c.height < b.c.height ? x : b)).i : cands.reduce((b, c, i) => (c.width * 1.1 < cands[b].width ? i : b), 0)
  // 倍率は等倍にして、縦に送って読む。等倍で画面の幅に入る配置がないときだけ、幅に入るまで縮める(縦と横の両方に送らせない)。
  // それでも WIDE_FLOOR(図のふつうの文字が本文の 0.75倍)より小さくはしない
  const s = fits.length ? OVERLAY_READABLE : Math.max(WIDE_FLOOR, Math.min(OVERLAY_READABLE, wfit(cands[index])))
  return { index, scale: s, frameH: overlay, whole: false }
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


/** 交わる2本の線を、目で追う手間に換算した量(px)。交わる所では、どちらへ続く線かを読み分けることになるので、曲がり角より重くする */
const CROSS = 160

/**
 * 違う線どうしが交わる数。縦と横の区間が、両方の区間の内側で交わるものだけを数える(同じ所から出る線が重なって進む所や、
 * 端で触れるだけの所は交わりではない)。ER図・構成図の線は縦横の区間だけでできている
 */
export function crossings(lines: { x: number; y: number }[][]): number {
  type Seg = { a: number; b: number; at: number; line: number }
  const hs: Seg[] = []
  const vs: Seg[] = []
  lines.forEach((ps, line) => {
    for (let i = 1; i < ps.length; i++) {
      const [p, q] = [ps[i - 1], ps[i]]
      if (Math.abs(p.y - q.y) < 0.5 && Math.abs(p.x - q.x) >= 0.5) hs.push({ a: Math.min(p.x, q.x), b: Math.max(p.x, q.x), at: p.y, line })
      else if (Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) >= 0.5) vs.push({ a: Math.min(p.y, q.y), b: Math.max(p.y, q.y), at: p.x, line })
    }
  })
  const inside = (v: number, s: Seg) => v > s.a + 1 && v < s.b - 1
  let n = 0
  for (const h of hs) for (const v of vs) if (h.line !== v.line && inside(v.at, h) && inside(h.at, v)) n++
  return n
}

/** 線のたどりやすさの目安(小さいほど読みやすい)。線の長さと曲がり角(wireCost)に、交わりの数を CROSS で足したもの */
export const readCost = (lines: { x: number; y: number }[][]) => wireCost(lines) + CROSS * crossings(lines)

/**
 * 曲線(細かい点の並びにしたもの)どうしが交わる数。状態遷移図の線は曲線なので、縦横の区間だけを見る crossings では数えられない。
 * 2本の線の区間どうしが交わる所を数える(区間の始まりを含み終わりを含まない範囲で見て、点の並びの継ぎ目で1つの交わりを2度数えない)。
 * どちらかの線の端から ends より近い交わりは数えない(同じ状態の箱の縁から出る・入る線どうしは、箱の際で触れるだけで、たどるときに読み分けない)
 */
export function curveCrossings(lines: { x: number; y: number }[][], ends = 6): number {
  type P = { x: number; y: number }
  const box = lines.map((ps) => ps.reduce((b, p) => ({ l: Math.min(b.l, p.x), r: Math.max(b.r, p.x), t: Math.min(b.t, p.y), b: Math.max(b.b, p.y) }), { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity }))
  const nearEnd = (p: P, ps: P[]) => Math.hypot(p.x - ps[0].x, p.y - ps[0].y) < ends || Math.hypot(p.x - ps.at(-1)!.x, p.y - ps.at(-1)!.y) < ends
  let n = 0
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const [A, B] = [lines[i], lines[j]]
      if (A.length < 2 || B.length < 2 || box[i].r < box[j].l || box[j].r < box[i].l || box[i].b < box[j].t || box[j].b < box[i].t) continue
      for (let a = 1; a < A.length; a++)
        for (let b = 1; b < B.length; b++) {
          const [p, q, r, s] = [A[a - 1], A[a], B[b - 1], B[b]]
          const den = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x)
          if (Math.abs(den) < 1e-9) continue
          const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / den
          const u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / den
          if (t < 0 || t >= 1 || u < 0 || u >= 1) continue
          const at = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }
          if (!nearEnd(at, A) && !nearEnd(at, B)) n++
        }
    }
  return n
}

/**
 * 曲線の線のたどりやすさの目安(小さいほど読みやすい)。線の長さの合計に、交わりの数(curveCrossings)を CROSS で足したもの。
 * 曲がり角は数えない(曲線には折れる所がなく、どちらへ折れたかを読み直す手間がない。細かい点の並びの継ぎ目を曲がり角と数えると、長い曲線ほど重くなる)
 */
export function curveCost(lines: { x: number; y: number }[][]): number {
  let len = 0
  for (const ps of lines) for (let i = 1; i < ps.length; i++) len += Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y)
  return len + CROSS * curveCrossings(lines)
}
