# カナデ予約 いまの構成(2026-10 時点)

- 会員アプリ(iOS / Android、React Native)と Web(React SPA)
- 管理画面(React SPA、店舗スタッフ用)
- API: ECS Fargate の Hono(TypeScript)。ALB の後ろ
- DB: Aurora PostgreSQL 16(1 クラスタ)
- 非同期: SQS `kanade-jobs` → ワーカー(ECS の別サービス `jobs-worker`)。今のジョブは notify(通知)だけ
- 定時: EventBridge Scheduler → `jobs-worker`(03:00 の枠の生成、前日 20:00 のリマインド)
- 通知: メールは外部の配信サービス「トドケル」、プッシュは社内の通知基盤「ベル」(HTTP で投げるだけ)
- 監視: CloudWatch と社内のダッシュボード

※ Redis は 2025 年に撤去済み(セッションは DB に移した)。
