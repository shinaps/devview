import { movedExample } from "./links"
import { parseDoc, type Guide, type GuideItem, type GuidePage } from "@shinaps/devview-schema"
import { searchText } from "../lib/searchText"

export type GuideResult = (GuideItem | GuidePage) & { example?: string }

const normalize = (text: string) => searchText(text).trim()

// 見本名が検索語に合うときは、一覧の縮図と開いた先を同じ見本にする。
// 「選んで見る」が単独の場合だけが対象。複数の部品で構成する本文やレシピは分割しない。
function examplesOf(entry: GuideItem | GuidePage): { name: string; text: string; hit: GuideResult }[] {
  if ("title" in entry) {
    const block = entry.sections?.find((b) => b.type === "tabs")
    return (
      block?.tabs.map((t) => ({
        name: normalize(t.title),
        text: normalize([t.title, t.source, t.link?.title].join(" ")),
        hit: { ...entry, example: t.key, title: entry.title + " · " + t.title },
      })) ?? []
    )
  }

  if (!/^`{3,}select\b/.test(entry.body)) return []
  const blocks = parseDoc(entry.body)
  const block = blocks[0]
  if (blocks.length !== 1 || block?.type !== "select") return []
  const lines = entry.body.trimEnd().split("\n")
  return block.items.map(({ name, line }, i) => {
    const next = block.items[i + 1]
    const body = lines
      .slice(line, next ? next.line - 1 : -1)
      .join("\n")
      .trimEnd()
    return { name: normalize(name), text: normalize(name), hit: { ...entry, example: name, body } }
  })
}

// 本文の正規化はガイドを開いたときに一度だけ行う。
export function guideSearch(guide: Pick<Guide, "pages" | "items" | "aliases">) {
  const index = [...guide.items, ...guide.pages].map((entry) => {
    const title = "name" in entry ? entry.name : entry.title
    const detail =
      "name" in entry
        ? [entry.use, entry.group, entry.how, entry.body]
        : [
            entry.description,
            entry.heading,
            entry.nav,
            ...(entry.keywords ?? []),
            entry.group,
            entry.source,
            ...(entry.sections ?? []).flatMap((block) => [
              block.title,
              ...(block.type === "markdown"
                ? [block.source]
                : block.type === "tabs"
                  ? block.tabs.flatMap((t) => [t.title, t.source, t.link?.title])
                  : block.links.flatMap((l) => [l.title, l.description])),
            ]),
          ]
    let examples: ReturnType<typeof examplesOf> | undefined
    const match = (terms: string[]) => {
      if (!terms.length) return
      examples ??= examplesOf(entry)
      return examples.find((x) => x.name === terms.join(" ")) ?? examples.find((x) => terms.every((t) => x.text.includes(t)))
    }
    return { entry, match, title: normalize(title), key: normalize(entry.key), text: normalize([title, entry.key, ...detail].join(" ")) }
  })
  return (query: string): GuideResult[] => {
    const term = normalize(query)
    if (!term) return guide.items
    const words = [...new Set(term.split(/\s+/))]
    const phrase = words.join(" ")
    // Enter は先頭の結果を開く。本文中の言及より部品名・レシピ名と識別子を優先し、同順位では掲載順を保つ。
    const results = index
      .filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ entry, match, title, key }) => {
        const exact = title === phrase || key === phrase || !!("title" in entry && entry.keywords?.some((word) => normalize(word) === phrase))
        const names = words.filter((word) => title.includes(word) || key.includes(word))
        const prefixes = names.filter((word) => title.startsWith(word) || key.startsWith(word))
        const example = match(words.filter((w) => !names.includes(w)))
        return { entry: example?.hit ?? entry, example: !!example, exact, matches: names.length, prefixes: prefixes.length }
      })
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.matches - a.matches || Number(b.example) - Number(a.example) || b.prefixes - a.prefixes)
      .map(({ entry }) => entry)
    // 旧名と見本名の組でも元の例へ案内し、本文から見つかった別の候補は残す。
    const moved = movedExample(guide.aliases, words[0], words[1])
    if (!moved || words.length > 2) return results
    const destination = index.find((x) => x.entry.key === moved.part)?.match([normalize(moved.example)])
    if (!destination || (words[1] && !destination.name.includes(words[1]))) return results
    return [destination.hit, ...results.filter((x) => x.key !== moved.part)]
  }
}

export function previewSource(item: GuideItem) {
  // 一覧では切り替え操作そのものを示す見本だけにメニューを残す。
  const [first, second] = parseDoc(item.body)
  return first?.type === "select" && !first.presentation && first.items.length > 1 && !item.keepMenu
    ? item.body
        .split("\n")
        .slice(first.items[0].line, first.items[1].line - 1)
        .join("\n")
        .trimEnd()
    : second
      ? item.body
          .split("\n")
          .slice(0, second.line - 1)
          .join("\n")
          .trimEnd()
      : item.body
}
