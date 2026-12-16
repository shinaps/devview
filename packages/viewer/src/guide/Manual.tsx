import type { Guide, GuidePage, GuideLink, GuideSection } from "@shinaps/devview-schema"
import { ArrowRight, ArrowUpRight } from "lucide-react"
import { useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { partURL, rememberExample } from "./links"
import { previewSource } from "./search"

export function TopNav({ guide, active }: { guide: Guide; active?: string }) {
  const current = guide.pages.find((p) => p.key === active)?.parent ?? active
  return (
    <nav aria-label="カテゴリー" className="hidden min-w-0 max-w-[48%] gap-1 overflow-x-auto @min-[57rem]/bar:flex">
      {guide.pages
        .filter((p) => p.nav)
        .map((p) => (
          <a
            key={p.key}
            data-guide
            href={partURL(p.key)}
            aria-current={current === p.key ? "true" : undefined}
            className="shrink-0 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-ink aria-[current=true]:bg-soft aria-[current=true]:text-ink"
          >
            {p.nav}
          </a>
        ))}
    </nav>
  )
}

export function SiteLink({
  guide,
  link,
  style = "inline",
  primary = false,
}: {
  guide: Guide
  link: GuideLink
  style?: "cards" | "actions" | "links" | "inline"
  primary?: boolean
}) {
  const { to } = link
  const page = guide.pages.find((p) => p.key === to)
  const item = guide.items.find((i) => i.key === to)
  const internal = !!(page || item)
  const [doc, ...anchor] = to.slice(4).split("#")
  const href = internal ? partURL(to, link.example) : to.startsWith("doc:") ? "?doc=" + encodeURIComponent(doc) + (anchor.length ? "#" + anchor.join("#") : "") : to
  const title = link.title ?? page?.title ?? item?.name
  const detail = link.description ?? page?.description ?? item?.use
  const Arrow = internal ? ArrowRight : ArrowUpRight
  const props = { href, "data-guide": internal || undefined }
  if (style === "actions")
    return (
      <a {...props} className={buttonVariants({ variant: primary ? "default" : "outline" })}>
        {title}
        {primary && <Arrow className="size-4" />}
      </a>
    )
  if (style === "inline")
    return (
      <a {...props} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-ink">
        {title}
        <Arrow className="size-3.5" />
      </a>
    )
  return (
    <a {...props} className={style === "cards" ? "block min-w-0 rounded-xl border border-line p-5 hover:border-faint hover:bg-panel" : "block py-4 hover:underline"}>
      <span className="flex items-center justify-between gap-2 font-semibold">
        {title}
        <Arrow className="size-4 shrink-0 text-faint" />
      </span>
      {detail && <span className="mt-2 block text-sm leading-relaxed text-muted-foreground">{detail}</span>}
    </a>
  )
}

function Tabs({ tabs, guide, part, example }: { tabs: Extract<GuideSection, { type: "tabs" }>["tabs"]; guide: Guide; part: string; example?: string }) {
  const [key, setKey] = useState(example)
  const tab = tabs.find((t) => t.key === key) ?? tabs[0]
  const item = guide.items.find((i) => i.key === tab.preview)
  return (
    <>
      <div className="mb-5 flex flex-wrap gap-1 border-b border-line pb-3">
        {tabs.map((t) => (
          <Button
            key={t.key}
            variant="ghost"
            size="sm"
            aria-pressed={t === tab}
            onClick={() => {
              setKey(t.key)
              rememberExample(part, t.key)
            }}
          >
            {t.title}
          </Button>
        ))}
      </div>
      <div key={tab.key} className="space-y-4">
        <DocExample source={[tab.source, item && previewSource(item)].filter(Boolean).join("\n\n")} />
        {tab.link && <SiteLink guide={guide} link={tab.link} />}
      </div>
    </>
  )
}

export function Manual({ page, guide, example }: { page: GuidePage; guide: Guide; example?: string }) {
  return (
    <div data-site-page className="@container space-y-7 [overflow-wrap:anywhere]">
      <div>
        <h1 className={"font-semibold tracking-tight " + (page.key ? "text-xl" : "text-stat")}>{page.heading ?? page.title}</h1>
        {page.description && <p className="mt-3 text-base leading-relaxed text-muted-foreground">{page.description}</p>}
      </div>
      {page.document && !page.source && <p role="alert">参照先「{page.document}」を読み込めません。両方の文書を含むフォルダを開いてください。</p>}
      {page.source && <DocExample source={page.source} />}
      <Sections page={page} guide={guide} example={example} />
    </div>
  )
}

export function Sections({ page, guide, example }: { page: GuidePage; guide: Guide; example?: string }) {
  return (
    <>
      {page.sections?.map((block, i) => (
        <section key={i}>
          {block.title && <h2 className="mb-4 text-lg font-semibold">{block.title}</h2>}
          {block.type === "markdown" ? (
            <DocExample source={block.source} />
          ) : block.type === "tabs" ? (
            <Tabs guide={guide} part={page.key} tabs={block.tabs} example={example} />
          ) : (
            <div
              className={
                block.type === "links"
                  ? "divide-y divide-line border-y border-line"
                  : block.type === "actions"
                    ? "flex flex-wrap gap-3 [&_a]:h-auto [&_a]:min-h-8 [&_a]:whitespace-normal"
                    : block.links.length >= 3
                      ? "grid gap-3 @min-[44rem]:grid-cols-3"
                      : "grid gap-3 @min-[36rem]:grid-cols-2"
              }
            >
              {block.links.map((link, j) => (
                <SiteLink key={j} guide={guide} link={link} primary={j === 0} style={block.type} />
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  )
}
