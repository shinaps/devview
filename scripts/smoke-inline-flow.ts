// その場の手順図(```devview の囲みの JSON に flows)と、状態遷移図を処理の流れに流用したときの注意の確かめ。smoke.ts から呼ぶ。
// 材料は scripts/fixtures/inline-flow(データにはコンポーネントだけを書き、手順図は文書の囲みに書いた文書)
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { actionStates, allBlocks, parseDoc, parseInlineSpec, validate } from "../packages/schema/src/index.ts"

/**
 * 状態遷移図を処理の流れに流用した例。実際の文書(手順図にすべき流れを状態遷移図で書いた 8 枚と、正しい 2 枚)の状態遷移図を、
 * 固有の名前だけ架空のものに置き換えて写した。しきい値(schema の ACTION_STATE_SHARE)はこの 10 枚で決めた
 */
const MISUSED = [
  "既存利用者・新規利用者 -> 投稿配置D1で割当を確定: 当初はA、B稼働後に登録した利用者はB\n本人の投稿・編集 -> 配置表で担当D1を引く: 認証Workerが確認した利用者ID\n既存の共有URL・公開写真URL -> 投稿ID・画像IDで投稿者を逆引き: 投稿配置D1\n投稿ID・画像IDで投稿者を逆引き -> 配置表で担当D1を引く\n配置表で担当D1を引く -> 担当の投稿D1を1台だけ読む: 見つかった場合\n配置表で担当D1を引く -> 取得不可を返す: 照合済みの範囲で未登録は404・判定不能は503",
  "投稿ID・画像IDの逆引きを先に登録 -> 画像をR2に保存: 複数DBをまたぐ書き順を固定\n画像をR2に保存 -> 担当D1で投稿を確定: 本文・写真参照・変更記録を同時に保存\n画像をR2に保存 -> 未確定分を回収: 期限切れ・同じIDでの再送と競合しないよう照合\n担当D1で投稿を確定 -> Queuesで変更を配送: 投稿IDと版\n担当D1で投稿を確定 -> 未送信の変更を回収: 送信失敗・Worker停止\n未送信の変更を回収 -> Queuesで変更を配送: APIのCronで再送・KVは巡回位置のみ\nQueuesで変更を配送 -> 一覧・関係D1に反映: 投稿単位の通し番号で古い変更を無視\nQueuesで変更を配送 -> DLQで回収: 再試行を使い切った場合",
  "一覧リクエスト -> 一覧・関係D1で候補を絞る: フォロー・ブロック確認後に件数制限\n一覧・関係D1で候補を絞る -> 現在の公開範囲・退会を一括確認: 投稿・認証D1の正本\n現在の公開範囲・退会を一括確認 -> ID・内容の版・カーソルを返す: 許可済みだけ\n現在の公開範囲・退会を一括確認 -> 一覧・関係D1で候補を絞る: 不足分は上限付きで補充\n店舗検索・おすすめ -> カタログと本人の履歴を照会: 店名・地域・料理と個人向け順位",
  "共有リンク -> Web WorkerからAPIの共有経路へ: 本文・写真・プロフィール画像・OGP\nWeb WorkerからAPIの共有経路へ -> 担当D1で共有条件を照合: 公開・再訪あり・現在の写真参照\n公開写真URL -> 担当D1で写真の公開条件を照合: 公開またはフォロワー限定・現在の参照\n担当D1で写真の公開条件を照合 -> 認証Workerで退会状態を確認\n認証Workerで退会状態を確認 -> Cache APIかR2から画像を返す: 配信可の場合\n認証付きの写真 -> 担当D1と一覧・関係D1を照合: 現在の写真参照・フォロー・ブロック",
  "APIで公開・退会を最新判定 -> 写真キャッシュを引く: 許可済みの画像IDとサイズ\n写真キャッシュを引く -> バイト列を再利用: HITならR2からの取得を省く\n写真キャッシュを引く -> R2から取得・格納: MISS時に同じキーへ\nAPIで公開・退会を最新判定 -> 返さない: 非公開化・削除・退会・判定不能\n閲覧条件のない公開データ -> CDNの応答キャッシュ: 店舗情報など・許容鮮度を定義して適用",
  "候補抽出・公開カタログ -> レプリカを利用: Sessions API・遅れを許せる読み取り\n公開可否・ブロック・退会 -> primaryから最新を読む: 確定直後の変更も反映\n本人の書込直後に読む -> primaryまたは書込後のbookmark: 読み戻しを保証",
  "DAU10万人・1日15回の検索と一覧 -> 平均約17要求／秒\n平均約17要求／秒 -> ピーク約208要求／秒: 平均の12倍\n写真を表示する一覧要求 -> 写真のネット取得数を掛ける: 毎回20枚なら最大約4,160判定／秒(試験条件)\n温まったキャッシュ -> 同じ版のHIT率を100%に近づける: 本文と写真を分け、初回・編集・別拠点のMISSを記録\n端末キャッシュ -> 通信省略率を計測: 304は別集計、D1のQPS・p95/p99も計測",
  "運営が店舗統合 -> カタログで統合先を確定: 保存リストの競合を従来条件で確認\nカタログで統合先を確定 -> 投稿・一覧から有効IDを参照: 古い店舗IDも統合先に解決\n利用者が退会を確定 -> 認証側の状態で閲覧を停止\n認証側の状態で閲覧を停止 -> Queueで担当D1と共通データを整理: 投稿・配置・一覧・関係・R2",
]
const STATES = [
  // 同じ文書の正しい2枚(1つの投稿の版の移り変わり・切替の段階)
  "公開中・版7 -> 公開中・版8: 本文編集と版を同時に確定\n公開中・版7 -> 配信停止: 非公開・削除・退会\n公開中・版8 -> 配信停止: 非公開・削除・退会\n公開中・版8 -> 再照合中: DB復元・配信停止\n再照合中 -> 照合済みの版で配信: 世代を切替",
  "現行D1で運用 -> 新構成を照合: 配置・逆引き・一覧を作成\n新構成を照合 -> Aで運用・Bは待機: 旧書込を止めて最終差分を確認\nAで運用・Bは待機 -> Aで既存・Bで新規受付: 割当・容量・負荷の条件に到達\nAで運用・Bは待機 -> 復元・再照合: 障害時\nAで既存・Bで新規受付 -> 復元・再照合: 障害時\nAで既存・Bで新規受付 -> 利用者単位で移設: Aの容量不足・高負荷",
  // 評価のケース(19-checkout-state)の購入手続きの段階。きっかけは動作(「支払い方法へ」「与信を取る」)だが、状態は画面の段階の名前
  "[*] -> カート\nカート -> お届け先: 購入手続きへ\nお届け先 -> 支払い方法: 支払い方法へ\n支払い方法 -> 3Dセキュア認証中: カードを送る\n3Dセキュア認証中 -> 支払い方法: カードのエラー\n3Dセキュア認証中 -> 与信済み: 与信を取る\n与信済み -> 確認: 確認へ\n確認 -> 支払い方法: 支払い方法を変える\n確認 -> 完了: 注文する\n完了 -> [*]",
]

