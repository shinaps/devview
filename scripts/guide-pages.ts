import { commandList } from "../packages/cli/src/help.ts"
import { readFileSync } from "node:fs"
import { installSkills, latestCommand, updateSkills, type GuidePage } from "../packages/schema/src/index.ts"

const read = (name: string) => readFileSync(new URL("../" + name, import.meta.url), "utf8").trim()
const code = (body: string, lang = "sh") => ["```" + lang, body, "```"].join("\n")
const command = (args: string) => code(latestCommand + " " + args)

export function guidePages(): GuidePage[] {
  const render = read("docs/render.md")
  const slack = render.indexOf("## Slack に送る")
  const repeat = render.indexOf("## 連続生成")
  if (slack < 0 || repeat <= slack) throw new Error("docs/render.md の Slack と連続生成の例を確認してください")
  const updates = read("CHANGELOG.md")
    .split(/^## /m)
    .slice(1)
    .map((entry) => entry.trim())
    .filter((entry) => entry.includes("\n"))
    .slice(0, 5)
  return [
    { kind: "page", key: "start", title: "はじめに", description: "使い方を選ぶ", source: "" },
    {
      kind: "page",
      key: "skills",
      title: "Skills",
      description: "Claude Code・Codex に資料の作成やレビューを頼む",
      source: [
        "macOS または Linux で Bun 1.4 以上と Git を用意します。次のコマンドは両方のエージェントにスキルを登録します。同名のスキルを編集している場合は先に退避してください。",
        code(installSkills),
        "## 資料の作成",
        "新しいセッションを開き、対象のプロジェクトで依頼します。",
        code("/devview このブランチの変更を実装レビューにまとめて", "text"),
        "## 資料のレビュー",
        "作成済みの文書について、内容や見せ方の改善点を確認します。",
        code("/devview-review .devview/review.md をレビューして", "text"),
        "## 更新",
        code(updateSkills),
      ].join("\n\n"),
    },
    {
      kind: "page",
      key: "cli",
      title: "CLI",
      description: "手元のプロジェクトを分析し、HTML や画像に書き出す",
      source: [
        "macOS・Linux で Bun 1.4 以上を使います。まず Git リポジトリのルートで、最近の変更が集中しているファイルを調べてみましょう。",
        command("recipe hotspots -o report.html"),
        "現在のコミットを集計します。生成された `report.html` をブラウザで開いてください。",
        "## 文書の確認",
        "`.devview/review.md` に Markdown を保存し、必要なデータを同名の JSON に置きます。`check` は必要に応じて Git のグローバル除外設定に `.devview/` を追加します。",
        command("check .devview/review.md --strict"),
        "編集中はローカルでプレビューできます。",
        command("serve .devview/review.md"),
        "## 書き出し",
        command("publish .devview/review.md -o review.html"),
        "画像の生成には Chrome が必要です。",
        command("image .devview/review.md --page -o review.png"),
        "## 主なコマンド",
        ["| コマンド | 用途 |", "|---|---|", ...commandList.map(({ name, description }) => "| `" + name + "` | " + description + " |")].join("\n"),
        command("--help"),
      ].join("\n\n"),
    },
    {
      kind: "page",
      key: "library",
      title: "ライブラリ",
      description: "TypeScript からグラフや指標を画像にする",
      source: [
        "Node.js または Bun の ESM で使えます。Chrome か Chromium と、日本語を表示できるフォントを用意します。",
        code("bun add @shinaps/devview"),
        "## PNG を保存",
        code(
          `import { render } from "@shinaps/devview"
import { writeFile } from "node:fs/promises"

const image = await render({
  type: "stats",
  data: [
    { label: "注文数", value: 1250 },
    { label: "成功率", value: "99.8%", tone: "good" },
  ],
})
await writeFile("orders.png", image)`,
          "ts",
        ),
        "```stats\n1250 | 注文数\n99.8% | 成功率 | | good\n```",
        "## API",
        "`render(input)` は画像の Buffer を Promise で返します。既定はライトモードの PNG です。",
        "| 入力 | 指定する値 |\n|---|---|\n| type | stats（指標）、chart（折れ線）、trace（処理時間）、report（複数の部品） |\n| data | 指標の配列、グラフの系列と行、処理区間の配列、または部品の配列 |\n| title | 画像の見出し（任意） |\n| format | png または webp |\n| dark | true でダークモード |",
        "`createRenderer()` はブラウザを再利用します。処理が終わったら `close()` で終了します。",
        render.slice(repeat),
      ].join("\n\n"),
    },
    {
      kind: "page",
      key: "slack",
      title: "Slack",
      description: "集計結果を日次レポートにして投稿する",
      source:
        "Node.js または Bun と Chrome または Chromium を用意します。\n\n" +
        code("bun add @shinaps/devview @slack/web-api") +
        "\n\n" +
        render.slice(slack, repeat).replace(/^## Slack に送る\s+/, ""),
    },
    {
      kind: "page",
      key: "workers",
      title: "Cloudflare Workers",
      description: "Browser Run で画像を生成する",
      source: read("docs/workers.md").split("\n").slice(1).join("\n").replace("[バッチの例](render.md)", "バッチの例"),
    },
    {
      kind: "page",
      key: "github",
      title: "GitHub PR",
      description: "既存のプルリクエストにレビュー資料を添付する",
      source: [
        "Pull Request Artifacts を有効にし、認証済みの GitHub CLI に拡張を追加します。",
        code("gh extension install github/gh-pr-artifact"),
        "## スキルから添付",
        code("/devview <PRのURL> の変更を調べて資料を添付して", "text"),
        "資料は PR の閲覧者に共有されます。Artifacts タブでプレビューを開きます。同じ投稿者が同名で添付すると履歴が残り、名前を変えると別の資料になります。",
        "## CLI で事前に確認",
        command("publish .devview/review.md --pr -o report.html"),
        "PR 用の HTML は通常の文書と操作範囲が異なります。生成結果を確認し、調査した時点の base と head の完全な SHA を指定して添付します。",
        command('pr "$PR_URL" report.html --base "$BASE_SHA" --head "$HEAD_SHA"'),
      ].join("\n\n"),
    },
    { kind: "page", key: "examples", title: "作例", description: "設計・実装レビュー・運用手順の文書を開く", source: "" },
    { kind: "page", key: "changelog", title: "更新履歴", description: "最近の変更と改善", source: updates.map((entry) => "## " + entry).join("\n\n") },
  ]
}
