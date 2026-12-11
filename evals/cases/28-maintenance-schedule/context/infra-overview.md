# 本番の構成(抜粋)

ALB → ECS(web 6 台・api 8 台・worker 4 台)→ RDS PostgreSQL 13(primary 1・replica 2)
ElastiCache Redis、S3、CloudFront。証明書は ACM ではなく、外部の CA の手動の証明書を ALB に入れている(古い経緯)。
OS のパッチは EC2 ベースの bastion と踏み台 2 台、ECS のホスト 16 台 が対象。
