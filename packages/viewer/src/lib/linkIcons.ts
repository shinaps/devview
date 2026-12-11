/**
 * 外へのリンクの前に出すサイトのアイコン(URL の host → data URL)。CLI が書き出す時にリンク先のサイトから取り、文書で使った分だけを届ける。
 * ビューアは外へ取りに行かない(届かなければアイコンなしで描く)。serve で文書を切り替えても前の分は残す(同じホストは同じ絵)
 */
const icons = new Map<string, string>()

export function registerLinkIcons(given?: Record<string, string>) {
  // data URL の画像だけを使う。<img> で出すので SVG の中のスクリプトは動かない
  for (const [k, v] of Object.entries(given ?? {})) if (/^data:image\/(png|x-icon|gif|webp|svg\+xml);base64,/.test(v)) icons.set(k, v)
}

export const linkIcon = (url: URL) => (url.protocol === "https:" ? icons.get(url.host) : undefined)
