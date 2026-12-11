## 結論

写真のアップロードは、画面から R2 へ直接上げる形で実装できました。設計と違うのは2点で、登録の応答に写真の URL を足したことと、wrangler の設定にキューのバインディングが残っていることです。未実装は一覧のページ分けの2点(画面と API)です。マージの前に、次の節の5つ([[R-1]]・[[R-5]]・[[R-2]]・[[R-4]]・[[Q-1]])を決めてください。HEIC は受け付けてサーバーで JPEG に変える案を推します([[Q-1]])。

## 決めてほしいこと

```devview R-1
```

この上書きは、設計の時点で「元に戻せない影響」として挙げていたものです。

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

画面(Web)は API から署名付き URL をもらい、写真を R2(PHOTOS)へ直接送ります。Worker はファイルの中身を通さなくなり、サムネイルを作るキュー(THUMBS)は削除しました。

```devview D-1
```

```devview web api files
```

```devview F-1
```

```devview I-1
```

## そのほか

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
