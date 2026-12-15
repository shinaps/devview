// 元の文書(publish の書いた HTML)を、React が描く前に覚える。ほかのモジュールより先に動くよう最初に読み込む
import "./lib/original"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { ImageBrightnessProvider } from "./components/ImageBrightness"
import { App } from "./App"
import { captureApi } from "./lib/capture"
import { GuideSite } from "./guide/GuideSite"
import { mountReport } from "./doc/Report"
import { initialSpec } from "./lib/load"
import { highlightInWorker } from "./lib/highlight"
import HighlightWorker from "./lib/highlight.worker?worker&inline"
import { provideElk } from "./lib/elk"
import { elkInWorker } from "./lib/elkWorker"
import elkSource from "elkjs/lib/elk-worker.min.js?raw"
import "./fonts.css"
import "./styles.css"

window.__devviewCapture = captureApi
highlightInWorker((init) => new HighlightWorker({ name: init }))
provideElk(() => elkInWorker(elkSource))

// 開く文書は URL の ?doc=<id> で選べる(共有・ブックマーク・読み直しで同じ文書を開く)。# は文書の中の行き先に使うので、クエリに持たせる
const doc = new URLSearchParams(location.search).get("doc")
if (window.__devviewBatch) mountReport()
else
  initialSpec(doc ?? undefined).then(async (initial) => {
    // 読み込み(lib/load)で作った Worker が起動するには、主スレッドの手が一度空く必要がある。続けて最初の描画(写真の文書で約70ms)に
    // 入ると、色付けと図の配置の Worker は描画が終わるまで起動せず、表示の完了がその分遅れる
    await new Promise((r) => setTimeout(r))
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <ImageBrightnessProvider>{initial.guide && !doc ? <GuideSite guide={initial.guide} initial={initial} /> : <App initial={initial} />}</ImageBrightnessProvider>
      </StrictMode>,
    )
  })
