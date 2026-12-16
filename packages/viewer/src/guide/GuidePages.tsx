import { latestCommand, splitTitle, type GuideItem, type GuideRecipe } from "@shinaps/devview-schema"
import { Check, CircleAlert, ChevronRight, Copy } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { copyText } from "@/lib/clipboard"
import { movedExample, partURL, rememberExample } from "./links"

function CopyButton({ value }: { value: string }) {
  const [state, set] = useState<"idle" | "ok" | "error">("idle")
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => set("idle"), 2300)
    return () => clearTimeout(timer)
  }, [state])
  const status = state === "idle" ? "" : state === "ok" ? "コピーしました" : "コピーできませんでした"
  return (
    <Button size="icon" variant="outline" aria-label="コマンドをコピー" title={status || "コピー"} onClick={async () => set((await copyText(value)) ? "ok" : "error")}>
      {state === "ok" ? <Check className="text-new" /> : state === "error" ? <CircleAlert className="text-destructive" /> : <Copy />}
      <span role="status" className="sr-only">
        {status}
      </span>
    </Button>
  )
}

function Command({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-soft/50 px-3 py-2">
      <code className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{text}</code>
      <CopyButton value={text} />
    </div>
  )
}

export function Detail({ item, example }: { item: GuideItem; example?: string }) {
  const stages = (item.key === "flow" || item.key === "gantt") && movedExample("stage-views")
  const pick = (name: string) => rememberExample(item.key, name)
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-faint">
        <a data-guide href="?part=components" className="hover:text-ink">
          部品一覧
        </a>
        <ChevronRight className="size-3.5" />
        {item.group}
        {stages && (
          <a data-guide href={partURL(stages.part, stages.example)} className="ml-auto hover:text-ink hover:underline">
            {stages.example} →
          </a>
        )}
      </div>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">{item.name}</h1>
      {/* 配置前の仮の高さで次の見本を一瞬表示すると、押せる場所が移動する。 */}
      <div className="[&>article>*:has([data-capture-busy])~*]:invisible">
        <DocExample source={item.body} selection={{ heading: item.name, initial: example, pick }} />
      </div>
    </>
  )
}

export function RecipePage({ recipe }: { recipe: GuideRecipe }) {
  const { body } = splitTitle(recipe.source)
  return (
    <>
      <h1 className="mb-5 text-xl font-semibold tracking-tight">{recipe.title}</h1>
      <Command text={latestCommand + " recipe " + recipe.key} />
      <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted-foreground">
        <a data-guide className="underline underline-offset-4" href="?part=cli">
          CLI の使い方
        </a>
        {recipe.key === "layers" && (
          <a className="underline underline-offset-4" href="?doc=serve">
            保存からブラウザ更新までの手順図
          </a>
        )}
      </div>
      <section className="mt-8 space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">実行例 · DevView</h2>
        <DocExample source={body} />
      </section>
    </>
  )
}
