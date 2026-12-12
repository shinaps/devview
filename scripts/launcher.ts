#!/usr/bin/env bun
// bunx は同一 URL の tarball を再利用する。起動用ファイルだけを固定し、本体はタグ別の URL で取得する。
const releases = "https://github.com/shinaps/devview/releases"
const response = await fetch(releases + "/latest", { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(15000) })
const location = response.headers.get("location")
const tag = location?.split("/").pop()
if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag) || location !== releases + "/tag/" + tag) {
  console.error("GitHub Releases で DevView の最新版を確認できませんでした。")
  process.exit(1)
}
const pkg = releases + "/download/" + tag + "/devview.tgz"
process.execve(process.execPath, [process.execPath, "x", "-p", pkg, "devview", ...process.argv.slice(2)], process.env)
export {}
