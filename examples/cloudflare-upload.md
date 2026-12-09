## 結論

写真のアップロードは、画面から R2 へ直接上げる形で実装できました。設計どおりでないのは2点です。一覧のページ分けが未実装なこと、登録の応答に写真の URL を足したことです。マージの前に、次の3つを決めてください。

1. 署名付き URL の期限5分と、発行時だけのサイズ検査でよいか([[R-1]])
2. 写真を消すと R2 の原本も即時に消えるが、それでよいか([[R-5]])
3. 一覧のページ分けをこの PR に入れるか、別の PR に分けるか([[R-2]])

## 決めてほしいこと

### 1. URL の期限とサイズの上限

URL が漏れると、期限の5分間は第三者が何度でも上書きできます。サイズは URL を発行するときにしか見ていません。

```devview R-1
```

この上書きは、設計の時点で「元に戻せない影響」として挙げていたものです。

```devview I-2
```

### 2. 写真を消すと原本も消える

設計の影響には書いていなかった動きです。消した写真は戻せません。誤操作の取り消しやごみ箱を用意するなら、論理削除にする必要があります。

```devview R-5
```

### 3. 一覧が全件を返している

ストーリー [[US-2]] の「20件ずつ読み込む」を、まだ満たしていません。

```devview R-2
```

## 設計からの変更

登録(E-2)の応答に写真の URL を足しました。アップロードを終えたあと、一覧を読み直さなくても先頭に出せます。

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

```devview arch web api files
```

```devview F-1
```

URL の有効期限は5分です。

サムネイルをやめたことで、一覧は原本を縮小して返すようになり、転送量が増えます。

```devview I-1
```

## そのほか

```devview R-3 R-4 R-6
```

wrangler の設定に、キューのバインディングが残っています([[thumbs]])。

```devview Q-1
```

## 実装レビューの結果

```devview list review
```

## API とデータ

```devview list api
```

写真は持ち主(users)に1対多でつながります。

```devview er
```

このマイグレーションで、photos の user_id に索引を足し、thumb_key を落とします。

```devview er diff photos users
```

```devview list data
```
