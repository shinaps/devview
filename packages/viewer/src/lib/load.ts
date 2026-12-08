import { validate } from "@specview/schema"
import sample from "../../../../examples/design-spec-viewer.json"
import { buildModel, type Loaded } from "./model"

function embedded(): unknown | null {
  const el = document.getElementById("spec")
  const text = el?.textContent?.trim()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function fromRaw(raw: unknown, source: Loaded["source"], extra?: Partial<Loaded>): Loaded {
  const validation = validate(raw)
  // スキーマ違反でも、読める範囲で表示できるよう素のデータを型に寄せる
  const spec = validation.spec ?? (raw as Loaded["model"]["spec"])
  return {
    model: buildModel(spec),
    validation,
    source,
    specs: [{ id: spec.feature.id, title: spec.feature.title, errors: validation.errors.length }],
    currentId: spec.feature.id,
    ...extra,
  }
}

/** 読み込み順: 埋め込み(publish) → serve の API → 同梱サンプル */
export async function loadSpec(wantId?: string): Promise<Loaded> {
  const emb = embedded()
  // publish に複数のスペックを渡すと配列で埋め込まれる。サイドバーで切り替える
  if (Array.isArray(emb) && emb.length) {
    const all = emb.map((raw) => fromRaw(raw, "embedded"))
    const specs = all.flatMap((x) => x.specs)
    const hit = all.find((x) => x.currentId === wantId) ?? all[0]
    return { ...hit, specs }
  }
  if (emb) return fromRaw(emb, "embedded")
  try {
    const list = await fetch("/api/specs").then((r) => (r.ok ? r.json() : Promise.reject()))
    const specs = list.specs as Loaded["specs"]
    const id = wantId && specs.some((s) => s.id === wantId) ? wantId : specs[0]?.id
    if (id) {
      const res = await fetch(`/api/specs/${encodeURIComponent(id)}`).then((r) => r.json())
      return fromRaw(res.spec, "api", { specs, currentId: id })
    }
  } catch {
    /* serve 以外で開いている */
  }
  return fromRaw(sample, "sample")
}
