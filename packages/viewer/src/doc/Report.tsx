import type { DrawReport } from "@shinaps/devview-schema"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { TooltipProvider } from "@/components/ui/tooltip"
import { fromRaw } from "@/lib/load"
import { COLUMN_REM } from "@/lib/measure"
import { SpecProvider } from "@/lib/store"
import { Block } from "./Doc"

declare global {
  interface Window {
    __devviewBatch?: boolean
    __devviewReport?: DrawReport
  }
}

// バッチは同じタブを使い、本文と同じ部品だけを出す。前回のホバーや計測値を持ち越さない。
export function mountReport() {
  const host = document.getElementById("root")!
  const root = createRoot(host)
  const initial = fromRaw({ feature: { id: "report", title: "Report" } }, "embedded")
  let serial = 0
  window.__devviewReport = async ({ title, dark, blocks }) => {
    document.documentElement.dataset.theme = dark ? "dark" : "light"
    flushSync(() =>
      root.render(
        <SpecProvider initial={initial}>
          <TooltipProvider>
            <main
              key={++serial}
              inert
              className="flow-root bg-bg px-6 pt-6 text-base leading-[1.8] text-ink [overflow-wrap:anywhere] [&_[data-capture-hide]]:hidden [&_[data-part-tools]]:hidden"
              style={{ width: `calc(${COLUMN_REM}rem + 3rem)` }}
            >
              <h1 className="text-xl font-semibold tracking-[-0.02em]">{title}</h1>
              {blocks.map((block, i) => (
                <Block key={i} block={block} />
              ))}
            </main>
          </TooltipProvider>
        </SpecProvider>,
      ),
    )
    const box = host.querySelector("main")
    if (!box) throw new Error("レポートの描画に失敗しました")
    // フォント確定後に ResizeObserver がカードの段組みとグラフの幅を反映する。
    await document.fonts.ready
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    if (!box.isConnected || box.children.length !== blocks.length + 1) throw new Error("レポートの描画に失敗しました")
    // 数値が隣のカードに重なってもページ全体の幅は変わらない。各カードの縮小後の幅で判定する。
    if ([...box.querySelectorAll("[data-stat-value]")].some((el) => el.scrollWidth > el.clientWidth))
      throw new Error("指標の値がカードに収まりません。単位を変えるか桁数を減らしてください")
    if (box.scrollWidth > box.clientWidth) throw new Error("画像の幅に収まりません。ラベルを短くしてください")
    return { width: box.offsetWidth, height: box.offsetHeight }
  }
}
