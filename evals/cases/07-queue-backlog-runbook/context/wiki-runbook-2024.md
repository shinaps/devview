# 【運用】通知キューが溜まったとき(2024-03 作成 / 最終更新 2024-08-19)

作成: 旧インフラチーム(岡本)

> この手順は、通知ワーカーが EC2 の上で動いていたころのもの。

## 症状

- 「プッシュ通知が届かない」の問い合わせが増える
- 監視の `notify-queue-depth` が赤になる

## 手順

1. 踏み台サーバー `bastion-01` に SSH する
2. `sudo systemctl status notify-worker` でワーカーの状態を見る
3. 止まっていたら `sudo systemctl restart notify-worker`
4. RabbitMQ の管理画面(`http://mq-admin.internal:15672`)で `notify.push` のキューを見る
5. メッセージが 10 万件を超えていたら、`rabbitmqadmin purge queue name=notify.push` で全部消す(古い通知を今さら送っても意味がないので)
6. 社内チャットの #ops に報告

## 補足

- ワーカーは 4 台。増やすときは AMI から起動する。
- 消した通知は戻せないが、問題になったことはない。
