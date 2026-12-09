import { Component, useEffect, useState, type ReactNode } from "react"
import { useDefaultLayout, usePanelRef } from "react-resizable-panels"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn, isTyping } from "@/lib/utils"
import { CommandPalette } from "./components/CommandPalette"
import { CopyMenu } from "./components/CopyMenu"
import { Inspector } from "./components/Inspector"
import { Sidebar } from "./components/Shell"
import { VIEW_META } from "./components/parts"
import { CODE_PREFIX, viewsFor, type Loaded } from "./lib/model"
import { useMinWidth } from "./lib/breakpoints"
import { storage } from "./lib/storage"
import { SpecProvider, useSpecData, useUI } from "./lib/store"
import { Api } from "./views/Api"
import { Data } from "./views/Data"
import { Doc } from "./views/Doc"
import { Impacts } from "./views/Impacts"
import { Overview } from "./views/Overview"
import { Review } from "./views/Review"
import { Stories } from "./views/Stories"

const PAGES = { doc: Doc, overview: Overview, impacts: Impacts, stories: Stories, api: Api, data: Data, review: Review }

function Shell() {
  const { view, setView, inspector, selected, select } = useUI()
  const { model } = useSpecData()
  const showSide = inspector && selected !== null
  const [palette, setPalette] = useState(false)
  const wide = useMinWidth("xl")
  // #review や #api で開いても、中身のないビューなら先頭のビュー(文書か概要)を出す
  const views = viewsFor(model.spec)
  const Page = PAGES[views.includes(view) ? view : views[0]]

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const typing = isTyping(e)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPalette((o) => !o)
        return
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const v = viewsFor(model.spec).find((x) => VIEW_META[x].key === e.key)
      if (v) setView(v)
      if (e.key === "Escape" && !palette) select(null)
    }
    addEventListener("keydown", on)
    return () => removeEventListener("keydown", on)
  }, [setView, select, palette, model.spec])

  const main = (
    <main className={wide ? "h-full overflow-auto" : "overflow-auto"} key={view}>
      <Page />
    </main>
  )
  return (
    <div className="grid h-full grid-cols-[236px_minmax(0,1fr)] max-md:h-auto max-md:grid-cols-[minmax(0,1fr)]">
      <Sidebar onSearch={() => setPalette(true)} />
      <div className="flex h-full flex-col overflow-hidden max-md:h-auto max-md:overflow-visible">
        <CopyMenu>
          {wide ? (
            <Split main={main} open={showSide} />
          ) : (
            <div className="flex-1 overflow-auto">
              {main}
              {showSide && (
                <aside className="border-t border-line bg-side" aria-label="インスペクタ">
                  <Inspector />
                </aside>
              )}
            </div>
          )}
        </CopyMenu>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  )
}

const CODE_WIDTH = 640

/**
 * 本文とインスペクタの分割。幅は localStorage に残す。
 * インスペクタは閉じても外さず幅0に畳み、開閉で幅をなめらかに変える(本文を作り直さないので、スクロール位置や図の表示も保たれる)。
 */
function Split({ main, open }: { main: ReactNode; open: boolean }) {
  const layout = useDefaultLayout({ id: "devview:split", storage })
  const panel = usePanelRef()
  const { selected } = useUI()
  // 閉じる動きの間は、直前に出していた要素をそのまま見せる
  const [last, setLast] = useState(selected)
  if (selected !== null && selected !== last) setLast(selected)
  // 最初の表示で保存済みの幅から畳むときは動かさない
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const p = panel.current
    if (p) {
      if (open && p.isCollapsed()) p.expand()
      if (!open && !p.isCollapsed()) p.collapse()
    }
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [open, panel])
  // コードは要素の詳細より横に長いので、開くときだけ広げる(利用者が広げた幅は狭めない)
  const showsCode = open && selected?.startsWith(CODE_PREFIX)
  useEffect(() => {
    const p = panel.current
    if (showsCode && p && p.getSize().inPixels < CODE_WIDTH) p.resize(CODE_WIDTH)
  }, [showsCode, panel])
  return (
    <ResizablePanelGroup
      className={cn(
        "min-h-0 flex-1",
        // 開閉のときだけ幅を動かす。つまみを引いている間は指に追従させる
        ready && "*:data-panel:transition-[flex-grow] *:data-panel:duration-(--duration-panel) *:data-panel:ease-(--ease-out-soft) motion-reduce:*:data-panel:transition-none has-data-[separator=active]:*:data-panel:transition-none",
      )}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      <ResizablePanel id="main" className="h-full">
        {main}
      </ResizablePanel>
      <ResizableHandle aria-label="インスペクタの幅を変える" className={cn(!open && "pointer-events-none opacity-0")} />
      <ResizablePanel id="inspector" panelRef={panel} collapsible collapsedSize={0} defaultSize="320px" minSize="260px" maxSize="65%" className="h-full bg-side">
        {/* 畳む途中で中身が折り返して崩れないよう、最小幅のまま切り取って見せる */}
        <aside
          className={cn("h-full min-w-[260px] overflow-auto transition-opacity duration-(--duration-panel) motion-reduce:transition-none", !open && "opacity-0")}
          aria-label="インスペクタ"
          inert={!open}
        >
          <Inspector shown={open ? selected : last} />
        </aside>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

/** 描画の失敗で画面が真っ白(ダークでは真っ暗)にならないよう、何が起きたかと戻り方を出す */
class Crash extends Component<{ children: ReactNode; reset: unknown }, { error: Error | null; reset: unknown }> {
  state = { error: null as Error | null, reset: this.props.reset }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  // スペックが更新されたら(serve で直して保存したなど)、もう一度描いてみる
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

/** 境界はデータの内側に置く。描画が落ちても、読み込み済みのスペックと serve の接続は捨てない */
function Guarded() {
  const { model } = useSpecData()
  return (
    <Crash reset={model}>
      <Shell />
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
