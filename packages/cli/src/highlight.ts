import { basename } from "node:path"
// 言語の一覧と文法は shiki/langs から読む(shiki の入口はエンジンまで読み込み、publish・image の起動が約25ms遅くなる)。
// 色付けのエンジンは、埋め込みの文法を選ぶとき(choose)だけ読み込む
import { bundledLanguages, bundledLanguagesInfo, type BundledLanguage } from "shiki/langs"
import type { HighlighterCore, LanguageRegistration } from "shiki/core"

/*
 * シンタックスハイライトの言語は CLI が決め、その文書が参照するファイルの言語の文法だけを HTML に入れる。
 * ビューアに固定の言語を同梱すると、使わない文法で HTML が重くなり、入れていない言語は色が付かない。
 * 参照ごとに選べば shiki の全言語に対応したまま、HTML には必要な分しか入らない。
 */

/** shiki の言語 id と別名(ts, py, rb, tf など)。拡張子の多くはこれで決まる */
const ALIASES = new Map(bundledLanguagesInfo.flatMap((i) => [i.id, ...(i.aliases ?? [])].map((k) => [k, i.id as BundledLanguage] as const)))

/** shiki の別名にない拡張子 */
const BY_EXT: Record<string, BundledLanguage> = {
  htm: "html",
  xhtml: "html",
  svg: "xml",
  plist: "xml",
  xib: "xml",
  storyboard: "xml",
  csproj: "xml",
  xaml: "xml",
  h: "c",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  m: "objective-c",
  mm: "objective-cpp",
  rake: "ruby",
  gemspec: "ruby",
  ru: "ruby",
  gradle: "groovy",
  sc: "scala",
  psm1: "powershell",
  psd1: "powershell",
  ex: "elixir",
  exs: "elixir",
  ml: "ocaml",
  mli: "ocaml",
  pl: "perl",
  pm: "perl",
  sol: "solidity",
  patch: "diff",
  mk: "make",
  cfg: "ini",
  conf: "ini",
  env: "dotenv",
  tfstate: "json",
}

/** 拡張子で決まらないファイル名 */
const BY_NAME: Record<string, BundledLanguage> = {
  Makefile: "make",
  GNUmakefile: "make",
  makefile: "make",
  Gemfile: "ruby",
  Rakefile: "ruby",
  Podfile: "ruby",
  Fastfile: "ruby",
  Brewfile: "ruby",
  Vagrantfile: "ruby",
  Appfile: "ruby",
  "CMakeLists.txt": "cmake",
  "nginx.conf": "nginx",
  Jenkinsfile: "groovy",
  ".bashrc": "shellscript",
  ".zshrc": "shellscript",
  ".profile": "shellscript",
  ".envrc": "shellscript",
  ".gitconfig": "ini",
  ".editorconfig": "ini",
  ".npmrc": "ini",
}

