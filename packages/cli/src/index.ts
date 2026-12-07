import { createServer, type ServerResponse } from "node:http"
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { collectIds, Comment, ReviewFile, validate, type Validation } from "@specview/schema"

const here = dirname(fileURLToPath(import.meta.url))
const VIEWER_DIST = resolve(here, "../../viewer/dist")
const c = { red: "\x1b[31m", yellow: "\x1b[33m", green: "\x1b[32m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }

const isSpecFile = (f: string) => f.endsWith(".json") && !f.endsWith(".review.json")

function specFiles(target: string): string[] {
  const p = resolve(target)
  if (!existsSync(p)) return []
  if (statSync(p).isFile()) return [p]
  return readdirSync(p).filter(isSpecFile).map((f) => join(p, f)).sort()
}

function load(file: string): Validation & { file: string } {
  try {
    return { file, ...validate(JSON.parse(readFileSync(file, "utf8"))) }
  } catch (e) {
    return { file, ok: false, errors: [{ path: "", message: `JSON として読めません: ${(e as Error).message}` }], warnings: [] }
  }
}

const reviewPath = (file: string) => file.replace(/\.json$/, ".review.json")
function readComments(file: string): Comment[] {
  const p = reviewPath(file)
  if (!existsSync(p)) return []
  const r = ReviewFile.safeParse(JSON.parse(readFileSync(p, "utf8")))
  return r.success ? r.data.comments : []
}

/* ---------- check ---------- */
function check(targets: string[]): number {
  const files = targets.flatMap(specFiles)
  if (!files.length) {
    console.error(`${c.red}スペックが見つかりません:${c.reset} ${targets.join(" ")}`)
    return 1
  }
  let bad = 0
  for (const f of files) {
    const v = load(f)
    const name = basename(f)
    if (v.ok) console.log(`${c.green}✓${c.reset} ${name}${v.warnings.length ? ` ${c.yellow}(注意 ${v.warnings.length})${c.reset}` : ""}`)
    else {
      bad++
      console.log(`${c.red}✗${c.reset} ${c.bold}${name}${c.reset}`)
    }
    for (const e of v.errors) console.log(`  ${c.red}error${c.reset} ${c.dim}${e.path || "(root)"}${c.reset} ${e.message}`)
    for (const w of v.warnings) console.log(`  ${c.yellow}warn${c.reset}  ${c.dim}${w.path}${c.reset} ${w.message}`)
  }
  return bad ? 1 : 0
}

/* ---------- serve ---------- */
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" }

function serve(target: string, port: number) {
  const dir = resolve(target)
  mkdirSync(dir, { recursive: true })
  const clients = new Set<ServerResponse>()
  const byId = () => new Map(specFiles(dir).map((f) => [load(f), f] as const).map(([v, f]) => [v.spec?.feature.id ?? basename(f, ".json"), { v, f }]))
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
    res.end(JSON.stringify(body))
  }
  const send = (event: string, data: unknown) => {
    for (const r of clients) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  let timer: NodeJS.Timeout | undefined
  watch(dir, (_e, name) => {
    if (!name || !name.endsWith(".json")) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      const f = join(dir, name)
      if (name.endsWith(".review.json")) return send("comment-added", { file: name })
      if (!existsSync(f)) return
      const v = load(f)
      send(v.ok ? "spec-updated" : "spec-invalid", { id: v.spec?.feature.id ?? basename(name, ".json") })
    }, 80)
  })

  createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    const m = url.pathname.match(/^\/api\/specs\/([^/]+)(\/comments)?$/)
    if (url.pathname === "/api/specs") {
      return json(res, 200, {
        specs: [...byId()].map(([id, { v, f }]) => ({ id, title: v.spec?.feature.title ?? basename(f), errors: v.errors.length, openComments: readComments(f).filter((x) => x.status === "open").length })),
      })
    }
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(": connected\n\n")
      clients.add(res)
      req.on("close", () => clients.delete(res))
      return
    }
    if (m) {
      const hit = byId().get(decodeURIComponent(m[1]))
      if (!hit) return json(res, 404, { code: "spec_not_found" })
      if (!m[2] && req.method === "GET") return json(res, 200, { spec: hit.v.spec ?? null, validation: { ok: hit.v.ok, errors: hit.v.errors, warnings: hit.v.warnings }, comments: readComments(hit.f) })
      if (m[2] && req.method === "POST") {
        let body = ""
        req.on("data", (d) => (body += d))
        req.on("end", () => {
          try {
            const input = JSON.parse(body)
            if (!hit.v.spec || !collectIds(hit.v.spec).has(input.target)) return json(res, 422, { code: "unknown_target" })
            const comment = Comment.parse({ ...input, id: `c_${Date.now().toString(36)}`, status: "open", createdAt: new Date().toISOString() })
            const all = [...readComments(hit.f), comment]
            writeFileSync(reviewPath(hit.f), JSON.stringify({ comments: all }, null, 2) + "\n")
            json(res, 201, { commentId: comment.id, createdAt: comment.createdAt })
          } catch (e) {
            json(res, 422, { code: "validation_failed", message: (e as Error).message })
          }
        })
        return
      }
    }
    // 静的ファイル(ビューア)
    if (!existsSync(VIEWER_DIST)) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" })
      return res.end("ビューアがビルドされていません。pnpm build を実行してください。")
    }
    let p = join(VIEWER_DIST, url.pathname === "/" ? "index.html" : url.pathname)
    if (!p.startsWith(VIEWER_DIST) || !existsSync(p) || statSync(p).isDirectory()) p = join(VIEWER_DIST, "index.html")
    res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" })
    res.end(readFileSync(p))
  }).listen(port, () => {
    console.log(`${c.green}specview${c.reset} ${dir}`)
    console.log(`  ${c.bold}http://localhost:${port}${c.reset} をブラウザで開いてください`)
  })
}

/* ---------- publish ---------- */
function publish(file: string, out?: string): number {
  const v = load(resolve(file))
  if (!v.ok || !v.spec) {
    console.error(`${c.red}検証エラーがあるため公開できません。${c.reset} specview check ${file} で確認してください。`)
    return 1
  }
  const tpl = join(VIEWER_DIST, "index.html")
  if (!existsSync(tpl)) {
    console.error("ビューアがビルドされていません。pnpm build を実行してください。")
    return 1
  }
  const data = JSON.stringify(v.spec).replace(/</g, "\\u003c")
  const html = readFileSync(tpl, "utf8").replace(/<script type="application\/json" id="spec">[\s\S]*?<\/script>/, `<script type="application/json" id="spec">${data}</script>`)
  const dest = resolve(out ?? `${v.spec.feature.id}.html`)
  writeFileSync(dest, html)
  console.log(`${c.green}✓${c.reset} ${dest} (${(html.length / 1024).toFixed(0)} KB)`)
  return 0
}

/* ---------- main ---------- */
const [cmd, ...args] = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const help = `specview <command>

  check [dir|file...]      スペックを検証する(既定: .specview)
  serve [dir] [--port n]   ビューアをローカルで開く(既定: .specview, 4173)
  publish <file> [-o out]  スペック埋め込みの単一 HTML を書き出す`

switch (cmd) {
  case "check":
    process.exit(check(args.length ? args : [".specview"]))
  case "serve": {
    const port = Number(flag("--port") ?? 4173)
    serve(args[0] ?? ".specview", port)
    break
  }
  case "publish": {
    const out = flag("-o")
    if (!args[0]) {
      console.error(help)
      process.exit(1)
    }
    process.exit(publish(args[0], out))
  }
  default:
    console.log(help)
    process.exit(cmd ? 1 : 0)
}
