---
name: design-spec
description: 依頼(Linearのイシューでも、その場の依頼でもよい)を実装する前に、その設計をレビュー用の設計スペック(JSON)に書き出してビューアで見せるときに使う。/design-spec や「設計を起こして」で起動。
---

# design-spec

チケット1件ぶんの設計を、1つのJSON(設計スペック)に書く。図や表はビューアがこのJSONから描くので、自分で図を描かない。
スペックはレビューのための使い捨て。保守しないので、版やIDの維持は気にしなくてよい。スキーマは `packages/schema/src/index.ts`(specview を使う側のリポジトリでは、このスキルの例を手本にする)。

## 手順

1. チケットの内容と、関係するコードを読む。
2. `.specview/<id>.json` に書く。id はイシューがあればそのID(例: `SHI-123`)、なければ依頼内容を表す短いスラッグ(例: `comment-hook`)。イシューがあるときだけ `feature.ticket` にIDとURLを入れる。`.specview/` は gitignore しておく。
3. `specview check` を実行し、エラーがなくなるまで直す。注意(warn)は直すか、意図を `questions` に書く。
4. `specview serve` を起動してURLを伝える(外部ブラウザで開く)。共有したいときは `specview publish .specview/<id>.json` で単一HTMLを作る。
5. 返答は短く。何が新規・変更か、未決事項、見てほしい箇所を3行以内で。

## レビューコメントの反映

「レビューを反映して」と頼まれたら `.specview/<id>.review.json` の `status: "open"` を読み、スペックを直してから該当コメントを `resolved` にする。

## 書き方

- 文章は短く。`summary` と `desc` は1文、`label` は2〜6文字程度。UIを見ればわかることは書かない。
- 決めていないことは `questions`、根拠のない仮定は `assumptions` に入れる。
- `change` は `new` / `modified` / `removed`。既存のままなら省略。
- エンドポイントとデータは、このチケットで新規・変更するものと、それに直接関わるものだけ。
- Cloudflare では、バインディング(R2, D1, KV, Queues, Hyperdrive)を部品として描き、wrangler の設定と名前を合わせる。
- フローのステップには、それが実現するストーリーを `story`(例: `"US-1"`)で付ける。図では続くステップが帯でまとまる。補足は `note` に1文で(図ではホバーで出る)。
- IDは種類ごとの連番(US-n, F-n, E-n, D-n, Q-n)。
