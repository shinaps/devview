# billing の中身(請求チーム 今井)

| コンポーネント | 何をするか | DB | 大阪で動かす? (今井の意見) |
|---|---|---|---|
| billing-api | 請求書の一覧・参照・発行の API | 読み書き | 参照だけなら動かしたい |
| invoice-worker | 締めの日に請求書をまとめて作る(SQS から) | 書き | 東京だけ。二重に作ると取引先に請求書が2通届く |
| ledger-writer | 入金・請求の元帳に書く。元帳は追記だけで、連番を振る | 書き | 絶対に東京だけ。2つで動くと連番が割れる |
| payment-reconciler | 銀行の入金のファイルを取り込み、元帳と突き合わせる(毎朝 6:00) | 読み書き | 東京だけ |
| pdf-renderer | 請求書の PDF を作って S3 に置く | なし(S3) | どちらでもよい |

- つながり: billing-api → invoice-worker(SQS)、invoice-worker → ledger-writer、payment-reconciler → ledger-writer、invoice-worker → pdf-renderer。billing-api は S3 の PDF を署名付き URL で返す。
- order は受注の確定で billing-api を呼ぶ(同期)。
- 取引先の要件では、東京が落ちている間は「請求書の参照」だけでよい。発行は復旧の後。
