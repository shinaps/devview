import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { request } from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"
import { homedir } from "node:os"
import { join } from "node:path"
import { allBlocks, docLinks, specBlocks, type Spec } from "@shinaps/devview-schema"

/*
 * 外へのリンクの前に出すサイトのアイコン(favicon)。
 * 書き出した HTML とビューアは外へ通信しない決まりなので、開いた人の画面が取りに行くのではなく、書き出す時(publish・serve・HTML で保存・image)に
 * CLI がリンク先のサイト自身から取り、data URL で HTML に埋め込む。第三者の favicon サービス(Google の s2 など)は使わない
 * (書き手が読んでいるリンクの一覧を外の業者に渡すことになるため)。サイトへ送るのはホストの根(/)とアイコンのパスだけで、リンクのパスは送らない。
 * 取れなくても書き出しは止めない(アイコンなしの今のリンクで描く)。手元・社内のアドレスへは取りに行かない(名前解決の結果も見る)
 */

/** 1件の取得の時間の上限と、全部の取得の時間の上限。書き出しを待たせすぎない */
const PER_REQUEST_MS = 3000
const TOTAL_MS = 5000
/** アイコンの大きさの上限。リンクの前の 16px の絵には十分で、HTML を太らせない */
export const LINK_ICON_MAX = 64 * 1024
/** トップページの head を読む上限。<link rel="icon"> は head の頭にある */
const HTML_MAX = 128 * 1024
const OK_DAYS = 30
/** 取れなかったことを覚える期間。毎回の書き出しで同じサイトを待たない */
const MISS_DAYS = 1
const PARALLEL = 8
const REDIRECTS = 3

/** 取得したアイコンの置き場所。DEVVIEW_FAVICONS で差し替えられる(smoke が利用者のキャッシュに左右されずに確かめるため) */
export const linkIconCache = () => process.env.DEVVIEW_FAVICONS || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "devview", "favicons")

/** 取りに行かない設定(--no-link-icons か DEVVIEW_LINK_ICONS=0)。このときはネットにもキャッシュにも触れない */
export const linkIconsOff = (args: string[]) => args.includes("--no-link-icons") || /^(0|false|off|no)$/i.test(process.env.DEVVIEW_LINK_ICONS ?? "")

/* ---------- リンクを集める ---------- */

const LINK = /(?<!!)\[(?!!)[^\]]+\]\((https:\/\/[^)\s]+)\)/g

/**
 * 文字列の値を全部たどる(データの文や図の部品の文は、ビューアが文書と同じ行の書き方で描き、リンクも外へのリンクになる)。
 * 差分(diff)はコードとして描きリンクにしないので見ない(.md の差分のリンクのアイコンまで取りに行かない)
 */
function strings(x: unknown, out: string[]) {
  if (typeof x === "string") out.push(x)
  else if (Array.isArray(x)) for (const v of x) strings(v, out)
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (k !== "diff") strings(v, out)
}

/**
 * 文書とデータに書いた https の外へのリンクのホスト(ビューアの外へのリンクと同じく URL の host で、ポートも含む)。
 * 文書の地の文は check と同じ見分け方(docLinks。画像と、画像を包んだリンクは入れない。ビューアもそれらを外へのリンクにしない)。
 * 図の部品(タイムライン・注釈など)の文はその中の文字列から探す。コードの囲みと差分はリンクにしないので見ない。
 * 前後の比較・選んで見る・レビューへの対応は、中のブロックを allBlocks が別に返すので、囲み自体は見ない
 */
export function linkHosts(specs: Spec[]): string[] {
  const hrefs: string[] = []
  for (const spec of specs) {
    const { doc: _doc, pages: _pages, ...data } = spec
    const texts: string[] = []
    strings(data, texts)
    for (const b of allBlocks(specBlocks(spec))) {
      if (b.type === "md") hrefs.push(...docLinks([b]).map((l) => l.href))
      else if (!["code", "diff", "compare", "select", "replies"].includes(b.type)) strings(b, texts)
    }
    for (const t of texts) for (const m of t.matchAll(LINK)) hrefs.push(m[1])
  }
  const hosts = new Set<string>()
  for (const h of hrefs) {
    const u = URL.parse(h)
    if (u?.protocol === "https:" && u.host) hosts.add(u.host)
  }
  return [...hosts].sort()
}

