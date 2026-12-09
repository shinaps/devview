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
