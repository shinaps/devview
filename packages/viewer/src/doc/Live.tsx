import { liveFence, type LiveExample } from "@shinaps/devview-schema"
import { useLayoutEffect, useRef, useState } from "react"
import { Play, RotateCcw, Square } from "lucide-react"
import { useSpecData } from "../lib/store"
import { CodeFence } from "../components/CodeFence"
import { Button } from "../components/ui/button"
import { snapshot } from "./liveSnapshot"
import styles from "./live.css?raw"

// コンパイル済みのコードも HTML に直接連結しない。本文中の終了タグや日本語を壊さず、実行は子フレームだけに限定する。
function script(source: string) {
  const bytes = new TextEncoder().encode(source)
  let raw = ""
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `<script src="data:text/javascript;base64,${btoa(raw)}"></script>`
}

function preview(example: LiveExample, runtime: string) {
  const { framework, css, render } = example
  // 色は light-dark() のまま引き渡す。テーマ変更でフレームを作り直すと入力が消える。
  const theme = getComputedStyle(document.documentElement)
  const tokens = ["ink", "line", "muted-foreground", "primary", "err"].map((name) => [name, theme.getPropertyValue("--color-" + name)])
  const module = (code: string) => `(()=>{const exports={};\n${code}\nreturn exports})()`
  const start =
    framework === "react"
      ? "createRoot(root,{onUncaughtError:fail}).render(React.createElement(App))"
      : `App.render=${module(render!)}.render;const app=Vue.createApp(App);app.config.errorHandler=fail;app.mount(root)`
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src data:;style-src 'unsafe-inline';img-src data:;base-uri 'none';form-action 'none'">
<meta name="referrer" content="no-referrer"><style>${styles}</style></head><body><main></main>
${script(`
for(const [name,value] of ${JSON.stringify(tokens)})document.documentElement.style.setProperty("--color-"+name,value)
document.documentElement.style.colorScheme=${JSON.stringify(theme.colorScheme)}
const root=document.querySelector("main")
function fail(error){
  const message=document.createElement("div")
  message.setAttribute("role","alert")
  message.textContent="実行エラー ・ "+String(error?.message||error).slice(0,300)
  document.body.replaceChildren(message)
}
addEventListener("error",event=>fail(event.error||event.message))
addEventListener("unhandledrejection",event=>fail(event.reason))
function measure(){parent.postMessage({height:document.body.getBoundingClientRect().height},"*")}
new ResizeObserver(measure).observe(document.body)
addEventListener("message",event=>{
  if(event.source!==parent)return
  if(event.data==="snapshot" && event.ports[0])return (${snapshot.toString()})(event.ports[0])
  document.documentElement.style.colorScheme=event.data==="dark"?"dark":event.data==="light"?"light":"light dark"
  measure()
})`)}
<script src="data:text/javascript;base64,${runtime}"></script>
${script(`
const require=id=>{if(id===${JSON.stringify(framework)})return ${framework === "react" ? "React" : "Vue"};throw Error("未対応の import")}
const style=document.createElement("style")
style.textContent=${JSON.stringify(css ?? "")}
document.head.append(style)
const App=${module(example.script)}.default
${start}`)}
</body></html>`
}

type Props = { example: LiveExample; runtime: string; label: string; sourceLang: string }
function Frame({ example, runtime, label }: Props) {
  const ref = useRef<HTMLIFrameElement>(null)
  // serve の本文更新やテーマ変更で同じコードを再起動しない。リセット・コード変更時は key で再生成する。
  const [html] = useState(() => preview(example, runtime))
  useLayoutEffect(() => {
    const frame = ref.current!
    const sync = () => frame.contentWindow?.postMessage(document.documentElement.dataset.theme ?? "auto", "*")
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    function receive(event: MessageEvent) {
      // sandbox の origin は共通の "null"。送信窓を照合し、本文を押し流さない範囲の高さだけを受け取る。
      if (event.source !== frame.contentWindow || !Number.isFinite(event.data?.height)) return
      frame.style.height = Math.min(1200, Math.max(48, Math.ceil(event.data.height))) + "px"
    }
    window.addEventListener("message", receive)
    frame.addEventListener("load", sync)
    sync()
    return () => {
      observer.disconnect()
      window.removeEventListener("message", receive)
      frame.removeEventListener("load", sync)
    }
  }, [])
  return (
    <iframe
      data-live-frame=""
      data-capture-hide=""
      ref={ref}
      title={label + " のプレビュー"}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="block w-full border-0"
      srcDoc={html}
    />
  )
}

function Preview(props: Props) {
  const [source, show] = useState(false)
  const [run, setRun] = useState(0)
  return (
    <div
      data-capture-live=""
      data-live-idle={!run && !source ? "" : undefined}
      className="mb-5 rounded-lg border border-line bg-panel [&[data-live-idle]+[data-live-idle]>p]:hidden"
    >
      <div className="flex flex-wrap items-center gap-1 px-3 py-2 text-sm">
        <strong className="mr-auto">{props.label}</strong>
        <span className="contents" data-capture-hide="">
          <Button variant="ghost" size="sm" aria-expanded={source} onClick={() => show(!source)}>
            {source ? "閉じる" : "コード"}
          </Button>
          {run > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setRun(run + 1)}>
              <RotateCcw />
              リセット
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setRun(run ? 0 : 1)}>
            {run ? (
              <>
                <Square />
                停止
              </>
            ) : (
              <>
                <Play />
                実行
              </>
            )}
          </Button>
        </span>
      </div>
      {run ? (
        <Frame key={run} {...props} />
      ) : (
        <p data-capture-hide="" className="px-4 pb-3 text-sm text-muted-foreground">
          信頼できるコードだけを実行してください。
        </p>
      )}
      {source && <CodeFence lang={props.sourceLang} text={props.example.text} />}
    </div>
  )
}

export function Live({ lang, text }: { lang: string; text: string }) {
  const { model } = useSpecData()
  const kind = liveFence(lang)
  const example = model.live?.find((x) => x.framework === kind?.framework && x.text === text)
  const runtime = example && model.runtimes?.[example.framework]
  // 編集でコードが変わった場合は、前の版で押した「実行」を引き継がない。
  return kind && example && runtime ? (
    <Preview key={JSON.stringify([model.spec.feature.id, model.page, lang, text])} example={example} runtime={runtime} label={kind.label} sourceLang={kind.source} />
  ) : (
    <CodeFence lang={lang} text={text} />
  )
}
