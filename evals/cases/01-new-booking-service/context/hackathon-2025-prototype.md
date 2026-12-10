# (旧)ハッカソン 2025 「ヨヤクル」プロトタイプの設計

> 2025-07 の社内ハッカソンで作ったもの。デモのみで、本番には出していない。

## 構成

- フロント: 予約ページを 1 枚の HTML で
- バックエンド: Firestore にすべて置き、Cloud Functions で空き枠を返す
- 予約の確定は Firestore のトランザクションで、`slots/{shopId}_{staffId}_{yyyymmddhhmm}` のドキュメントを作れたら確定
- 通知: 社内チャットに流すだけ

## データ

```
shops/{shopId}
  name, openHours
  staff/{staffId}
    name
slots/{shopId}_{staffId}_{yyyymmddhhmm}
  reservedBy: { name, phone }
```

## 反省

- 15 分刻み以外のメニュー(45 分、90 分)を扱えなかった。スロットのキーを時刻にしたので、長いメニューは複数のスロットにまたがり、トランザクションが複雑になった。
- 店舗の検索(エリア・業種)が Firestore だと難しかった。
- デモでは問題なかったが、負荷はかけていない。
