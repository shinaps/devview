// 32×32 の縮小画像で、明るさと白い地の広さを別々に測る。
// 空や砂浜も明るいため、色の偏りが少なく近い明度に集中した領域だけを背景とみなす。
export const brightScreen = 65
export function imageLevel(data: Uint8ClampedArray) {
  const histogram = new Uint16Array(256)
  let bright = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    const light = ((0.2126 * r + 0.7152 * g + 0.0722 * b) * data[i + 3]) / 255
    if (light < 210) continue
    bright++
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 14) histogram[Math.round(light)]++
  }
  let peak = 0,
    window = 0
  for (let i = 210; i < 256; i++) {
    window += histogram[i] - histogram[i - 8]
    peak = Math.max(peak, window)
  }
  const pixels = data.length / 4
  // 全体の1/4を超える明るい面で減光を始め、背景が疎らな写真は原色を保つ。
  const amount = Math.max(0, Math.min(1, (bright / pixels - 0.25) / 0.5, (peak / pixels - 0.2) / 0.25))
  return Math.round(100 - (100 - brightScreen) * amount)
}
