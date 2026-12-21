// 外へのリンクの前に出すサイトのアイコン(favicon)の確かめ。smoke.ts から呼ぶ。
// アイコンは書き出す時に CLI がリンク先のサイトから取り、data URL で HTML に埋め込む。開いた画面は外へ通信しない。
// ネットに頼らないよう、取りに行く関数を差し替えるか、キャッシュを置いて確かめる。手元のアドレスを断るのは本物の関数で確かめる
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { fetchIcon, httpsGet, isPrivateAddress, isPrivateHost, linkHosts, linkIcons, safeLookup, LINK_ICON_MAX } from "../packages/cli/src/link-icons.ts"
import { validate } from "../packages/schema/src/index.ts"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64")
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#e44"/></svg>'

/** 差し替えの取得。URL → 応答(関数なら呼ぶ)。呼ばれた URL を残す */
const fake = (routes) => {
  const calls = []
  const get = async (url, max) => {
    calls.push(url.href)
    const r = typeof routes[url.href] === "function" ? routes[url.href]() : routes[url.href]
    if (!r) return { status: 404, body: Buffer.alloc(0) }
    if (r instanceof Error) throw r
    const body = Buffer.isBuffer(r.body) ? r.body : Buffer.from(r.body ?? "")
    return body.length > max ? { status: r.status ?? 200, body: body.subarray(0, max), too: true } : { status: r.status ?? 200, location: r.location, body }
  }
  return { get, calls }
}
const page = (head) => ({ body: `<!doctype html><html><head>${head}</head><body>x</body></html>` })

