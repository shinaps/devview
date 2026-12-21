import { checkPart } from "../evals/parts.ts"
import { evidenceText } from "../evals/facts.ts"
import { Spec, parseDoc } from "../packages/schema/src/index.ts"
import { expect, test } from "bun:test"
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("採点で初稿の欠落や壊れたデータを見落とさず、他の文書は最後まで採点する", () => {
  const root = mkdtempSync(join(tmpdir(), "devview-eval-"))
  try {
    const draft = (name: string) => {
      const dir = join(root, name, ".devview")
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(root, name, "brief.md"), "依頼")
      return dir
    }
    mkdirSync(join(draft("empty"), "sample.md"))
    const mixed = draft("mixed")
    copyFileSync(join(import.meta.dir, "../examples/order-payments.json"), join(mixed, "brief.json"))
    writeFileSync(join(mixed, "brief.md"), "# 一覧\n```devview api\n```")
    const broken = draft("broken")
    writeFileSync(join(broken, "sample.md"), "# 文書")
    writeFileSync(join(broken, "sample.json"), "{")
    // 読むための依頼に実行可能なコードを混ぜても、ふつうのコード例として通さない。
    writeFileSync(join(draft("extra-03"), "example.md"), "# 例\n```tsx\nconst n = 1\n```\n```react-live\nexport default () => <b>例</b>\n```")
    const repeated = draft("extra-04")
    for (const name of ["one", "two"]) writeFileSync(join(repeated, name + ".md"), "# 月額\n```calc\n人数 = 10人 | 資料\n月額 = 人数 × 800 | 円\n```")
    const flow = draft("flow")
    for (const file of ["inline-flow.md", "inline-flow.json"]) copyFileSync(join(import.meta.dir, "fixtures", file), join(flow, file))
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../evals/collect.ts"), root, "--strict", "--json"])
    expect(result.exitCode).toBe(1)
    const rows = JSON.parse(result.stdout.toString())
    expect(rows.map((r) => [r.case, r.check.ok])).toEqual([
      ["broken", false],
      ["empty", false],
      ["extra-03", true],
      ["extra-04", true],
      ["extra-04", true],
      ["flow", true],
      ["mixed", true],
    ])
    expect(rows[2].misused).toEqual(["React操作デモ", "部品上限超過"])
    expect(rows[2].missing).toEqual([])
    expect(rows[3].misused).toEqual(["文書の重複"])
    expect(rows[6].parts).toEqual({ API: 1, イベント: 1 })
    expect(rows[5].parts).toEqual({ 手順図: 1 })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("本文と続きのページを事実照合の候補に含める", () => {
  const spec = Spec.parse({
    feature: { id: "x", title: "確認", summary: "停止の告知" },
    doc: "期限が違う",
    pages: [{ id: "next", title: "照合", doc: "復旧できない" }],
  })
  expect(evidenceText(spec)).toContain("期限が違う")
  expect(evidenceText(spec)).toContain("復旧できない")
})

test("比較表の回答条件を逆にした初稿を見逃さない", () => {
  const check = (yes: string, no: string, field = "人数") => {
    const doc = `| 試食 | ${field} |\n|---|---|\n| 希望する | ${yes} |\n| 希望しない | ${no} |`
    return checkPart("parts-04", parseDoc(doc), doc)
  }
  expect(check("必須", "不要")).toBeUndefined()
  expect(check("入力が必要", "不要")).toBeUndefined()
  expect(check("人数以外を入力", "不要")).toBeDefined()
  expect(check("入力は必須ではない", "不要")).toBeDefined()
  expect(check("メールアドレスのみ入力", "不要")).toBeDefined()
  expect(check("入力は任意", "不要")).toBeDefined()
  expect(check("メールアドレス必須", "不要", "回答項目")).toBeDefined()
  expect(check("不要", "必須")).toBeDefined()
})
