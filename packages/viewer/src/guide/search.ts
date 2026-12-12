import type { Guide, GuideItem, GuideRecipe } from "@shinaps/devview-schema"
import { searchText } from "../lib/searchText"

export type GuideResult = GuideItem | GuideRecipe

const normalize = (text: string) => searchText(text).trim()

// 本文の正規化はガイドを開いたときに一度だけ行う。
export function guideSearch(guide: Guide) {
  const index = [...guide.items, ...guide.recipes].map((entry) => {
    const title = "name" in entry ? entry.name : entry.title
    const detail = "name" in entry ? [entry.use, entry.group, entry.how, entry.body] : ["分析レシピ recipe", entry.description]
    return { entry, title: normalize(title), key: normalize(entry.key), text: normalize([title, entry.key, ...detail].join(" ")) }
  })
  return (query: string): GuideResult[] => {
    const term = normalize(query)
    if (!term) return guide.items
    const words = [...new Set(term.split(/\s+/))]
    const phrase = words.join(" ")
    // Enter は先頭の結果を開く。本文中の言及より部品名・レシピ名と識別子を優先し、同順位では掲載順を保つ。
    return index
      .filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ entry, title, key }) => {
        const exact = title === phrase || key === phrase
        const names = words.filter((word) => title.includes(word) || key.includes(word))
        const prefixes = names.filter((word) => title.startsWith(word) || key.startsWith(word))
        return { entry, exact, matches: names.length, prefixes: prefixes.length }
      })
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.matches - a.matches || b.prefixes - a.prefixes)
      .map(({ entry }) => entry)
  }
}
