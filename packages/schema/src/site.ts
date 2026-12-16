import { z } from "zod"

const text = z.string().trim().min(1)
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/i)
const https = z.string().refine((value) => {
  const url = URL.parse(value)
  return url?.protocol === "https:" && !url.username && !url.password
}, "認証情報を含まない HTTPS URL を指定してください")
const route = z.union([key, z.literal("")])
const link = z.strictObject({ to: z.union([text, z.literal("")]), title: text.optional(), description: text.optional(), example: text.optional() })
const tab = z.strictObject({ key, title: text, source: text.optional(), preview: key.optional(), link: link.optional() })
const section = z.union([
  z.strictObject({ type: z.enum(["cards", "actions", "links"]), title: text.optional(), links: z.array(link).min(1) }),
  z.strictObject({ type: z.literal("tabs"), title: text.optional(), tabs: z.array(tab).min(1) }),
  z.strictObject({ type: z.literal("markdown"), title: text.optional(), source: text }),
])
const page = z.strictObject({
  key: route,
  title: text,
  description: text.optional(),
  heading: text.optional(),
  group: text.optional(),
  nav: text.optional(),
  keywords: z.array(text).optional(),
  parent: route.optional(),
  divider: text.optional(),
  gallery: z.literal(true).optional(),
  document: text.optional(),
  source: text.optional(),
  sections: z.array(section).optional(),
})
const item = z.strictObject({
  key,
  name: text,
  group: text,
  body: text,
  how: z.string().default(""),
  use: z.string().default(""),
  related: link.optional(),
  keepMenu: z.boolean().optional(),
})
export const layout = z.strictObject({
  title: text.optional(),
  nav: text.optional(),
  sections: z.array(section).optional(),
  description: text.optional(),
  repository: https.refine((value) => URL.parse(value)?.hostname === "github.com", "GitHub の URL を指定してください").optional(),
  pages: z.array(page).default([]),
  items: z.array(item).default([]),
  aliases: z.array(z.strictObject({ from: text, variant: text.optional(), part: key, example: text })).optional(),
})
export type Layout = z.infer<typeof layout>
export type Guide = Layout & { title: string }
export type GuidePage = z.infer<typeof page>
export type GuideLink = z.infer<typeof link>
export type GuideItem = z.infer<typeof item>
export type GuideSection = z.infer<typeof section>

// 公開対象はコマンドで明示した文書だけ。layout 内の参照から別ファイルを読み込まない。
export function parseSite(raw: unknown, documents?: Map<string, string>, title = "概要", extra: { id: string; title: string; doc: string }[] = []): Guide {
  const parsed = layout.safeParse(raw)
  if (!parsed.success) throw Error("layout を確認してください: " + parsed.error.issues.map((x) => x.path.join(".") + " " + x.message).join(" / "))
  const input = parsed.data
  const guide: Guide = { ...input, title: input.title ?? title }
  const home = guide.pages.find((p) => !p.key)
  if (!home) guide.pages.unshift({ key: "", title, nav: input.nav, sections: input.sections })
  else if (input.nav || input.sections) throw Error("トップの nav と sections は空の key のページにまとめてください")
  for (const p of extra) {
    const match = guide.pages.find((x) => x.key === p.id)
    if (!match) guide.pages.push({ key: p.id, title: p.title })
    else if (match.source || match.gallery || match.document) throw Error("続きのページの本文は Markdown に書いてください: " + p.id)
  }
  const { pages, items } = guide
  const routes = new Set([...pages, ...items].map((x) => x.key))
  const galleries = pages.filter((p) => p.gallery)
  if (!routes.has("") || routes.size !== pages.length + items.length) throw Error('先頭ページの key は "" とし、各ページ・見本の key は重複させないでください')
  if (galleries.length !== Number(items.length > 0)) throw Error("items を使う場合だけ、一覧ページを1つ gallery: true にしてください")
  function checkLink(l: GuideLink) {
    if (routes.has(l.to)) return
    if (!l.title || !(https.safeParse(l.to).success || (l.to.startsWith("doc:") && l.to.slice(4).split("#")[0] && (!documents || documents.has(l.to.slice(4).split("#")[0])))))
      throw Error("リンク先または表示名を確認してください。ページ・見本のキー、doc:文書ID、認証情報を含まない HTTPS URL が使えます")
  }
  for (const p of pages) {
    if (p.parent !== undefined && !pages.some((x) => x.key === p.parent && x.nav)) throw Error("上部ナビにない parent: " + p.parent)
    if (p.gallery && (p.source || p.document || p.sections)) throw Error("一覧ページに本文は置けません")
    if (p.document) {
      const body = documents?.get(p.document)
      if ((documents && !body) || p.source) throw Error("document には本文のある文書の ID を指定し、source と併用しないでください: " + p.document)
    }
    let hasTabs = false
    for (const block of p.sections ?? []) {
      if (block.type === "tabs") {
        if (hasTabs || new Set(block.tabs.map((t) => t.key)).size !== block.tabs.length) throw Error("タブは1ページに1組で、key は一意にしてください")
        hasTabs = true
        for (const t of block.tabs) {
          if ((!t.source && !t.preview) || (t.preview && !items.some((x) => x.key === t.preview))) throw Error("タブの本文か見本を確認してください: " + t.key)
          if (t.link) checkLink(t.link)
        }
      } else if ("links" in block) block.links.forEach(checkLink)
    }
  }
  for (const x of items) if (x.related) checkLink(x.related)
  for (const a of guide.aliases ?? []) if (routes.has(a.from) || !routes.has(a.part)) throw Error("転送元と転送先を確認してください: " + a.from)
  return guide
}
