import type { LiveView } from "@shinaps/devview-schema"
import type { LanguageRegistration } from "shiki/core"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { basename, extname, join } from "node:path"
import { readFileSync, existsSync, statSync } from "node:fs"
import { buildHtml, servedDocument } from "./delivery.js"
import { VIEWER_DIST, NOT_BUILT } from "./viewer.js"
import type { Loaded } from "./documents.js"
import { documentLibrary } from "./library.js"
import { watchDocuments } from "./watch.js"

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(body))
}

export function createDocumentServer(
  dir: string,
  pick: string | undefined,
  includeLinkIcons: boolean,
  onIssues?: (v: Loaded) => void,
  onAnswer?: (id: string, answer: string) => void,
) {
  const library = documentLibrary(dir, pick, onIssues)
  const answerScope = crypto.randomUUID()
  let revision = crypto.randomUUID()
  const clients = new Set<ServerResponse>()
  const send = (event: string, data: unknown) => {
    for (const r of clients) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      // 1回の失敗でサーバーごと止めない
      console.error(`error ${req.url} ${(e as Error).message}`)
      if (!res.headersSent) json(res, 500, { code: "internal_error" })
      else res.end()
    })
  })
  const listening = () => (server.address() as AddressInfo).port
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    // 別の名前のホストからの読み込みは断る。悪意のあるページが自分の名前を 127.0.0.1 に向け直すと(DNS rebinding)、
    // ブラウザは同じオリジンとして /api の文書や参照先のコードを読ませてしまうため。
    // 見るのはホスト名だけ(rebinding はホスト名で防げる)。SSH のポート転送で手元の番号が変わっても開けるよう、ポートは問わない
    const hostname = /^(\[[^\]]*\]|[^:]*)(?::\d+)?$/.exec(req.headers.host ?? "")?.[1]
    if (hostname !== "127.0.0.1" && hostname !== "localhost" && hostname !== "[::1]") {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" })
      return res.end(`http://127.0.0.1:${listening()} から開いてください(ほかのホスト名からの読み込みは断ります)。`)
    }
    const url = new URL(req.url ?? "/", "http://localhost")

    if (url.pathname === "/api/answers") {
      // ローカルで開いた文書からの明示的な送信だけを受け付ける。回答の取得APIやファイルは作らない。
      if (!onAnswer || req.method !== "POST" || req.headers.origin !== "http://" + req.headers.host || req.headers["content-type"] !== "application/json")
        return json(res, 403, { code: "disabled" })
      const chunks: Buffer[] = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 128 * 1024) return json(res, 413, { code: "too_large" })
        chunks.push(chunk)
      }
      let body
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
      } catch {
        return json(res, 400, { code: "bad_json" })
      }
      if (typeof body?.id !== "string" || typeof body.answer !== "string" || !body.answer.trim()) return json(res, 400, { code: "bad_answer" })
      const doc = library.one(body.id)
      if (body.revision !== revision || !doc?.spec?.questions.length || basename(doc.file) !== body.file) return json(res, 409, { code: "changed" })
      onAnswer(body.id, body.answer)
      return json(res, 200, { ok: true })
    }
    if (url.pathname === "/api/specs") {
      const id = url.searchParams.get("view")
      const { specs, selected } = library.scan(id === null ? undefined : { id, file: url.searchParams.get("file") })
      if (id === null) return json(res, 200, { specs })
      const snapshot = { specs, revision, answerScope, ...(onAnswer ? { hear: true } : {}) }
      if (!selected) return json(res, 200, { ...snapshot, currentId: null, document: null } satisfies LiveView<LanguageRegistration>)
      const document = await servedDocument(selected.doc, includeLinkIcons)
      return json(res, 200, { ...snapshot, currentId: selected.id, document } satisfies LiveView<LanguageRegistration>)
    }
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(`event: ready\ndata: ${revision}\n\n`)
      clients.add(res)
      req.on("close", () => clients.delete(res))
      return
    }

    const match = url.pathname.match(/^\/api\/specs\/([^/]+)(\/html)?$/)
    if (match) {
      let id: string
      try {
        id = decodeURIComponent(match[1])
      } catch {
        return json(res, 400, { code: "bad_id" })
      }
      const doc = library.one(id)
      if (!doc) return json(res, 404, { code: "spec_not_found", message: `文書 ${id} が見つかりません` })
      if (match[2]) {
        const built = await buildHtml([doc], [basename(doc.file)], includeLinkIcons)
        if ("problems" in built) return json(res, 422, { code: "not_publishable", message: built.problems.join("\n") })
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
        return res.end(built.html)
      }
      if (req.method === "GET") return json(res, 200, await servedDocument(doc, includeLinkIcons))
    }
    // 静的ファイル(ビューア)
    if (!existsSync(VIEWER_DIST)) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" })
      return res.end(NOT_BUILT)
    }
    let p = join(VIEWER_DIST, url.pathname === "/" ? "index.html" : url.pathname)
    if (!p.startsWith(VIEWER_DIST) || !existsSync(p) || statSync(p).isDirectory()) p = join(VIEWER_DIST, "index.html")
    res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" })
    res.end(readFileSync(p))
  }

  server.once("listening", () => {
    const stop = watchDocuments(
      dir,
      pick,
      library.files,
      (file) => {
        revision = crypto.randomUUID()
        const { ok, id } = library.refresh(file)
        send(ok ? "spec-updated" : "spec-invalid", { id, file: basename(file) })
      },
      () => clients.size > 0,
    )
    server.once("close", stop)
  })
  return { server, listening, initialId: () => (pick ? library.scan().specs[0]?.id : undefined) }
}
