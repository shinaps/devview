import type { LiveView } from "@shinaps/devview-schema"
import type { LanguageRegistration } from "shiki/core"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { basename, extname, join } from "node:path"
import { readFileSync, existsSync, statSync } from "node:fs"
import { buildHtml, servedDocument } from "./delivery.js"
import { VIEWER_DIST, NOT_BUILT } from "./viewer.js"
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

export function createDocumentServer(dir: string, pick: string | undefined, includeLinkIcons: boolean) {
  const library = documentLibrary(dir, pick)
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

    if (url.pathname === "/api/specs") {
      const { specs, documents } = library.scan()
      const snapshot = { specs, revision }
      if (!url.searchParams.has("view")) return json(res, 200, { specs })
      // 選択と本文を同じ読込結果から返す。一覧取得後に保存や削除が入っても別の本文にならない。
      const file = url.searchParams.get("file")
      const id = url.searchParams.get("view")
      const selected = specs.find((x) => x.file === file) ?? specs.find((x) => x.id === id) ?? specs[0]
      if (!selected) return json(res, 200, { ...snapshot, currentId: null, document: null } satisfies LiveView<LanguageRegistration>)
      const document = await servedDocument(documents.get(selected.id)!, includeLinkIcons)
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
