import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover"
import { CircleAlert, CircleCheck, ExternalLink, FileText, Moon, Search, Sun, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { VIEWS } from "../lib/model"
import { useSpec } from "../lib/store"
import { cn, IconButton, Kbd, VIEW_META } from "./ui"

const sideItemClass =
  "box-border flex h-7.5 flex-none cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13.5px] font-medium text-muted hover:bg-hover hover:text-ink aria-[current]:bg-active aria-[current]:text-ink"

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { model, view, setView, specs, currentId, openSpec } = useSpec()
  const s = model.spec
  const counts: Record<string, number | undefined> = {
    overview: s.components.length,
    stories: s.stories.length,
    flows: s.flows.length,
    api: s.endpoints.length,
    data: s.data.tables.length + s.data.buckets.length,
  }
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <aside className="flex flex-col overflow-y-auto border-r border-line bg-side px-2 py-2.5 max-md:sticky max-md:top-0 max-md:z-10 max-md:flex-row max-md:items-center max-md:gap-1.5 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:px-2.5 max-md:py-1.5">
      <div className="flex items-center gap-2.25 px-2 pt-1 pb-3 font-semibold tracking-[-0.01em] max-md:p-0 max-md:pr-1">
        <span
          className="grid size-5.5 flex-none place-items-center rounded-md bg-linear-to-b from-[color-mix(in_srgb,var(--color-accent)_88%,white)] to-accent shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]"
          aria-hidden="true"
        >
          <svg viewBox="0 0 16 16" className="size-3.5 fill-none stroke-white stroke-[1.6] [stroke-linecap:round]">
            <rect x="2" y="3" width="5" height="4" rx="1.2" />
            <rect x="9" y="9" width="5" height="4" rx="1.2" />
            <path d="M7 5h2.5a1.5 1.5 0 0 1 1.5 1.5V9" />
          </svg>
        </span>
        <span className="max-md:hidden">Spec Viewer</span>
      </div>
      <button
        type="button"
        className="mb-3.5 flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2 text-md text-faint shadow-xs hover:border-line-2 hover:text-muted max-md:mb-0 max-md:w-8 max-md:flex-none max-md:justify-center max-md:p-0"
        onClick={onSearch}
      >
        <Search size={14} aria-hidden="true" />
        <span className="max-md:hidden">検索</span>
        <Kbd className="ml-auto max-md:hidden">{mac ? "⌘" : "Ctrl"} K</Kbd>
      </button>

      {specs.length > 1 && (
        <div className="mb-3 flex flex-col gap-px max-md:hidden">
          {specs.map((x) => (
            <button key={x.id} type="button" className={sideItemClass} aria-current={x.id === currentId ? "true" : undefined} onClick={() => openSpec(x.id)}>
              <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">{x.id}</span>
              {x.errors > 0 && <span className="ml-auto rounded-full bg-err/14 px-1.5 text-3xs text-err">{x.errors}</span>}
            </button>
          ))}
        </div>
      )}

      <nav className="flex flex-col gap-px max-md:flex-row" aria-label="ビュー">
        {VIEWS.map((v) => {
          const M = VIEW_META[v]
          return (
            <a
              key={v}
              href={`#${v}`}
              className={sideItemClass}
              aria-current={view === v ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault()
                setView(v)
              }}
            >
              <M.icon size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{M.label}</span>
              {counts[v] !== undefined && <span className="ml-auto text-xs text-faint tabular-nums max-md:hidden">{counts[v]}</span>}
            </a>
          )
        })}
      </nav>
    </aside>
  )
}

const ticketClass = "-ml-1.5 inline-flex items-center gap-1.25 rounded-sm px-1.5 py-0.5 font-mono text-sm text-muted no-underline"
const TONE_ICON = { ok: "text-new", warn: "text-mod", error: "text-err" }

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const t = document.documentElement.dataset.theme
    if (t === "light" || t === "dark") return t
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem("specview:theme", theme)
    } catch {
      /* 保存できなくても表示は続ける */
    }
  }, [theme])
  return [theme, setTheme] as const
}

