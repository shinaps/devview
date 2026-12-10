import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { loadSpec } from "./lib/load"
import "./fonts.css"
import "./styles.css"

// 開く文書は URL の ?doc=<id> で選べる(共有・ブックマーク・読み直しで同じ文書を開く)。# は文書の中の行き先に使うので、クエリに持たせる
loadSpec(new URLSearchParams(location.search).get("doc") ?? undefined).then((initial) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App initial={initial} />
    </StrictMode>,
  )
})
