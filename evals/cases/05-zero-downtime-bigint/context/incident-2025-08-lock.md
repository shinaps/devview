# 障害の振り返り 2025-08-19 メッセージの送信が 11 分間止まった

## 何が起きたか

- 14:02 `ALTER TABLE messages ADD COLUMN pinned BOOLEAN NOT NULL DEFAULT false` をデプロイで実行。
- この ALTER 自体は一瞬で終わる種類だったが、その直前から分析のバッチが messages に長いトランザクション(SELECT、38 分)を張っていた。
- ALTER が ACCESS EXCLUSIVE のロックを待ち、その後ろに通常の INSERT・SELECT が全部並んだ(ロックの待ち行列)。
- 14:13 分析のバッチを止めて解消。

## 原因と対策

- lock_timeout が設定されていなかった → 全マイグレーションに `lock_timeout = 3s` を掛ける(実施済み)
- 分析のバッチがプライマリを読んでいた → レプリカに向ける(実施済み)
- ロックを取る ALTER の前に `pg_stat_activity` で長いトランザクションを確かめる手順をランブックに追加(実施済み)
