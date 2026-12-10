/**
 * 共通の行き先(ハブ)へ入る線を、線ではなく札にまとめる。
 * 監視・秘密の値・正本の DB のように多くの部品から線が入る部品へ線を全部引くと、本文の列の中では平行な線の束が部品の間を縫い、
 * 束の幅で部品を横に並べられず図が縦に長くなる。入る線は図から外し、出る側の部品に「→ 行き先」、行き先の部品に入ってくる部品の一覧を出す。
 */
import { hubIds, type Spec } from "@shinaps/devview-schema"

export { HUB_IN, hubIds } from "@shinaps/devview-schema"

/** まとめた線1本。from から to(ハブ)へ。label・async・change は元の線のもの(札にも同じ情報を残す) */
export type HubLink = { from: string; to: string; label: string; async?: boolean; change?: Spec["connections"][number]["change"] }
export type Folded = { spec: Spec; out: Map<string, HubLink[]>; into: Map<string, HubLink[]> }

/** 同じスペックからは同じものを返す(文書の中の図と大きく見る画面で、配置を選ぶ見分けにスペックの同一性を使うため) */
const cache = new WeakMap<Spec, Folded>()

/** ハブへ入る線を外したスペックと、出る側・ハブの側に出す札。ハブがなければ元のスペックをそのまま返す */
export function foldHubs(spec: Spec): Folded {
  const hit = cache.get(spec)
  if (hit) return hit
  const hubs = hubIds(spec)
  const folded = (k: Spec["connections"][number]) => k.from !== k.to && hubs.has(k.to)
  const out = new Map<string, HubLink[]>()
  const into = new Map<string, HubLink[]>()
  for (const k of spec.connections.filter(folded)) {
    // 同じ部品から同じハブへの線が2本あれば、1つの札にラベルを並べる(同じ札が2つ並ぶと、線が2本あるのか読み違える)
    const same = out.get(k.from)?.find((l) => l.to === k.to)
    if (same) {
      same.label = [same.label, k.label].filter(Boolean).join("・")
      if (same.change !== k.change) same.change = undefined
      continue
    }
    const l: HubLink = { from: k.from, to: k.to, label: k.label, async: k.async, change: k.change }
    out.set(k.from, [...(out.get(k.from) ?? []), l])
    into.set(k.to, [...(into.get(k.to) ?? []), l])
  }
  const res: Folded = hubs.size ? { spec: { ...spec, connections: spec.connections.filter((k) => !folded(k)) }, out, into } : { spec, out, into }
  cache.set(spec, res)
  cache.set(res.spec, res)
  return res
}
