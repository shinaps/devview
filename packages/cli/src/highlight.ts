import { basename } from "node:path"
import { bundledLanguages, bundledLanguagesInfo, type BundledLanguage } from "shiki"
import type { LanguageRegistration } from "shiki/core"

/*
 * シンタックスハイライトの言語は CLI が決め、そのスペックが参照するファイルの言語の文法だけを HTML に入れる。
 * ビューアに固定の言語を同梱すると、使わない文法で HTML が重くなり、入れていない言語は色が付かない。
 * 参照ごとに選べば shiki の全言語に対応したまま、HTML には必要な分しか入らない。
 */

/** shiki の言語 id と別名(ts, py, rb, tf など)。拡張子の多くはこれで決まる */
const ALIASES = new Map(bundledLanguagesInfo.flatMap((i) => [i.id, ...(i.aliases ?? [])].map((k) => [k, i.id as BundledLanguage] as const)))

/** shiki の別名にない拡張子 */
const BY_EXT: Record<string, BundledLanguage> = {
  htm: "html", xhtml: "html", svg: "xml", plist: "xml", xib: "xml", storyboard: "xml", csproj: "xml", xaml: "xml",
  h: "c", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp", m: "objective-c", mm: "objective-cpp",
  rake: "ruby", gemspec: "ruby", ru: "ruby", gradle: "groovy", sc: "scala", psm1: "powershell", psd1: "powershell",
  ex: "elixir", exs: "elixir", ml: "ocaml", mli: "ocaml", pl: "perl", pm: "perl", sol: "solidity",
  patch: "diff", mk: "make", cfg: "ini", conf: "ini", env: "dotenv", tfstate: "json",
}

/** 拡張子で決まらないファイル名 */
const BY_NAME: Record<string, BundledLanguage> = {
  Makefile: "make", GNUmakefile: "make", makefile: "make", Gemfile: "ruby", Rakefile: "ruby", Podfile: "ruby", Fastfile: "ruby",
  Brewfile: "ruby", Vagrantfile: "ruby", Appfile: "ruby", "CMakeLists.txt": "cmake", "nginx.conf": "nginx", Jenkinsfile: "groovy",
  ".bashrc": "shellscript", ".zshrc": "shellscript", ".profile": "shellscript", ".envrc": "shellscript",
  ".gitconfig": "ini", ".editorconfig": "ini", ".npmrc": "ini",
}

export function langFor(path: string): BundledLanguage | undefined {
  const name = basename(path)
  if (BY_NAME[name]) return BY_NAME[name]
  if (/^(Dockerfile|Containerfile)\b/.test(name) || name.endsWith(".Dockerfile")) return "docker"
  if (name.startsWith(".env")) return "dotenv"
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  return BY_EXT[ext] ?? ALIASES.get(ext)
}

/**
 * 本物の環境変数のファイル(.env、.env.local、production.env、direnv の .envrc など)か。中身は書き出しに入れない。
 * 見本として共有する名前(.env.example など)だけは、入れてよいものとして扱う。
 */
export function isSecretEnv(path: string): boolean {
  // realpath は OS の区切りで返るので basename で名前を取る
  const name = basename(path).toLowerCase()
  if (!name.startsWith(".env") && !name.endsWith(".env")) return false
  return !/[.\-_](example|sample|template|dist)$/.test(name)
}

/** パス → 言語 id。言語が決まらないパスは入れない */
export function langsFor(paths: Iterable<string>): Record<string, string> {
  const langs: Record<string, string> = {}
  for (const p of paths) {
    const l = langFor(p)
    if (l) langs[p] = l
  }
  return langs
}

/**
 * 言語の文法(埋め込みに使う別言語の文法も含め、名前で重複を除く)。
 * 埋め込みの文法は外さない(Vue の script、Markdown のコードブロック、Ruby のヒアドキュメントも色付けする)。
 * Ruby のように埋め込みが多い言語は 1MB を超えるが、その言語を参照したスペックの HTML だけが重くなる。
 */
export async function grammarsFor(langs: Iterable<string>): Promise<LanguageRegistration[]> {
  const byName = new Map<string, LanguageRegistration>()
  for (const l of new Set(langs) as Set<BundledLanguage>) {
    for (const g of (await bundledLanguages[l]()).default) byName.set(g.name, g)
  }
  return [...byName.values()]
}
