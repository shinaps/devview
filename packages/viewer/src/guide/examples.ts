import { parseDoc, type GuideItem } from "@shinaps/devview-schema"

// 作例の前にある書式の早見表は、見本やコピー対象の Markdown とは分ける。
export function example(item: GuideItem) {
  const reference = item.body.match(/^\| 書けること [^]*?(?=\n\n)/)?.[0]
  const source = item.body.slice(reference?.length ?? 0).trim()
  const first = parseDoc(source)[0]
  // 複数の作例があるときは、一覧だけ先頭の作例に絞る。
  const preview =
    first?.type === "select" && first.items.length > 1 && item.key !== "select"
      ? source
          .split("\n")
          .slice(first.items[0].line, first.items[1].line - 1)
          .join("\n")
          .trimEnd()
      : source
  return { source, reference, preview, selectable: first?.type === "select" }
}
