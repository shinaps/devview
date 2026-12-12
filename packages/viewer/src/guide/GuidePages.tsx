import { splitTitle, type Guide, type GuideItem, type GuideRecipe } from "@shinaps/devview-schema"
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, Copy } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { DocExample } from "@/doc/Doc"
import { copyText } from "@/lib/clipboard"
import { example } from "./examples"
import { review, partURL } from "./links"

const install = "curl -fsSL https://raw.githubusercontent.com/shinaps/devview/main/scripts/setup.sh | bash"
const promptFor = (item: GuideItem) =>
  `DevView の「${item.name}」（${item.key}）を使って、次の内容をブラウザで読める HTML にまとめてください。\n${item.task}。\n資料にない事実や数値は補わず、不明な点を明記してください。`

function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, set] = useState<"idle" | "ok" | "error">("idle")
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => set("idle"), 2300)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-auto max-w-full py-1.5 whitespace-normal"
      onClick={async () => set((await copyText(value)) ? "ok" : "error")}
      aria-live="polite"
    >
      {state === "ok" ? <Check /> : <Copy />}
      {state === "idle" ? label : state === "ok" ? "コピーしました" : "コピーできませんでした"}
    </Button>
  )
}

function Snippet({ text, label }: { text: string; label: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-sm font-medium">
        <span>{label}</span>
        <CopyButton value={text} label="コピー" />
      </div>
      <pre className="max-h-[60vh] overflow-auto bg-soft/50 p-4 font-mono text-sm leading-6" tabIndex={0}>
        <code>{text}</code>
      </pre>
    </div>
  )
}

export function Start() {
  return (
    <div className="max-w-3xl space-y-9 text-base leading-relaxed">
      <div>
        <p className="mb-3 text-sm text-faint">ドキュメント</p>
        <h1 className="text-3xl font-bold tracking-tight">はじめに</h1>
        <p className="mt-4 text-muted-foreground">
          DevView は、設計やレビューの内容を図と文章で伝えるためのツールです。Claude Code や Codex に依頼すると、Markdown と必要なデータから、ブラウザで読める HTML
          ができあがります。
        </p>
      </div>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">1. スキルを入れる</h2>
        <p>
          macOS または Linux で{" "}
          <a className="underline underline-offset-4" href="https://bun.com">
            Bun
          </a>{" "}
          1.4 以上を用意し、ターミナルで実行します。CLI と、文書作成・レビュー用のスキルが入ります。
        </p>
        <Snippet label="ターミナル" text={install} />
      </section>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">2. プロジェクトを開いて依頼する</h2>
        <p>Claude Code または Codex で新しいセッションを開き、次のように伝えます。</p>
        <Snippet label="依頼文" text={"DevView で、このプロジェクトの構成図を作ってください。\n画面から API、データベースまで、何がどこにつながるか見たいです。"} />
        <p>
          部品の名前を伝えると、見せ方を指定できます。
          <a data-guide href="?part=flow" className="underline underline-offset-4">
            手順図
          </a>
          なら処理の順番を、
          <a data-guide href="?part=diff" className="underline underline-offset-4">
            差分
          </a>
          なら変更箇所を示せます。
        </p>
      </section>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">3. HTML を共有する</h2>
        <p>受け取った人はブラウザだけで図を拡大したり、手順を再生したりできます。共有前に、文書に含まれるコードや画像を確認してください。</p>
        <a href={review} className={buttonVariants()}>
          文書の例を開く
          <ArrowUpRight />
        </a>
      </section>
      <section className="space-y-4 border-t border-line pt-7">
        <h2 className="text-xl font-semibold">自分で書く場合</h2>
        <p>
          次の例を <code>example.md</code> として保存します。
        </p>
        <Snippet label="example.md" text={"# リリースの準備\n\n- [x] 変更を確認する\n- [ ] 更新内容を共有する"} />
        <Snippet label="HTML を作る" text="devview publish example.md -o example.html" />
        <p>
          書きながら確認するには <code>devview serve example.md</code> を実行し、表示された URL を開きます。
        </p>
      </section>
    </div>
  )
}

