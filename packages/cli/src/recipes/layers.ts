import { Transpiler } from "bun"
import { posix } from "node:path"
import { add, block, git, label, ranked, table } from "./report.js"

type File = { path: string; oid: string; size: number }
const source = /\.[cm]?[jt]sx?$/
const manifest = /(^|\/)package\.json$/

// 作業ツリーやシンボリックリンクはたどらない。Git のオブジェクトを数 MB ずつ読む。
function* contents(files: File[]) {
  let i = 0
  while (i < files.length) {
    const batch: File[] = []
    let bytes = 0
    while (i < files.length && bytes < 4 * 1024 * 1024 && batch.length < 500) {
      const file = files[i++]
      batch.push(file)
      bytes += file.size
    }
    const data = git(["cat-file", "--batch"], batch.map((f) => f.oid + "\n").join(""))
    let offset = 0
    for (const file of batch) {
      const end = data.indexOf(10, offset)
      if (end < 0 || data.toString("ascii", offset, end) !== file.oid + " blob " + file.size) throw new Error("Git のファイルを取得できません")
      offset = end + 1
      yield [file.path, data.toString("utf8", offset, offset + file.size)] as const
      offset += file.size + 1
    }
  }
}

function area(path: string) {
  const dirs = path.split("/").slice(0, -1)
  if (!dirs.length) return "ルート"
  if (["packages", "apps", "services", "src", "lib", "modules"].includes(dirs[0])) return dirs.slice(0, 2).join("/")
  return dirs[0]
}

function fileTree(paths: string[], refs: Map<string, Set<string>>) {
  const tree: string[] = []
  let previous: string[] = []
  for (const path of paths) {
    const segments = path.split("/")
    const file = segments.pop()!
    let shared = 0
    while (shared < segments.length && segments[shared] === previous[shared]) shared++
    for (let i = shared; i < segments.length; i++) tree.push("  ".repeat(i) + label(segments[i]).replace(/\s/g, "␠") + "/")
    const targets = refs.get(path)
    tree.push("  ".repeat(segments.length) + label(file).replace(/\s/g, "␠") + (targets ? "  → " + [...targets].map(label).join(", ") : ""))
    previous = segments
  }
  return block("tree", tree)
}

// 数千行を同時に描くと、ファイル名ごとにアイコンと説明の DOM が増える。
// 明細を切り替えても上の集計はリポジトリ全体のままにする。
function fileList(paths: string[], refs: Map<string, Set<string>>) {
  const size = 200
  if (paths.length <= size) return fileTree(paths, refs)
  const pages = ["````select ファイル"]
  for (let i = 0; i < paths.length; i += size) {
    const group = paths.slice(i, i + size)
    pages.push(`--- ${i + 1}〜${i + group.length} / ${paths.length}`, fileTree(group, refs))
  }
  return [...pages, "````"].join("\n")
}

function resolveRelative(path: string, name: string, paths: Set<string>) {
  const target = posix.join(posix.dirname(path), name)
  if (paths.has(target)) return target
  // ESM と CommonJS の明示的な拡張子は、同じ形式の TypeScript ソースにだけ対応させる。
  const match = /\.([mc]?)js$/.exec(target)
  if (match?.[1]) {
    const file = target.slice(0, -2) + "ts"
    return paths.has(file) ? file : undefined
  }
  const base = target.replace(/\.js$/, "")
  const suffixes = match ? [".ts", ".tsx"] : [".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"]
  return suffixes.map((x) => base + x).find((x) => paths.has(x))
}

export function layers(ref: string) {
  const files: File[] = []
  for (const line of git(["ls-tree", "-rlz", "--full-tree", ref]).toString().split("\0")) {
    const match = /^100\d{3} blob (\w+) +([0-9]+)\t([\s\S]*)$/.exec(line)
    if (match && (source.test(match[3]) || manifest.test(match[3]))) files.push({ path: match[3], oid: match[1], size: Number(match[2]) })
  }
  const paths = new Set(files.filter((f) => source.test(f.path)).map((f) => f.path))
  if (!paths.size) throw new Error("選択した Git の版に JavaScript / TypeScript のソースがありません")
  const groups = new Map<string, number>()
  for (const path of paths) add(groups, area(path))
  const readable = files.filter((f) => f.size <= 1024 * 1024)
  const packages = new Map<string, string>()
  for (const [path, text] of contents(readable.filter((f) => manifest.test(f.path)))) {
    try {
      const name = JSON.parse(text).name
      if (typeof name === "string" && name && path !== "package.json") packages.set(name, area(path))
    } catch {
      /* package.json から名前を読めなければ、その別名を解決しない。 */
    }
  }
  const plain = new Transpiler({ loader: "ts" }),
    jsx = new Transpiler({ loader: "tsx" })
  const edges = new Map<string, number>()
  const refs = new Map<string, Set<string>>()
  let scanned = 0
  for (const [path, text] of contents(readable.filter((f) => source.test(f.path)))) {
    const from = area(path)
    let imports
    try {
      imports = (/\.[cm]?ts$/.test(path) ? plain : jsx).scanImports(text.replace(/^#![^\n]*/, ""))
    } catch {
      continue
    }
    scanned++
    for (const dep of imports) {
      const name = dep.path
      let to = packages.get(name)
      if (name.startsWith(".")) {
        const resolved = resolveRelative(path, name, paths)
        if (resolved) to = area(resolved)
      }
      if (!to || to === from || !groups.has(to)) continue
      if (!refs.has(path)) refs.set(path, new Set())
      const targets = refs.get(path)!
      if (targets.has(to)) continue
      targets.add(to)
      add(edges, from + "\0" + to)
    }
  }
  const counts = ranked(groups)
  const links = [...edges]
    .map(([key, count]) => {
      const [from, to] = key.split("\0")
      return { from, to, count }
    })
    .sort((a, b) => b.count - a.count)
  return [
    "# コードの構成と依存関係",
    "JavaScript と TypeScript の静的な参照を調べました。「ファイルの分布」にあるディレクトリごとに配下のファイルをまとめ、同じ区分内の参照を除いています。ビルド設定やテストも含みます。",
    block("stats", [groups.size + "件 | ディレクトリ", scanned + " / " + paths.size + " | 解析したファイル", links.length + "組 | ディレクトリ間の参照"]),
    ...(links.length
      ? [
          "## どこから読み込んでいるか",
          table(
            ["参照元", "参照先", "参照元ファイル数"],
            links.map((x) => [label(x.from), label(x.to), x.count]),
          ),
        ]
      : ["ディレクトリ間の参照は検出できませんでした。"]),
    "## ファイルの分布",
    table(
      ["ディレクトリ", "ファイル数"],
      counts.map(([name, n]) => [label(name), n]),
    ),
    "## 調べた範囲",
    "相対パスとリポジトリ内のパッケージ名で特定できた import を集計しました。型だけの参照、独自の別名、動的に決まる呼び出し、HTTP 通信は網羅していません。1 MiB を超えるファイルや構文を読み取れないファイルは件数にのみ含めます。",
    "## ファイル別の参照先",
    "矢印は参照先のディレクトリを示します。",
    fileList([...paths], refs),
  ]
}
