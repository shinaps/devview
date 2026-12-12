# 決済 API の v1 から v2 への移行

請求(`/v1/charges`)を支払い(`/v2/payments`)に置き換えます。金額は整数に、`source` は `payment_method` に名前が変わります。v1 の請求を消した後は戻せません([[I-2]])。

```devview E-1
```

## 影響

```devview I-1 I-2
```
