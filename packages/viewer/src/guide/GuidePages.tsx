import { installSkills, updateSkills, latestCommand, splitTitle, type Guide, type GuideItem, type GuideRecipe } from "@shinaps/devview-schema"
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, CircleAlert, ChevronRight, Copy } from "lucide-react"
import { useEffect, useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { copyText } from "@/lib/clipboard"
import { review, partURL } from "./links"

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

export function Start() {
  return (
    <div className="max-w-3xl space-y-9 text-base leading-relaxed">
      <h1 className="text-xl font-semibold">はじめに</h1>
      <p>DevView は、設計やレビューの文書を図や表が動く HTML に変換します。</p>
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">インストール</h2>
        <p>
          macOS・Linux /{" "}
          <a className="underline underline-offset-4" href="https://bun.com">
            Bun
          </a>{" "}
          1.4 以上 / Git
        </p>
        <Command text={installSkills} />
      </section>
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">更新</h2>
        <Command text={updateSkills} />
      </section>
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">使い方</h2>
        <p>Claude Code か Codex で新しいセッションを開き、「このプロジェクトを図解して」と伝えます。</p>
        <a href={review} className={buttonVariants({ variant: "outline" })}>
          実装レビューの例
          <ArrowUpRight />
        </a>
      </section>
    </div>
  )
}

export function Detail({ item, guide }: { item: GuideItem; guide: Guide }) {
  const index = guide.items.indexOf(item)
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-faint">
        <a data-guide href="?" className="hover:text-ink">
          部品一覧
        </a>
        <ChevronRight className="size-3.5" />
        {item.group}
      </div>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">{item.name}</h1>
      {/* 配置前の仮の高さで次の見本やページ送りを一瞬表示すると、押せる場所が移動する。 */}
      <div className="group/example [&>article>*:has([data-capture-busy])~*]:invisible">
        <DocExample source={item.body} />
        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 group-has-[[data-capture-busy]]/example:invisible">
          {[index - 1, index + 1].map((n, i) => {
            const next = guide.items[n]
            return (
              <a data-guide key={i} href={partURL(next?.key ?? "")} className={buttonVariants({ variant: "outline" })}>
                {!i && <ArrowLeft />}
                {next?.name ?? "部品一覧"}
                {!!i && <ArrowRight />}
              </a>
            )
          })}
        </div>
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
        <a data-guide className="underline underline-offset-4" href="?part=start">
          インストール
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
