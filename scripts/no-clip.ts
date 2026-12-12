// 図や文書の文字を … や行数の上限で切る書き方を禁じる(図の文字は省略しない。読めなくなるため)。
// 箱の大きさは文字を測って決め、入らなければ折り返す。ナビの1行ラベルだけ、本文と title に全文を残して省略できる。
import { readdirSync, readFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const src = resolve(fileURLToPath(import.meta.url), "../../packages/viewer/src")
const files = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "ui" ? [] : files(join(d, e.name))) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []))
const bad = files(src).flatMap((f) =>
  readFileSync(f, "utf8")
    .split("\n")
    .flatMap((l, i) =>
      !(f === join(src, "components/ReaderFrame.tsx") && l.includes('className="truncate"')) &&
      /\b(truncate|line-clamp-\w+|text-ellipsis)\b|textOverflow/.test(l) &&
      !/^\s*(\/\/|\*|\{\/\*)/.test(l)
        ? [`${relative(src, f)}:${i + 1}: ${l.trim().slice(0, 100)}`]
        : [],
    ),
)
if (bad.length) {
  console.error("文字を省略する書き方は使わない(箱の大きさを文字に合わせ、折り返す):\n" + bad.join("\n"))
  process.exit(1)
}
