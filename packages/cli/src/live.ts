import type { LiveExample, Spec, Validation } from "@shinaps/devview-schema"
import { allBlocks, docPages, liveFence, pageFile, parseDoc } from "@shinaps/devview-schema"

// ブラウザ版は型を解決するために利用者のファイルを読まない。通常の文書ではコンパイラ自体を読み込まない。
function compiler(): typeof import("@vue/compiler-sfc") {
  return require("@vue/compiler-sfc/dist/compiler-sfc.esm-browser.js")
}

// import を辿るビルドや評価は行わず、1ブロックずつ構文だけ変換する。require は iframe 内でのみ提供する。
function transform(source: string, framework: LiveExample["framework"], expected: string) {
  const react = framework === "react"
  const ast = compiler().babelParse(source, { sourceType: "module", tokens: true, plugins: react ? ["typescript", "jsx"] : ["typescript"] })
  if (ast.tokens?.some((token, i) => token.type.label === "import" && ast.tokens?.[i + 1]?.type.label === "(")) throw Error("動的 import は使えません")
  let found = false
  for (const item of ast.program.body) {
    if (item.type === "ImportDeclaration" && item.source.value !== framework) throw Error(`import は "${framework}" だけ使えます`)
    if (item.type === "ExportAllDeclaration" || (item.type === "ExportNamedDeclaration" && item.source)) throw Error("別ファイルの再公開はできません")
    if (item.type === "ExportDefaultDeclaration" && expected === "default") found = true
    if (item.type === "ExportNamedDeclaration" && item.declaration?.type === "FunctionDeclaration" && item.declaration.id?.name === expected) found = true
  }
  if (!found) throw Error(`export ${expected} が必要です`)
  const { transform }: typeof import("sucrase") = require("sucrase")
  const { code } = transform(source, { transforms: react ? ["typescript", "jsx", "imports"] : ["typescript", "imports"], production: true })
  // 実行側はモジュールローダーを持たない。トップレベル await など、変換後も通常の script にならない構文をここで知らせる。
  return guardLoops(code)
}

// iframe と本文が同じスレッドでも中断できるよう、変換済みのループ本体に検査を入れる。
// 待ち時間や次の操作に予算を持ち越さない。任意コードを安全にする仕組みではない。
function guardLoops(code: string) {
  const ast = compiler().babelParse(code, { sourceType: "script" })
  const edits: { at: number; text: string }[] = []
  let name = "__devviewTick"
  while (code.includes(name)) name += "_"
  compiler().walk(ast.program, {
    enter(node: { type: string; body: { start: number; end: number } }) {
      if (!["ForStatement", "ForOfStatement", "ForInStatement", "WhileStatement", "DoWhileStatement"].includes(node.type)) return
      edits.push({ at: node.body.start, text: `{${name}();` }, { at: node.body.end, text: "}" })
    },
  })
  if (!edits.length) return code
  let offset = 0
  const parts = []
  for (const { at, text } of edits.sort((a, b) => a.at - b.at)) {
    parts.push(code.slice(offset, at), text)
    offset = at
  }
  // 元の strict 指令と変数の有効範囲を保ち、performance 等の同名の宣言を分離する。
  return (
    `const ${name}=(()=>{let deadline=0;return ()=>{
    if(!deadline){deadline=performance.now()+250;setTimeout(()=>deadline=0,0)}
    if(performance.now()>deadline)throw Error("ループの実行時間が長すぎます")
  }})();\n(()=>{\n` +
    parts.join("") +
    code.slice(offset) +
    "\n})();"
  )
}

export function compileLive(framework: LiveExample["framework"], text: string): LiveExample {
  if (framework === "react") return { framework, text, script: transform(text, framework, "default") }
  const { parse, compileScript, compileTemplate } = compiler()
  const filename = "Preview.vue"
  const { descriptor: d, errors } = parse(text, { filename })
  if (errors.length) throw errors[0]
  if (
    !d.template ||
    d.template.lang ||
    d.customBlocks.length ||
    [d.script, d.scriptSetup, d.template, ...d.styles].some((x) => x?.src) ||
    [d.script, d.scriptSetup].some((x) => x?.lang && !["js", "ts"].includes(x.lang)) ||
    d.styles.some((s) => s.module || (s.lang && s.lang !== "css"))
  )
    throw Error("Vue は template、JS/TS の script、CSS の style を囲みの中に書いてください")
  const id = "preview"
  const script = d.script || d.scriptSetup ? compileScript(d, { id, isProd: true }) : undefined
  const template = compileTemplate({
    filename,
    id,
    source: d.template.content,
    isProd: true,
    transformAssetUrls: false,
    compilerOptions: { bindingMetadata: script?.bindings, hoistStatic: false },
  })
  if (template.errors.length) throw template.errors[0]
  return {
    framework,
    text,
    script: transform(script?.content ?? "export default {}", framework, "default"),
    render: transform(template.code, framework, "render"),
    css: d.styles.map((s) => s.content).join("\n"),
  }
}

export function liveExamples(spec: Spec, errors: Validation["errors"]) {
  const examples: LiveExample[] = []
  for (const page of docPages(spec)) {
    if (!page.doc.includes("-live")) continue
    for (const b of allBlocks(parseDoc(page.doc))) {
      if (b.type !== "code") continue
      const framework = liveFence(b.lang)?.framework
      if (!framework) continue
      if (examples.some((x) => x.framework === framework && x.text === b.text)) continue
      try {
        examples.push(compileLive(framework, b.text))
      } catch (error) {
        errors.push({
          path: `${page.id ? pageFile(spec.feature.id, page.id) : "文書"} ${b.line} 行目`,
          message: `${b.lang}: ${error instanceof Error ? error.message : String(error)}`,
        })
      }
    }
  }
  return examples.length ? examples : undefined
}
