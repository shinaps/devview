import { expect, test } from "bun:test"
import { artifactName } from "../packages/cli/src/pr.ts"

test("資料名の再投稿は同じ名前に戻り、題の記号だけが違う別資料と衝突しない", () => {
  expect(artifactName("PR v1.2_確認-1")).toBe("PR v1.2_確認-1")
  const names = ["部品例 ｜ 構造・処理", "部品例 / 構造・処理", "⚡️", " ＃1 (変更) ", "前→後"].map(artifactName)
  expect(new Set(names).size).toBe(names.length)
  for (const name of names) {
    expect(name).toMatch(/^[\p{L}\p{N}]\p{M}*(?:[ ._-]*[\p{L}\p{N}]\p{M}*)*$/u)
    expect(artifactName(name)).toBe(name)
  }
})
