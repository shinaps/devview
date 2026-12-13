/** 目盛りを 1・2・5 の切りのよい間隔で4〜6本にする */
export function ticks(lo: number, hi: number) {
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10
  // ほぼ同じ大きな数では、丸めで v + step が v のままになり得る。描画を無限に待たせない。
  if (!(step > 0) || !Number.isFinite(step)) throw new RangeError("軸の範囲を計算できません")
  const out: number[] = []
  // 最大値を必ず含むところまで目盛りを伸ばす(上の目盛りが最大値より下だと、線の頂点が枠の外で切れる)
  for (let v = Math.floor(lo / step) * step; ; v += step) {
    if (!Number.isFinite(v)) throw new RangeError("軸の範囲を計算できません")
    out.push(step < 1e-10 ? v : +v.toFixed(10))
    if (v >= hi - step * 1e-9) break
    if (v + step === v) return [lo, hi]
  }
  return out
}

export const fmt = (v: number) => (v !== 0 && Math.abs(v) < 0.001 ? String(+v.toPrecision(3)) : Math.abs(v) >= 1000 ? v.toLocaleString("ja-JP") : String(+v.toFixed(3)))
