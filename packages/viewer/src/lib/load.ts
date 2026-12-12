import { Spec, validate, type Validation } from "@shinaps/devview-schema"
import type { LanguageRegistration } from "shiki/core"
import { registerCloudIcons } from "./cloudIcons"
import { registerGrammars } from "./highlight"
import { registerLinkIcons } from "./linkIcons"
import { buildModel, type DocImage, type Loaded } from "./model"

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
type Code = {
  file?: string
  langs?: Record<string, string>
  grammars?: LanguageRegistration[]
  icons?: Record<string, string>
  linkIcons?: Record<string, string>
  images?: Record<string, DocImage>
}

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
export async function loadSpec(wantId?: string): Promise<Loaded> {
  // publish は文書ごとに、実装レビューが指すファイルの中身と一緒に埋め込む。複数あれば上のバーで切り替える。
  // 埋め込みは変わらないので、解析と検証は最初の1回だけにする(切り替えのたびに全文書を検証し直さない)
  if (!embeddedAll) {
    const data = embedded() as {
      specs?: ({ spec: unknown } & Code)[]
      grammars?: LanguageRegistration[]
      icons?: Record<string, string>
      linkIcons?: Record<string, string>
    } | null
    registerGrammars(undefined, data?.grammars)
    registerCloudIcons(data?.icons)
    registerLinkIcons(data?.linkIcons)
    embeddedAll = (data?.specs ?? []).map((x) => fromRaw(x.spec, "embedded", undefined, x))
  }
  const all = embeddedAll
  if (all.length) {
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
      // 読めない文書(spec が null)でも serve の表示のまま検証結果を出す。サンプルに切り替えると自動更新も止まる
      return fromRaw(res.spec, "api", { specs, currentId: id }, res, res.spec ? undefined : res.validation)
    }
  } catch {
    /* serve 以外で開いている */
  }
  // 開発中(vite の dev サーバーだけで開いたとき)は同梱のサンプルを見せる。書き出す HTML には入れない(使われないのに重い)
  if (import.meta.env.DEV) return fromRaw((await import("../../../../examples/devview.json")).default, "sample")
  return fromRaw(null, "sample")
}
