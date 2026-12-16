import {
  Spec,
  allBlocks,
  docPages,
  highlightedCodes,
  pagesBlocks,
  specBlocks,
  validate,
  type Validation,
  type LiveView,
  type ViewerDocument,
  type ViewerResources,
  type Published,
} from "@shinaps/devview-schema"
import type { LanguageRegistration } from "shiki/core"
import { registerCloudIcons } from "./cloudIcons"
import { prefetchHighlight, registerGrammars } from "./highlight"
import { startElk } from "./elk"
import { only } from "./only"
import { urlPage } from "./nav"
import { registerLinkIcons } from "./linkIcons"
import { buildModel, type Loaded } from "./model"

function embedded(): Published<LanguageRegistration> | null {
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
 */
function unreadable(id: string): Spec {
  return Spec.parse({ feature: { id, title: `${id} を読み込めません` } })
}

/** URL の ?page= で開くページのブロック(ない名前のページはビューアと同じく最初のページ) */
function openPage(spec: Spec) {
  const id = typeof location === "undefined" ? "" : urlPage()
  const pages = pagesBlocks(spec)
  return pages[
    Math.max(
      0,
      docPages(spec).findIndex((p) => p.id === id),
    )
  ]
}

export function fromRaw(raw: unknown, source: Loaded["source"], extra?: Partial<Loaded>, code?: Code, given?: Validation): Loaded {
  registerGrammars(code?.langs, code?.grammars)
  // 公式アイコンは、コンポーネントの絵を決める buildModel より前に入れる
  registerCloudIcons(code?.icons)
  registerLinkIcons(code?.linkIcons)
  const validation = given ?? validate(raw)
  const rawId = (raw as { feature?: { id?: unknown } } | null)?.feature?.id
  const spec = validation.spec ?? unreadable(extra?.currentId ?? (typeof rawId === "string" && rawId ? rawId : "spec"))
  // 色付けと図の配置の Worker を、本文を描く前に起こす(描画と並べる)。色付けは開くページのコードだけを頼む(ほかのページの分が先に
  // 並ぶと、そのぶん表示の完了が遅れる)。図1点のページ(lib/only)はコードを描かないので頼まない(図の中のコードは描くときに部品が頼む)。
  // 図の配置は、ELK を使う図(構成図 ArchCanvas・クラス図 boxGraph・状態遷移図 States)のある文書だけ
  if (!only) prefetchHighlight(highlightedCodes(spec, openPage(spec)))
  if (spec.components.length || spec.models.length || allBlocks(specBlocks(spec)).some((b) => b.type === "states")) startElk()
  return {
    previews: code?.previews,
    model: buildModel(spec, code?.file, code?.images, code?.live, code?.runtimes),
    validation,
    source,
    specs: [{ id: spec.feature.id, title: spec.feature.title, errors: validation.errors.length }],
    currentId: spec.feature.id,
    ...extra,
  }
}

let bundle: Published<LanguageRegistration> | null | undefined

// サイトの本文に指定された文書の画像・参照・操作デモも、その文書のモデルで解決する。
export function siteDocument(initial: Loaded, id?: string) {
  const hit = id && id !== initial.currentId && bundle?.specs.find((x) => x.spec.feature.id === id)
  if (hit) return fromRaw(hit.spec, "embedded", { guide: initial.guide }, { ...hit, previews: bundle?.previews, runtimes: bundle?.runtimes })
  return { ...initial, specs: initial.specs.filter((x) => x.id === initial.currentId) }
}

/** 読み込み順: 埋め込み(publish) → serve の API → 同梱サンプル */
export async function loadSpec(wantId?: string, file?: string, signal?: AbortSignal): Promise<Loaded> {
  // publish は検証を通った文書だけを保存する。一覧はその題名から作り、表示していない
  // 文書の描画モデルや検証用の複製をページの存続中ずっと保持しない。
  if (bundle === undefined) {
    bundle = embedded()
    // 配布ファイルには文書本文を一度だけ格納し、検索にも同じ本文を使う。
    if (bundle?.guide)
      for (const page of bundle.guide.pages) {
        if (page.document) page.source = bundle.specs.find((x) => x.spec.feature.id === page.document)?.spec.doc
      }
    registerGrammars(undefined, bundle?.grammars)
    registerCloudIcons(bundle?.icons)
    registerLinkIcons(bundle?.linkIcons)
  }
  if (bundle?.specs?.length) {
    const hit = bundle.specs.find((x) => x.spec?.feature?.id === wantId) ?? bundle.specs[0]
    const loaded = fromRaw(hit.spec, "embedded", { guide: bundle.guide }, { ...hit, previews: bundle.previews, runtimes: bundle.runtimes })
    loaded.specs = bundle.specs.map((x) => {
      const feature = x.spec?.feature
      if (x === hit) return loaded.specs[0]
      if (typeof feature?.id !== "string" || typeof feature.title !== "string") return { id: "spec", title: "読めない文書", errors: 1 }
      return { id: feature.id, title: feature.title, errors: 0 }
    })
    return loaded
  }

  const query = new URLSearchParams({ view: wantId ?? "" })
  if (file) query.set("file", file)
  const response = await fetch("/api/specs?" + query, { signal })
  if (!response.ok) throw new Error(response.statusText)
  const { specs, currentId, document: doc, revision, answerScope, hear }: LiveView<LanguageRegistration> = await response.json()
  signal?.throwIfAborted()
  if (!doc) return emptyView(wantId, revision)
  // serve は画像の有無やファイル名も検証済み。ブラウザでデータだけを再検証すると、これらの問題が消える。
  const validation = { ...doc.validation, spec: doc.spec ?? undefined }
  return fromRaw(doc.spec, "api", { specs, currentId, revision, answerScope, hear }, doc, validation)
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
