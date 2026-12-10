# 通知の仕組みとコマンドのメモ(森 2026-12-05 まとめ)

## 今の構成(2025-06 から)

- 注文・配達・マーケの各サービスが RabbitMQ に通知を積む。キューは 3 つ:
  - `notify.push.order`(注文確定・配達状況。**消さない**)
  - `notify.push.marketing`(クーポン・おすすめ。6 時間を過ぎたら送っても意味がない)
  - `notify.push.parked`(退避用。ワーカーは読まない)
  - ※ 2026-11 に `notify.push` を上の 2 つに分けた。アラートの名前はまだ古いまま `notify.push` と出る。
- ワーカー: Kubernetes の `notify` 名前空間の Deployment `notify-worker`。HPA で 6〜24。通常は 6〜8。
- 送信先: 外部のプッシュ配信サービス「トドクン」。上限は 1 秒 400 件(契約)。超えると 429。
- 再送: 429 と 5xx は待ってから再送。待ち時間は ConfigMap `notify-worker-config` の `retry_backoff_seconds`(通常 5)。

## コマンド

```sh
# Pod の数
kubectl -n notify get pods -l app=notify-worker
# HPA の今の値
kubectl -n notify get hpa notify-worker
# 最小を上げる(scale は HPA に戻されるので使わない)
kubectl -n notify patch hpa notify-worker -p '{"spec":{"minReplicas":8}}'
# 最小を元に戻す
kubectl -n notify patch hpa notify-worker -p '{"spec":{"minReplicas":6}}'
# 再送の待ち時間を変える(反映にはワーカーの再起動が要る)
kubectl -n notify patch configmap notify-worker-config -p '{"data":{"retry_backoff_seconds":"30"}}'
kubectl -n notify rollout restart deploy/notify-worker
# 特定の種類を退避する(フラグ。再起動不要。種類はカンマ区切り)
flagctl set notify.park_types "delivery_photo"
flagctl set notify.park_types ""
# キューの深さ(管理画面のかわり)
kubectl -n mq exec rabbitmq-0 -- rabbitmqctl list_queues name messages consumers
# マーケのキューで 6 時間を過ぎたものだけ捨てる(order には絶対に使わない)
kubectl -n notify exec deploy/notify-worker -- notifyctl drop-expired --queue notify.push.marketing --older-than 6h
```

## ダッシュボード(Grafana)

- 「通知キュー」: キューごとの深さ・publish rate・consume rate
- 「通知の送信先」: トドクンの応答(2xx / 429 / 5xx の割合)、p95 の応答時間
- 「通知ワーカー」: Pod 数、1 件あたりの処理時間(種類ごと)

## 連絡先

- 一次の当番 → 30 分で戻らなければ二次の当番(バックエンドのリード)を電話で起こす
- トドクンの障害が疑わしいとき: トドクンの状況ページと、サポートの窓口(契約の緊急窓口は平日のみ)
- 注文の通知が 30 分以上遅れたら CS のリーダーに連絡(朝の問い合わせに備える)
