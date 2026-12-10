# git log(apps/batch・packages/db、2026-11)

```
a41c9e2  2026-11-27  集計の画面の文言を直す
7d03b18  2026-11-18  DB の接続を新しい接続プールに移す(packages/db/pool.ts)
5c2e771  2026-11-12  売上の CSV 出力に税区分の列を足す
19fa0d4  2026-11-05  依存の更新(orbit-orm 2.13)
```

## 7d03b18 の差分(抜粋)

```diff
--- a/packages/db/pool.ts
+++ b/packages/db/pool.ts
@@ -8,11 +8,10 @@ export function createPool() {
-  return new LegacyPool({
-    connectionString: process.env.DATABASE_URL,
-    max: 10,
-    options: "-c timezone=Asia/Tokyo",
-  })
+  return new Pool({
+    connectionString: process.env.DATABASE_URL,
+    max: 20,
+    idleTimeoutMillis: 30_000,
+  })
 }
```

- Cloud SQL のデータベースの既定のタイムゾーンは UTC。
