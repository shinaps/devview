# 今の保存と同期(2026-12 時点)

## 構成

- アプリ(iOS / Android、React Native)。端末に SQLite を持っているが、今は表示のキャッシュにしか使っていない。
- 保存は `PUT /inspections/{id}` を即時に呼ぶ。通信できないと「保存できませんでした」と出て、入力は消える。
- サーバーは inspection-api(Go)と PostgreSQL。写真は S3 に、アプリから署名付き URL で直接上げる。

## 点検のデータ

| テーブル | 主な列 | メモ |
|---|---|---|
| inspections | id, site_id, status(draft / submitted / approved), assignee_id, updated_at | 1件の点検。承認されたら編集不可 |
| inspection_items | inspection_id, item_no, result(ok / ng / na), note | 点検項目ごとの結果。1件に 20〜80 項目 |
| inspection_photos | inspection_id, item_no, s3_key, taken_at | 1項目に何枚でも |
| signatures | inspection_id, signer_id, signed_at, image_key | 立ち会った人の署名。1件に1つ |

- 版を表す列はない。`PUT` は送られた内容で全項目を上書きする(最後に届いたものが勝つ)。
- 1件の点検を2人で分担することがある(大きい現場で、項目 1〜40 と 41〜80 を分けるなど)。

## 数

- 1日の点検の提出 約 1,900 件。2人以上が同じ点検を触るのは 約 12%(サーバーのアクセスログから推定)。
- 電波のない現場の割合は分からない(現場チームの感覚では「3割くらい」)。
