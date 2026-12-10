# 注文処理をイベントのサーガに分ける

注文モノリスが1つのトランザクションで書いていた在庫・決済・配送を、各サービスがイベントで進めるサーガに分けます。決済代行の待ちで注文の行ロックが長引き、セール時に注文がつかえるためです。バックエンドには流れとイベントの形を、SRE には障害時の振る舞いと監視を見てほしいです。

下の3点を決めてください。

```devview Q-1 Q-2 Q-3
```

## 構成

注文モノリスを、注文・在庫・決済・配送の4サービスと Kafka に置き換えます。サービスどうしは直接呼ばず、すべて [[bus]] を通ります。

```devview components
```

```devview D-1 D-2 D-3
```

## 正常な流れ

注文の受け付けは 202 で返し、確定は非同期です。

```devview F-1
```

```devview I-2
```

## 在庫切れ・決済の失敗と補償

在庫切れは在庫の確保で分かれ、その枝はすぐ CANCELLED で終わります。決済の失敗は、先に確保した在庫を戻してから CANCELLED にします。

```devview F-2
```

## 注文の状態

`orders.status` がサーガの今の状態です。CANCELLING は補償の途中で、ここに長く留まる注文は止まったサーガです。

```states
PENDING -> RESERVED: StockReserved
PENDING -> CANCELLED: StockRejected
RESERVED -> PAID: PaymentCompleted
RESERVED -> CANCELLING: PaymentFailed
RESERVED -> CANCELLING: 予約の期限切れ
CANCELLING -> CANCELLED: StockReleased
PAID -> CONFIRMED: ShipmentScheduled
```

## イベントの API

注文の受け付けは同期の API のまま、レスポンスと在庫切れの返し方が変わります。

```devview E-1
```

イベントはどれも `event_id`・`order_id` を持ち、Kafka のキーは `order_id` です。各カードの流れの左端が発行するサービス、右端が受けるサービスです。

```devview E-2 E-3 E-4 E-5 E-6 E-7 E-8
```

## 冪等性とデータ

二重の処理を3か所で止めます。画面の再送は `Idempotency-Key`、イベントの重複は [[processed_events]]、決済代行への再送は order_id を冪等キーにして止めます。

```devview orders outbox
```

```devview processed_events
```

## 障害時の振る舞い

> [!WARNING]
> 決済代行のタイムアウトは「失敗」ではなく「結果不明」です。いまの設計のままだと、売上が立った注文を取り消すことがあります(Q-1)。

| 起きること | 振る舞い | 再送 |
|---|---|---|
| 受け手が処理中に落ちる | ack 前なので同じイベントが届き直す。[[processed_events]] で二重に処理しない | Kafka が届け直す |
| 処理が例外で失敗する | 1s・4s・16s・1min・5min の間隔で再送し、5回で [[dlq]] へ移す | 5回まで |
| 決済代行がタイムアウト(3秒) | 同じ冪等キーで再送。3回失敗したら PaymentFailed(timeout) | 3回まで |
| outbox の中継が止まる | 行が残るので、再開後に古い順に発行する。注文の受け付けは止まらない | 中継が出し直す |
| 予約の期限(15分)切れ | 在庫サービスが予約を外し、StockReleased を出す | なし |

```devview I-1 I-3
```

## 監視

止まったサーガを、DLQ と期限切れの両方から拾います。

| 値 | 意味 | しきい値 |
|---|---|---|
| `orders_past_deadline` | `deadline_at` を過ぎて PENDING・RESERVED・CANCELLING の注文の数 | 1件以上で当番を呼ぶ |
| `dlq_messages` | [[dlq]] にあるイベントの数 | 1件以上で当番を呼ぶ |
| `outbox_lag_seconds` | 未発行の outbox の一番古い行の待ち時間 | 60秒超で警告 |
| `consumer_lag` | 各サービスの Kafka の未処理の件数 | 1000件超が5分続いたら警告 |
| `payment_timeout_rate` | 決済代行への請求のうちタイムアウトの割合 | 1%超で警告 |

[[mon]] のダッシュボードは、注文の状態ごとの件数を並べ、CANCELLING が増え続けていないかを見ます。
