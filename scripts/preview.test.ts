import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { preview } from "../packages/cli/src/preview.ts"

test("サイトの相対画像と文字参照を解決し、非公開の転送先にはアクセスしない", async () => {
  const png = readFileSync(new URL("../catalog/album@2x.png", import.meta.url))
  const page = Buffer.from('<meta property="og:title" content="A &amp; B"><meta property="og:image" content="/image?a=1&amp;b=2">')
  const url = "https://example.org/page"
  expect(await preview(url, async (u) => ({ status: 200, body: u.href === url ? page : u.href === "https://example.org/image?a=1&b=2" ? png : Buffer.alloc(0) }))).toEqual({
    title: "A & B",
    image: "data:image/png;base64," + png.toString("base64"),
  })
  const calls: string[] = []
  await preview(url, async (u) => {
    calls.push(u.href)
    return { status: 302, location: "https://127.0.0.1/", body: Buffer.alloc(0) }
  })
  expect(calls).toEqual([url])
})
