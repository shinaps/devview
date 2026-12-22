# devview

設計や実装レビューを図や差分を交えた HTML にまとめます。TypeScript から集計結果を PNG や WebP に書き出すこともできます。

## [DevView ドキュメント ↗](https://shinaps.github.io/devview/)

[![DevView の部品ガイド。図や表の表示例を選んで試せます](docs/guide.png)](https://shinaps.github.io/devview/?part=components)

[部品一覧](https://shinaps.github.io/devview/?part=components) · [ライブラリ](https://shinaps.github.io/devview/?part=library) · [使い方](https://shinaps.github.io/devview/?part=start) · [React・Vue の操作デモ](https://shinaps.github.io/devview/?part=live) · [差分の例](https://shinaps.github.io/devview/?part=diff)

## エージェント向け: インストール手順

macOS・Linux で [Bun](https://bun.com/) 1.4 以上を使います。スキルの登録と更新には Git も必要です。

[Skills CLI](https://github.com/vercel-labs/skills) で Claude Code と Codex に登録し、新しいセッションを開きます。以前の `devview setup` から移行する場合も同じコマンドです。既存の同名スキルを置き換えるため、独自に編集したものは先に退避してください。

```sh
bunx --bun skills add shinaps/devview -g -a claude-code codex
```

「このプロジェクトを図解して」と依頼できます。スキルごとに対応する CLI を GitHub Releases から呼び出します。更新の確認と、DevView の2つのスキルだけの更新は次のとおりです。

```sh
bunx --bun skills check -g
bunx --bun skills update -g devview devview-review
```

Skills CLI と DevView の起動コマンドは npm から取得します。ログインは不要です。

部品ガイドだけ試す場合は、登録せずに次のコマンドを実行できます。

```sh
bunx @shinaps/devview catalog
```

以下の例では、`catalog` の手前までを `devview` と略記します。

<details>
<summary>固定版をローカルにインストールする</summary>

[インストーラー](scripts/setup.sh)をダウンロードして内容を確認し、`bash setup.sh` を実行します。CLI を `~/.local/bin` に、2つのスキルを Claude Code と Codex に登録します。この方法では更新時に再実行してください。

</details>

## プロジェクトを分析する

Git リポジトリで実行すると、現在のコミットをもとに一時フォルダに HTML を作ります。表示されたパスをブラウザで開いてください。

| 知りたいこと | コマンド |
| --- | --- |
| 開発の期間と活動日 | `devview recipe time` |
| JavaScript・TypeScript のファイル構成と静的な参照 | `devview recipe layers` |
| 最近変更が集中したファイル | `devview recipe hotspots` |

作業別の工数は「このプロジェクトにかかった時間を作業別に見せて」と頼むと、エージェントが作業記録を探します。コミットの間隔から実働時間を推定しません。

`-o report.html` で保存先を指定できます。`-o report.md` なら編集できる Markdown を書き出します。どちらも既存ファイルを上書きしません。

## 部品ガイド

`devview catalog` で生成した `devview-catalog.html` をブラウザで開くと、図表の操作や分析レシピを試せます。出力先は `devview catalog -o out/parts.html` で指定できます。既存のファイルは上書きしません。

固定版で `devview` が見つからない場合は、インストール先を直接指定して `~/.local/bin/devview catalog` を実行してください。

## エージェントに依頼する

```text
/devview このブランチの変更を実装レビューにまとめて
/devview-review .devview/review.md をレビューして
/devview <PRのURL> の変更を調べて資料を添付して
```

[devview](.claude/skills/devview/SKILL.md) は文書を作って表示します。[devview-review](.claude/skills/devview-review/SKILL.md) は既存の文書を読み、内容と見せ方の改善点を返します。

PR の資料も `devview` で作れます。添付を依頼したときだけ [GitHub への出力手順](.claude/skills/devview/github.md) に従って投稿します。同じ投稿者が同じ資料名で添付すると、同じ URL に新しい版が追加されます。

GitHub の Feature Preview で Pull Request Artifacts を有効にし、Artifacts タブで目のアイコンを押すと表示できます。投稿には認証済みの GitHub CLI と `gh extension install github/gh-pr-artifact` が必要です。

## CLI で文書を作る

版をまたぐ入力の互換性は保証しません。既存資料を再生成するときも、新版の `devview check` が示す箇所を直してから書き出してください。エラーがあると通常の HTML・画像の書き出しも止まります。以前に書き出した単体 HTML はそのまま開けます。

- API は送信・応答それぞれに本文例を指定します。本文がない場合は送信側に `requestNoBody: true`、応答側に `response.noBody: true` を指定します。イベントでは送信・応答の組を省き、受け手の `consumers` とペイロードの例 `payloadExample` を指定します。
- 手順図は `label` に対象と操作・結果を1行で書き、分岐条件は `when` に書きます。理由や例外を補足するときだけ `say` を添えます。
- 前後の比較は `compare 変更前 | 変更後 | 同じ写真を1枚送信` の最後の欄に比較条件を書きます。
- グラフは画像生成ライブラリも含め、各系列に `売上(万円)` のように単位を書きます。試算では前提の出どころと、前提・式の単位を明記します。

固定版では `~/.local/bin` を PATH に加えます。画像の書き出しには Chrome が必要です。

`.devview/review.md` に Markdown を書き、図表にデータが必要な場合は `.devview/review.json` に用意します。[部品の書き方と表示例](catalog/parts.md)を参照してください。

```sh
devview check
devview serve
```

共有用の HTML は `devview publish .devview/review.md -o review.html` で作成します。画像の書き出しは `devview image --help`、コマンドの一覧は `devview --help` で確認できます。

- 文書は使い捨てです。`check` は必要に応じて Git のグローバル除外設定に `.devview/` を追加します。
- 出力時に外部リンク先からアイコンを取得します。通信を避けるには `DEVVIEW_LINK_ICONS=0` を設定します。

## 文書の構成を変える

[ページの構成](https://shinaps.github.io/devview/?part=site)では、文書にカード、タブ、見本一覧、横断検索を付けます。公式サイトと同じコマンドで [受注ガイド](catalog/site) を単一の HTML にできます。

```sh
bunx @shinaps/devview publish catalog/site/weekly.md -o index.html
```

## バッチから画像を作る

`bun add @shinaps/devview` で導入し、`render()` に集計結果を渡すと PNG が返ります。[Slack への投稿と連続生成の例](docs/render.md) · [Cloudflare Workers](docs/workers.md)

## フィードバック

不具合や改善要望は [GitHub Issues](https://github.com/shinaps/devview/issues/new/choose) で歓迎します。開発・保守はオーナーが担当し、外部からの Pull Request やパッチは受け付けていません。[投稿ガイド](CONTRIBUTING.md)をご覧ください。

## 開発環境で試す

Bun 1.4 以上と pnpm 10 を用意し、リポジトリのルートで実行します。

```sh
pnpm install
bun run dev
```

表示された URL で部品ガイドを開きます。ビューアの変更は画面に反映されます。[見本](catalog/parts.md)を編集したら `bun run catalog` で再生成してページを更新します。

`dist/site/index.html` は単体で開けるガイドです。リリース時にこのファイルを GitHub Releases に添付し、GitHub Pages にも同じものを公開します。`?part=flow` のように部品ごとの URL も共有できます。レシピの実行例は `bun run recipes` で現在のコミットから更新します。公開前に [集計結果](catalog/recipes/) のパスと数値を確認してください。ほかの[文書例](examples/)は `bun run example` で試せます。

ブラウザ検査には `bunx --no-install playwright-core install chromium --only-shell` で軽量版の Chrome を用意できます。

日常の確認は `bun run verify` で、静的検査・Bun テスト・ビルドと代表操作を実行します。push 前とリリース時は `bun run verify --full` で、表示・埋め込み・画像出力なども検証します。検査とその準備はメモリ容量・CPU数・負荷に応じて1〜4並列で実行します。ほかの開発作業と重なるときは `DEVVIEW_JOBS=1 bun run verify --full` で1組ずつ実行できます。

[変更履歴](CHANGELOG.md) · [開発方針](AGENTS.md)
