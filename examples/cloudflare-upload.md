## 結論

写真を R2 に直接送れるようになりました。[実装レビュー](#実装レビューの結果)では、一覧がまだ全件を一度に読み込むことが分かりました。

マージ前に[確認したい点](#決めてほしいこと)は、上書きと削除、一覧の読み込み方、旧アプリへの対応です。HEIC の写真はサーバーで変換する案を推します（[[Q-1]]）。

## 決めてほしいこと

```devview R-1
```

```devview I-2
```

```devview R-5 R-2 R-4 Q-1
```

## 設計からの変更

```diff api/src/routes/photos.ts:31
@@ -28,5 +28,6 @@ export const create = route.post(async (c) => {
   const row = await insertPhoto(c, key)
-  return c.json({ id: row.id }, 201)
+  const url = await sign(c.env.PHOTOS, key, { method: "GET", expiresIn: 3600 })
+  return c.json({ id: row.id, url }, 201)
 })
```

```devview E-2
```

## 全体の形

画面は API から署名付き URL を受け取り、写真を送信した後に登録を依頼します。

```devview D-1
```

```devview web api files
```

```devview F-1
```

```devview I-1
```

## 画面とデータの変更

```devview R-3 R-6
```

## 実装レビューの結果

```devview review
```

## API とデータ

```devview api
```

```devview tables
```

```devview data
```
