# devview

設計や実装レビューを、図や差分を交えた Markdown でまとめ、ブラウザで読める単一の HTML に書き出します。

## サンプルを見る

Node.js 22 以上と pnpm を用意し、リポジトリのルートで実行します。

```sh
pnpm install
pnpm build
pnpm example
```

[実装レビュー](examples/cloudflare-upload.md)や[複数ページの設計書](examples/order-payments.md)を試せます。使える図や表を見比べるには `pnpm catalog -o devview-catalog.html` を実行します。

## エージェントに依頼する

```text
/devview このブランチの変更を実装レビューにまとめて
/devview-review .devview/review.md をレビューして
```

[devview](.claude/skills/devview/SKILL.md) は文書を作って表示します。[devview-review](.claude/skills/devview-review/SKILL.md) は既存の文書を読み、内容と見せ方の改善点を返します。

## エージェント向け: インストール手順

ほかのプロジェクトでも使うには、Node.js 22 以上、pnpm、Git と、非公開リポジトリを読める GitHub CLI が必要です。

```sh
# 初回
gh api repos/shinaps/devview/contents/scripts/install.sh -H "Accept: application/vnd.github.raw" | bash
```

```sh
# 更新
"${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/scripts/install.sh"
```

[インストーラー](scripts/install.sh)は CLI を `~/.local/bin`、スキルを `~/.claude/skills` にリンクします。Codex にも追加する場合は、次のコマンドでスキルの配置先を指定します。

```sh
DEVVIEW_SKILLS_DIR="$HOME/.agents/skills" "${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/scripts/install.sh"
```

`~/.local/bin` を PATH に加え、`devview --version` と新しいセッションでの `/devview` を確認します。削除するときは CLI と両スキルのシンボリックリンクを外します。

## CLI で文書を作る

`.devview/review.md` に Markdown を書き、図表にデータが必要な場合は `.devview/review.json` に用意します。[部品の書き方と表示例](catalog/parts.md)を参照してください。

```sh
devview check
devview serve
```

共有用の HTML は `devview publish .devview/review.md -o review.html` で作成します。画像の出力などは `devview --help` を参照してください。

- 文書は使い捨てです。`check` は必要に応じて Git のグローバル除外設定に `.devview/` を追加します。
- 出力時に外部リンク先からアイコンを取得します。通信を避けるには `DEVVIEW_LINK_ICONS=0` を設定します。

[変更履歴](CHANGELOG.md) · [開発方針](AGENTS.md)
