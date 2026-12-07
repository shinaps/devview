import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable"
import { useEffect, useState } from "react"
import { CommandPalette } from "./components/CommandPalette"
import { Inspector } from "./components/Inspector"
import { Sidebar, Topbar } from "./components/Shell"
import { VIEW_META } from "./components/ui"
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
          <Resizable className="flex min-h-0 flex-1" autoSaveId="specview:split">
            <ResizablePanel id="main" className="h-full overflow-auto">
              {main}
            </ResizablePanel>
            <ResizableHandle
              className="relative w-px flex-none cursor-col-resize bg-line after:absolute after:inset-y-0 after:-inset-x-1 after:content-[''] hover:bg-accent data-dragging:bg-accent"
              aria-label="インスペクタの幅を変える"
            />
            <ResizablePanel id="inspector" defaultSize="300px" minSize="260px" maxSize="520px" className="h-full overflow-auto bg-side">
              <Inspector />
            </ResizablePanel>
          </Resizable>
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

export function App({ initial }: { initial: Loaded }) {
  return (
    <SpecProvider initial={initial}>
      <Shell />
    </SpecProvider>
  )
}