/* ---------- 手元・社内のアドレス ---------- */

const blocked = new BlockList()
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(net, bits, "ipv4")
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  blocked.addSubnet(net, bits, "ipv6")

/** 手元・社内のアドレスか。IPv4 を写した IPv6(::ffff:127.0.0.1)は IPv4 として見る */
export function isPrivateAddress(address: string): boolean {
  const a = address.replace(/^\[|\]$/g, "")
  const v = isIP(a)
  if (!v) return true
  if (v === 4) return blocked.check(a, "ipv4")
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a)
  if (mapped) return blocked.check(mapped[1], "ipv4")
  // ::ffff:7f00:1 の形で書いた IPv4 の写しも IPv4 に戻して見る
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(a)
  if (hex) {
    const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16)
    return blocked.check([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."), "ipv4")
  }
  return blocked.check(a, "ipv6")
}

/** 名前だけで手元・社内とわかるホスト(localhost・.local・.internal など、ドットのない名前)か、手元のアドレスを直に書いたもの */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase()
  if (isIP(h)) return isPrivateAddress(h)
  return !h.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|home\.arpa)$/.test(h)
}

/** 名前解決した先が手元・社内のアドレスなら断る。つなぐ時の名前解決そのものなので、確かめた後に別のアドレスへ向け直されることもない */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses: LookupAddress[]) => {
    if (err) return callback(err, "", 0)
    const bad = addresses.find((a) => isPrivateAddress(a.address))
    if (bad || !addresses.length) return callback(Object.assign(new Error(`手元・社内のアドレス(${bad?.address ?? "なし"})には取りに行きません`), { code: "EPRIVATE" }), "", 0)
    if (options.all) callback(null, addresses)
    else callback(null, addresses[0].address, addresses[0].family)
  })
}

/* ---------- 取得 ---------- */

export type Got = { status: number; location?: string; body: Buffer }
/** https の GET。上限を越える中身は途中で切る(too は越えたかどうか)。差し替えて smoke がネットなしで確かめる */
export type Get = (url: URL, max: number, enough?: (body: Buffer) => boolean) => Promise<Got & { too?: boolean }>

/** 本物の取得。https だけ、手元のアドレスへはつながない、圧縮は頼まない(展開の爆弾を避ける)、クッキーは送らない、全体の時間で切る */
export const httpsGet: Get = (url, max, enough) =>
  new Promise((ok, fail) => {
    if (url.protocol !== "https:" || url.username || url.password || isPrivateHost(url.hostname)) return fail(new Error("取りに行かないアドレス"))
    const req = request(
      url,
      { method: "GET", lookup: safeLookup, headers: { "user-agent": "Mozilla/5.0 (compatible; devview)", accept: "text/html,image/*;q=0.9,*/*;q=0.5" } },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on("data", (c: Buffer) => {
          size += c.length
          if (size > max) {
            req.destroy()
            ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), too: true })
            return
          }
          chunks.push(c)
          // トップページは head を読めれば足りる(大きなページを最後まで待たない)
          if (enough?.(c)) {
            req.destroy()
            ok({ status: res.statusCode ?? 0, location: res.headers.location, body: Buffer.concat(chunks) })
          }
        })
        res.on("end", () => ok({ status: res.statusCode ?? 0, location: res.headers.location, body: Buffer.concat(chunks) }))
        res.on("error", fail)
      },
    )
    // timeout は無通信の時間なので、全体の時間は別に切る
    const timer = setTimeout(() => req.destroy(new Error("時間切れ")), PER_REQUEST_MS)
    req.on("close", () => clearTimeout(timer))
    req.on("error", fail)
    req.end()
  })