/** check の誤りと注意(その場の手順図の誤り・状態遷移図の流用) */
export function inlineFlowSchemaChecks(root, failures) {
  const fail = (m) => failures.push(`[その場の手順図 check] ${m}`)
  const data = JSON.parse(readFileSync(join(root, "scripts/fixtures/inline-flow.json"), "utf8"))
  const doc = readFileSync(join(root, "scripts/fixtures/inline-flow.md"), "utf8")
  const issues = (r) => [...r.errors, ...r.warnings].map((x) => `${x.path} ${x.message}`).join(" / ")
  const ok = validate({ ...data, doc })
  if (!ok.ok || ok.warnings.length) fail(`正しいその場の手順図が check を通らない(${issues(ok)})`)
  // 続きのページに置いても同じ(ページの囲みも同じ読み方)
  const paged = validate({ ...data, doc: "# x\n\n[[api]] を見る。\n\n[流れ](inline-flow.more.md)", pages: [{ id: "more", title: "流れ", doc }] })
  if (!paged.ok) fail(`続きのページに置いたその場の手順図が check を通らない(${issues(paged)})`)
  // データから引くのは participants の箱(と、そのつながり)だけ
  const block = parseDoc(doc).find((b) => b.type === "arch" && b.inline !== undefined)
  if (block?.type !== "arch") throw new Error("構成図の囲みがありません")
  const r = parseInlineSpec(block.inline, ok.spec)
  if ("error" in r || r.kind !== "flow") fail(`flows のある囲みが手順図として読まれない(${"error" in r ? r.error : r.kind})`)
  else {
    const ids = r.spec.components
      .map((c) => c.id)
      .sort()
      .join(" ")
    if (ids !== "api events feed-db photos posts-db") fail(`その場の手順図のコンポーネントが、囲みの分とデータから引いた participants でない(${ids})`)
    if (r.spec.connections.map((k) => `${k.from}>${k.to}`).join() !== "api>posts-db") fail("データから引いた箱どうしのつながりが、その場の手順図に入らない")
  }
  // flows のない囲みは今までどおり構成図
  const arch = parseInlineSpec(JSON.stringify({ components: [{ id: "a", name: "A", kind: "worker" }], connections: [] }), data)
  if ("error" in arch || arch.kind !== "arch") fail("flows のない囲みが構成図として読まれない")

  const fence = (json, ids = "") => "```devview" + (ids && ` ${ids}`) + "\n" + JSON.stringify(json) + "\n```"
  const flow = (id, participants = ["api", "posts-db"]) => ({
    id,
    title: "流れ",
    participants,
    steps: [{ from: participants[0], to: participants[1], label: "書く", say: "内容を永続化します。" }],
  })
  const errs = (extra, d) =>
    validate({ ...data, ...extra, doc: `# x\n\n${d}` })
      .errors.map((e) => e.message)
      .join(" / ")
  const bad = [
    [
      "データの ID と重なる手順図の ID",
      errs({ stories: [{ id: "F-1", who: "利用者", want: "確認" }] }, fence({ flows: [flow("F-1")] })),
      "データ(<id>.json)の ID と重なっています",
    ],
    ["2つの囲みで同じ手順図の ID", errs({}, `${fence({ flows: [flow("F-1")] })}\n\n${fence({ flows: [flow("F-1")] })}`), "囲みの手順図と重なっています"],
    ["囲みにもデータにもない participants", errs({}, fence({ flows: [flow("F-1", ["api", "ghost"])] })), "この囲みの components にもデータ(<id>.json)の components にもありません"],
    [
      "ストーリーに結んだその場の手順図",
      errs(
        { stories: [{ id: "US-1", who: "利用者", want: "投稿したい", why: "残すため", acceptance: ["投稿できる"] }] },
        fence({ flows: [{ ...flow("F-1"), steps: [{ ...flow("F-1").steps[0], story: "US-1" }] }] }),
      ),
      "その場の手順図はストーリーに結べません",
    ],
    ["その場の手順図を指すチップ", errs({}, `[[F-1]] を見る。\n\n${fence({ flows: [flow("F-1")] })}`), "その場で書いた手順図で、チップでは指せません"],
    ["囲みの後ろの、この囲みにない手順図の ID", errs({}, fence({ flows: [flow("F-1")] }, "F-2")), '手順図 "F-2" がありません'],
  ]
  for (const [name, got, want] of bad) if (!got.includes(want)) fail(`${name}を check が「${want}」と知らせない(${got || "知らせない"})`)

  // 状態遷移図の流用: 流用した 8 枚には出し、正しい図には出さない
  const flagged = (body) =>
    validate({ feature: { id: "x", title: "x" }, doc: "# x\n\n```states\n" + body + "\n```" }).warnings.filter((w) => w.message.includes("処理の段(動作)に見えます"))
  MISUSED.forEach((body, i) => {
    const w = flagged(body)
    if (w.length !== 1) fail(`処理の流れを書いた状態遷移図 ${i + 1} 枚目に、手順図を案内する注意が出ない`)
    else if (!w[0].message.includes("その場の手順図")) fail(`状態遷移図の流用の注意が、その場で書ける手順図を案内しない(${w[0].message})`)
  })
  STATES.forEach((body, i) => flagged(body).length && fail(`正しい状態遷移図 ${i + 1} 枚目に、処理の段の注意が出る(${flagged(body)[0].message})`))
  // 列に結んだ図は列の値が状態なので、名前が動作に見えても知らせない
  if (flagged("column: jobs.status\n" + MISUSED[1]).length) fail("列に結んだ状態遷移図に、処理の段の注意が出る")
  // 見本(examples・カタログ・fixtures)の状態遷移図には出ない
  const files = [
    ...["examples", "scripts/fixtures"].flatMap((d) =>
      readdirSync(join(root, d))
        .filter((f) => f.endsWith(".md"))
        .map((f) => `${d}/${f}`),
    ),
    "catalog/parts.md",
  ]
  for (const f of files)
    for (const b of allBlocks(parseDoc(readFileSync(join(root, f), "utf8"))))
      if (b.type === "states" && !b.column && actionStates(b.edges).length)
        fail(`見本の ${f} ${b.line} 行目の状態遷移図に、処理の段の注意が出る(${actionStates(b.edges).join(" / ")})`)
}