export function Topbar() {
  const { model, validation, live, source, go } = useSpec()
  const [theme, setTheme] = useTheme()
  const f = model.spec.feature
  const errs = validation.errors.length
  const warns = validation.warnings.length
  const tone = errs ? "error" : warns ? "warn" : "ok"
  const StatusIcon = errs ? CircleAlert : warns ? TriangleAlert : CircleCheck
  return (
    <header className="flex h-12 flex-none items-center gap-3 border-b border-line pr-3.5 pl-10 text-md max-md:hidden">
      <div className="flex items-center gap-2 overflow-hidden font-medium">
        {f.ticket && (
          <>
            {f.ticket.url ? (
              <a className={cn(ticketClass, "hover:bg-hover hover:text-ink")} href={f.ticket.url} target="_blank" rel="noreferrer">
                {f.ticket.id}
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : (
              <span className={ticketClass}>{f.ticket.id}</span>
            )}
            <span className="text-line-2">/</span>
          </>
        )}
        <span className="truncate">{f.title}</span>
      </div>
      <div className="ml-auto flex items-center gap-1">
        {source === "api" && (
          <span
            className={cn("mx-2.5 size-2 rounded-full", live ? "bg-new shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-new)_22%,transparent)]" : "bg-faint")}
            title={live ? "保存すると自動で更新されます" : "serve との接続が切れています"}
            role="status"
            aria-label={live ? "接続中" : "切断"}
          />
        )}
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-sm text-muted hover:border-line-2 hover:text-ink"
              />
            }
          >
            <StatusIcon size={14} aria-hidden="true" className={TONE_ICON[tone]} />
            {errs || warns ? <span className="tabular-nums">{errs || warns}</span> : null}
          </PopoverTrigger>
          <PopoverContent
            className="z-40 max-h-105 w-95 origin-(--transform-origin) overflow-auto rounded-2xl border border-line bg-raised p-1.5 shadow-pop transition-[opacity,scale] duration-120 data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0"
            sideOffset={6}
            align="end"
            aria-label="検証結果"
          >
            <div className="px-2 py-1.5 text-xs font-medium text-faint">検証結果</div>
            {!errs && !warns && <p className="mx-2 mt-1 mb-2 text-xs text-muted">スキーマと参照に問題はありません。</p>}
            {[...validation.errors.map((x) => ({ ...x, tone: "error" })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" }))].map((x, i) => {
              const id = pathToId(model.spec, x.path)
              return (
                <button
                  key={i}
                  type="button"
                  className="flex w-full items-start gap-2 rounded-md px-2 py-1.75 text-left text-md enabled:cursor-pointer enabled:hover:bg-hover"
                  onClick={() => id && go(id)}
                  disabled={!id}
                >
                  {x.tone === "error" ? <CircleAlert size={14} className="mt-0.5 flex-none text-err" /> : <TriangleAlert size={14} className="mt-0.5 flex-none text-mod" />}
                  <span>
                    {x.message}
                    <span className="font-mono text-[0.89em] break-all text-faint"> {x.path}</span>
                  </span>
                </button>
              )
            })}
          </PopoverContent>
        </Popover>
        <IconButton label={theme === "dark" ? "ライトにする" : "ダークにする"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </IconButton>
      </div>
    </header>
  )
}

/** "components.2" のような検証パスから要素IDを引く */
function pathToId(spec: ReturnType<typeof useSpec>["model"]["spec"], path: string): string | undefined {
  const [key, idx] = path.split(".")
  const i = Number(idx)
  const lists: Record<string, { id: string }[]> = {
    components: spec.components,
    stories: spec.stories,
    flows: spec.flows,
    endpoints: spec.endpoints,
    decisions: spec.decisions,
    questions: spec.questions,
  }
  return lists[key]?.[i]?.id
}
