import { execFile } from "node:child_process"
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import type { Browser, Page } from "playwright-core"
import { launch } from "./chrome.ts"

const cli = "packages/cli/bin/devview.js"
export async function openApiPreview(page: Page) {
  const article = page.locator("main article")
  const link = article.getByText("API の詳細", { exact: true })
  await link.evaluate((e) => e.scrollIntoView({ block: "center" }))
  await link.hover()
  await page.locator("[data-link-peek]").click()
  await article.getByText("同じ注文の ID で2回呼ばれたら、前の結果を返します。").waitFor()
}

async function checkDaily(browser: Browser) {
  const page = await browser.newPage({ reducedMotion: "reduce" })
  const dir = mkdtempSync(join(tmpdir(), "devview-daily-"))
  const html = join(dir, "order-payments.html")
  const md = join(dir, "demo.md")
  try {
    page.setDefaultTimeout(5000)
    const errors: Error[] = []
    page.on("pageerror", (e) => errors.push(e))
    await new Promise<void>((ok, fail) => execFile(process.execPath, [cli, "publish", "examples/order-payments.md", "--no-link-icons", "-o", html], (e) => (e ? fail(e) : ok())))
    await page.goto(pathToFileURL(html).href)
    const article = page.locator("main article")
    await article.locator(".react-flow__node-comp").first().waitFor()
    await openApiPreview(page)

    // 固定ポートを確保せず、serve が通知した URL に接続する。
    writeFileSync(md, "# 保存テスト\n\n最初の本文\n")
    const server = Bun.spawn([process.execPath, cli, "serve", md, "--port", "0", "--no-link-icons"], { stdout: "pipe", stderr: "inherit" })
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("serve の起動が時間切れ")), 5000)
        const reader = server.stdout.getReader()
        let log = ""
        const read = async () => {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) throw new Error("serve が URL を通知せずに終了")
            log += new TextDecoder().decode(value)
            const match = log.match(/http:\/\/127\.0\.0\.1:\d+\//)
            if (match) return match[0]
          }
        }
        read()
          .then(resolve, reject)
          .finally(() => clearTimeout(timer))
      })
      await page.goto(url)
      await article.getByText("最初の本文").waitFor()
      appendFileSync(md, "\n保存後の本文\n")
      await article.getByText("保存後の本文").waitFor()
    } finally {
      server.kill()
      await server.exited
    }
    if (errors.length) throw new AggregateError(errors, "ビューアで例外が発生")
  } finally {
    await page.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const browser = await launch()
  try {
    await checkDaily(browser)
  } finally {
    await browser.close()
  }
}
