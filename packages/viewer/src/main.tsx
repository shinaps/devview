import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { loadSpec } from "./lib/load"
import "./styles.css"

loadSpec().then((initial) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App initial={initial} />
    </StrictMode>,
  )
})
