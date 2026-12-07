import * as React from "react"
import { cn } from "@/lib/utils"

// shadcn/ui に Listbox はないので、同じ書き方で足した単一選択のリストボックス。
// 選択はフォーカスに追従する(矢印・Home/End・PageUp/PageDown・頭文字で移動して選ぶ)。
// フォーカスは選択中の行だけが受ける(ロービングタブインデックス)。

type Ctx = { value: string | null; select: (v: string) => void }
const ListboxContext = React.createContext<Ctx | null>(null)

function Listbox({
  value,
  onValueChange,
  className,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<"div">, "onChange"> & { value: string | null; onValueChange: (value: string) => void }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const typed = React.useRef({ text: "", at: 0 })
  const ctx = React.useMemo(() => ({ value, select: onValueChange }), [value, onValueChange])

  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])') ?? [])]
    if (!items.length) return
    const cur = items.findIndex((el) => el === document.activeElement)
    let next = -1
    if (e.key === "ArrowDown") next = Math.min(cur + 1, items.length - 1)
    else if (e.key === "ArrowUp") next = Math.max(cur - 1, 0)
    else if (e.key === "Home") next = 0
    else if (e.key === "End") next = items.length - 1
    else if (e.key === "PageDown") next = Math.min(cur + 10, items.length - 1)
    else if (e.key === "PageUp") next = Math.max(cur - 10, 0)
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== " ") {
      const t = typed.current
      t.text = e.timeStamp - t.at > 600 ? e.key.toLowerCase() : t.text + e.key.toLowerCase()
      t.at = e.timeStamp
      const order = [...items.slice(cur + 1), ...items.slice(0, cur + 1)]
      const hit = order.find((el) => (el.dataset.label ?? el.textContent ?? "").trim().toLowerCase().startsWith(t.text))
      next = hit ? items.indexOf(hit) : -1
    }
    if (next < 0) return
    e.preventDefault()
    items[next].focus()
    const v = items[next].dataset.value
    if (v !== undefined) onValueChange(v)
  }

  return (
    <ListboxContext.Provider value={ctx}>
      <div
        ref={ref}
        role="listbox"
        data-slot="listbox"
        className={cn("outline-none", className)}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          if (!e.defaultPrevented) move(e)
        }}
        {...props}
      />
    </ListboxContext.Provider>
  )
}

function ListboxItem({
  value,
  label,
  className,
  onClick,
  ...props
}: React.ComponentProps<"div"> & { value: string; label?: string }) {
  const ctx = React.useContext(ListboxContext)
  if (!ctx) throw new Error("ListboxItem は Listbox の中で使う")
  const selected = ctx.value === value
  return (
    <div
      role="option"
      data-slot="listbox-item"
      data-value={value}
      data-label={label}
      aria-selected={selected}
      tabIndex={selected || ctx.value === null ? 0 : -1}
      className={cn("cursor-pointer select-none", className)}
      onClick={(e) => {
        onClick?.(e)
        ctx.select(value)
      }}
      {...props}
    />
  )
}

export { Listbox, ListboxItem }
