import type { DocBlock, Question } from "../packages/schema/src/index.ts"

// 部品を選べただけでは拾えない、各ケースの資料と操作の条件。
export function checkPart(name: string, blocks: DocBlock[], questions: Question[], doc: string) {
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
      const items = collection?.items ?? []
      if (
        items.length !== 14 ||
        Array.from({ length: 14 }, (_, i) => i + 1).some(
          (n) => !items.some((x) => x.name === "第" + n + "商会" && [n % 2 ? "食品" : "衣料", "東西南"[(n - 1) % 3], "商品" + n].every((v) => x.values?.includes(v))),
        )
      )
        return "候補または比較列の過不足"
      if (items.every((x) => x.parts.some((p) => p.type === "md" && x.values?.filter((v) => p.text.includes(v)).length >= 2))) return "詳細で比較列を繰り返しています"
      break
    }
    case "parts-03":
      if (collection?.items.length !== 2 || !collection.items[0].notes?.includes("実物") || !collection.items[1].notes?.includes("質疑")) return "発表メモの不足"
      break
    case "parts-04": {
      const [first, next] = questions
      if (
        questions.length !== 2 ||
        !first.survey ||
        !next.survey ||
        !next.when ||
        next.when.question !== first.id ||
        first.options[next.when.option - 1]?.title !== "希望する" ||
        next.options.length
      )
        return "試食の希望と自由回答の分岐違い"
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
