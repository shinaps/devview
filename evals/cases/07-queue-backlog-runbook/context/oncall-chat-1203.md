# #oncall のログ(抜粋) 2026-12-03

**監視ボット** 01:50
[ALERT] notify_queue_depth > 50000 for 5m (notify.push) 現在 58,214

**西田** 01:58
起きました。wiki の手順見てます。bastion-01 に SSH できないです…

**西田** 02:06
bastion って今どこですか?

**森(寝起き)** 02:15
踏み台はもうない。kubectl で。`kubectl -n notify get pods` で見て

**西田** 02:17
`notify-worker` が 2 つしかいません

**森** 02:18
`kubectl -n notify scale deploy/notify-worker --replicas=6` で。あ、HPA があるから scale しても戻されるかも。`kubectl -n notify patch hpa notify-worker -p '{"spec":{"minReplicas":6}}'` のほうがいい

**西田** 02:24
キューが 12 万件になりました。wiki に 10 万件超えたら purge ってあるので purge しました

**森** 02:25
えっ。全部?

**西田** 02:26
`notify.push` を…すみません

**森** 02:31
しかたない。消費が戻ってるか見て。Grafana の「通知キュー」ダッシュボードの consume rate

**西田** 02:40
consume が 1 分 1.2 万件くらいに戻ってます。深さは 0 です(消したので)

**森** 02:44
トドクンの 429 は? 「通知の送信先」パネル

**西田** 02:46
0.2% です

**森** 02:50
ならいい。朝に CS に連絡する。インシデントのチケット切っておいて

**佐藤(マーケ)** 09:12
今朝のクーポン通知って送れてますか? 07:00 に予約してたやつ
