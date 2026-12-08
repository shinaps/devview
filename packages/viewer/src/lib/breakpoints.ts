import { useEffect, useState } from "react"

/** styles.css の --breakpoint-* を読む(幅の境目は CSS 側の1か所で決める) */
function breakpoint(name: "md" | "xl"): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--breakpoint-${name}`).trim()
  return v || (name === "md" ? "760px" : "1100px")
}

const query = (name: "md" | "xl") => matchMedia(`(min-width: ${breakpoint(name)})`)

/** 画面幅が --breakpoint-<name> 以上か */
export function useMinWidth(name: "md" | "xl") {
  const [wide, setWide] = useState(() => query(name).matches)
  useEffect(() => {
    const mq = query(name)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [name])
  return wide
}
