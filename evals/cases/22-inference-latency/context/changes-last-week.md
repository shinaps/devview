# 先週入った変更(分類 API まわり)

| 日時 | 変更 | 誰 | メモ |
|---|---|---|---|
| 12/04 10:30 | 推論サーバー(Triton)の動的バッチの設定を変更 | 中川 | 夜間の一括分類のスループットを上げるため |
| 12/04 18:00 | 出品画面のフロントの改修(画像のプレビュー) | 出品チーム | API の呼び方は変えていない |
| 12/08 11:00 | 分類モデルを v3.1 → v3.2 に更新 | 中川 | カテゴリを 40 → 52 に増やした版 |

## 12/04 の設定の差分(config.pbtxt)

```
 dynamic_batching {
-  preferred_batch_size: [ 4, 8 ]
-  max_queue_delay_microseconds: 5000
+  preferred_batch_size: [ 16, 32 ]
+  max_queue_delay_microseconds: 50000
 }
-max_batch_size: 8
+max_batch_size: 32
```

- 推論サーバーは GPU 1 枚(A10G)の 2 台。出品画面からの呼び出しも、夜間の一括分類も、同じ2台で受けている。