/** 転送をたどる(回数を限り、行き先ごとに https と手元のアドレスを確かめ直す) */
export async function follow(get: Get, start: URL, max: number, enough?: (body: Buffer) => boolean): Promise<{ url: URL; got: Got & { too?: boolean } } | undefined> {
  let url = start
  for (let i = 0; i <= REDIRECTS; i++) {
    if (url.protocol !== "https:" || url.username || url.password || isPrivateHost(url.hostname)) return undefined
    const got = await get(url, max, enough)
    if (got.status >= 300 && got.status < 400 && got.location) {
      const next = URL.parse(got.location, url)
      if (!next) return undefined
      url = next
      continue
    }
    return got.status >= 200 && got.status < 300 ? { url, got } : undefined
  }
  return undefined
}

/* ---------- 中身を確かめる ---------- */

/** 中身の頭から画像の種類を見分ける(Content-Type は信じない。/favicon.ico に HTML の 200 を返すサイトが多い) */
export function sniff(b: Buffer): string | undefined {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png"
  if (b.length >= 6 && b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0) return "image/x-icon"
  if (b.length >= 6 && /^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))) return "image/gif"
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp"
  const head = b.subarray(0, 1024).toString("utf8").replace(/^﻿/, "").trimStart()
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return "image/svg+xml"
  return undefined
}

/**
 * SVG は <img> で出すのでスクリプトは動かないが、念のためスクリプト・イベント・外の参照を持つものは捨てる。
 * file: も捨てる(publish は埋め込んだ SVG の中の file:// を手元の漏れとして止めるので、アイコン1つで書き出しが止まらないように)
 */
