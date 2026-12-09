## 全体

利用者の画面は Cloudflare のエッジにだけつながります。API とデータは Google Cloud の東京リージョンに置き、DB は VPC の外から入れません。今回足すのは、配信用の R2 と、注文の出来事を分析へ流す経路です。

```devview arch
```

## クラウドごと

Cloudflare: エッジが静的ファイルと API の入口を受け持ちます。

```devview arch cf
```

Google Cloud: API は VPC の中から DB に入ります。出来事は Pub/Sub を通して BigQuery に貯めます。

```devview arch gcp
```

AWS: 1年を過ぎた注文の記録を、S3 に移して長く保管します。

```devview arch aws
```
