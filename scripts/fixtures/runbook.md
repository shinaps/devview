キューが滞留したら、まず [手順 A](#手順-a-キューを止める) でキューを止めます。戻すときは [手順 B](#手順B前の版に戻す) を見てください。連絡先は [連絡先](#連絡先) にあります。

> [!IMPORTANT] エスカレーションの基準
> 15 分たってもキューの滞留が 10,000 件を超えたままなら、担当のマネージャーを呼ぶ。

> [!WARNING]
> 止めている間の注文は、再開まで画面に出ません。

> [!CAUTION]
> 本番の DB を直接書き換えない。

## 見る値

| 値 | 意味 | しきい値 | 対応 | 手順 |
|---|---|---|---|---|
| `ApproximateAgeOfOldestMessage` | いちばん古い注文の待ち時間 | 900 秒 | キューを止める | [手順 A](#手順-a-キューを止める) |
| `authentication_error` | 決済の認証の失敗 | 1% | 鍵を確かめる | [手順 B](#手順B前の版に戻す) |
| `Retry-After` | 決済が返す待ち時間 | 60 秒 | 待って再送する | [連絡先](#連絡先) |
| NumberOfMessagesNotVisible | 処理中の注文の数 | 5,000 件 | 様子を見る | - |

## 手順 A: キューを止める

- [ ] ダッシュボードで滞留を確かめる
- [ ] ワーカーを止める
- [x] 当番の連絡に書く

```sh
# 今の版を確かめる
kubectl -n orders get deploy order-worker \
  -o jsonpath='{.spec.template.spec.containers[0].image}'
kubectl -n orders scale deploy order-worker --replicas=0
aws sqs get-queue-attributes --queue-url <キューの URL> --attribute-names All
```

```console
$ kubectl -n orders get pods
NAME                READY   STATUS
order-worker-7d9f   0/1     Terminating
```

## 手順 B: 前の版に戻す

```compare 今の版 | 前の版 | 決済が遅れている間の注文受付
- 注文の受付と決済を、1つのワーカーで続けて行う。決済が遅いと受付も止まり、キューに注文がたまる
- 再送は3回まで
---
- 受付と決済を分ける
- 再送は Retry-After の秒数を待ってから、5回まで行う。待つ間はほかの注文を先に処理し、決済の窓口の混み具合を見て間隔を広げる
```

```sh
kubectl -n orders rollout undo deploy order-worker --to-revision=<1つ前の版>
```

```sh
kubectl -n orders apply -f - <<EOF
apiVersion: v1
kind: ConfigMap
EOF
kubectl -n orders get cm
```

## 確かめ方

キューの滞留が減っていくことを見ます。

## 連絡先

当番のマネージャー。