export function Detail({ item, guide }: { item: GuideItem; guide: Guide }) {
  const [code, setCode] = useState(false)
  const { source, reference, selectable } = useMemo(() => example(item), [item])
  const index = guide.items.indexOf(item)
  const prompt = promptFor(item)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-faint">
        <a data-guide href="?" className="hover:text-ink">
          部品一覧
        </a>
        <ChevronRight className="size-3.5" />
        {item.group}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">{item.name}</h1>
        <code className="mt-1 rounded-md bg-soft px-2 py-1 text-sm text-muted-foreground">{item.key}</code>
      </div>
      <p className="mt-3 mb-7 text-base leading-relaxed text-muted-foreground">{item.use}</p>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-soft p-1">
          {["プレビュー", "Markdown"].map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={code === !!i}
              onClick={() => setCode(!!i)}
              className="cursor-pointer rounded-md px-2 py-1.5 sm:px-3 text-sm font-medium text-muted-foreground aria-pressed:bg-panel aria-pressed:text-ink aria-pressed:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
        <CopyButton value={source} label="Markdown をコピー" />
      </div>
      <div hidden={code} className="sm:rounded-xl sm:border sm:border-line sm:bg-panel sm:p-6">
        <DocExample source={source} />
      </div>
      {code && (
        <div className="space-y-4">
          {selectable ? <p className="text-sm text-muted-foreground">切り替えられるすべての例を含みます。</p> : null}
          <pre tabIndex={0} className="max-h-[65vh] overflow-auto rounded-xl border border-line bg-soft/50 p-5 font-mono text-sm leading-6">
            <code>{source}</code>
          </pre>
          <div className="space-y-3 text-sm leading-relaxed">
            <p>
              画像や参照先を含めて試すには、作例一式を展開して <code>devview serve catalog/catalog.md</code> を実行します。
            </p>
            <a className={buttonVariants({ variant: "outline" })} download="devview-catalog.tar.gz" href={"data:application/gzip;base64," + guide.archive}>
              作例一式を保存 (.tar.gz)
            </a>
          </div>
        </div>
      )}
      <section className="mt-9 space-y-3">
        <h2 className="text-xl font-semibold">こんなふうに頼めます</h2>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-soft/65 p-5">
          <p className="min-w-[min(18rem,100%)] flex-1 text-sm leading-6">{prompt}</p>
          <CopyButton label="依頼文をコピー" value={prompt} />
        </div>
      </section>
      <section className="mt-9">
        <h2 className="mb-3 text-xl font-semibold">書き方</h2>
        <DocExample source={item.how} thumbnail />
        {reference && (
          <div className="mt-4">
            <DocExample source={reference} thumbnail />
          </div>
        )}
      </section>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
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
    </>
  )
}

export function RecipePage({ recipe, recipes }: { recipe: GuideRecipe; recipes: GuideRecipe[] }) {
  const { body } = splitTitle(recipe.source)
  return (
    <>
      <div className="mb-6 flex flex-wrap gap-1.5">
        {recipes.map((x) => (
          <a
            data-guide
            key={x.key}
            aria-current={x === recipe ? "page" : undefined}
            href={partURL("recipe-" + x.key)}
            className={buttonVariants({ variant: x === recipe ? "secondary" : "ghost", size: "sm" })}
          >
            {x.title}
          </a>
        ))}
      </div>
      <h1 className="text-3xl font-bold tracking-tight">{recipe.title}</h1>
      <p className="mt-3 mb-5 leading-relaxed text-muted-foreground">{recipe.description}</p>
      <Snippet label="ターミナル" text={"devview recipe " + recipe.key} />
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        <a data-guide className="underline underline-offset-4" href="?part=start">
          インストール
        </a>
        後、プロジェクト内で実行します。Git の HEAD を集計し、一時フォルダに HTML を作ります。
      </p>
      {recipe.key === "layers" && (
        <p className="mt-3 text-sm leading-relaxed">
          実行時の通信を追うなら、
          <a className="underline underline-offset-4" href="?doc=serve">
            保存からブラウザ更新までの手順図
          </a>
          もご覧ください。
        </p>
      )}
      <section className="mt-9 space-y-4 border-t border-line pt-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">DevView 自身での実行例</h2>
          <CopyButton label="Markdown をコピー" value={recipe.source} />
        </div>
        <div className="sm:rounded-xl sm:border sm:border-line sm:bg-panel sm:p-6">
          <DocExample source={body} />
        </div>
      </section>
    </>
  )
}
