import { existsSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
/** 使う Chrome の候補。DEVVIEW_CHROME・インストール済みの Chrome・Playwright のキャッシュの順。検査では軽い headless shell を優先できる */
export function chromes({ preferShell = false } = {}): { channel?: string; executablePath?: string }[] {
  if (process.env.DEVVIEW_CHROME) return [{ executablePath: process.env.DEVVIEW_CHROME }]
  const caches = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), "Library/Caches/ms-playwright"),
    join(homedir(), ".cache/ms-playwright"),
    join(homedir(), "AppData/Local/ms-playwright"),
  ].filter((d): d is string => !!d)
  const bins = ["Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "Chromium.app/Contents/MacOS/Chromium", "chrome", "chrome.exe"]
  const dirs = (d: string, prefix: string) =>
    existsSync(d)
      ? readdirSync(d, { withFileTypes: true })
          .filter((e) => e.isDirectory() && e.name.startsWith(prefix))
          .map((e) => join(d, e.name))
      : []
  const cached = caches
    .flatMap((c) => dirs(c, "chromium-").sort().reverse())
    .flatMap((d) => dirs(d, "chrome-").flatMap((x) => bins.map((b) => join(x, b))))
    .filter((p) => existsSync(p))
  const shells = preferShell
    ? caches
        .flatMap((c) => dirs(c, "chromium_headless_shell-").sort().reverse())
        .flatMap((d) => dirs(d, "chrome-headless-shell-").map((x) => join(x, process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell")))
        .filter((p) => existsSync(p))
    : []
  return [...shells.map((executablePath) => ({ executablePath })), { channel: "chrome" }, ...cached.map((executablePath) => ({ executablePath }))]
}

const NO_CHROME = "Chrome を起動できません。Google Chrome をインストールするか、DEVVIEW_CHROME に Chrome(Chromium)の実行ファイルのパスを入れてください。"

export async function launchBrowser(preferShell = false) {
  let chromium: typeof import("playwright-core").chromium
  try {
    ;({ chromium } = await import("playwright-core"))
  } catch {
    throw new Error("playwright-core を読み込めません。DevView の依存パッケージを確認してください。")
  }
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  for (const opts of chromes({ preferShell })) {
    browser = await chromium.launch(opts).catch(() => undefined)
    if (browser) break
  }
  if (!browser) throw new Error(NO_CHROME)
  return browser
}
