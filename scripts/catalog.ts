import { fileEndpoint } from "../catalog/file-response.ts"
// 部品ガイドと、文書として通して読める作例を1枚の HTML にまとめる。
// 書き方と描かれ方の正本は catalog/parts.md(書き手のエージェントの資料)。書き出す文書は scripts/catalog-doc.ts がそこから組み立てる。
// 中身のデータはサンプルのデータを借りる(データを二重に持たない)。
// pnpm catalog [-o out.html] [--flat]。parts.md そのもの(書き方を含む全部)が check を通ることも確かめる。smoke も書き出す
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { documentData, inlineData, withDocumentData, withCatalogImage } from "../packages/cli/src/html.ts"
import { docImages, parseDoc } from "../packages/schema/src/index.ts"
import { officialSite } from "./guide-pages.ts"

import { catalogDoc, catalogItems, flattenSelects } from "./catalog-doc.ts"

import { replaceOutput } from "./build-output.ts"
import { buildRuntimes } from "./live-runtimes.ts"
await buildRuntimes()
const root = join(import.meta.dirname, "..")
const i = process.argv.indexOf("-o")
const flat = process.argv.includes("--flat")
const bundled = process.argv.includes("--bundle") && !flat

const spec = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
// ER図の見本には、テーブルの多い EC(マルチテナントの SaaS)のデータを足す(写真のアップロードのテーブルだけでは、複雑な図が読めるかを見せられない)
spec.data.tables.push(...JSON.parse(readFileSync(join(root, "catalog/shop-tables.json"), "utf8")).tables)
// 箱と線の図(クラス図)の見本は、smoke の材料(scripts/fixtures/box-diagrams)のデータを借りる
const boxes = JSON.parse(readFileSync(join(root, "scripts/fixtures/box-diagrams.json"), "utf8"))
// smoke だけで確かめる図(配置の確かめ用のクラス図など)は、カタログに置かないので借りない
const parts = readFileSync(join(root, "catalog/parts.md"), "utf8")
spec.models = [...(spec.models ?? []), ...boxes.models.filter((x: { id: string }) => parts.includes(`devview ${x.id}`))]
// 案を数で比べる表(metrics と案の values)の見本も、描画検査にだけ足す
if (flat) {
  spec.questions.push({
    id: "Q-9",
    text: "サムネイルをどこで作るか。",
    owner: "テックリード",
    due: "2026-12-20",
    metrics: [
      { name: "月額", unit: "円", better: "lower" },
      { name: "工数", unit: "人日" },
      { name: "p95", unit: "ms", better: "lower" },
      { name: "処理量", unit: "枚/秒", better: "higher" },
    ],
    options: [
      { title: "今の Worker で作る", values: { 月額: 1280000, 工数: 0, p95: 950, 処理量: 40 } },
      { title: "画像変換のサービスに任せる", values: { 月額: 420000, 工数: 5, p95: 320, 処理量: 400 } },
      { title: "キューで後から作る", values: { 月額: 160000, 工数: 12, p95: 2400, 処理量: 400 } },
    ],
    recommend: 2,
    reason: "月額と待ち時間の両方を小さくでき、手間も1週間で済むため。",
  })
} else delete spec.questions
const [sign, register] = spec.endpoints
register.auth = "セッション（Cookie）"
register.summary = "アップロードした写真を登録し、写真の ID と登録日時を返します。"
register.request.push({ name: "caption", type: "string", required: false, desc: "写真に添える短い説明。省略すると写真だけを登録します。" })
register.requestExample.caption = "夕暮れの海"
register.request[0].desc = "アップロード時に発行された保存キー。"
register.request[0].details = "接頭辞は `uploads/`。**署名付き URL** は渡しません。"
register.response.fields[0].details = "```ts\ntype Photo = {\n  id: string\n  createdAt: string\n}\n```"
const photoKey = spec.data.tables.find((t: { name: string }) => t.name === "photos").columns.find((c: { name: string }) => c.name === "r2_key")
photoKey.desc = "写真の保存先。バケット名を含めずに記録します。"
photoKey.details = "```tree\nuploads/\n  sea.jpg\n```\n\n```sql\nSELECT id FROM photos\nWHERE r2_key = 'uploads/sea.jpg';\n```"
sign.errors[0].example = { code: "too_large" }
register.errors[0].example = { code: "not_uploaded" }
// 手続き名で呼ぶ API(tRPC など)の見本(写真のアップロードのサンプルは REST なので)
spec.endpoints.push({
  id: "E-9",
  method: "mutation",
  path: "photo.rename",
  component: "api",
  summary: "写真の名前を変える。",
  request: [
    { name: "id", type: "string", required: true, desc: "写真の ID" },
    { name: "name", type: "string", required: true, desc: "新しい名前" },
  ],
  requestExample: { id: "ph_42", name: "夕焼け" },
  response: { status: "200", noBody: true, fields: [] },
  errors: [
    { code: "UNAUTHORIZED", desc: "ログインしていない" },
    { code: "NOT_FOUND", desc: "写真がない" },
  ],
})
// 手順の多い流れ(続きの手順図に区切って描かれる)の見本。同じ組の行き来と戻りがある12手順
spec.flows.push({
  id: "F-9",
  title: "写真を差し替える",
  participants: ["web", "api", "files", "db", "thumbs"],
  steps: [
    { from: "web", to: "api", label: "差し替えを頼む", say: "利用者が写真の差し替えを選ぶと、画面は API に差し替え用の URL を頼みます。" },
    { from: "api", to: "db", label: "持ち主を確かめる", say: "写真の持ち主が頼んだ利用者か確かめます。" },
    { from: "db", to: "api", label: "持ち主", say: "写真に記録された利用者の ID を返して依頼者と照合します。", type: "return" },
    { from: "api", to: "files", label: "署名", must: true, say: "新しい写真の置き場所に、5分だけ有効な書き込み用の URL を署名します。前の写真の URL は使い回しません。" },
    { from: "api", to: "web", label: "URL", say: "画面が保存先に直接送れるよう、署名した URL を返します。", type: "return" },
    { from: "web", to: "files", label: "PUT", say: "画面は新しい写真を直接 PUT します。" },
    { from: "web", to: "api", label: "差し替えを確定", say: "送り終えたら、画面は API に確定を伝えます。" },
    { from: "api", to: "db", label: "UPDATE", must: true, say: "版の番号が頼んだときと同じときだけ書き換えます。違えば、ほかの端末が先に差し替えたので断ります。" },
    { from: "api", to: "thumbs", label: "サムネイルを作り直す", say: "一覧にも新しい写真を反映するために縮小画像を更新します。", type: "async" },
    { from: "api", to: "files", label: "前の写真を消す", say: "参照が切り替わったので旧ファイルを片付けます。" },
    { from: "api", to: "api", label: "キャッシュを消す", say: "次の読み込みで古い写真が出ないようにします。" },
    { from: "api", to: "web", label: "差し替え済み", say: "新しい写真の表示に切り替えられることを画面に伝えます。", type: "return" },
  ],
})
// 分岐のある流れ(どれか1つだけが起きる枝)の見本
spec.flows.push({
  id: "F-8",
  title: "写真を登録する",
  participants: ["web", "api", "files", "db"],
  steps: [
    { from: "web", to: "api", label: "登録を頼む", say: "送り終えたら、画面は API に登録を頼みます。" },
    { from: "api", to: "api", label: "署名の期限を確かめる", say: "発行時刻から登録を許可できるかを判定します。" },
    { from: "api", to: "db", label: "INSERT", when: "期限内なら", say: "写真の行を書き込み、一覧に出るようにします。" },
    { from: "api", to: "files", label: "送られた写真を消す", when: "切れていたら", must: true, say: "期限の切れた URL で送った写真は登録せず、置き場所から消します。" },
  ],
})
// 分岐の後の続き・枝の終わり・合流と、新規の手順の見本
spec.flows.push({
  id: "F-10",
  title: "期限切れの登録を断る",
  participants: ["web", "api", "files", "db"],
  steps: [
    { from: "web", to: "api", label: "登録を頼む", say: "転送した写真を一覧に加えるよう依頼します。" },
    { from: "api", to: "api", label: "署名の期限を確かめる", say: "発行時刻から登録を許可できるかを判定します。" },
    { from: "api", to: "db", label: "INSERT", when: "期限内なら", say: "写真の行を書き込み、一覧に出るようにします。" },
    { from: "api", to: "files", label: "送られた写真を消す", say: "期限を過ぎた写真を保存先に残さないようにします。", when: "切れていたら" },
    { from: "api", to: "web", label: "410 を返す", type: "return", when: "切れていたら", end: true, change: "new", say: "画面は 410 を受けたら、送り直しの案内を出します。" },
    { from: "api", to: "web", label: "登録済みを返す", say: "一覧で新しい写真を確認できることを伝えます。", type: "return" },
  ],
})
// 並列の手順(parallel)の見本。写真を消すとき、原本と行を同時に消し、両方が済んでから返す
spec.flows.push({
  id: "F-13",
  title: "写真を消す",
  participants: ["web", "api", "files", "db"],
  steps: [
    { from: "web", to: "api", label: "削除を頼む", say: "利用者が選んだ写真の ID を渡します。" },
    { from: "api", to: "files", label: "原本を消す", parallel: true, say: "2つの削除は同時に始めます。" },
    { from: "api", to: "db", label: "行を消す", say: "一覧に表示されないように写真の記録を削除します。", parallel: true },
    { from: "api", to: "web", label: "2つが済んだら 204 を返す", say: "原本と記録の両方が消えてから画面に完了を伝えます。", type: "return" },
  ],
})
// API の変更前と変更後(版を上げたパス・型の変更・改名)の見本
spec.endpoints.push({
  id: "E-10",
  method: "POST",
  path: "/v2/payments",
  before: { path: "/v1/charges" },
  component: "api",
  summary: "支払いを作成します。v2 では金額を整数で送り、支払い手段を payment_method で指定します。",
  change: "modified",
  calls: [
    { from: "web", to: "api", label: "支払いを作る" },
    { to: "db", label: "記録する" },
  ],
  request: [
    { name: "amount", type: "integer", required: true, desc: "金額(最小の通貨単位)", change: "modified", before: { type: "string" } },
    { name: "payment_method", renamedFrom: "source", type: "string", required: true, desc: "支払い手段の ID", change: "modified" },
  ],
  requestExample: { amount: 1800, payment_method: "pm_42" },
  response: {
    status: "201",
    example: { captured_at: null },
    fields: [{ name: "captured_at", type: "string", null: true, required: true, desc: "売上の確定時刻。未確定なら null", change: "modified", before: { null: false } }],
  },
})
// 返すヘッダのあるエラー・エラーの新規の見本
spec.endpoints.push({
  id: "E-11",
  method: "GET",
  path: "/v1/quota",
  component: "api",
  summary: "利用回数を確認します。上限に達したら、Retry-After で指定された秒数を待って再試行します。",
  change: "modified",
  calls: [
    { from: "web", to: "api", label: "呼ぶ" },
    { to: "db", label: "上限を読む" },
  ],
  requestNoBody: true,
  response: {
    status: "200",
    example: { limit: 100 },
    fields: [
      { name: "limit", type: "integer", required: true, desc: "1 分あたりの上限回数" },
      { name: "RateLimit-Remaining", in: "header", type: "integer", required: true, desc: "残りの回数", change: "new" },
    ],
  },
  errors: [
    {
      status: "429",
      code: "rate_limited",
      desc: "1 分あたりの上限を超えた",
      example: { code: "rate_limited" },
      change: "new",
      headers: [{ name: "Retry-After", type: "integer", required: true, desc: "再試行まで待つ秒数" }],
    },
    { status: "503", code: "maintenance", desc: "メンテナンス中", change: "removed" },
  ],
})
// イベント(発行するコンポーネント・トピック・受けるコンポーネント・キー・ペイロード)の見本
spec.endpoints.push({
  id: "E-12",
  method: "event",
  path: "photo.uploaded",
  component: "api",
  consumers: ["thumbs"],
  key: "photo_id",
  payloadExample: { photo_id: "ph_42", owner_id: "user_7" },
  summary: "写真を登録すると、API が THUMBS に通知します。利用者はサムネイルの完成を待たずに次の写真を登録できます。",
  change: "new",
  fields: [
    { name: "photo_id", type: "string", required: true, desc: "登録した写真の ID" },
    { name: "owner_id", type: "string", required: true, desc: "写真を登録した利用者の ID" },
  ],
})
spec.endpoints.push(fileEndpoint)
// 複合索引(列の順・DESC・一意)の足し・消しと、保持期限の文の中のチップの見本
spec.data.tables.push({
  store: "db",
  name: "sessions",
  change: "modified",
  desc: "端末ごとにログイン状態を記録します。",
  retention: "最終利用から30日。期限切れの記録は [[api]] が毎晩削除します。",
  accessedBy: ["api"],
  columns: [
    { name: "id", type: "TEXT", key: "PK" },
    { name: "member_id", type: "TEXT", ref: "members.id" },
    { name: "device_id", type: "TEXT", desc: "ログインした端末の ID" },
    { name: "last_seen_at", type: "TEXT", desc: "最終利用日時（UTC）" },
  ],
  indexes: [
    { name: "sessions_member_seen", columns: ["member_id", "last_seen_at DESC"], change: "new", desc: "最終利用が新しい順に端末を表示。" },
    { name: "sessions_member", columns: ["member_id"], change: "removed", desc: "複合索引で同じ検索が可能。" },
    { name: "sessions_device", columns: ["member_id", "device_id"], unique: true, desc: "同じ人・端末の二重登録を防止。" },
  ],
})
// 段階に添付する図(view)の見本。デプロイの3段階の手順に、その時点の ER図を添付する
spec.flows.push({
  id: "F-11",
  title: "表示名の列を足すデプロイ",
  participants: ["api", "db"],
  steps: [
    { from: "api", to: "db", label: "列 display_name を足す", attach: "V-1", say: "NULL を許す列として足すので、今の版はそのまま動きます。" },
    { from: "api", to: "db", label: "両方の列に書く", attach: "V-2", say: "新しい版は name と display_name の両方に書きます。" },
    { from: "api", to: "db", label: "古い列 name を消す", attach: "V-3", say: "前の版がすべて止まってから消します。" },
  ],
})
// 時刻・時間の条件(timer)の見本。時刻で起動する手順と、待ってからやり直す自分自身への手順
spec.flows.push({
  id: "F-12",
  title: "送りかけの写真を片付ける",
  participants: ["api", "db", "files"],
  steps: [
    { from: "api", to: "db", label: "期限切れの送りかけを探す", say: "登録されないまま期限を過ぎた写真を特定します。", timer: "毎日 03:00" },
    { from: "api", to: "files", label: "送りかけの写真を消す", say: "不要になった原本を保存先から取り除きます。" },
    { from: "api", to: "api", label: "消せなかった分をやり直す", say: "一時的な障害が解消するのを待って再試行します。", timer: "5分たったら" },
  ],
})
const stageUsers = (cols: object[]) => [{ store: "db", name: "users", columns: [{ name: "id", type: "TEXT", key: "PK" }, ...cols] }]
spec.views = [
  {
    id: "V-1",
    title: "段階1 列を足す",
    tables: stageUsers([
      { name: "name", type: "TEXT" },
      { name: "display_name", type: "TEXT", null: true, change: "new", desc: "新しい表示名。まだ空。" },
    ]),
  },
  // 2段階目からは前の図を元に(base)、変わる列だけを書く
  {
    id: "V-2",
    title: "段階2 両方に書く",
    base: "V-1",
    tables: [
      {
        name: "users",
        columns: [
          { name: "name", desc: "前の版のために書き続ける。" },
          { name: "display_name", null: false, desc: "埋め終えたので NOT NULL にする。" },
        ],
      },
    ],
  },
  { id: "V-3", title: "段階3 古い列を消す", base: "V-2", tables: [{ name: "users", columns: [{ name: "name", change: "removed" }] }] },
]
// 箱と線の図の箱に添付した図(V-11 から。上の段階の図と ID が重ならないように付けてある)。
// カタログに置いた図だけを見せる図と、カタログに置いた図の箱から添付された図だけを借り、置かない図への添付は外す
const drawn = new Set(spec.models.map((m: { id: string }) => m.id))
const attached = new Set(JSON.stringify(spec.models).match(/V-\d+/g) ?? [])
const borrowed = boxes.views.filter((v: { id: string; ids: string[] }) => v.ids.every((id) => drawn.has(id)) && attached.has(v.id))
const keep = new Set(borrowed.map((v: { id: string }) => v.id))
spec.models = JSON.parse(JSON.stringify(spec.models), (k, v) => (k === "attach" && !keep.has(v) ? undefined : v))
spec.views.push(...borrowed)
// 各見本から開けるのはカタログ本文に配置した要素だけ。元のレビュー文書の参照は変更しない。
delete spec.impacts
delete spec.decisions
delete spec.assumptions
delete spec.review.focus
const storyIds = new Set(spec.stories.map((x: { id: string }) => x.id))
delete spec.stories
for (const flow of spec.flows) for (const step of flow.steps) delete step.story
for (const q of spec.questions ?? []) if (storyIds.has(q.target)) delete q.target
spec.review.items = spec.review.items.filter((r: { target: string }) => !storyIds.has(r.target))
spec.review.items.find((r: { target: string }) => r.target === "E-1").note = "10 MB を超える写真では URL を発行せず、413 を返すことを確認しました。"
// 構成図の「降りる」(parent)の見本: THUMBS の中身(変換を待つ行列と変換のワーカー)を子にする。全体の図では THUMBS の箱に畳まれ、
// 箱の降りる印から中身の図(```devview thumbs)へ移る。親そのものへの線は中身の図に描けないので、API からの投入は子の行列へ向ける
spec.components.push(
  { id: "thumbs-q", name: "変換待ち", kind: "queue", tech: "Queues", parent: "thumbs" },
  { id: "thumbs-worker", name: "変換", kind: "worker", tech: "Workers", parent: "thumbs" },
)
spec.connections = spec.connections.map((k: { from: string; to: string }) => (k.from === "api" && k.to === "thumbs" ? { ...k, to: "thumbs-q" } : k))
spec.connections.push({ from: "thumbs-q", to: "thumbs-worker", label: "取り出す" }, { from: "thumbs-worker", to: "files", label: "縮小を書く" })
spec.feature = { ...spec.feature, id: "catalog", title: "部品カタログ", summary: undefined }
const dir = mkdtempSync(join(tmpdir(), "devview-catalog-"))
try {
  const out = bundled ? join(dir, "catalog.html") : resolve(i >= 0 ? process.argv[i + 1] : "devview-catalog.html")
  const file = join(dir, "catalog.json")
  const md = join(dir, "catalog.md")
  writeFileSync(file, JSON.stringify(spec))
  // 文書は JSON と同じ名前の .md から読まれる。書き手が読む parts.md は全部 check を通し、書き出しは描かれ方だけの文書にする
  writeFileSync(md, parts)
  // 「ページ」の見本の続きのページ(catalog.detail.md)。部品カタログは1つ目のページに全部の部品を並べ、続きのページは移る見本だけ
  copyFileSync(join(root, "catalog/page-detail.md"), join(dir, "catalog.detail.md"))
  // スクリーンショットの見本の画像は文書からの相対パスで指すので、一時の文書の隣にも置く
  const images = docImages(parseDoc(parts))
  for (const x of images) {
    mkdirSync(dirname(join(dir, x.path)), { recursive: true })
    copyFileSync(join(root, "catalog", x.path), join(dir, x.path))
  }
  const cli = join(root, "packages/cli/bin/devview.js")
  if (!bundled) execFileSync(process.execPath, [cli, "check", file], { stdio: "inherit" })
  // --flat は項目のまとまりの項目を全部並べる(smoke が全部の見本の描かれ方を確かめる書き出し)
  writeFileSync(md, flat ? flattenSelects(catalogDoc(parts)) + readFileSync(join(root, "scripts/fixtures/catalog-extra.md"), "utf8") : catalogDoc(parts))
  if (!flat) writeFileSync(file, JSON.stringify({ ...spec, review: undefined, layout: officialSite(catalogItems(parts)) }))
  // 配布用には、ビルドした人が個別に取得した公式アイコンや外部サイトの画像を混ぜない。
  execFileSync(
    process.execPath,
    [
      cli,
      "publish",
      file,
      ...(flat ? [] : [join(root, "examples/cloudflare-upload.json"), join(root, "examples/order-payments.md"), join(root, "catalog/serve.md"), join(root, "catalog/runbook.md")]),
      "-o",
      out,
    ],
    {
      stdio: bundled ? "pipe" : "inherit",
      env: bundled ? { ...process.env, DEVVIEW_PREVIEWS: "0", DEVVIEW_LINK_ICONS: "0", DEVVIEW_ICONS: join(dir, "icons") } : process.env,
    },
  )
  if (!flat) {
    const template = readFileSync(out, "utf8")
    // 配布用の見本はネットワークに依存せず、公式ページと同じ画像を埋め込む。
    const bundle = JSON.parse(documentData(template))
    const image = readFileSync(join(root, "docs/guide.png")).toString("base64")
    bundle.previews = { "https://shinaps.github.io/devview/": { image: "data:image/png;base64," + image } }
    const data = inlineData(bundle)
    const html = withCatalogImage(withDocumentData(template, data))
    if (bundled) {
      const dist = join(root, "packages/cli/dist")
      replaceOutput(join(dist, "catalog.json"), data)
    }
    const site = bundled ? (i >= 0 ? resolve(process.argv[i + 1]) : join(root, "dist/site/index.html")) : out
    replaceOutput(site, html)
    console.log("DevView ガイド  " + site)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
