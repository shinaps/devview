import { type Guide, type GuidePage } from "@shinaps/devview-schema"
import { ArrowRight, ArrowUpRight, Braces, Terminal, MessagesSquare } from "lucide-react"
import { useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { partURL, repository, rememberExample, demos, examples } from "./links"
import { previewSource } from "./search"

export const integrations = ["slack", "workers", "github"]
const methods = ["skills", "cli", "library"]
const icons: Record<string, typeof Terminal> = { skills: MessagesSquare, cli: Terminal, library: Braces }
export function TopNav({ active, component }: { active: string; component: boolean }) {
  return (
    <nav aria-label="カテゴリー" className="hidden gap-1 @min-[57rem]/bar:flex">
      {[
        ["", "概要"],
        ["start", "使い方"],
        ["components", "部品一覧"],
        ["examples", "作例"],
      ].map(([key, name]) => (
        <a
          key={key}
          data-guide
          href={partURL(key)}
          aria-current={
            (component ? "components" : methods.includes(active) || integrations.includes(active) || active.startsWith("recipe-") ? "start" : active) === key ? "true" : undefined
          }
          className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-ink aria-[current=true]:bg-soft aria-[current=true]:text-ink"
        >
          {name}
        </a>
      ))}
    </nav>
  )
}

function Routes({ guide, keys }: { guide: Guide; keys: string[] }) {
  return (
    <div className={keys.length === 3 ? "grid gap-3 @min-[44rem]:grid-cols-3" : "grid gap-3 @min-[36rem]:grid-cols-2"}>
      {keys.map((key) => {
        const page = guide.pages?.find((x) => x.key === key)
        const Icon = icons[key]
        return (
          page && (
            <a key={key} data-guide href={partURL(key)} className="group rounded-xl border border-line p-5 hover:border-faint hover:bg-panel">
              <span className="flex items-center gap-2 font-semibold">
                {Icon && <Icon className="size-4" />}
                {page.title}
                <ArrowRight className="ml-auto size-4 text-faint group-hover:text-ink" />
              </span>
              <span className="mt-2 block text-sm leading-relaxed text-muted-foreground">{page.description}</span>
            </a>
          )
        )
      })}
    </div>
  )
}

export function Overview({ guide, example }: { guide: Guide; example?: string }) {
  const [selected, select] = useState(() =>
    Math.max(
      0,
      demos.findIndex(([key]) => key === example),
    ),
  )
  const [part, , caption] = demos[selected]
  const item = guide.items.find((x) => x.key === part)
  const daily = part === "stats"
  return (
    <div className="@container mx-auto max-w-5xl space-y-10">
      <div>
        <h1 className="text-stat font-semibold tracking-tight">DevView</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">設計やレビューを、図表を操作できる HTML に。集計結果は画像にして共有できます。</p>
        <div className="mt-6 flex gap-3">
          <a data-guide href="?part=start" className={buttonVariants()}>
            はじめに
            <ArrowRight className="size-4" />
          </a>
          <a data-guide href="?part=components" className={buttonVariants({ variant: "outline" })}>
            部品一覧
          </a>
        </div>
      </div>
      <section aria-label="表示例">
        <div className="mb-5 flex flex-wrap gap-1 border-b border-line pb-3">
          {demos.map(([key, label], i) => (
            <Button
              variant="ghost"
              size="sm"
              key={key}
              aria-pressed={selected === i}
              onClick={() => {
                select(i)
                rememberExample("", key)
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {item && (
          <div key={part}>
            <p className="mb-4 leading-relaxed">{caption}</p>
            <DocExample
              source={daily ? "```stats\n1250 | 注文数\n99.8% | 成功率 | | good\n```\n\n```chart\n曜日 | 注文数(件)\n月 | 840\n火 | 950\n水 | 1250\n```" : previewSource(item)}
            />
            <a data-guide href={partURL(daily ? "slack" : part)} className="mt-3 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-ink">
              {daily ? "Slack への投稿方法" : item.name + "の見本を見る"}
              <ArrowRight className="size-3.5" />
            </a>
          </div>
        )}
      </section>
      <Routes guide={guide} keys={methods} />
      <section>
        <h2 className="mb-4 text-lg font-semibold">外部連携</h2>
        <Routes guide={guide} keys={integrations} />
      </section>
    </div>
  )
}

export function Manual({ page, guide }: { page: GuidePage; guide: Guide }) {
  const { key, title, description, source } = page
  return (
    <div className="@container mx-auto max-w-4xl space-y-7">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 text-muted-foreground">{description}</p>
      </div>
      {key === "start" && (
        <>
          <Routes guide={guide} keys={methods} />
          <section>
            <h2 className="mb-4 text-lg font-semibold">外部連携</h2>
            <Routes guide={guide} keys={integrations} />
          </section>
        </>
      )}
      {key === "examples" && (
        <div className="divide-y divide-line border-y border-line">
          {examples.map(([id, name, detail]) => (
            <a key={id} href={"?doc=" + id} className="flex items-center justify-between gap-3 py-5 hover:underline">
              <span>
                <strong>{name}</strong>
                <span className="mt-1 block text-sm text-muted-foreground">{detail}</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0" />
            </a>
          ))}
        </div>
      )}
      {source && <DocExample source={source} />}
      {key === "cli" && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">分析レシピ</h2>
          {guide.recipes.map((r) => (
            <a key={r.key} data-guide href={partURL("recipe-" + r.key)} className="block border-t border-line py-3 hover:underline">
              {r.title} →
            </a>
          ))}
        </section>
      )}
      {key === "changelog" && (
        <a href={repository + "/blob/main/CHANGELOG.md"} className="inline-block underline underline-offset-4">
          すべての変更を見る ↗
        </a>
      )}
      {key === "library" && <Routes guide={guide} keys={["slack", "workers"]} />}
      {key === "skills" && <Routes guide={guide} keys={["examples", "github"]} />}
    </div>
  )
}
