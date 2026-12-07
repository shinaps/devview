---
name: design-spec
description: 機能の設計をレビュー用の設計スペック(JSON)として書き出し、ビューアで表示するときに使う。/design-spec や「設計を起こして」で起動。
---

# design-spec

機能の設計を、HTMLではなく1つのJSON(設計スペック)として書く。図や表はビューアがこのJSONから描くので、自分で図を描かない。
スキーマの正本は `packages/schema/src/index.ts`。

## 手順

1. 依頼された機能について、コードベースと既存の `docs/design/*.json` を読む。
2. `docs/design/<feature-id>.json` を書く(既存があれば更新)。
3. `pnpm check`(または `specview check`)を実行し、エラーがなくなるまで直す。注意(warn)は意図を `questions` に書くか直す。
4. `pnpm serve` で表示し、URLを伝える(外部ブラウザで開く)。共有用には `specview publish <file>` で単一HTMLを作る。
5. 返答は短く。何が新規・変更か、未決事項の数、見てほしい箇所を3行以内で。

## レビューコメントの反映

「レビューを反映して」と頼まれたら `docs/design/<id>.review.json` の `status: "open"` を読み、スペックを直してから該当コメントを `resolved` にする。

## 書き方

- 文章は短く。`summary` と `desc` は1文、`label` は2〜6文字程度。
- 決めていないことは `questions`、根拠のない仮定は `assumptions` に入れる。
- `change` は `new` / `modified` / `removed`。既存のままなら省略。
- エンドポイントとデータは、新規・変更するものと、それに直接関わるものだけ。
- Cloudflare では、バインディング(R2, D1, KV, Queues, Hyperdrive)を部品として描き、wrangler の設定と名前を合わせる。
- IDは種類ごとに連番(US-n, F-n, E-n, D-n, Q-n)。更新時に振り直さない(コメントがIDを参照するため)。
