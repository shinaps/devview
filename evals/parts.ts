import { TABLE_ROW, tableCells, type DocBlock } from "../packages/schema/src/index.ts"

// 部品を選べただけでは拾えない、各ケースの資料と操作の条件。
export function checkPart(name: string, blocks: DocBlock[], doc: string) {
  const collection = blocks.find((b) => b.type === "select")
  switch (name) {
    case "parts-01": {
      const events = blocks.find((b) => b.type === "calendar")?.events ?? []
      const expected: [number, number, string][] = [
        [1, 4, "研修"],
        [3, 3, "懇親会"],
        [8, 8, "見学"],
        [16, 16, "見学"],
        [17, 20, "展示"],
        [27, 27, "説明会"],
      ]
      if (
        events.length !== expected.length ||
        expected.some(([a, b, title]) => !events.some((e) => e.start === Date.UTC(2027, 3, a) && e.end === Date.UTC(2027, 3, b) && e.title.includes(title)))
      )
        return "予定の過不足または期間違い"
      break
    }
    case "parts-02": {
      const rows = doc
        .split("\n")
        .map((line) => line.split("|").map((cell) => cell.trim()))
        .filter((cells) => cells.some((cell) => /^第\d+商会$/.test(cell)))
      for (let n = 1; n <= 14; n++) {
        const row = rows.find((cells) => cells.includes("第" + n + "商会"))
        if (rows.length !== 14 || !row || ![n % 2 ? "食品" : "衣料", "東西南"[(n - 1) % 3], "商品" + n].every((v) => row.includes(v))) return "候補または比較列の過不足"
      }
      break
    }
    case "parts-03":
      if (collection?.items.length !== 2 || !collection.items[0].notes?.includes("実物") || !collection.items[1].notes?.includes("質疑")) return "発表メモの不足"
      break
    case "parts-04": {
      const rows = blocks.flatMap((b) =>
        b.type === "md"
          ? b.text
              .split("\n")
              .filter((l) => TABLE_ROW.test(l))
              .map(tableCells)
          : [],
      )
      const column = rows[0]?.findIndex((c) => c.includes("人数")) ?? -1
      const answers = (choice: string) => rows.filter((r) => r.some((c) => c.includes(choice))).map((r) => r[column] ?? r.join(" "))
      const yes = answers("希望する"),
        no = answers("希望しない")
      const skip = /不要|なし|聞かない|対象外|求めない|入力しない|^[ー—×-]$/
      if (
        yes.length !== 1 ||
        no.length !== 1 ||
        skip.test(yes[0]) ||
        /任意|省略可|必須ではない|必要ない|人数以外/.test(yes[0]) ||
        !(column < 0 ? /人数/ : /人数|^(?:必須|必要|○|(?:必ず|自由)?(?:記入|入力)(?:する|あり|[はが]?(?:必須|必要))?)$/).test(yes[0]) ||
        !skip.test(no[0])
      )
        return "希望するときだけ人数を聞く条件を確認できません"
      break
    }
    case "parts-05":
      if (!blocks.some((b) => b.type === "preview" && b.url === "https://shinaps.github.io/devview/")) return "公式サイトのURL違い"
      break
    case "parts-07": {
      if (collection?.presentation !== "deck") return "発表資料なし"
      const visible = collection.items
        .map(({ name, subtitle, takeaway, parts }) =>
          [name, subtitle, takeaway, ...parts.map((p) => (p.type === "md" ? p.text : JSON.stringify(p, (key, value) => (key === "line" ? undefined : value))))].join(" "),
        )
        .join("\n")
      const missing = ["420", "80", "58", "100"].filter((n) => !new RegExp(`(?<![0-9])${n}(?![0-9])`).test(visible.normalize("NFKC")))
      if (missing.length) return "発表にない測定値・条件: " + missing.join("、")
      break
    }
    case "parts-06": {
      const body = doc
        .trimStart()
        .replace(/^#{1,6} .+/, "")
        .trim()
      if (body.split(/[。！？\n]/).filter((s) => s.trim()).length !== 1 || !/月曜?.*火曜?/.test(body)) return "発送日の変更を一文で伝えてください"
    }
  }
}