/** ブラウザで、その場の手順図がデータの手順図と同じに描かれる(縮図・大きく見る・画像) */
export async function checkInlineFlow({ browser, base, dir, root, failures, until, cliAny }) {
  const fail = (m) => failures.push(`[その場の手順図] ${m}`)
  const md = join(root, "scripts/fixtures/inline-flow.md")
  const pub = await cliAny(["publish", md, "-o", join(dir, "inline-flow.html")])
  if (pub.code) return fail(`scripts/fixtures/inline-flow.md を publish できない(${pub.out.slice(0, 200)})`)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(base + "inline-flow.html")
  const part = page.locator('main article [data-figure-part][data-part-id="F-1"]')
  const nodes = (scope) => scope.locator(".react-flow__node-comp")
  if (!(await until(async () => (await nodes(part).count()) === 5, 10000))) fail(`その場の手順図が図の部品として描かれない(箱 ${await nodes(part).count()} つ)`)
  else {
    const nested = await part
      .locator("table")
      .first()
      .evaluate((t) => !!t.closest('[data-slot="card"]'))
    if (nested) fail("手順の表が外側のカードに重なっている")
    // 縮図: 本文の列に収まり、手順のラベルが図に出る
    const fit = await page.evaluate(() => {
      const art = document.querySelector("main article").getBoundingClientRect()
      const fig = document.querySelector('[data-part-id="F-1"] .react-flow').getBoundingClientRect()
      return fig.left >= art.left - 1 && fig.right <= art.right + 1
    })
    if (!fit) fail("その場の手順図の縮図が本文の列からはみ出す")
    // 線のラベルは箱より後に置かれる(負荷が高いと、箱が出た時にはまだない)
    if (!(await until(async () => (await part.innerText()).includes("本文と写真の参照を確定する"), 5000)))
      fail(`その場の手順図に手順のラベルが出ない(${(await part.innerText()).replace(/\s+/g, " ").slice(0, 200)})`)
    // 右クリックのコピーのメニューも、データの手順図と同じく出る(外の文書のデータにはない ID なので、図の中身で引く)
    await part.locator('[data-ref="F-1"] .font-medium').first().click({ button: "right" })
    if (
      !(await page
        .getByRole("menuitem", { name: "会話の書き出しをコピー" })
        .waitFor({ timeout: 5000 })
        .then(
          () => true,
          () => false,
        ))
    )
      fail("その場の手順図を右クリックしても、コピーのメニューが出ない")
    await page.keyboard.press("Escape")
    // 大きく見る
    await part.locator("[data-expand]").first().click()
    const overlay = page.locator("[data-overlay]")
    if (!(await until(async () => (await nodes(overlay).count()) === 5, 8000))) fail("その場の手順図を大きく見る画面で開けない")
    else {
      // 補足が一つもない図でも、要点を選べば対応する手順だけが光る。
      await overlay.locator("[data-progress] button").nth(1).click({ timeout: 3000 })
      const active = overlay.locator("[data-step][data-on]").filter({ hasText: "本文と写真の参照を確定する" })
      if (!(await until(async () => (await active.count()) === 1, 3000)) || (await overlay.locator("[data-bubble]").count()))
        fail("注釈を省いた手順図で、要点の強調がないか、空の吹き出しが出る")
    }
    await page.keyboard.press("Escape")
  }
  if (errors.length) fail(`その場の手順図を描く間にエラー: ${errors.join(" | ")}`)
  if (!(await page.evaluate(() => window.__devviewCapture.list().some((p) => p.ids.includes("F-1"))))) fail("画像一覧に F-1 がない")
  await ctx.close()
}
