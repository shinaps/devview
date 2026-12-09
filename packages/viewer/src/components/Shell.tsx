import { CircleAlert, CircleCheck, FileText, Moon, Search, Sun, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { storage } from "../lib/storage"
import { useMinWidth } from "../lib/breakpoints"
import { viewsFor } from "../lib/model"
import { useIssues, useSpecData, useUI } from "../lib/store"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { IconButton, VIEW_META } from "./parts"

const sideItemClass =
  "box-border flex h-8 flex-none cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-hover hover:text-ink aria-[current]:bg-active aria-[current]:text-ink"

const sideHeadClass = "px-2.5 pt-1 pb-0.5 text-2xs font-medium text-faint"

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { model, specs, currentId, openSpec } = useSpecData()
  const { view, setView } = useUI()
  const s = model.spec
  const counts: Record<string, number | undefined> = {
    overview: s.components.length,
    stories: s.stories.length || s.flows.length,
    api: s.endpoints.length,
    data: s.data.tables.length + s.data.buckets.length,
    review: s.review?.focus.length,
  }
  const mac = isMac()
  const views = viewsFor(s)
  const groups = [...new Set(views.map((v) => VIEW_META[v].group))].map((g) => [g, views.filter((v) => VIEW_META[v].group === g)] as const)
  return (
    <aside className="flex flex-col overflow-y-auto border-r border-line bg-side px-2.5 py-3 max-md:sticky max-md:top-0 max-md:z-10 max-md:flex-row max-md:items-center max-md:gap-1.5 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:px-2.5 max-md:py-1.5">
      <div className="flex items-center gap-2.25 px-2.5 pt-1 pb-4 font-semibold tracking-[-0.01em] max-md:p-0 max-md:pr-1">
        <span
          className="grid size-5.5 flex-none place-items-center rounded-md bg-linear-to-b from-[color-mix(in_srgb,var(--color-primary)_88%,white)] to-primary shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]"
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
      <Button
        variant="outline"
        className="mb-4 justify-start gap-2 px-2.5 text-sm font-normal text-faint hover:text-muted-foreground max-md:mb-0 max-md:w-8 max-md:flex-none max-md:justify-center max-md:p-0"
        aria-label="検索"
        onClick={onSearch}
      >
        <Search size={14} aria-hidden="true" />
        <span className="max-md:hidden">検索</span>
        <Kbd className="ml-auto max-md:hidden">{mac ? "⌘" : "Ctrl"} K</Kbd>
      </Button>

      {/* 複数のスペックを1つの HTML にまとめたときは、スペックの切り替えとビューの切り替えが並ぶので、見出しで分ける */}
      {specs.length > 1 && (
        <div className="mb-4 flex flex-col gap-1 max-md:hidden">
          <h2 className={sideHeadClass}>スペック</h2>
          {specs.map((x) => (
            <button key={x.id} type="button" className={sideItemClass} aria-current={x.id === currentId ? "true" : undefined} onClick={() => openSpec(x.id)}>
              <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
              {/* 中身がわかるよう題名を出す。ID(イシュー番号など)はホバーで見られる */}
              <span className="min-w-0 truncate" title={x.id}>
                {x.title || x.id}
              </span>
              {x.errors > 0 && (
                <Badge variant="destructive" className="ml-auto rounded-full tabular-nums">
                  {x.errors}
                </Badge>
              )}
            </button>
          ))}
        </div>
      )}

      <nav className="flex flex-col gap-4 max-md:flex-row max-md:gap-1.5" aria-label="ビュー">
        {groups.map(([g, vs], gi) => (
          // 設計と実装のビューは、見出しと間隔で別のまとまりに見せる(狭い幅では区切り線)
          <div key={g} className={cn("flex flex-col gap-1 max-md:flex-row", gi > 0 && "max-md:border-l max-md:border-line max-md:pl-1.5")}>
            {(groups.length > 1 || specs.length > 1) && <h2 className={cn(sideHeadClass, "max-md:hidden")}>{groups.length > 1 ? g : "選んだスペックの中身"}</h2>}
            {vs.map((v) => {
              const M = VIEW_META[v]
              return (
                <a
                  key={v}
                  href={`#${v}`}
                  className={sideItemClass}
                  aria-current={(views.includes(view) ? view : "overview") === v ? "page" : undefined}
                  aria-label={M.label}
                  onClick={(e) => {
                    e.preventDefault()
                    setView(v)
                  }}
                >
                  <M.icon size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span className="max-md:hidden">{M.label}</span>
                  {counts[v] !== undefined && <span className="ml-auto text-xs text-faint tabular-nums max-md:hidden">{counts[v]}</span>}
                </a>
              )
            })}
          </div>
        ))}
      </nav>
      <Controls />
    </aside>
  )
}

