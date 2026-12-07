import { validate, type Comment } from "@specview/schema"
import sample from "../../../../docs/design/design-spec-viewer.json"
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
    comments: [],
    source,
    specs: [{ id: spec.feature.id, title: spec.feature.title, errors: validation.errors.length, openComments: 0 }],
    currentId: spec.feature.id,
    ...extra,
  }
}

/** 読み込み順: 埋め込み(publish) → serve の API → 同梱サンプル */
export async function loadSpec(wantId?: string): Promise<Loaded> {
  const emb = embedded()
  if (emb) return fromRaw(emb, "embedded")
  try {
    const list = await fetch("/api/specs").then((r) => (r.ok ? r.json() : Promise.reject()))
    const specs = list.specs as Loaded["specs"]
    const id = wantId && specs.some((s) => s.id === wantId) ? wantId : specs[0]?.id
    if (id) {
      const res = await fetch(`/api/specs/${encodeURIComponent(id)}`).then((r) => r.json())
      return fromRaw(res.spec, "api", { specs, currentId: id, comments: res.comments as Comment[] })
    }
  } catch {
    /* serve 以外で開いている */
  }
  return fromRaw(sample, "sample")
}

export async function postComment(specId: string, body: { target: string; body: string; kind: string }) {
  const res = await fetch(`/api/specs/${encodeURIComponent(specId)}/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).code ?? res.statusText)
  return res.json()
}
