import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { homedir } from "node:os"
import {
  parseSite,
  allBlocks,
  fencePath,
  highlightedCodes,
  specBlocks,
  specCodes,
  type Spec,
  type ViewerDocument,
  type Served,
  type LiveRuntimes,
  type Published,
} from "@shinaps/devview-schema"
import { guideHtml, inlineData, withDocumentData } from "./html.js"
import { grammarsFor, langsFor } from "./highlight.js"
import { iconCache, iconsFor } from "./icons.js"
import type { LanguageRegistration } from "shiki/core"
import { previews } from "./preview.js"
import { linkHosts, linkIcons } from "./link-icons.js"
import { unpublishable, type Loaded } from "./documents.js"
import { REPO, VIEWER_DIST, NOT_BUILT } from "./viewer.js"

/* ---------- 実装レビューのコード ---------- */

/** コピーした文に添える相対パスの起点。Git の外なら文書のフォルダを使う。 */
function repoRoot(dir: string) {
  let root = realpathSync(dir)
  try {
    root = realpathSync(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim())
  } catch {
    /* git の外 */
  }
  return root
}

/** 実装レビューと文書が指すファイルのパスと、文書のコードの囲みの言語。色付けする言語を決めるのに使う */
const codePaths = (spec: Spec) =>
  new Set([
    ...(spec.endpoints.some(
      (e) => e.payloadExample !== undefined || e.requestExample !== undefined || e.response?.example !== undefined || e.errors.some((x) => x.example !== undefined),
    )
      ? [fencePath("json")]
      : []),
    ...specCodes(spec).map((x) => x.code.path),
    // 文書のふつうのコードの囲み(JSON の例など)も、書いた言語で色付けする
    ...allBlocks(specBlocks(spec)).flatMap((b) => (b.type === "code" && b.lang ? [fencePath(b.lang)] : [])),
  ])

/** 色付けするコードと言語(要る文法を選ぶのに使う。ビューアが色付けするのと同じ単位) */
const codeTexts = (spec: Spec, langs: Record<string, string>) => highlightedCodes(spec).flatMap((c) => (langs[c.path] ? [{ lang: langs[c.path], text: c.text }] : []))

/** 配信・書き出しともに文書固有のデータと共有可能な資材を分ける。文法やアイコンは複数文書でも一度だけ入れる。 */
function entry({ file, images, spec, live }: Loaded, roots = new Map<string, string>()): ViewerDocument {
  if (!spec) throw new Error("文書を読み込めません")
  // 同じフォルダの Git 探索は書き出しごとに1回。serve の次の保存には持ち越さない。
  const dir = dirname(file)
  const root = roots.get(dir) ?? repoRoot(dir)
  roots.set(dir, root)
  return { spec, live, file: relative(root, realpathSync(file)), langs: langsFor(codePaths(spec)), images: images ?? {} }
}
async function resources(entries: ViewerDocument[], includeLinkIcons: boolean) {
  const specs = entries.map((e) => e.spec)
  const grammars = await grammarsFor(
    entries.flatMap((e) => Object.values(e.langs)),
    entries.flatMap((e) => codeTexts(e.spec, e.langs)),
  )
  const runtimes: LiveRuntimes = {}
  for (const entry of entries)
    for (const { framework } of entry.live ?? []) {
      runtimes[framework] ??= readFileSync(join(REPO, "packages/cli/dist", framework + ".js"), "base64")
    }
  const [cards, icons] = await Promise.all([previews(specs), includeLinkIcons ? linkIcons(linkHosts(specs)) : {}])
  return { previews: cards, runtimes: Object.keys(runtimes).length ? runtimes : undefined, grammars, icons: iconsFor(specs), linkIcons: icons }
}
export async function servedDocument(v: Loaded, includeLinkIcons: boolean): Promise<Served<LanguageRegistration>> {
  const { ok, errors, warnings } = v
  const validation = { ok, errors, warnings }
  if (!v.spec) return { spec: null, validation, images: v.images ?? {} }
  const doc = entry(v)
  return { ...doc, validation, ...(await resources([doc], includeLinkIcons)) }
}

