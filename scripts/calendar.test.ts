import { expect, test } from "bun:test"
import { parseDoc, docLinks } from "../packages/schema/src/index.ts"

function calendar(body: string, options = "") {
  const [block] = parseDoc("```calendar " + options + "\n" + body + "\n```")
  if (block.type !== "calendar") throw new Error("カレンダーとして読めない")
  return block
}

test("日付は閲覧地によらず暦日で扱い、時刻順に並べる", () => {
  const block = calendar(
    `2028-03-01 14:00 | 公開
2028-02-29..2028-03-01 | 確認 | color orange
2028-03-01 09:00-10:00 | 判定`,
    "week",
  )
  expect(block.issues).toEqual([])
  expect(block.focus).toBe(Date.UTC(2028, 1, 29))
  expect(block.events.map((e) => e.title)).toEqual(["確認", "判定", "公開"])
  expect(block.events[0]).toMatchObject({ end: Date.UTC(2028, 2, 1), color: "orange" })
  expect(calendar("2027-02-29 | A\n2027-13-01 | B\n2027-02-02..2027-02-01 | C\n2027-02-01 14:00-12:00 | D").issues.map((i) => i.path)).toEqual(
    [2, 3, 4, 5].map((n) => "文書 " + n + " 行目"),
  )
})

test("日別の未記録とゼロを区別し、重複した集計を行番号で知らせる", () => {
  const block = calendar("unit 件\n2026-12-02 | 0\n2026-12-02 | 3", "heatmap 2026-12-01")
  expect(block.focus).toBe(Date.UTC(2026, 11, 1))
  expect(block.events.map((e) => e.value)).toEqual([0])
  expect(block.issues.map((i) => i.path)).toEqual(["文書 4 行目"])
})

test("月をまたぐ予定のリンクを元の行で検査する", () => {
  expect(docLinks([calendar("2027-03-30..2027-04-03 | [発表](probe.detail.md)")])).toEqual([{ href: "probe.detail.md", line: 2 }])
})
