import { usePageNavigation } from "./guide/usePageNavigation"
import { AnswerSession, answerKey } from "./doc/Answers"
import { ReaderFrame } from "./components/ReaderFrame"
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { TooltipProvider } from "@/components/ui/tooltip"
import { CommandPalette } from "./components/CommandPalette"
import { CopyMenu } from "./components/CopyMenu"
import { SectionMenu } from "./components/SectionMenu"
import { SkipLinks, TopBar, PageNav } from "./components/Shell"
import { type Loaded } from "./lib/model"
import { SpecProvider, useSpecData } from "./lib/store"
import { outline } from "./lib/doc"
import { inToc } from "@shinaps/devview-schema"
import { Doc } from "./doc/Doc"

function Shell() {
  const data = useSpecData()
  const { model } = data
  const heads = useMemo(() => outline(model), [model])
  const links = usePageNavigation(heads)
  const navigation = model.pages.length > 1 || heads.filter(inToc).length > 1
  const [palette, setPalette] = useState(false)
  // 検索を開く前にフォーカスのあった所。Esc で閉じたらそこへ戻す(開いた後では、フォーカスはもう検索の入力欄に移っている)
  const opener = useRef<Element | null>(null)
  const openPalette = () => {
    opener.current = document.activeElement
    setPalette(true)
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || links.search) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPalette((o) => {
          if (!o) opener.current = document.activeElement
          return !o
        })
      }
    }
    addEventListener("keydown", on)
    return () => removeEventListener("keydown", on)
  }, [links.search])

  return (
    <AnswerSession key={JSON.stringify([answerKey(data), model.spec.feature.id, model.spec.questions])}>
      <div onClick={links.onClick} className={"flex h-full flex-col print:block print:h-auto" + (links.content ? "" : " max-md:h-auto")}>
        <SkipLinks />
        <ReaderFrame
          nav={links.nav || (navigation && !links.content ? <PageNav heads={heads} /> : null)}
          toolbar={<TopBar onSearch={openPalette} navigation={links.navigation} search={links.field} example={links.example} />}
        >
          <CopyMenu>
            <SectionMenu>
              {/* 印刷では本文を内側の箱でスクロールさせず、ページの流れに戻す(箱の中のままだと、見えている1画面分だけが1ページに刷られる) */}
              <main
                ref={links.main}
                tabIndex={links.content ? -1 : undefined}
                onScrollEnd={links.onScrollEnd}
                className={"min-h-0 min-w-0 flex-1 overflow-auto print:overflow-visible" + (links.content ? " outline-none" : " max-md:overflow-visible")}
              >
                <Doc heads={heads}>{links.content}</Doc>
              </main>
            </SectionMenu>
          </CopyMenu>
        </ReaderFrame>
        <CommandPalette open={palette} onOpenChange={setPalette} returnTo={opener} />
      </div>
    </AnswerSession>
  )
}

/** 描画の失敗で画面が真っ白(ダークでは真っ暗)にならないよう、何が起きたかと戻り方を出す */
class Crash extends Component<{ children: ReactNode; reset: unknown }, { error: Error | null; reset: unknown }> {
  state = { error: null as Error | null, reset: this.props.reset }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  // 文書が更新されたら(serve で直して保存したなど)、もう一度描いてみる
  static getDerivedStateFromProps(props: { reset: unknown }, state: { reset: unknown }) {
    return props.reset !== state.reset ? { error: null, reset: props.reset } : null
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="grid h-full place-content-center justify-items-start gap-3 p-8 text-sm">
        <p className="text-base font-semibold">表示できませんでした</p>
        <code className="max-w-[60ch] text-xs wrap-anywhere text-muted-foreground">{error.message}</code>
        <button type="button" className="cursor-pointer text-primary underline underline-offset-4" onClick={() => this.setState({ error: null })}>
          もう一度表示する
        </button>
      </div>
    )
  }
}

/** 境界はデータの内側に置く。描画が落ちても、読み込み済みの文書と serve の接続は捨てない */
function Guarded() {
  const { model, specs, source, failed, retry } = useSpecData()
  return (
    <Crash reset={model}>
      {failed && (
        <div role="alert" className="flex flex-wrap justify-center gap-3 bg-panel p-3 text-sm">
          文書を読み込めませんでした。
          <button type="button" className="underline underline-offset-4" onClick={retry}>
            再読み込み
          </button>
        </div>
      )}
      {source === "api" && !specs.length ? (
        <main className="grid h-full place-content-center gap-2 p-6 text-center">
          {!failed && (
            <>
              <h1 className="font-semibold">文書がありません</h1>
              <p className="text-sm text-muted-foreground">指定した場所に文書を保存すると、自動で表示されます。</p>
            </>
          )}
        </main>
      ) : (
        <Shell />
      )}
    </Crash>
  )
}

export function App({ initial }: { initial: Loaded }) {
  return (
    <SpecProvider initial={initial}>
      <TooltipProvider>
        <Guarded />
      </TooltipProvider>
    </SpecProvider>
  )
}
