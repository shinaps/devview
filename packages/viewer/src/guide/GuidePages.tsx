import type { Guide, GuideItem, GuidePage } from "@shinaps/devview-schema"
import { ChevronRight } from "lucide-react"
import { DocExample } from "@/doc/Doc"
import { partURL, rememberExample } from "./links"
import { SiteLink } from "./Manual"

export function Detail({ item, example, guide, gallery }: { item: GuideItem; example?: string; guide: Guide; gallery: GuidePage }) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-faint">
        <a data-guide href={partURL(gallery.key)} className="hover:text-ink">
          {gallery.title}
        </a>
        <ChevronRight className="size-3.5" />
        {item.group}
        {item.related && (
          <span className="ml-auto">
            <SiteLink guide={guide} link={item.related} />
          </span>
        )}
      </div>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">{item.name}</h1>
      {/* 配置前の仮の高さで次の見本を一瞬表示すると、押せる場所が移動する。 */}
      <div className="[&>article>*:has([data-capture-busy])~*]:invisible">
        <DocExample source={item.body} selection={{ stack: !item.keepMenu, heading: item.name, initial: example, pick: (name) => rememberExample(item.key, name) }} />
      </div>
    </>
  )
}
