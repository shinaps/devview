import { recipes } from "../packages/cli/src/recipes/menu.ts"
import { commandList } from "../packages/cli/src/help.ts"
import { readFileSync } from "node:fs"
import { installSkills, latestCommand, updateSkills, type GuideItem, type Guide, splitTitle, type GuidePage } from "../packages/schema/src/index.ts"

const read = (name: string) => readFileSync(new URL("../" + name, import.meta.url), "utf8").trim()
const code = (body: string, lang = "sh") => ["```" + lang, body, "```"].join("\n")
const command = (args: string) => code(latestCommand + " " + args)

function manuals(): GuidePage[] {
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
    { key: "start", title: "はじめに", description: "使い方を選ぶ" },
    {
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
      key: "workers",
      title: "Cloudflare Workers",
      description: "Browser Run で画像を生成する",
      source: read("docs/workers.md").split("\n").slice(1).join("\n").replace("[バッチの例](render.md)", "バッチの例"),
    },
    {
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
    {
      key: "site",
      title: "ページの構成",
      parent: "start",
      group: "使い方",
      description: "ナビゲーションと検索付きの HTML を作る",
      source: read("docs/site.md")
        .split("\n")
        .slice(1)
        .join("\n")
        .replace(/^\[weekly\.md\].*$/m, () =>
          ["### weekly.md", "````markdown\n" + read("catalog/site/weekly.md") + "\n````", "### weekly.json", "````json\n" + read("catalog/site/weekly.json") + "\n````"].join(
            "\n\n",
          ),
        ),
    },
    { key: "examples", title: "作例", description: "設計・実装レビュー・運用手順の文書を開く" },
    { key: "changelog", title: "更新履歴", description: "最近の変更と改善", source: updates.map((entry) => "## " + entry).join("\n\n") },
  ]
}

const moved = [
  ["stage-views", "段階の図", "architecture"],
  ["story", "ストーリー", "flow"],
  ["pie", "円グラフ", "chart"],
  ["list", "種類ごとの一覧", "api", "実装レビュー"],
  ["decision", "判断", "prose"],
  ["impact", "影響", "prose"],
  ["review-focus", "レビューの注目点", "prose"],
  ["assumptions", "前提", "prose"],
] as const

const examples = [
  ["photo-upload", "実装レビュー", "写真アップロードの設計と実装の差分"],
  ["order-payments", "注文と決済", "注文から決済までのシステム構成"],
  ["serve", "DevView の自動更新", "ファイルの保存からブラウザへの反映まで"],
  ["catalog#例: 運用手順", "運用手順", "対応の流れとチェックリスト"],
  ["infra-multicloud", "インフラ構成図", "複数のクラウドにまたがる構成"],
  ["catalog", "部品カタログ", "文書を通して部品を確認する"],
]

const demos = [
  ["trace", "性能分析", "注文履歴の取得に、全体の 500 ms のうち 380 ms かかっています。"],
  ["architecture", "設計", "写真の保存先と API のつながりを確認できます。"],
  ["diff", "実装レビュー", "登録後すぐに写真を表示できるよう、レスポンスに URL を追加します。"],
  ["deck", "提案資料", "送信に失敗した写真だけを再送できるようにします。"],
  ["stats", "日次レポート", "注文処理の集計結果を、Slack に送る画像にまとめます。"],
  ["chart", "障害レポート", "鍵を入れ替えた後にエラー率が上がり、元に戻すと 1% を下回りました。"],
]

export const aliases = [
  ...moved.flatMap(([key, name, part, example]) => [key, name].map((from) => ({ from, part, example: example ?? name }))),
  ...["list", "種類ごとの一覧"].map((from) => ({ from, variant: "テーブル", part: "table", example: "テーブル一覧" })),
  ...["pie", "円グラフ"].map((from) => ({ from, variant: "ドーナツ", part: "chart", example: "ドーナツ" })),
]
const links = (...keys: string[]) => keys.map((to) => ({ to }))
const methods = { type: "cards" as const, links: links("skills", "cli", "library") }
const integrations = { type: "cards" as const, title: "外部連携", links: links("slack", "workers", "github") }
const daily = "```stats\n1250 | 注文数\n99.8% | 成功率 | | good\n```\n\n```chart\n曜日 | 注文数(件)\n月 | 840\n火 | 950\n水 | 1250\n```"

export function guidePages(items: GuideItem[]): GuidePage[] {
  const pages = manuals()
  for (const page of pages) {
    if (integrations.links.some((l) => l.to === page.key)) page.group = "外部連携"
    if (page.group || methods.links.some((l) => l.to === page.key)) page.parent = "start"
    switch (page.key) {
      case "start":
        page.nav = "使い方"
        page.sections = [methods, { type: "links", links: links("site") }, integrations]
        break
      case "examples":
        page.nav = "作例"
        page.sections = [{ type: "links", links: examples.map(([id, title, description]) => ({ to: "doc:" + id, title, description })) }]
        break
      case "cli":
        page.sections = [
          { type: "links", links: links("site") },
          { type: "links", title: "分析レシピ", links: recipes.map((r) => ({ to: "recipe-" + r.key })) },
        ]
        break
      case "skills":
        page.sections = [{ type: "cards", links: links("examples", "github") }]
        break
      case "library":
        page.sections = [{ type: "cards", links: links("slack", "workers") }]
        break
      case "changelog":
        page.sections = [{ type: "links", links: [{ title: "すべての変更を見る", to: "https://github.com/shinaps/devview/blob/main/CHANGELOG.md" }] }]
        break
    }
  }
  const home: GuidePage = {
    key: "",
    title: "概要",
    heading: "DevView",
    nav: "概要",
    source: "設計やレビューを、図表を操作できる HTML に。集計結果は画像にして共有できます。",
    sections: [
      { type: "actions", links: links("start", "components") },
      {
        type: "tabs",
        tabs: demos.map(([key, title, caption]) =>
          key === "stats"
            ? { key, title, source: caption + "\n\n" + daily, link: { to: "slack", title: "Slack への投稿方法" } }
            : { key, title, source: caption, preview: key, link: { to: key, title: items.find((i) => i.key === key)?.name + "の見本を見る" } },
        ),
      },
      methods,
      integrations,
    ],
  }
  return [
    home,
    ...pages,
    { key: "components", title: "部品一覧", nav: "部品一覧", gallery: true, divider: "基本機能", description: "部品カタログ" },
    ...recipes.map(({ key, title, description }): GuidePage => ({
      key: "recipe-" + key,
      keywords: [key],
      title,
      description,
      group: "分析レシピ",
      parent: "start",
      source: command("recipe " + key),
      sections: [
        { type: "actions", links: [{ to: "cli", title: "CLI の使い方" }, ...(key === "layers" ? [{ to: "doc:serve", title: "保存からブラウザ更新までの手順図" }] : [])] },
        { type: "markdown", title: "実行例 · DevView", source: splitTitle(read("catalog/recipes/" + key + ".md")).body.replace(/^devview recipe /gm, latestCommand + " recipe ") },
      ],
    })),
  ]
}

export function officialSite(items: GuideItem[]): Guide {
  return {
    title: "DevView",
    description: "図表を含む HTML 文書や画像を作る DevView の使い方。Skills、CLI、ライブラリ、外部連携、部品と作例。",
    repository: "https://github.com/shinaps/devview",
    aliases,
    pages: guidePages(items),
    items: items.map((i) => ({
      ...i,
      keepMenu: i.key === "select",
      related: ["flow", "gantt"].includes(i.key) ? { to: "architecture", example: "段階の図", title: "段階の図" } : undefined,
    })),
  }
}
