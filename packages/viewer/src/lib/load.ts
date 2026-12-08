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

type Sources = Record<string, string>
type Code = { sources?: Sources; root?: string }

function fromRaw(raw: unknown, source: Loaded["source"], extra?: Partial<Loaded>, code?: Code): Loaded {
  const validation = validate(raw)
  // スキーマ違反でも、読める範囲で表示できるよう素のデータを型に寄せる
  const spec = validation.spec ?? (raw as Loaded["model"]["spec"])
  return {
    model: buildModel(spec, code?.sources, code?.root),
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
  // publish はスペックごとに、実装レビューが指すファイルの中身と一緒に埋め込む。複数あればサイドバーで切り替える
  const entries = (emb as { specs?: ({ spec: unknown } & Code)[] } | null)?.specs
  if (entries?.length) {
    const all = entries.map((x) => fromRaw(x.spec, "embedded", undefined, x))
    const specs = all.flatMap((x) => x.specs)
    const hit = all.find((x) => x.currentId === wantId) ?? all[0]
    return { ...hit, specs }
  }
  try {
    const list = await fetch("/api/specs").then((r) => (r.ok ? r.json() : Promise.reject()))
    const specs = list.specs as Loaded["specs"]
    const id = wantId && specs.some((s) => s.id === wantId) ? wantId : specs[0]?.id
    if (id) {
      const res = await fetch(`/api/specs/${encodeURIComponent(id)}`).then((r) => r.json())
      return fromRaw(res.spec, "api", { specs, currentId: id }, res)
    }
  } catch {
    /* serve 以外で開いている */
  }
  return fromRaw(sample, "sample")
}
