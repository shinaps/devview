import { evidenceText } from "../evals/facts.ts"
import { Spec } from "../packages/schema/src/index.ts"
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

test("本文と同じく、配置した部品だけを事実照合の候補に含める", () => {
  const spec = Spec.parse({
    feature: { id: "x", title: "確認", summary: "停止の告知" },
    questions: [{ id: "Q-1", text: "期限", metrics: [{ name: "日数", unit: "日" }, { name: "未入力" }], options: [{ title: "案", values: { 日数: 0 } }] }],
    doc: "参照だけ [[I-1]]",
    impacts: [{ id: "I-1", when: "停止", then: "復旧できない" }],
    review: {
      focus: [{ id: "R-1", title: "上限", aspect: "reliability", ask: "redeem で同時に更新すると上限を超える。" }],
      items: [
        { target: "I-1", status: "diff", note: "期限が違う" },
        { target: "unused", status: "ok", code: [{ path: "hidden.ts" }] },
      ],
    },
    pages: [{ id: "next", title: "照合", doc: "```devview review\n```" }],
  })
  const initial = evidenceText(spec)
  expect(initial).toContain("期限が違う")
  expect(initial).toContain("停止の告知")
  expect(initial).not.toContain("hidden.ts")
  expect(initial).not.toContain("復旧できない")
  expect(initial).not.toContain("redeem")
  const shown = evidenceText({ ...spec, doc: "```devview R-1 Q-1\n```\n```devview impacts\n```" })
  expect(shown).toContain("復旧できない")
  expect(shown).toContain("redeem")
  expect(shown).toContain("日数 0日")
  expect(shown).not.toContain("未入力")
})
