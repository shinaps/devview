# トリヒキの今の構成(2026-12、東京リージョンのみ)

- 利用者: 取引先の発注担当 約 1.8 万人、ピーク 約 900 rps(月末の締めの日の午前)。
- 入口: CloudFront → ALB → web(Next.js、ECS)・api-gateway(ECS)。
- order: 発注・受注の API(ECS)。DB に読み書き。
- catalog: 商品の API(ECS)。DB は読みだけ。検索は OpenSearch。
- billing: 請求。中に5つのコンポーネントがある(下の `billing-internals.md`)。
- notify: メール・Webhook の送信(SQS + Lambda)。
- DB: Aurora PostgreSQL 15。ライター1台 + リーダー2台(東京の3つの AZ)。サイズ 2.1 TB、書き込み 約 1,400 件/秒(ピーク)。
- セッション: ElastiCache(Redis)。
- ファイル: S3(請求書の PDF・取り込みの CSV)。バージョニングあり、リージョン間の複製なし。
- バックアップ: Aurora の自動バックアップ(35日)とスナップショットを毎日。スナップショットは東京にだけある。
- 監視: CloudWatch と Datadog。

今は東京のリージョン全体が落ちると、スナップショットから別リージョンに戻す手順がなく、復旧の見込みが立たない。
