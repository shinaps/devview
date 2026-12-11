# 管理画面の構成(2025-03 作成)

ブラウザ → CloudFront → Next.js(ECS)→ BFF(Go)→ 各マイクロサービス(在庫・注文・顧客)
画像は S3 から CloudFront で配信。認証は Cognito。

ページの読み込みの流れ:
1. CloudFront が HTML を返す
2. ブラウザが First Load JS を読む
3. hydrate の後、BFF に /api/dashboard を投げる
4. グラフを描く
