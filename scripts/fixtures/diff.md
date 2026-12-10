# 差分の出し方

行が長い差分は、折り返して全部見せる。折り返さない表示にすると、枠の外に続きがあることが端の印で分かる。

```diff api/src/jobs/expire.ts:12
@@ -12,4 +12,4 @@ export async function expireUploads(db: Db) {
   const rows = await db.query("SELECT id, key, expires_at FROM uploads WHERE status = 'pending' ORDER BY expires_at LIMIT 100")
-  for (const row of rows) if (row.expires_at < Date.now() && row.status === "pending" && !row.locked) await markExpired(db, row.id)
+  for (const row of rows) if (row.expires_at <= Date.now() && row.status === "pending" && !row.locked) await markExpired(db, row.id)
 }
```

追加だけの差分(新規ファイル)も左右に並べ、変更前の側を空けて出る。

```diff api/src/jobs/claim.ts
@@ -0,0 +1,5 @@
+export async function claimNext(db: Db) {
+  const row = await db.one("SELECT id, key FROM uploads WHERE status = 'pending' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED")
+  await db.query("UPDATE uploads SET status = 'claimed', claimed_at = now() WHERE id = $1", [row.id])
+  return row
+}
```
