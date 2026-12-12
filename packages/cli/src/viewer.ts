import { existsSync, readdirSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
export const REPO = resolve(here, "../../..")
export const VIEWER_DIST = resolve(here, "../../viewer/dist")
export const NOT_BUILT = `ビューアがビルドされていません。開発版は ${REPO} で bun run build を実行してください。配布版は https://github.com/shinaps/devview の手順で更新してください。`
/** ビューアのソース(とスキーマ)が dist より新しいか。リポジトリを直接リンクして使うので、ビルドし忘れると古い見た目で書き出してしまう */
export function viewerIsStale(): boolean {
  const built = join(VIEWER_DIST, "index.html")
  if (!existsSync(built)) return false
  const since = statSync(built).mtimeMs
  const newer = (dir: string): boolean =>
    existsSync(dir) &&
    readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? newer(join(dir, e.name)) : (statSync(join(dir, e.name), { throwIfNoEntry: false })?.mtimeMs ?? 0) > since,
    )
  return [resolve(here, "../../viewer/src"), resolve(here, "../../schema/src")].some(newer)
}
export const STALE = `ビューアのソースがビルドより新しくなっています。${REPO} で bun run build を実行してください。`
