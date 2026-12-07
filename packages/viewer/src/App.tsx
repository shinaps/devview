import { useEffect, useState, type ReactNode } from "react"
import { useDefaultLayout } from "react-resizable-panels"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { TooltipProvider } from "@/components/ui/tooltip"
import { CommandPalette } from "./components/CommandPalette"
import { Inspector } from "./components/Inspector"
import { Sidebar, Topbar } from "./components/Shell"
import { VIEW_META } from "./components/parts"
import { VIEWS, type Loaded } from "./lib/model"
import { SpecProvider, useSpec } from "./lib/store"
import { Api } from "./views/Api"
import { Data } from "./views/Data"
import { Flows } from "./views/Flows"
import { Overview } from "./views/Overview"
import { Stories } from "./views/Stories"
import { System } from "./views/System"

const PAGES = { overview: Overview, stories: Stories, flows: Flows, api: Api, data: Data, system: System }

function useWide(px: number) {
  const [wide, setWide] = useState(() => matchMedia(`(min-width: ${px}px)`).matches)
  useEffect(() => {
    const mq = matchMedia(`(min-width: ${px}px)`)
    const on = () => setWide(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [px])
  return wide
}

function Shell() {
  const { view, setView, inspector, selected, select } = useSpec()
  const showSide = inspector && selected !== null
  const [palette, setPalette] = useState(false)
  const wide = useWide(1100)
  const Page = PAGES[view]

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t.closest("input, textarea, [contenteditable]")
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPalette((o) => !o)
        return
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const v = VIEWS.find((x) => VIEW_META[x].key === e.key)
      if (v) setView(v)
      if (e.key === "Escape" && !palette) select(null)
    }
    addEventListener("keydown", on)
    return () => removeEventListener("keydown", on)
  }, [setView, select, palette])

  const split = wide && showSide
  const main = (
    <main className={split ? "h-full overflow-auto" : "overflow-auto"} key={view}>
      <Page />
    </main>
  )
  return (
    <div className="grid h-full grid-cols-[236px_minmax(0,1fr)] max-md:h-auto max-md:grid-cols-[minmax(0,1fr)]">
      <Sidebar onSearch={() => setPalette(true)} />
      <div className="flex h-full flex-col overflow-hidden max-md:h-auto max-md:overflow-visible">
        <Topbar />
        {split ? (
          <Split main={main} />
        ) : (
          <div className="flex-1 overflow-auto">
            {main}
            {showSide && (
              <aside className="border-t border-line bg-side">
                <Inspector />
              </aside>
            )}
          </div>
        )}
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  )
}

/** 本文とインスペクタの分割。幅は localStorage に残す。 */
function Split({ main }: { main: ReactNode }) {
  const layout = useDefaultLayout({ id: "specview:split", storage: localStorage })
  return (
    <ResizablePanelGroup className="min-h-0 flex-1" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
      <ResizablePanel id="main" className="h-full">
        {main}
      </ResizablePanel>
      <ResizableHandle aria-label="インスペクタの幅を変える" />
      <ResizablePanel id="inspector" defaultSize="300px" minSize="260px" maxSize="520px" className="h-full bg-side">
        <Inspector />
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

export function App({ initial }: { initial: Loaded }) {
  return (
    <SpecProvider initial={initial}>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </SpecProvider>
  )
}
