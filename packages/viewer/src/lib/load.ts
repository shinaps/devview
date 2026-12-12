import { Spec, validate, type Validation, type LiveView, type ViewerDocument, type ViewerResources, type Published } from "@shinaps/devview-schema"
import type { LanguageRegistration } from "shiki/core"
import { registerCloudIcons } from "./cloudIcons"
import { registerGrammars } from "./highlight"
import { registerLinkIcons } from "./linkIcons"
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

/** langs はパス → 言語 id。文法(grammars)は publish では全文書で1回、serve では文書ごとに届く */
type Code = Partial<Omit<ViewerDocument, "spec"> & ViewerResources<LanguageRegistration>>

/**
 * スキーマ違反で読めない文書の代わりに出す空のデータ。素のデータは既定値が埋まっておらず、描画のあちこちで落ちるので使わない。
 * 中身は空のまま、検証結果(トップバー)でどこが悪いかを見せる。
 */
function unreadable(id: string): Spec {
  return Spec.parse({ feature: { id, title: `${id}(読めません。検証結果を見てください)` } })
}

function fromRaw(raw: unknown, source: Loaded["source"], extra?: Partial<Loaded>, code?: Code, given?: Validation): Loaded {
  registerGrammars(code?.langs, code?.grammars)
  // 公式アイコンは、コンポーネントの絵を決める buildModel より前に入れる
  registerCloudIcons(code?.icons)
  registerLinkIcons(code?.linkIcons)
  const validation = given ?? validate(raw)
  const rawId = (raw as { feature?: { id?: unknown } } | null)?.feature?.id
  const spec = validation.spec ?? unreadable(extra?.currentId ?? (typeof rawId === "string" && rawId ? rawId : "spec"))
  return {
    model: buildModel(spec, code?.file, code?.images),
    validation,
    source,
    specs: [{ id: spec.feature.id, title: spec.feature.title, errors: validation.errors.length }],
    currentId: spec.feature.id,
    ...extra,
  }
}

let embeddedAll: Loaded[] | undefined

/** 読み込み順: 埋め込み(publish) → serve の API → 同梱サンプル */
export async function loadSpec(wantId?: string, file?: string, signal?: AbortSignal): Promise<Loaded> {
  // publish は文書ごとに、実装レビューが指すファイルの中身と一緒に埋め込む。複数あれば上のバーで切り替える。
  // 埋め込みは変わらないので、解析と検証は最初の1回だけにする(切り替えのたびに全文書を検証し直さない)
  if (!embeddedAll) {
    const data = embedded() as Published<LanguageRegistration> | null
    registerGrammars(undefined, data?.grammars)
    registerCloudIcons(data?.icons)
    registerLinkIcons(data?.linkIcons)
    embeddedAll = (data?.specs ?? []).map((x) => fromRaw(x.spec, "embedded", { guide: data?.guide }, x))
  }
  const all = embeddedAll
  if (all.length) {
    const specs = all.flatMap((x) => x.specs)
    const hit = all.find((x) => x.currentId === wantId) ?? all[0]
    return { ...hit, specs }
  }

  const query = new URLSearchParams({ view: wantId ?? "" })
  if (file) query.set("file", file)
  const response = await fetch("/api/specs?" + query, { signal })
  if (!response.ok) throw new Error(response.statusText)
  const { specs, currentId, document: doc, revision }: LiveView<LanguageRegistration> = await response.json()
  signal?.throwIfAborted()
  if (!doc) return emptyView(wantId, revision)
  // serve は画像の有無やファイル名も検証済み。ブラウザでデータだけを再検証すると、これらの問題が消える。
  const validation = { ...doc.validation, spec: doc.spec ?? undefined }
  return fromRaw(doc.spec, "api", { specs, currentId, revision }, doc, validation)
}

function emptyView(currentId = "", revision?: string): Loaded {
  const spec = Spec.parse({ feature: { id: "empty", title: "文書がありません" } })
  return { model: buildModel(spec), validation: { ok: true, errors: [], warnings: [] }, source: "api", specs: [], currentId, revision }
}

export async function initialSpec(wantId?: string): Promise<Loaded> {
  try {
    return await loadSpec(wantId)
  } catch {
    // 開発サーバー単体ではサンプルを使う。serve の一時的な切断では購読を残す。
    if (import.meta.env.DEV) return fromRaw((await import("../../../../examples/devview.json")).default, "sample")
    return emptyView(wantId)
  }
}
