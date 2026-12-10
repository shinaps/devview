# payments-api v2.31.0 リリースノート(デプロイの記録より)

PR #882「PSP クライアントの設定を整理」 作者: 大川 / レビュー: 西田

```diff
--- a/src/psp/client.ts
+++ b/src/psp/client.ts
@@ -8,11 +8,13 @@ import { Agent } from "undici"
-const maxSockets = Number(process.env.PSP_MAX_SOCKETS ?? 200)
-const timeoutMs = Number(process.env.PSP_TIMEOUT_MS ?? 5000)
+// 設定の名前を config/psp.ts に寄せる
+import { pspConfig } from "../config/psp"
 
 export const pspAgent = new Agent({
-  connections: maxSockets,
-  headersTimeout: timeoutMs,
+  connections: pspConfig.poolSize,
+  headersTimeout: pspConfig.timeoutMs,
 })
+metrics.histogram("psp_pool_wait", () => pspAgent.stats.queuedTime)

--- /dev/null
+++ b/src/config/psp.ts
@@ -0,0 +1,6 @@
+export const pspConfig = {
+  poolSize: Number(process.env.PSP_POOL_SIZE ?? 20),
+  timeoutMs: Number(process.env.PSP_TIMEOUT_MS ?? 5000),
+}
```

- 本番の環境変数(デプロイの設定)は `PSP_MAX_SOCKETS=200` のまま。`PSP_POOL_SIZE` は未設定。
- ステージングは負荷が低く、20 本で足りていた(ステージングの同時接続のピークは 8)。
- 設定の名前の変更は、環境変数の一覧(infra リポジトリ)の更新を伴うが、PR のチェックリストにその項目がなかった。