/**
 * 書き出した HTML に、書き手の手元を指すものが残っていないか。HTML は人に渡して開くものなので、渡した先にない手元のパス
 * (ホーム・作業フォルダ・devview 本体・アイコンのキャッシュ)や file://、外から読み込む URL があると、開けないか手元の様子を漏らす。
 * 外の URL は、ビューア(template)の中の読み込む書き方(script・link・CSS の url()・@import。ビルドが書く小文字だけ。文言の「URL(https://…)」は拾わない)だけを見る。文書の文字はビューアが文字として描くだけで
 * 読み込まれず(画像・アイコンは data: だけを埋め込む)、文の中の http(s) のリンクは押して開く普通のリンクなので許す。
 * 文書の文字はデータの JSON の中に入る(JSON では \\ が2つになる)ので、パスはそのままと JSON の書き方の両方で探す。区切りは / と \ のどちらで書いても、
 * URL に書いたとき(%20 など)も同じパスとして探す。macOS と Windows のファイル名は大文字・小文字を区別しないので、そこでは大小を問わない。
 * 埋め込んだ SVG(アイコン・画像は base64 の data: で入る)は、書き出したツールが手元のパスを中に残すことがある(inkscape:export-filename など)ので、
 * 開いて同じように探す。
 * / やホームのように短すぎるパスは、ほかの文字と見分けられないので探さない
 */
function leaks(html: string, template: string): string[] {
  const paths = [homedir(), process.cwd(), REPO, process.env.DEVVIEW_HOME, iconCache()].filter((p): p is string => !!p && p.split(/[\\/]/).filter(Boolean).length >= 2)
  // 大小を問わない比較は正規表現の i で行う(数MBの HTML を小文字にした写しを作って形ごとに探すと、publish のたびに約20msかかる)
  const flags = process.platform === "darwin" || process.platform === "win32" ? "i" : ""
  const svgs = [...html.matchAll(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1], "base64").toString("utf8"))
  const texts = [html, ...svgs]
  const out: string[] = []
  const near = (t: string, i: number, len: number) => t.slice(Math.max(0, i - 30), i + len + 30).replace(/\s+/g, " ")
  const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  for (const p of new Set(paths)) {
    const slash = p.replace(/\\/g, "/")
    const forms = new Set([p, slash, p.replace(/\//g, "\\"), encodeURI(slash)].flatMap((f) => [f, JSON.stringify(f).slice(1, -1)]))
    const re = new RegExp([...forms].map(literal).join("|"), flags)
    const hit = texts.map((t) => ({ t, m: re.exec(t) })).find((x) => x.m)
    if (hit) out.push(`手元のパス ${p} が入っています(…${near(hit.t, hit.m!.index, hit.m![0].length)}…)。文書(と貼った画像・アイコン)から手元のパスを消してください`)
  }
  const file = texts.map((t) => ({ t, m: /file:\/\//i.exec(t) })).find((x) => x.m)
  if (file) out.push(`file:// が入っています(…${near(file.t, file.m!.index, 7)}…)。手元のファイルは渡した先で開けません。文書(と貼った画像・アイコン)から消してください`)
  const load = /<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import\s+["']?(?:url\()?\s*["']?(?:https?:)?\/\//.exec(
    template,
  )
  if (load)
    out.push(
      `ビューアが外から読み込む URL を含んでいます(…${template.slice(Math.max(0, load.index - 30), load.index + load[0].length + 30)}…)。HTML は1枚で完結させ、外のものを読み込みません。ビューアのビルドを確かめてください`,
    )
  return out
}

/**
 * 読んだ文書から、1枚で開ける HTML(全ページ・データ・アイコン・画像・ビューア入り)を作る。publish と、serve の「HTML で保存」が同じものを返す。
 * 作れなければ理由(1行ずつ)を返す。names は文書を示す名前(案内に使う)
 */
export async function buildHtml(vs: Loaded[], names: string[], includeLinkIcons: boolean): Promise<{ html: string } | { problems: string[] }> {
  const problems = unpublishable(vs, names)
  if (problems.length) return { problems }
  const tpl = join(VIEWER_DIST, "index.html")
  if (!existsSync(tpl)) return { problems: [NOT_BUILT] }
  const roots = new Map<string, string>()
  const specs = vs.map((v) => entry(v, roots))
  const docs = new Map(specs.map(({ spec }) => [spec.feature.id, spec.doc ?? ""]))
  for (const { spec } of specs) {
    if (!spec.layout) continue
    try {
      parseSite(spec.layout, docs, spec.feature.title, spec.pages)
    } catch (error) {
      return { problems: [spec.feature.id + " " + (error as Error).message] }
    }
  }
  const first = specs[0].spec
  const guide = first.layout && { ...first.layout, title: first.layout.title ?? first.feature.title }
  const data = inlineData({ specs, ...(await resources(specs, includeLinkIcons)) } satisfies Published<LanguageRegistration>)
  const template = readFileSync(tpl, "utf8")
  const html = guide ? guideHtml(template, data, guide) : withDocumentData(template, data)
  const leaked = leaks(html, template)
  return leaked.length ? { problems: leaked } : { html }
}