function langFor(path: string): BundledLanguage | undefined {
  const name = basename(path)
  if (BY_NAME[name]) return BY_NAME[name]
  if (/^(Dockerfile|Containerfile)\b/.test(name) || name.endsWith(".Dockerfile")) return "docker"
  if (name.startsWith(".env")) return "dotenv"
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  return BY_EXT[ext] ?? ALIASES.get(ext)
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
 * 色付けに要る文法。言語の文法に、埋め込みに使う別言語の文法(Vue の script、Markdown のコードブロック、Ruby のヒアドキュメントなど)のうち、
 * 実際のコード(codes)の色付けに効くものだけを足す。言語の文法が連れてくる埋め込みを全部入れると、Ruby は SQL・HTML・C++ などの文法で
 * 1.7MB になり、ヒアドキュメントのない Ruby のコードを1行見せるだけの文書も重くなるため。
 * 効くかは、ビューアと同じエンジンで色付けして確かめる: 埋め込みの文法を1つずつ外し、どのコードの色も変わらなければ外したままにする
 * (どの文法の規則が使われたかは shiki から取れないので、出来上がりの色で比べる。比べるのは色と字体だけなので、外しても見た目は変わらない)
 */
export async function grammarsFor(langs: Iterable<string>, codes: { lang: string; text: string }[] = []): Promise<LanguageRegistration[]> {
  // serve は保存のたびに呼ぶ。コードが変わっていなければ色付けし直さない
  const key = JSON.stringify([[...new Set(langs)].sort(), codes])
  const hit = chosen.get(key)
  if (hit) return hit
  const out = await choose(new Set(langs), codes)
  // 編集のたびに鍵が増えるので、溜まったら捨てる
  if (chosen.size > 32) chosen.clear()
  chosen.set(key, out)
  return out
}

const chosen = new Map<string, LanguageRegistration[]>()

async function choose(langs: Set<string>, codes: { lang: string; text: string }[]): Promise<LanguageRegistration[]> {
  const byName = new Map<string, LanguageRegistration>()
  const main = new Set<string>()
  for (const l of langs as Set<BundledLanguage>) {
    const gs = (await bundledLanguages[l]()).default
    for (const g of gs) byName.set(g.name, g)
    // 言語そのものの文法は、埋め込みの文法の後に並んでいる
    main.add(gs[gs.length - 1].name)
  }
  let keep = [...byName.values()]
  const extra = keep.filter((g) => !main.has(g.name))
  if (!extra.length) return keep
  // 同じ文書で文法の組を比較する間は、共通の正規表現をもう一度コンパイルしない。
  const [{ createCssVariablesTheme, createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([import("shiki/core"), import("shiki/engine/javascript")])
  const engine = createJavaScriptRegexEngine({ forgiving: true })
  const theme = createCssVariablesTheme({ name: "devview" })
  const colors = async (grammars: LanguageRegistration[]) => {
    const hl = await createHighlighterCore({ themes: [theme], langs: [grammars], engine })
    try {
      return tokenColors(hl, codes)
    } finally {
      hl.dispose()
    }
  }
  const full = await colors(keep)
  // ほとんどのコードは埋め込みを使わないので、先に言語の文法だけで足りるかを見る(文法を1つずつ外して色付けし直す回数を省く)
  const bare = trim(keep.filter((g) => main.has(g.name)))
  if ((await colors(bare)) === full) return bare
  for (const g of extra) {
    const without = keep.filter((x) => x !== g)
    if ((await colors(trim(without))) === full) keep = without
  }
  return trim(keep)
}

/**
 * 外した文法を、残した文法の埋め込みの一覧(embeddedLangs)からも外す。一覧にある文法がないと shiki が読み込みを断るため
 * (文法の中の外した言語への参照は、色を付けずに読み飛ばされる)
 */
function trim(grammars: LanguageRegistration[]): LanguageRegistration[] {
  const names = new Set(grammars.map((g) => g.name))
  const only = (xs?: string[]) => xs?.filter((x) => names.has(x))
  return grammars.map((g) => (g.embeddedLangs || g.embeddedLangsLazy ? { ...g, embeddedLangs: only(g.embeddedLangs), embeddedLangsLazy: only(g.embeddedLangsLazy) } : g))
}

/**
 * 文法の組で、コードを色付けした結果(色と字体)。ビューアと同じ JavaScript のエンジン・forgiving で読む。
 * 1行の色付けの時間の上限はなくす(混んだ機械で上限に当たると行の途中から色が付かず、要らない文法も外せないと判断していた)
 */
function tokenColors(hl: HighlighterCore, codes: { lang: string; text: string }[]): string {
  return JSON.stringify(
    codes.map((c) => hl.codeToTokensBase(c.text, { lang: c.lang, theme: "devview", tokenizeTimeLimit: 0 }).map((line) => line.map((t) => [t.content, t.color, t.fontStyle]))),
  )
}
