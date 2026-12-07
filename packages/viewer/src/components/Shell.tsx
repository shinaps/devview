import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover"
import { CircleAlert, CircleCheck, FileText, Moon, PanelRight, Radio, Search, Sun, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { VIEWS } from "../lib/model"
import { useSpec } from "../lib/store"
import { IconButton, Kbd, VIEW_META } from "./ui"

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
    <aside className="sidebar">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          <svg viewBox="0 0 16 16">
            <rect x="2" y="3" width="5" height="4" rx="1.2" />
            <rect x="9" y="9" width="5" height="4" rx="1.2" />
            <path d="M7 5h2.5a1.5 1.5 0 0 1 1.5 1.5V9" />
          </svg>
        </span>
        <span className="brand-name">Spec Viewer</span>
      </div>
      <button type="button" className="search" onClick={onSearch}>
        <Search size={14} aria-hidden="true" />
        <span>検索・移動</span>
        <Kbd>{mac ? "⌘" : "Ctrl"} K</Kbd>
      </button>

      <div className="side-label">スペック</div>
      <div className="side-list spec-list">
        {specs.map((x) => (
          <button key={x.id} type="button" className="side-item" aria-current={x.id === currentId ? "true" : undefined} onClick={() => openSpec(x.id)}>
            <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
            <span className="truncate">{x.id}</span>
            {x.errors > 0 && <span className="side-badge" data-tone="error">{x.errors}</span>}
          </button>
        ))}
      </div>

      <div className="side-label">ビュー</div>
      <nav className="side-list" aria-label="ビュー">
        {VIEWS.map((v) => {
          const M = VIEW_META[v]
          return (
            <a
              key={v}
              href={`#${v}`}
              className="side-item"
              aria-current={view === v ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault()
                setView(v)
              }}
            >
              <M.icon size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{M.label}</span>
              {counts[v] !== undefined && <span className="side-count">{counts[v]}</span>}
            </a>
          )
        })}
      </nav>

    </aside>
  )
}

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
  const { model, validation, live, source, inspector, setInspector, go } = useSpec()
  const [theme, setTheme] = useTheme()
  const f = model.spec.feature
  const errs = validation.errors.length
  const warns = validation.warnings.length
  const tone = errs ? "error" : warns ? "warn" : "ok"
  const StatusIcon = errs ? CircleAlert : warns ? TriangleAlert : CircleCheck
  return (
    <header className="topbar">
      <div className="crumbs">
        <span className="muted">docs/design</span>
        <span className="sep">/</span>
        <span className="truncate">{f.id}.json</span>
      </div>
      <div className="topbar-tools">
        {source === "api" && (
          <span className="live" data-on={live || undefined}>
            <Radio size={13} aria-hidden="true" />
            {live ? "ライブ" : "切断"}
          </span>
        )}
        <Popover>
          <PopoverTrigger render={<button type="button" className="status-btn" data-tone={tone} />}>
            <StatusIcon size={14} aria-hidden="true" />
            {errs ? `エラー ${errs}` : warns ? `注意 ${warns}` : "検証OK"}
          </PopoverTrigger>
          <PopoverContent className="popover" sideOffset={6} align="end" aria-label="検証結果">
            <div className="popover-head">検証結果</div>
            {!errs && !warns && <p className="muted small">スキーマと参照に問題はありません。</p>}
            {[...validation.errors.map((x) => ({ ...x, tone: "error" })), ...validation.warnings.map((x) => ({ ...x, tone: "warn" }))].map((x, i) => {
              const id = pathToId(model.spec, x.path)
              return (
                <button key={i} type="button" className="issue" data-tone={x.tone} onClick={() => id && go(id)} disabled={!id}>
                  {x.tone === "error" ? <CircleAlert size={14} /> : <TriangleAlert size={14} />}
                  <span>
                    {x.message}
                    <span className="mono faint"> {x.path}</span>
                  </span>
                </button>
              )
            })}
          </PopoverContent>
        </Popover>
        <IconButton label={theme === "dark" ? "ライトにする" : "ダークにする"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </IconButton>
        <IconButton label={inspector ? "インスペクタを閉じる" : "インスペクタを開く"} shortcut="]" onClick={() => setInspector(!inspector)} pressed={inspector}>
          <PanelRight size={15} />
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
