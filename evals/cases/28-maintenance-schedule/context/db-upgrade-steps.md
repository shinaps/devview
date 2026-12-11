# PostgreSQL 16 への上げ方(案)

1. ステージングで pg_upgrade の手順を通す(拡張 pg_trgm・pgcrypto の版も)
2. 本番の snapshot を取る
3. Blue/Green Deployment で green を 16 に
4. 書き込みを止めて切り替え(約 20 分)
5. アプリの接続先を確認
6. 1 週間 blue を残す
