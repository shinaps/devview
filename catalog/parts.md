文書(`.devview/<id>.md`)で使える書き方と部品の一覧です。各項目は、上が書き方、下がその描かれ方です。中身のデータは、サンプル「写真のアップロード」のものを使っています。

## 地の文

### 見出し・段落・箇条書き

````markdown
### 決めてほしいこと

URL の期限は5分にしました。理由は次の2つです。

- 漏れたときの被害を短くする
- アップロードには十分な長さ

1. 期限を決める
2. サイズの上限を決める
````

### 決めてほしいこと

URL の期限は5分にしました。理由は次の2つです。

- 漏れたときの被害を短くする
- アップロードには十分な長さ

1. 期限を決める
2. サイズの上限を決める

### 強調・コード・引用・リンク

````markdown
**ここが一番大事です。** 列は `thumb_key` です。

> 消した写真は戻せません。

[公式の説明](https://developers.cloudflare.com/r2/) と [API の E-1](#E-1)
````

**ここが一番大事です。** 列は `thumb_key` です。

> 消した写真は戻せません。

[公式の説明](https://developers.cloudflare.com/r2/) と [API の E-1](#E-1)

### 要素へのチップ

文の中で `[[ID]]` と書くと、その要素へのチップになります。見るべき所(`R-n`)は、文書の中のそのカードへ送ります。

````markdown
登録は [[E-2]]、テーブルは [[photos]]、見るべき所は [[R-1]] です。
````

登録は [[E-2]]、テーブルは [[photos]]、見るべき所は [[R-1]] です。

## 要素の部品

囲みの1行目に `devview` と ID を書くと、ID の種類に合った部品が出ます。

### API

文書の中では要点(メソッド・パス・説明)だけの一覧になります。行を押すと、API のビューの詳しいカードへ移ります。続けて書いた API は1つの一覧にまとめます。

````markdown
```devview E-1 E-2 E-3
```
````

```devview E-1 E-2 E-3
```

### テーブル・バケット

````markdown
```devview photos uploads
```
````

```devview photos uploads
```

### ストーリーとフロー

ストーリーとフローは同じ部品です。上に誰が・何をしたいか・なぜ、下に手順図を出します。手順図は、左に「誰が → 誰に: 何をする」の番号つきの手順、右に構成図です。構成図では、フローがたどる線に手順の番号(①②③)が付きます。手順にマウスを乗せると、その手順のやりとりだけが光ります(押すと固定)。返す手順は番号が白抜き、待たない手順には印が付きます。図の下の再生ボタンを押すと、手順が順に光り、線の上をやりとりの向きに点が流れます(待たない手順の次は同時に流れ、返す手順は逆向き)。前へ・次へ・バー・速さで動かせ、スペースで再生/停止、←→で1場面ずつ進みます。ストーリーの ID ならそのフローをすべて、フローの ID ならそのフローだけを描きます。

````markdown
```devview US-1
```
````

```devview US-1
```

````markdown
```devview F-1
```
````

```devview F-1
```

### 影響

````markdown
```devview I-1 I-2
```
````

```devview I-1 I-2
```

### 実装レビューの見るべき所

````markdown
```devview R-2
```
````

```devview R-2
```

### 判断・未決事項

````markdown
```devview D-1 Q-1
```
````

```devview D-1 Q-1
```

## 構成図

`arch` の後ろに部品(またはゾーン)の ID を書くと、それを強調します。何も書かなければ全体を出します。

````markdown
```devview arch api files
```
````

```devview arch api files
```

部品の ID だけを書いても、その部品を強調した構成図になります。

````markdown
```devview web
```
````

```devview web
```

## 差分

`diff` の後ろにパス(と行)を書き、中身に unified 形式の差分を書くと、左右に並べて出します。

````markdown
```diff api/src/routes/photos.ts:31
@@ -28,5 +28,6 @@ export const create = route.post(async (c) => {
   const row = await insertPhoto(c, key)
-  return c.json({ id: row.id }, 201)
+  const url = await sign(c.env.PHOTOS, key, { method: "GET", expiresIn: 3600 })
+  return c.json({ id: row.id, url }, 201)
 })
```
````

```diff api/src/routes/photos.ts:31
@@ -28,5 +28,6 @@ export const create = route.post(async (c) => {
   const row = await insertPhoto(c, key)
-  return c.json({ id: row.id }, 201)
+  const url = await sign(c.env.PHOTOS, key, { method: "GET", expiresIn: 3600 })
+  return c.json({ id: row.id, url }, 201)
 })
```

## ふつうのコード

`devview`・`diff` 以外の言語の囲みは、そのままコードとして出します。

````markdown
```sh
devview check .devview
```
````

```sh
devview check .devview
```