export function unsafeSvg(text: string): boolean {
  return (
    /<script|<foreignObject|<!DOCTYPE|<!ENTITY|@import|file:/i.test(text) ||
    /\son[a-z]+\s*=/i.test(text) ||
    [...text.matchAll(/\b(?:xlink:)?href\s*=\s*["']?\s*([^"'\s>]*)/gi)].some((m) => !m[1].startsWith("#")) ||
    [...text.matchAll(/url\(\s*["']?\s*([^"')\s]*)/gi)].some((m) => !m[1].startsWith("#"))
  )
}

/** 埋め込めるアイコンなら data URL。種類・大きさ・SVG の中身を確かめる */
export function iconData(b: Buffer): string | undefined {
  if (!b.length || b.length > LINK_ICON_MAX) return undefined
  const type = sniff(b)
  if (!type) return undefined
  if (type === "image/svg+xml" && unsafeSvg(b.toString("utf8"))) return undefined
  return `data:${type};base64,${b.toString("base64")}`
}

/**
 * head の <link rel="icon"> の行き先を、良い順に。暗い背景用(media が dark)と、単色の型抜き用(mask-icon)は外す。
 * 大きさが 16〜64 のもの・SVG を先にし、apple-touch-icon(大きいことが多い)は後ろに回す
 */
export function headIcons(html: string, base: URL): URL[] {
  const head = html.slice(0, Math.max(0, html.search(/<\/head>/i)) || html.length)
  const found: { url: URL; rank: number }[] = []
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const attr = (name: string) =>
      new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i")
        .exec(m[0])
        ?.slice(1)
        .find((x) => x !== undefined)
    const rel = (attr("rel") ?? "").toLowerCase().split(/\s+/)
    const href = attr("href")
    if (!href || !(rel.includes("icon") || rel.includes("apple-touch-icon"))) continue
    if (/dark/i.test(attr("media") ?? "")) continue
    const url = URL.parse(href.trim(), base)
    if (!url || url.protocol !== "https:") continue
    const sizes = (attr("sizes") ?? "").split(/\s+/).map((s) => Number(/^(\d+)x\d+$/i.exec(s)?.[1] ?? 0))
    const fits = sizes.some((n) => n >= 16 && n <= 64)
    const svg = /\.svg(\?|$)/i.test(url.pathname) || /svg/i.test(attr("type") ?? "")
    const rank = rel.includes("icon") ? (fits || svg ? 0 : sizes.some((n) => n > 64) ? 2 : 1) : 3
    found.push({ url, rank })
  }
  return found.sort((a, b) => a.rank - b.rank).map((x) => x.url)
}

/** 1つのホストのアイコン。トップページの head の <link rel="icon">、なければ /favicon.ico。取れなければ undefined */
export async function fetchIcon(host: string, get: Get = httpsGet): Promise<string | undefined> {
  const root = URL.parse(`https://${host}/`)
  if (!root || isPrivateHost(root.hostname)) return undefined
  const tried = new Set<string>()
  const attempt = async (u: URL) => {
    if (tried.has(u.href) || tried.size >= 3) return undefined
    tried.add(u.href)
    const r = await follow(get, u, LINK_ICON_MAX).catch(() => undefined)
    return r && !r.got.too ? iconData(r.got.body) : undefined
  }
  const page = await follow(get, root, HTML_MAX, (c) => c.includes("</head>") || c.includes("</HEAD>")).catch(() => undefined)
  const candidates = page ? headIcons(page.got.body.toString("utf8"), page.url) : []
  for (const u of [...candidates.slice(0, 2), new URL("/favicon.ico", page?.url ?? root)]) {
    const data = await attempt(u)
    if (data) return data
  }
  return undefined
}

/* ---------- キャッシュ ---------- */

type Entry = { at: number; data?: string }
/** キャッシュのファイル。名前はホスト(ポートの : は _ に。ほかの記号は URL の host に出ないが、念のため落とす) */
const cacheFile = (dir: string, host: string) => join(dir, host.replace(/:/g, "_").replace(/[^a-z0-9._\-[\]]/gi, ""))

function readEntry(dir: string, host: string, now: number): Entry | undefined {
  const f = cacheFile(dir, host)
  if (!existsSync(f)) return undefined
  try {
    const e = JSON.parse(readFileSync(f, "utf8")) as Entry
    const days = e.data ? OK_DAYS : MISS_DAYS
    if (typeof e.at !== "number" || now - e.at > days * 864e5) return undefined
    // 置いた後で中身を差し替えられても、確かめを通るものだけを使う
    if (e.data && !iconData(Buffer.from(e.data.slice(e.data.indexOf(",") + 1), "base64"))) return undefined
    return e
  } catch {
    return undefined
  }
}

function writeEntry(dir: string, host: string, e: Entry) {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(cacheFile(dir, host), JSON.stringify(e))
  } catch {
    /* 書けなくても書き出しは続ける(次も取りに行くだけ) */
  }
}

/**
 * ホスト → アイコンの data URL。キャッシュにあればそれを使い、なければ並べて取りに行く(全体で TOTAL_MS まで。間に合わなかった分はアイコンなし)。
 * 取れなかったホストも短い期間覚える(間に合わなかった分は覚えない。次は取れるかもしれない)
 */
export async function linkIcons(hosts: string[], opts: { get?: Get; dir?: string; now?: number; totalMs?: number } = {}): Promise<Record<string, string>> {
  const dir = opts.dir ?? linkIconCache()
  const now = opts.now ?? Date.now()
  const out: Record<string, string> = {}
  const todo: string[] = []
  for (const host of hosts) {
    if (isPrivateHost(URL.parse(`https://${host}/`)?.hostname ?? "")) continue
    const e = readEntry(dir, host, now)
    if (!e) todo.push(host)
    else if (e.data) out[host] = e.data
  }
  if (!todo.length) return out
  let left = [...todo]
  const worker = async () => {
    for (let host = left.shift(); host; host = left.shift()) {
      const data = await fetchIcon(host, opts.get).catch(() => undefined)
      writeEntry(dir, host, data ? { at: now, data } : { at: now })
      if (data) out[host] = data
    }
  }
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker)),
    new Promise<void>((ok) => {
      timer = setTimeout(() => {
        // 待ちきれなかった分は取りに行かない(走っている取得の結果は、届いてもこの書き出しには入れない)
        left = []
        ok()
      }, opts.totalMs ?? TOTAL_MS)
    }),
  ])
  clearTimeout(timer)
  return { ...out }
}
