import { Check, Copy, Link, MessageSquareText, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel } from "@/components/ui/context-menu"
import { copyText } from "../lib/clipboard"
import { copyTarget, type CopyItem as CopyItemData, type CopyTarget } from "../lib/copy"
import { shareUrl } from "../lib/nav"
import { useSpecData, useUI } from "../lib/store"

/**
 * 要素(行・カード・図の部品)とコードの場所を右クリックすると、名前や会話の書き出しをコピーできるメニューを出す。
 * 要素は data-ref で見分ける。data-ref は移るときの行き先にも使うので、同じ要素を別の所(参照のチップなど)でも出すときや
 * コードの場所には data-copy を付ける(中身は要素ID・レビューの注目点のID・コードの場所のキー)。
 * どちらでもない所や、文字を選んでいるときは何もせず、ブラウザのメニューのままにする(選んだ文字のコピーやリンクのメニューを邪魔しない)。
 */
export function CopyMenu({ children }: { children: ReactNode }) {
  const { model } = useSpecData()
  const { reader } = useUI()
  const [menu, setMenu] = useState<{ target: CopyTarget; at: { x: number; y: number } }>()
  const [open, setOpen] = useState(false)
  return (
    <div
      className="contents"
      onContextMenu={(e) => {
        // その場の図の中は、その図の中身で引く内側のメニュー(InlineFigure)が先に出している。外の文書のデータで同じ ID を引いて重ねて出さない
        if (e.defaultPrevented || (e.target as Element).closest("input, textarea, [contenteditable]")) return
        const el = (e.target as HTMLElement).closest<HTMLElement>("[data-copy], [data-ref]")
        const key = el?.dataset.copy ?? el?.dataset.ref
        const found = key ? copyTarget(model, key) : undefined
        if (!found || getSelection()?.toString().trim()) return
        // 移れる要素(要素ID・実装レビューの注目点)には、その要素へのリンクも添える(相手も開ける所で開いているときだけ)。コードの場所は移り先にならない
        // 要素を置いたページが別なら、そのページを開く URL にする
        const url = key && (model.refs.has(key) || model.spec.review?.focus.some((f) => f.id === key)) ? shareUrl(key, model.placements.get(key), reader) : undefined
        const target = url ? { ...found, items: [...found.items, { label: "この要素へのリンクをコピー", text: url, link: true }] } : found
        e.preventDefault()
        setMenu({ target, at: { x: e.clientX, y: e.clientY } })
        setOpen(true)
      }}
    >
      {children}
      {menu && (
        <ContextMenu open={open} onOpenChange={setOpen}>
          <ContextMenuContent at={menu.at}>
            <ContextMenuGroup>
              <ContextMenuLabel className="max-w-80">{menu.target.title}</ContextMenuLabel>
              {menu.target.items.map((it) => (
                <CopyItem key={`${menu.target.title}:${it.label}`} {...it} onDone={() => setOpen(false)} />
              ))}
            </ContextMenuGroup>
          </ContextMenuContent>
        </ContextMenu>
      )}
    </div>
  )
}

/** コピーできたか(できなかったか)を、閉じる前に一瞬だけ項目の中で知らせる */
function CopyItem({ label, text, chat, link, onDone }: CopyItemData & { onDone: () => void }) {
  const [result, setResult] = useState<"ok" | "ng">()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const Icon = result === "ok" ? Check : result === "ng" ? X : chat ? MessageSquareText : link ? Link : Copy
  return (
    <ContextMenuItem
      closeOnClick={false}
      data-copy-link={link ? "" : undefined}
      onClick={() => {
        void copyText(text).then((ok) => {
          setResult(ok ? "ok" : "ng")
          timer.current = setTimeout(onDone, ok ? 450 : 1200)
        })
      }}
    >
      <Icon className={result === "ok" ? "text-new" : result === "ng" ? "text-err" : "text-muted-foreground"} aria-hidden="true" />
      {result === "ok" ? "コピーしました" : result === "ng" ? "コピーできませんでした" : label}
    </ContextMenuItem>
  )
}
