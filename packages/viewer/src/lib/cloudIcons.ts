import { zoneService, type Provider } from "@shinaps/devview-schema"

/**
 * クラウドの公式アイコン(service → data URL)。CLI が、利用者が `devview icons` で取得したもののうち、文書で使った分だけを届ける。
 * 届かなければ空のままで、部品は種類のアイコンとクラウドの札で描く。serve で文書を切り替えても前の分は残す(同じ service は同じ絵)
 */
const icons = new Map<string, string>()

export function registerCloudIcons(given?: Record<string, string>) {
  // data URL の画像だけを使う。<img> で出すので SVG の中のスクリプトは動かない
  for (const [k, v] of Object.entries(given ?? {})) if (/^data:image\/(svg\+xml|png);base64,/.test(v)) icons.set(k, v)
}

const cloudIcon = (service?: string) => (service ? icons.get(service) : undefined)

/** 部品のアイコン。部品に書いた icon(CLI が data URL にしたもの)を優先し、なければ service の公式アイコン */
export const compIcon = (c: { icon?: string; service?: string }) => (c.icon?.startsWith("data:") ? c.icon : (cloudIcon(c.service) ?? c.icon))

/** ゾーンの見出しのアイコン。service(なければ provider のアカウント)の公式アイコン */
export const zoneIcon = (z: { service?: string; provider?: Provider }) => cloudIcon(zoneService(z))
