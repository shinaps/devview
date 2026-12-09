// 部品カタログ(簡易ストーリーブック)を書き出す。文書の書き方ごとに「書き方」と「描かれ方」を並べた1枚の HTML。
// 中身のデータはサンプルのスペックを借り、文書だけを catalog/parts.md に差し替える(データを二重に持たない)。
// pnpm catalog [-o out.html]。smoke も書き出して、カタログの書き方が check を通ることを確かめる
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const root = join(import.meta.dirname, "..")
const i = process.argv.indexOf("-o")
const out = resolve(i >= 0 ? process.argv[i + 1] : "devview-catalog.html")
const spec = JSON.parse(readFileSync(join(root, "examples/cloudflare-upload.json"), "utf8"))
// ER図の見本には、テーブルの多い EC(マルチテナントの SaaS)のデータを足す(写真のアップロードのテーブルだけでは、複雑な図が読めるかを見せられない)
spec.data.tables.push(...JSON.parse(readFileSync(join(root, "catalog/shop-tables.json"), "utf8")).tables)
// 未決事項の決める人・期限・推す理由の見本は、サンプルのデータを変えずにカタログでだけ足す
Object.assign(spec.questions.find((q: { id: string }) => q.id === "Q-1"), { owner: "PM", due: "2026-12-20", reason: "iPhone の利用者が多く、書き出し直しの手間で投稿をやめる人を減らしたいため。" })
// 手続き名で呼ぶ API(tRPC など)の見本も、カタログでだけ足す(写真のアップロードのサンプルは REST なので)
spec.endpoints.push({
  id: "E-9",
  method: "mutation",
  path: "photo.rename",
  component: "api",
  summary: "写真の名前を変える。",
  request: [{ name: "id", type: "string", required: true, desc: "写真の ID" }, { name: "name", type: "string", required: true, desc: "新しい名前" }],
  response: { status: "200", fields: [] },
  errors: [{ code: "UNAUTHORIZED", desc: "ログインしていない" }, { code: "NOT_FOUND", desc: "写真がない" }],
})
// 手順の多い流れ(続きの手順図に区切って描かれる)の見本も、カタログでだけ足す。同じ組の行き来と戻りがある12手順
spec.flows.push({
  id: "F-9",
  title: "写真を差し替える",
  participants: ["web", "api", "files", "db", "thumbs"],
  steps: [
    { from: "web", to: "api", label: "差し替えを頼む", say: "利用者が写真の差し替えを選ぶと、画面は API に差し替え用の URL を頼みます。" },
    { from: "api", to: "db", label: "持ち主を確かめる", say: "写真の持ち主が頼んだ利用者か確かめます。" },
    { from: "db", to: "api", label: "持ち主", type: "return" },
    { from: "api", to: "files", label: "署名", must: true, say: "新しい写真の置き場所に、5分だけ有効な書き込み用の URL を署名します。前の写真の URL は使い回しません。" },
    { from: "api", to: "web", label: "URL", type: "return" },
    { from: "web", to: "files", label: "PUT", say: "画面は新しい写真を直接 PUT します。" },
    { from: "web", to: "api", label: "差し替えを確定", say: "送り終えたら、画面は API に確定を伝えます。" },
    { from: "api", to: "db", label: "UPDATE", must: true, say: "版の番号が頼んだときと同じときだけ書き換えます。違えば、ほかの端末が先に差し替えたので断ります。" },
    { from: "api", to: "thumbs", label: "サムネイルを作り直す", type: "async" },
    { from: "api", to: "files", label: "前の写真を消す" },
    { from: "api", to: "api", label: "キャッシュを消す" },
    { from: "api", to: "web", label: "差し替え済み", type: "return" },
  ],
})
// 分岐のある流れ(どれか1つだけが起きる枝)の見本も、カタログでだけ足す
spec.flows.push({
  id: "F-8",
  title: "写真を登録する",
  participants: ["web", "api", "files", "db"],
  steps: [
    { from: "web", to: "api", label: "登録を頼む", say: "送り終えたら、画面は API に登録を頼みます。" },
    { from: "api", to: "api", label: "署名の期限を確かめる" },
    { from: "api", to: "db", label: "INSERT", when: "期限内なら", say: "写真の行を書き込み、一覧に出るようにします。" },
    { from: "api", to: "files", label: "送られた写真を消す", when: "切れていたら", must: true, say: "期限の切れた URL で送った写真は登録せず、置き場所から消します。" },
  ],
})
// API の変更前と変更後(版を上げたパス・型の変更・改名)の見本も、カタログでだけ足す
spec.endpoints.push({
  id: "E-10",
  method: "POST",
  path: "/v2/payments",
  before: { path: "/v1/charges" },
  component: "api",
  summary: "支払いを1件作る。",
  change: "modified",
  calls: [{ from: "web", to: "api", label: "支払いを作る" }, { to: "db", label: "記録する" }],
  request: [
    { name: "amount", type: "integer", required: true, desc: "金額(最小の通貨単位)", change: "modified", before: { type: "string" } },
    { name: "payment_method", renamedFrom: "source", type: "string", required: true, desc: "支払い手段の ID", change: "modified" },
  ],
  response: { status: "201", fields: [{ name: "captured_at", type: "string", null: true, desc: "売上を確定した時刻", change: "modified", before: { null: false } }] },
})
spec.feature = { ...spec.feature, id: "catalog", title: "devview 部品カタログ", summary: "文書に埋め込める書き方と部品の一覧" }
const file = join(mkdtempSync(join(tmpdir(), "devview-catalog-")), "catalog.json")
writeFileSync(file, JSON.stringify(spec))
// 文書は JSON と同じ名前の .md から読まれる
writeFileSync(file.replace(/\.json$/, ".md"), readFileSync(join(root, "catalog/parts.md"), "utf8"))
// インフラ構成図の見本(Google Cloud・Cloudflare・AWS を混ぜた構成)も一緒に入れ、上のメニューで切り替えて見せる
// (構成図は1つのスペックの部品をすべて描くので、写真のアップロードの図に混ぜると両方とも読みにくい)
execFileSync("node", [join(root, "packages/cli/bin/devview.js"), "publish", file, join(root, "examples/infra-multicloud.json"), "-o", out], { stdio: "inherit" })
