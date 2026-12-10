# セキュリティ通知(リポジトリの依存の警告から)

## TSA-2026-0412 yaml-lite < 3.2.1 — 重大度: 中(CVSS 5.3)

細工した YAML のアンカーとエイリアスで、パース時に CPU を使い果たす(サービス拒否)。
影響: 外部から受け取った YAML を `parse()` する場合。

ツナグノートでの使われ方(`grep -rn "yaml-lite" apps/`):
- `apps/api/src/import/markdown-frontmatter.ts` — 利用者がアップロードした Markdown の先頭の YAML(front matter)を parse している。**外部の入力**。

## TSA-2026-0398 devtunnel-cli < 1.0.0 — 重大度: 緊急(CVSS 9.8)

トンネルの管理用ポートが認証なしで外部に開き、任意のコマンドを実行できる。
影響: `devtunnel-cli` を起動している開発者の端末。

ツナグノートでの使われ方:
- ルートの devDependencies。`pnpm dev:share`(手元の開発サーバーを社外の人にデモで見せるときだけ)で起動。本番のイメージには入らない(Dockerfile は `pnpm install --prod`)。
- 直近 90 日で `dev:share` を使った記録: 0 回(社内チャットの検索)。