export async function linkIconUnitChecks(failures, dir) {
  const fail = (m) => failures.push(`[リンクのアイコン] ${m}`)
  // 手元・社内のアドレスと名前(IPv4 を写した IPv6 も)
  for (const h of [
    "localhost",
    "a.localhost",
    "127.0.0.1",
    "127.8.9.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "100.64.0.1",
    "[::1]",
    "::1",
    "[fc00::1]",
    "fd12::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "printer.local",
    "wiki.internal",
    "intranet",
  ])
    if (!isPrivateHost(h)) fail(`手元・社内のホスト ${h} を取りに行く先から外さない`)
  for (const h of ["example.com", "developers.cloudflare.com", "93.184.215.14", "2606:4700::6810:84e5", "172.32.0.1"])
    if (isPrivateHost(h)) fail(`外のホスト ${h} を手元・社内として断る`)
  if (isPrivateAddress("8.8.8.8") || !isPrivateAddress("::ffff:192.168.0.1")) fail("名前解決の結果のアドレスの見分けが違う")
  // 名前解決の結果が手元のアドレスなら、つながずに断る(本物の名前解決。localhost は手元の名前の規則を通さずに見る)
  const resolved = await new Promise<NodeJS.ErrnoException>((ok) => safeLookup("localhost", { all: true }, (e) => ok(e)))
  if (resolved?.code !== "EPRIVATE") fail(`名前解決の結果が手元のアドレス(localhost)でも、つなぐのを断らない(${resolved?.message ?? "つないだ"})`)

  // 本物の取得で、手元のアドレスへは一度もつながない(127.0.0.1 で待ち受け、来た接続を数える)
  let connected = 0
  const server = createServer((s) => {
    connected++
    s.destroy()
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  const port = (server.address() as import("node:net").AddressInfo).port
  const cache = mkdtempSync(join(dir, "favicons-"))
  for (const h of [`127.0.0.1:${port}`, `localhost:${port}`, `[::ffff:127.0.0.1]:${port}`])
    if (await fetchIcon(h).catch(() => undefined)) fail(`手元のアドレス ${h} からアイコンを取る`)
  await httpsGet(new URL(`https://127.0.0.1:${port}/`), 1000).then(
    () => fail("本物の取得が手元のアドレス 127.0.0.1 へ取りに行く"),
    () => {},
  )
  const real = await linkIcons([`127.0.0.1:${port}`, `localhost:${port}`, "10.0.0.1", "wiki.internal"], { dir: cache })
  if (Object.keys(real).length) fail(`手元・社内のホストのアイコンが入る(${Object.keys(real).join(" ")})`)
  server.close()
  if (connected) fail(`手元のアドレスへ ${connected} 回つないだ`)

  // 文書とデータのリンクから、https のホストだけを集める(画像と、画像を包んだリンクは入れない)
  const sample = { text: "[例](https://sample.example/)" }
  const v = validate({
    feature: { id: "x", title: "x" },
    doc: "# x\n\n[a](https://a.example/p?q=1) [b](http://b.example/) [c](https://c.example:8443/x)\n\n![画面](shot.png)\n\n[![画面](shot.png)](https://d.example/)\n\n```timeline\n09:12 [f](https://f.example/) を見た\n```\n\n````select 見る所\n--- 一つ目\n[g](https://g.example/)\n````\n\n```md\n[h](https://h.example/) はコードの中\n```",
    endpoints: [
      {
        id: "E-1",
        method: "POST",
        component: "API",
        path: "/x",
        requestExample: sample,
        response: { status: "200", example: sample },
        errors: [{ status: "400", example: sample }],
      },
    ],
    decisions: [{ id: "D-1", title: "決め", why: "[e](https://e.example/z) を読んだ" }],
  })
  const hosts = v.spec ? linkHosts([v.spec]) : []
  const want = ["a.example", "c.example:8443"]
  if (!want.every((h) => hosts.includes(h)) || hosts.includes("b.example") || hosts.includes("d.example")) fail(`集めるホストが違う(${hosts.join(" ")})`)
  if (!hosts.includes("f.example") || !hosts.includes("g.example")) fail(`図の部品(タイムライン)・項目のまとまりの中のリンクのホストを集めない(${hosts.join(" ")})`)
  if (hosts.includes("sample.example")) fail("API の JSON 例に含まれるホストまで集める")
  if (hosts.includes("h.example")) fail("コードの囲みの中のリンクのホストまで集める")
  if (!hosts.includes("e.example")) fail(`データの文のリンクのホストを集めない(${hosts.join(" ")})`)

  // head の <link rel="icon">(暗い背景用は外す)、なければ /favicon.ico。中身は頭のバイトで見分ける
  const t = (head, more = {}) => fake({ "https://s.example/": page(head), ...more })
  {
    const f = t('<link rel="icon" href="/dark.svg" media="(prefers-color-scheme: dark)"><link rel="icon" sizes="32x32" href="/i/32.png">', {
      "https://s.example/i/32.png": { body: PNG },
    })
    const got = await fetchIcon("s.example", f.get)
    if (!got?.startsWith("data:image/png;base64,")) fail(`head の <link rel="icon"> の PNG を取らない(${got?.slice(0, 30)})`)
    if (f.calls.includes("https://s.example/dark.svg")) fail("暗い背景用のアイコン(media が dark)を取りに行く")
  }
  {
    const got = await fetchIcon("s.example", t("", { "https://s.example/favicon.ico": { body: SVG } }).get)
    if (!got?.startsWith("data:image/svg+xml;base64,")) fail("head にアイコンがないとき /favicon.ico を見ない")
  }
  const none = async (label, more, head = '<link rel="icon" href="/x">') => {
    const got = await fetchIcon("s.example", t(head, { "https://s.example/x": more, "https://s.example/favicon.ico": more }).get)
    if (got) fail(`${label}のアイコンを埋め込む`)
  }
  await none("HTML(画像でない中身)", { body: "<!doctype html><title>404</title>" })
  await none(`${LINK_ICON_MAX / 1024}KB を超える`, { body: Buffer.concat([PNG, Buffer.alloc(LINK_ICON_MAX)]) })
  await none("script を含む SVG", { body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' })
  await none("イベントを持つ SVG", { body: '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><rect/></svg>' })
  await none("外を参照する SVG", { body: '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://t.example/p.png"/></svg>' })
  await none("file: を含む SVG", { body: '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(file:///x)"/></svg>' })
  // 転送は https で、手元でない先だけをたどる
  for (const [label, location] of [
    ["http への転送", "http://s.example/i.png"],
    ["手元のアドレスへの転送", "https://127.0.0.1/i.png"],
  ]) {
    const f = t('<link rel="icon" href="/x">', { "https://s.example/x": { status: 302, location }, "https://s.example/favicon.ico": { status: 302, location } })
    if (await fetchIcon("s.example", f.get)) fail(`${label}の先のアイコンを埋め込む`)
    if (f.calls.includes(new URL(location).href)) fail(`${label}をたどって取りに行く`)
  }

  // キャッシュ: 取れたものは 30 日使い、取れなかったことも短い期間覚えて毎回は待たない。期限が過ぎれば取り直す
  {
    const cdir = mkdtempSync(join(dir, "favicons-"))
    const ok = t('<link rel="icon" href="/i.png">', { "https://s.example/i.png": { body: PNG } })
    const now = Date.UTC(2026, 0, 1)
    const first = await linkIcons(["s.example"], { get: ok.get, dir: cdir, now })
    if (!first["s.example"]) fail("取ったアイコンを返さない")
    const again = fake({})
    const second = await linkIcons(["s.example"], { get: again.get, dir: cdir, now: now + 29 * 864e5 })
    if (!second["s.example"] || again.calls.length) fail("期限の中でもキャッシュを使わず取りに行く")
    await linkIcons(["s.example"], { get: again.get, dir: cdir, now: now + 31 * 864e5 })
    if (!again.calls.length) fail("30 日を過ぎてもキャッシュのアイコンを取り直さない")
    const down = fake({ "https://m.example/": new Error("ネットがない"), "https://m.example/favicon.ico": new Error("ネットがない") })
    const miss = await linkIcons(["m.example"], { get: down.get, dir: cdir, now })
    if (Object.keys(miss).length) fail("取れないサイトにアイコンを入れる")
    const later = fake({})
    await linkIcons(["m.example"], { get: later.get, dir: cdir, now: now + 3600e3 })
    if (later.calls.length) fail("取れなかったサイトを、次の書き出しでもすぐに取りに行く(待たされる)")
    await linkIcons(["m.example"], { get: later.get, dir: cdir, now: now + 2 * 864e5 })
    if (!later.calls.length) fail("取れなかったサイトを、短い期限が過ぎても取り直さない")
    // 置いたキャッシュの中身を差し替えられても、確かめを通らないものは使わない
    writeFileSync(join(cdir, "bad.example"), JSON.stringify({ at: now, data: `data:image/svg+xml;base64,${Buffer.from("<svg><script>x</script></svg>").toString("base64")}` }))
    const bad = await linkIcons(["bad.example"], { get: fake({}).get, dir: cdir, now })
    if (bad["bad.example"]) fail("キャッシュの中の script 入りの SVG を使う")
  }
  // 返事のないサイトでも、全体の上限で待つのをやめる(アイコンなしで書き出す)
  {
    const t0 = performance.now()
    const hang = { get: () => new Promise<never>(() => {}) }
    const got = await linkIcons(["slow.example"], { get: hang.get, dir: mkdtempSync(join(dir, "favicons-")), totalMs: 200 })
    if (Object.keys(got).length || performance.now() - t0 > 2000) fail(`返事のないサイトを全体の上限を越えて待つ(${Math.round(performance.now() - t0)}ms)`)
  }
}

/** 書き出した HTML の文書のデータ */
const embedded = (html) => JSON.parse(html.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1])

export async function checkLinkIcons({ browser, base, dir, failures, cliAny }) {
  const fail = (m) => failures.push(`[リンクのアイコン] ${m}`)
  const d = join(dir, "linkicons")
  const cache = join(dir, "linkicons-cache")
  mkdirSync(d, { recursive: true })
  mkdirSync(cache, { recursive: true })
  // 置いたキャッシュ: example.com は取れたアイコン、example.org は取れなかった印(どちらも期限の中なのでネットには出ない)
  writeFileSync(join(cache, "example.com"), JSON.stringify({ at: Date.now(), data: `data:image/png;base64,${PNG.toString("base64")}` }))
  writeFileSync(join(cache, "example.org"), JSON.stringify({ at: Date.now() }))
  writeFileSync(
    join(d, "linkicons.md"),
    "# リンクのアイコン\n\n## [見出しの中](https://example.com/h)\n\n文の中の [アイコンのあるリンク](https://example.com/a) と [取れなかったリンク](https://example.org/r2/) と [http のリンク](http://example.com/c)。\n\n| 列 | 行き先 |\n| --- | --- |\n| 表 | [セルの中](https://example.com/t) |\n\n- [ ] [チェックリストの中](https://example.com/l)\n\n> [!NOTE]\n> [注記の中](https://example.com/n)\n",
  )
  const env = { ...process.env, DEVVIEW_FAVICONS: cache, DEVVIEW_LINK_ICONS: "" }
  const out = join(dir, "linkicons.html")
  const pub = await cliAny(["publish", join(d, "linkicons.md"), "-o", out], { env })
  if (pub.code) return fail(`アイコンのキャッシュがあると publish できない(${pub.out.slice(0, 200)})`)
  const icons = embedded(readFileSync(out, "utf8")).linkIcons ?? {}
  if (!icons["example.com"]?.startsWith("data:image/png;base64,")) fail(`取ったアイコンが HTML に data URL で入らない(${Object.keys(icons).join(" ")})`)
  if (icons["example.org"]) fail("取れなかったサイトのアイコンが入る")
  // 止める口: --no-link-icons と DEVVIEW_LINK_ICONS=0 では、キャッシュがあっても入れない
  for (const [label, args, e] of [
    ["--no-link-icons", ["--no-link-icons"], env],
    ["DEVVIEW_LINK_ICONS=0", [], { ...env, DEVVIEW_LINK_ICONS: "0" }],
  ] as const) {
    const o = join(dir, "linkicons-off.html")
    const r = await cliAny(["publish", join(d, "linkicons.md"), "-o", o, ...args], { env: e })
    if (r.code) fail(`${label} で publish できない(${r.out.slice(0, 200)})`)
    else if (Object.keys(embedded(readFileSync(o, "utf8")).linkIcons ?? {}).length) fail(`${label} でもアイコンを入れる`)
  }

  // 開いた画面: アイコンのあるリンクは文字の前にアイコン(矢印は重ねない)、ないリンクは後ろに外への矢印。外へは通信しない
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: "reduce", colorScheme: scheme })
    const pg = await ctx.newPage()
    const outside = []
    const errors = []
    pg.on("pageerror", (e) => errors.push(e.message))
    pg.on("request", (r) => {
      const u = r.url()
      if (!u.startsWith("data:") && !u.startsWith("blob:") && !u.startsWith(base)) outside.push(u.slice(0, 80))
    })
    await pg.goto(base + "linkicons.html")
    await pg
      .locator("main article")
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {})
    // カタログ全体のレイアウトが動いてもホバー対象がずれないよう、小さな文書で行き先まで確かめる。
    const ext = pg.locator('main a[data-external-link][href="https://example.org/r2/"]')
    await ext.hover({ timeout: 5000 })
    const tip = pg.locator("[data-link-tip]")
    await tip.waitFor({ state: "visible", timeout: 4000 })
    const target = await tip.evaluate((e) => ({ text: e.textContent, host: e.firstElementChild.textContent, bold: getComputedStyle(e.firstElementChild).fontWeight }))
    if (target.host !== "example.org" || +target.bold < 600 || target.text !== "example.org/r2/") fail(`${scheme}: ツールチップに太字のホストとパスが表示されない(${target.text})`)
    await pg.mouse.move(0, 0)
    const r = await pg.evaluate(() =>
      [...document.querySelectorAll("main a[data-external-link]")].map((a) => {
        const img = a.querySelector("img[data-link-icon]")
        const box = img?.getBoundingClientRect()
        const text = [...a.childNodes].map((n) => n.textContent).join("")
        // アイコンは最初の字と同じ行(上端が離れない)
        const range = document.createRange()
        const t = img?.nextSibling
        if (t) {
          range.setStart(t, 0)
          range.setEnd(t, 1)
        }
        const first = t ? range.getBoundingClientRect() : undefined
        return {
          text,
          href: a.getAttribute("href"),
          src: img?.getAttribute("src")?.slice(0, 22),
          arrow: a.querySelectorAll("svg").length,
          size: box ? [Math.round(box.width), Math.round(box.height)] : undefined,
          font: parseFloat(getComputedStyle(a).fontSize),
          sameLine: box && first ? Math.abs(box.top + box.height / 2 - (first.top + first.height / 2)) < first.height / 2 : true,
          bg: img ? getComputedStyle(img).backgroundColor : "",
        }
      }),
    )
    for (const l of r) {
      const has = l.href.startsWith("https://example.com/")
      if (has && l.src !== "data:image/png;base64,") fail(`${scheme}: ${l.text} の前にアイコンが出ない(${l.src})`)
      if (has && l.arrow) fail(`${scheme}: アイコンのあるリンク ${l.text} にも外への矢印が付く`)
      if (!has && (l.src || l.arrow !== 1)) fail(`${scheme}: アイコンのないリンク ${l.text} に外への矢印が1つ付かない(アイコン ${l.src} / 矢印 ${l.arrow})`)
      if (l.size && (Math.abs(l.size[0] - l.font) > 1.5 || Math.abs(l.size[1] - l.font) > 1.5))
        fail(`${scheme}: ${l.text} のアイコンが文字の高さ(${l.font}px)に合わない(${l.size.join("×")})`)
      if (!l.sameLine) fail(`${scheme}: ${l.text} のアイコンが最初の字と同じ行にない`)
      // ダークでは黒いアイコンが沈まないよう明るい札に載せる。ライトは地を付けない
      if (has && scheme === "dark" && /rgba\(0, 0, 0, 0\)|transparent/.test(l.bg)) fail(`dark: ${l.text} のアイコンに明るい札がない`)
      if (has && scheme === "light" && !/rgba\(0, 0, 0, 0\)|transparent/.test(l.bg)) fail(`light: ${l.text} のアイコンに地の色が付く(${l.bg})`)
    }
    if (r.filter((l) => l.src).length < 5) fail(`${scheme}: 見出し・文・表・チェックリスト・注記のリンクのアイコンが揃わない(${r.filter((l) => l.src).length} 個)`)
    if (outside.length) fail(`${scheme}: アイコンを埋め込んだ HTML が外へ通信する(${outside.join(" ")})`)
    if (errors.length) fail(`${scheme}: エラー(${errors.join(" | ")})`)
    await ctx.close()
  }
}
