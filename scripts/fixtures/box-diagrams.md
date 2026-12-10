# 注文のドメインモデルと決済の流れ

注文の集約に配送先(値オブジェクト)を足し、合計を `Money` にします。古いクーポンは割引の継承から外します。

## ドメインモデル

```devview order-domain
```

確定した注文の例です。

```devview order-sample
```

予約の集約は、席の数え方と決済の差し替えをインターフェースで切り離します。

```devview reserve-domain
```

## 使い方

```devview checkout-usecases
```

## 要件

```devview checkout-reqs
```

## 注文から確定まで

在庫の引き当てと支払いは並列に走り、両方が終わってから注文を確定します([[checkout-flow]])。

```devview checkout-flow
```
