# マルシェ便 DB の設定(抜粋)

- PostgreSQL 16、トランザクションの分離レベルは既定の READ COMMITTED(アプリでも変えていない)
- `db.tx()` は BEGIN / COMMIT で包むだけ。リトライはしない
- 接続のプール: API 1 台あたり 20、API は 6 台
- タイムゾーン: DB は UTC。アプリのコンテナも `TZ` を設定していない(UTC)
