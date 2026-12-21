**既存の管理者を owner と admin のどちらに移すか。**
- admin に移す（推奨）　今の権限と同じ範囲のまま テナントごとに owner を後で決める手間が要る
- owner に移す　移行の直後から請求の操作ができる 権限が今より広がる

権限を広げる変更は、利用者の同意なしに入れないため。
PM 2026-12-20

実装は設計どおりです(冒頭の文と照合の結果が食い違っても、題の直下の要約で気づける)。

## 変更したテーブル

```devview tables
```

## API

```devview E-1
```

```diff src/routes/members.ts:14
@@ -12,3 +12,5 @@ export const update = route.patch(async (c) => {
   const { role } = await c.req.json()
-  await setRole(c, id, role)
+  // role の値を検証していない
+  await setRole(c, id, role)
+  return c.body(null, 204)
 })
```

## 実装レビューの結果

| 対象 | 照合結果 | 内容 | 場所 |
|---|---|---|---|
| E-1 | 設計と異なる | role の値を検証せず、そのまま保存している。 | `src/routes/members.ts:14` |
| tenants | 未実装 | owner がいないテナントを見つける処理が残っている。 | `src/routes/members.ts:80` |
