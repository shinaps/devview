import { test, expect } from "bun:test"
import { grammarsFor } from "../packages/cli/src/highlight.ts"

test("色付け用の SQL 文法は Ruby のヒアドキュメントで使うときだけ含める", async () => {
  const names = async (text: string) => (await grammarsFor(["ruby"], [{ lang: "ruby", text }])).map((g) => g.name).sort()
  expect(await names("def up\n  add_index :orders, :user_id\nend")).toEqual(["ruby"])
  expect(await names("def up\n  execute <<~SQL\n    SELECT id FROM orders\n  SQL\nend")).toEqual(["ruby", "sql"])
})