const TONE_ICON = { ok: "text-new", warn: "text-mod", error: "text-err" }

/** テーマ。保存するのは切り替えたときだけで、未設定なら OS の設定に従う */
function useTheme() {
  const system = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const t = document.documentElement.dataset.theme
    return t === "light" || t === "dark" ? t : system()
  })
  useEffect(() => {
    if (document.documentElement.dataset.theme) return
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const on = () => !document.documentElement.dataset.theme && setTheme(system())
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    try {
      storage.setItem("specview:theme", next)
    } catch {
      /* 保存できなくても表示は続ける */
    }
    setTheme(next)
  }
  return [theme, toggle] as const
}

function isMac() {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform || nav.userAgent)
}

function ThemeButton({ side }: { side: "top" | "bottom" }) {
  const [theme, toggle] = useTheme()
  return (
    <IconButton label={theme === "dark" ? "ライトにする" : "ダークにする"} onClick={toggle} side={side}>
      {theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
    </IconButton>
  )
}

function ValidationButton({ side }: { side: "top" | "bottom" }) {
  const { validation } = useSpecData()
  const { go } = useUI()
  const issues = useIssues()
  const errs = validation.errors.length
  const warns = validation.warnings.length
  const tone = errs ? "error" : warns ? "warn" : "ok"
  const StatusIcon = errs ? CircleAlert : warns ? TriangleAlert : CircleCheck
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" aria-label="検証結果" />}>
        <StatusIcon size={14} aria-hidden="true" className={TONE_ICON[tone]} />
        {errs || warns ? <span className="tabular-nums">{errs || warns}</span> : null}
      </PopoverTrigger>
      <PopoverContent className="w-95 max-w-[calc(100vw-24px)]" side={side} align={side === "top" ? "start" : "end"}>
        <PopoverHeader>
          <PopoverTitle>検証結果</PopoverTitle>
        </PopoverHeader>
        {issues.length === 0 && <p className="mx-2 mt-1 mb-2 text-xs text-muted-foreground">スキーマと参照に問題はありません。</p>}
        <ScrollArea className="min-h-0 *:data-[slot=scroll-area-viewport]:max-h-90">
          {issues.map((x) => (
            <button
              key={x.key}
              type="button"
              className="flex w-full items-start gap-2 rounded-md px-2 py-1.75 text-left text-sm enabled:cursor-pointer enabled:hover:bg-hover"
              onClick={() => x.id && go(x.id)}
              disabled={!x.id}
            >
              {x.tone === "error" ? <CircleAlert size={14} aria-hidden="true" className="mt-0.75 flex-none text-err" /> : <TriangleAlert size={14} aria-hidden="true" className="mt-0.75 flex-none text-mod" />}
              <span className="min-w-0">
                {x.message} <code className="break-all text-muted-foreground">{x.path}</code>
              </span>
            </button>
          ))}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}

/** 検証・テーマ・接続状態。広い画面ではサイドバーの下端、狭い画面では上のバーの右端に置く */
function Controls() {
  const { live, source } = useSpecData()
  const wide = useMinWidth("md")
  const side = wide ? "top" : "bottom"
  return (
    <div className="flex flex-none items-center gap-1 pt-3 max-md:ml-auto max-md:pt-0 md:mt-auto md:px-1">
      <ValidationButton side={side} />
      <ThemeButton side={side} />
      {source === "api" && (
        <span
          className={cn("mx-2.5 size-2 rounded-full md:ml-auto", live ? "bg-new shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-new)_22%,transparent)]" : "bg-faint")}
          title={live ? "保存すると自動で更新されます" : "serve との接続が切れています"}
          role="status"
          aria-label={live ? "接続中" : "切断"}
        />
      )}
    </div>
  )
}
