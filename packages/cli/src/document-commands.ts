import { colors as c } from "./runtime.js"
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { homedir, tmpdir } from "node:os"
import { docBodyProse, docProse, MAX_DOC_CHARS } from "@shinaps/devview-schema"
import type { ImageOpts } from "./image.js"
import { outline, outlineLines } from "./outline.js"
import { isSpecFile, load, pageIndex, pageOwner, specFiles, unpublishable, type Loaded } from "./documents.js"
import { viewerIsStale, STALE } from "./viewer.js"

// リンクのアイコンを取らない設定(--no-link-icons か DEVVIEW_LINK_ICONS=0)。このときはネットにもキャッシュにも触れない。
// 取る処理(link-icons.ts)は通信のモジュールを読むので、ここでは読み込まずに判定だけする(check などの起動を軽くするため)
const includeLinkIcons = !(process.argv.slice(2).includes("--no-link-icons") || /^(0|false|off|no)$/i.test(process.env.DEVVIEW_LINK_ICONS ?? ""))

/**
 * 文書とデータはコミットしない使い捨てなので、.devview/ が git に無視されていなければ利用者のグローバルの ignore に足す。
 * リポジトリの .gitignore は人のものなので触らない。git がない・リポジトリの外なら何もしない
 */
function ignoreSpecs(files: string[]) {
  const dirs = [...new Set(files.map((f) => dirname(resolve(f))).filter((d) => basename(d) === ".devview"))]
  for (const d of dirs) {
    const git = (...a: string[]) =>
      execFileSync("git", ["-C", d, ...a], { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim()
    // 確かめる度に git を起動する(1回約5ms)ので、多くの場合(無視済み)に1回で済むよう check-ignore を先にする。
    // 終了コードは 0 が無視済み、1 が作業ツリーの中で無視されていない。それ以外(128・git がない など)はリポジトリの外・bare などで、作業ツリーの中かを確かめる
    try {
      git("check-ignore", "-q", join(d, "x.json"))
      continue
    } catch (e) {
      if ((e as { status?: number }).status !== 1) {
        try {
          if (git("rev-parse", "--is-inside-work-tree") !== "true") continue
        } catch {
          continue
        }
        // 作業ツリーの中なのに確かめられなかったので、ignore を書き換えずに知らせる
        console.warn(
          `${c.yellow}注意${c.reset} ${d} が git に無視されているか確かめられませんでした。.devview/ を git に入れないよう、git check-ignore ${join(d, "x.json")} で確かめてください`,
        )
        continue
      }
    }
    let f = ""
    try {
      f = git("config", "--global", "--get", "core.excludesFile").replace(/^~(?=\/|$)/, homedir())
    } catch {
      /* 未設定なら git の既定の場所 */
    }
    f ||= join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "git", "ignore")
    // 書けなくても確かめは続ける(ignore は付け足しの手間を省くためで、検証そのものではない)
    try {
      mkdirSync(dirname(f), { recursive: true })
      appendFileSync(f, "\n.devview/\n")
      console.log(`${c.dim}.devview/ を git のグローバルの ignore(${f})に足しました${c.reset}`)
    } catch (e) {
      console.warn(
        `${c.yellow}注意${c.reset} .devview/ を git のグローバルの ignore(${f})に足せませんでした(${(e as Error).message})。文書を git に入れないよう、${f} に .devview/ の行を足してください`,
      )
    }
  }
}

/* ---------- check ---------- */
/** 打ち間違えたパスを黙って飛ばすと、検証が通ったように見える。check と publish で同じ文言で知らせる */
const notFound = (t: string, hint = "") => console.error(`${c.red}文書が見つかりません:${c.reset} ${t}${hint}`)

/** 1つの文書の誤りと注意。check と publish で同じ形で出す */
function report(v: Loaded, log: (s: string) => void) {
  for (const e of v.errors) log(`  ${c.red}error${c.reset} ${c.dim}${e.path || "(root)"}${c.reset} ${e.message}`)
  for (const w of v.warnings) log(`  ${c.yellow}warn${c.reset}  ${c.dim}${w.path}${c.reset} ${w.message}`)
}

function check(targets: string[], strict = false): number {
  const groups = targets.map(specFiles)
  const missing = targets.filter((_, i) => !groups[i].length)
  for (const t of missing) notFound(t)
  // 書き手は文書を書いた .devview/ の中でそのまま check しがち。既定の .devview はその1つ上から見る場所
  if (missing.length && basename(process.cwd()) === ".devview")
    console.error(`いまは .devview/ の中にいます。1つ上のフォルダ(${dirname(process.cwd())})で devview check を実行してください(ここでなら devview check . でも見られます)`)
  const files = groups.flat()
  if (!files.length) return 1
  ignoreSpecs(files)
  const pageFiles = pageIndex()
  let bad = missing.length
  for (const f of files) {
    const v = load(f, pageFiles)
    // 文書(.md)も一緒に確かめたことがわかるように、組になった文書の名前も出す
    const md = f.endsWith(".json") && existsSync(f.replace(/\.json$/, ".md")) ? ` + ${basename(f.replace(/\.json$/, ".md"))}` : ""
    // ページも一緒に確かめたことがわかるように、ページのファイルの名前も出す
    const pages = pageFiles(f)
      .map((p) => ` + ${basename(p.file)}`)
      .join("")
    const name = basename(f) + md + pages
    // 字数は成功の行にも2つ出す。地の文(表・チェックリスト・注記・コードを除く)は書き手が型の目安と比べる数、全体は上限 2500 の注意と同じ数え方。
    // 2500 は目標と読まれないよう「上限」と出し、全体の後ろに置く(地の文と並べて上限が地の文に掛かると読まれないように)
    const prose = v.spec?.doc?.trim() ? ` ${c.dim}地の文 ${docBodyProse(v.spec.doc)}字・全体 ${docProse(v.spec.doc)}字(上限 ${MAX_DOC_CHARS})${c.reset}` : ""
    if (v.ok && (!strict || !v.warnings.length)) console.log(`${c.green}✓${c.reset} ${name}${prose}${v.warnings.length ? ` ${c.yellow}(注意 ${v.warnings.length})${c.reset}` : ""}`)
    else {
      bad++
      console.log(`${c.red}✗${c.reset} ${c.bold}${name}${c.reset}${v.ok ? " (注意 " + v.warnings.length + ")" : ""}`)
    }
    report(v, console.log)
  }
  return bad ? 1 : 0
}

/* ---------- serve ---------- */
/**
 * target を渡さなければ既定の .devview(なければ作る)。フォルダを渡すとその直下の文書を一覧にする。
 * 文書のファイルを渡すと、その文書(と同じ名前の .json)だけを一覧にし、その文書を選んだ URL を出す
 * (リポジトリの根の README.md を渡しても、隣の CHANGELOG.md などを文書として並べない)
 */
async function serve(target: string | undefined, port: number, hear = false): Promise<number | undefined> {
  let dir = resolve(target ?? ".devview")
  let pick: string | undefined
  if (!existsSync(dir)) {
    // 打ち間違えたパスのフォルダを黙って作ると、空のビューアが開いて原因がわからない
    if (target) {
      console.error(`${c.red}フォルダが見つかりません:${c.reset} ${target}。文書(.devview/<id>.md)のあるフォルダか文書のファイルを渡してください(省くと .devview を開きます)`)
      return 1
    }
    mkdirSync(dir, { recursive: true })
  } else if (statSync(dir).isFile()) {
    if (!isSpecFile(dir)) {
      console.error(`${c.red}文書ではありません:${c.reset} ${target}。文書(.md)かデータ(.json)のファイルか、それらのあるフォルダを渡してください`)
      return 1
    }
    // 同じ名前の .json があれば、それと組の文書として選ぶ。ページのファイルなら、そのページの文書を選ぶ
    pick = pageOwner(dir) ?? dir
    dir = dirname(dir)
  }
  // check と outline では、表示用の文法や HTTP サーバーを読み込まない。
  const { createDocumentServer } = await import("./server.js")
  const { server, listening, initialId } = createDocumentServer(
    dir,
    pick,
    includeLinkIcons,
    (v) => {
      console.error(basename(v.file))
      report(v, console.error)
    },
    hear ? (id, answer) => console.log(JSON.stringify({ type: "devview-answers", id, answer })) : undefined,
  )
  server.on("error", (e: NodeJS.ErrnoException) => {
    console.error(`${c.red}起動できません:${c.reset} ${e.code === "EADDRINUSE" ? `ポート ${port} は使用中です。--port で別の番号を指定してください。` : e.message}`)
    process.exit(1)
  })
  // 文書と参照先のコードを返すので、同じネットワークの別の機械からは読ませない
  server.listen(port, "127.0.0.1", () => {
    console.log(`${c.green}devview${c.reset} ${dir}`)
    if (viewerIsStale()) console.warn(`  ${c.yellow}注意${c.reset} ${STALE}`)
    // --port 0 では OS が選んだ番号を出す。文書のファイルを渡されたら、その文書を選んだ URL にする
    const doc = initialId()
    console.log(`  ${c.bold}http://127.0.0.1:${listening()}/${doc ? `?doc=${encodeURIComponent(doc)}` : ""}${c.reset} をブラウザで開いてください`)
  })
}

/* ---------- publish ---------- */
/** id から作るファイル名。区切りや .. を含む id でも、今のフォルダの外やない場所に書かない */
const htmlName = (id: string) => `${id.replace(/[\\/:*?"<>|]|\.\./g, "_")}.html`

/** 複数の文書を渡すと1つの HTML にまとめ、ビューアの上のバーで切り替えられるようにする。files は渡されたパスのまま(案内に使う) */
async function publish(
  files: string[],
  out?: string,
  { quiet = false, write = true, pr = false }: { quiet?: boolean; write?: boolean; pr?: boolean } = {},
): Promise<Loaded["spec"]> {
  // ない・フォルダのパスは check と同じく見つからないと出す(フォルダの文書を黙って読まない)
  const missing = files.filter((f) => !existsSync(f) || !statSync(f).isFile())
  for (const f of missing) notFound(f, existsSync(f) ? "(publish にはフォルダではなく、文書(.md)かデータ(.json)のファイルを渡してください)" : "")
  if (missing.length) return
  const pageFiles = pageIndex()
  const vs = files.map((f) => load(resolve(f), pageFiles))
  // 誤りも注意も check と同じ形で出す(注意を見ずに書き出さないように)。出力の HTML のパスと混ざらないよう stderr に
  vs.forEach((v, i) => {
    if (!v.errors.length && !v.warnings.length) return
    console.error(`${v.ok ? `${c.yellow}注意${c.reset}` : `${c.red}✗${c.reset}`} ${files[i]}`)
    report(v, console.error)
  })
  // 書き出さずに文書だけを使う(image --list)ときも、書き出せない文書は同じ理由で断る
  if (!write) {
    const problems = unpublishable(vs, files)
    for (const p of problems) console.error(`${c.red}${p}${c.reset}`)
    return problems.length ? undefined : vs[0].spec
  }
  const { buildHtml } = await import("./delivery.js")
  const built = await buildHtml(vs, files, includeLinkIcons)
  if ("problems" in built) {
    for (const p of built.problems) console.error(`${c.red}${p}${c.reset}`)
    return
  }
  if (viewerIsStale()) console.warn(`${c.yellow}注意${c.reset} ${STALE}`)
  const dest = resolve(out ?? htmlName(vs[0].spec!.feature.id))
  const { writeOut } = await import("./image.js")
  if (pr) {
    if (vs.length !== 1 || vs[0].spec?.pages?.length || vs[0].spec?.layout?.pages.length || vs[0].spec?.layout?.items.length) {
      console.error("PR用には1ページの文書を指定してください。")
      return
    }
    try {
      const { prHtml } = await import("./pr-html.js")
      built.html = await prHtml(built.html, vs[0].spec!.feature.title)
    } catch (error) {
      console.error((error as Error).message)
      return
    }
  }
  if (!writeOut(dest, built.html, (s) => console.error(`${c.red}${s}${c.reset}`))) return
  // 大きさはファイルの大きさ(バイト)で出す。文字数で数えると日本語の多い文書で小さく出る
  if (!quiet) console.log(`${c.green}✓${c.reset} ${dest} (${(Buffer.byteLength(built.html) / 1024).toFixed(0)} KB)`)
  return vs[0].spec
}

/* ---------- image ---------- */
/** 文書の図・ページ全体を画像にする。一時フォルダに書き出した HTML を手元の Chrome で開き、ビューアと同じ作り方で書き出す */
async function images(file: string, o: Omit<ImageOpts, "log" | "warn" | "wrote" | "listed">, json: boolean): Promise<number> {
  const [{ exportImages }, { launchBrowser }] = await Promise.all([import("./image.js"), import("./image-browser.js")])
  const warn = (s: string) => console.error(`${c.red}${s}${c.reset}`)
  const tmp = mkdtempSync(join(tmpdir(), "devview-image-"))
  const clean = () => rmSync(tmp, { recursive: true, force: true })
  // Ctrl-C・kill で止めても一時フォルダを残さない(finally は走らない)。Chrome は playwright が終わりに閉じる
  const stop = (signal: NodeJS.Signals) => {
    clean()
    process.exit(signal === "SIGINT" ? 130 : 143)
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  // Chrome の起動(数百ms)は、文書を読んで HTML を作るのと並べて始める。検証エラーの文書でも起動してしまうが、検証の後に始めると、
  // 書き出すたびに文書を読む時間(約40ms)だけ遅くなるので、毎回の書き出しを優先する。図の一覧は Chrome を使わない。
  // 起動の失敗は、書き出すときに今までと同じ順で知らせる(ここでは拒否を握っておくだけ)。
  // Chrome は閉じるのを待たない: 呼び手(index.ts)はこの後すぐ process.exit し、そのとき playwright が Chrome を止めて一時プロフィールを消す。
  // 閉じるのを待つと毎回約110msかかる(画像はもう書き終えている)
  // --page・--section は --list より先に効く(ページ・節の画像を書き出す)ので、図の一覧だけを出すのはどちらもないとき
  const listOnly = o.list && !o.page && o.section === undefined
  const launching = listOnly ? undefined : launchBrowser()
  launching?.catch(() => {})
  try {
    const html = join(tmp, "doc.html")
    // 図の一覧は文書のデータから求めるので、HTML を書き出さない
    const spec = await publish([file], html, { quiet: true, write: !listOnly })
    if (!spec) return 1
    return await exportImages(
      html,
      file,
      spec,
      {
        ...o,
        launching,
        log: (s) => console.log(`${c.green}✓${c.reset} ${s}`),
        warn,
      },
      json,
      console.log,
    )
  } catch (e) {
    // 時間切れも思いがけない失敗も、スタックトレースではなく1行で出す
    const why = (e as Error).name === "TimeoutError" ? "文書と図の描画が時間内に終わりませんでした" : (e as Error).message.split("\n")[0]
    warn(`画像を書き出せませんでした(${why})。devview serve で文書を開き、図が描けるか確かめてください`)
    return 1
  } finally {
    // 書き出す前に終えるとき(検証エラーなど)も、起動の途中の Chrome を残さない。playwright は起動を終えてから、終了時に Chrome と一時プロフィールを片付ける。
    // 書き出した後は起動が済んでいるので、すぐに終わる
    await launching?.catch(() => {})
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
    clean()
  }
}

/* ---------- outline ---------- */
/**
 * レビューする側(devview-review のスキル)の手助けに、1つの文書の節ごとの部品・地の文の字数・同じ部品の続き・check の結果を出す。
 * 出すのは機械で取れる事実だけで、部品が合うかの判断は診る側がする(判断を出すと、診る側がそれを答えにして読まなくなる)
 */
function outlineCmd(file: string | undefined, json: boolean): number {
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    notFound(file ?? "(なし)", "(outline には文書(.md)かデータ(.json)のファイルを1つ渡してください)")
    return 1
  }
  const v = load(resolve(file))
  if (!v.spec) {
    console.log(`${c.red}✗${c.reset} ${file}`)
    report(v, console.log)
    return 1
  }
  const docs = [v.spec.doc ?? "", ...(v.spec.pages ?? []).map((p) => p.doc)]
  const prose = docs.reduce((n, d) => n + docBodyProse(d), 0)
  const whole = docs.reduce((n, d) => n + docProse(d), 0)
  const o = outline(v.spec)
  if (json) {
    console.log(JSON.stringify({ file: basename(v.file), prose, whole, ...o, errors: v.errors, warnings: v.warnings }, null, 2))
    return 0
  }
  console.log(`${v.spec.feature.title}(${basename(v.file)}${docs.length > 1 ? ` ほか ${docs.length - 1} ページ` : ""})  地の文 ${prose}字・全体 ${whole}字`)
  for (const l of outlineLines(o)) console.log(l)
  console.log(`check: error ${v.errors.length}・warn ${v.warnings.length}`)
  report(v, console.log)
  return 0
}

export { check, serve, publish, images, outlineCmd }
