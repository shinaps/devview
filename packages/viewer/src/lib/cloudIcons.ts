import { zoneService, type Provider } from "@shinaps/devview-schema"

/**
 * クラウドの公式アイコンとアイコン集のロゴ(service → data URL)。CLI が、利用者が `devview icons` で取得したもののうち、文書で使った分だけを届ける。
 * 届かなければ空のままで、コンポーネントは種類のアイコンとクラウドの札で描く。serve で文書を切り替えても前の分は残す(同じ service は同じ絵)
 */
const icons = new Map<string, string>()

export function registerCloudIcons(given?: Record<string, string>) {
  // data URL の画像だけを使う。<img> で出すので SVG の中のスクリプトは動かない
  for (const [k, v] of Object.entries(given ?? {})) if (/^data:image\/(svg\+xml|png);base64,/.test(v)) icons.set(k, v)
}

const cloudIcon = (service?: string) => (service ? icons.get(service) : undefined)

/** コンポーネントのアイコン。コンポーネントに書いた icon(CLI が data URL にしたもの)を優先し、なければ service の公式アイコン */
export const compIcon = (c: { icon?: string; service?: string }) => (c.icon?.startsWith("data:") ? c.icon : (cloudIcon(c.service) ?? c.icon))

/** ゾーンの見出しのアイコン。service(なければ provider のアカウント)の公式アイコン */
export const zoneIcon = (z: { service?: string; provider?: Provider }) => cloudIcon(zoneService(z))

const inks = new Map<string, boolean>()
/**
 * 文字の色(currentColor)で描く単色の SVG か(アイコン集の simple-icons など)。
 * <img> や SVG の <image> で出した画像は別の文書として描かれ、currentColor がページの文字の色にならず黒のままになる
 * (ダークモードで見えない)。そういう画像は、形だけをマスクに使って文字の色で塗る
 */
export function isInkIcon(src: string): boolean {
  // 正規表現で書く(文字列のままだとビューアの JS に data URL の頭が入り、HTML の中の画像を数える確かめに紛れる)
  if (!/^data:image\/svg\+xml;base64,/.test(src)) return false
  let ink = inks.get(src)
  if (ink === undefined) {
    try {
      ink = /currentColor/i.test(atob(src.slice(src.indexOf(",") + 1)))
    } catch {
      ink = false
    }
    inks.set(src, ink)
  }
  return ink
}
