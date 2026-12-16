# サイトを作る

通常の DevView 文書とサイトの構成をまとめ、ブラウザで開ける単一の HTML を作ります。サーバーは不要です。

## 受注ガイドの例

同じフォルダに次の2ファイルを保存し、そのフォルダで実行します。指定した文書は全文が共有されます。

```sh
bunx @shinaps/devview publish weekly.md --site site.json -o index.html
```

[weekly.md](../catalog/site/weekly.md) · [site.json](../catalog/site/site.json)

## ページの組み立て

- `pages` のうち `key` が空文字のページがトップです。ほかのページは英数字で始まる英数字・ハイフン・アンダースコアのキーを付けます。URL は `?part=キー` です。
- `title` はページ名、`heading` は本文の題、`description` は説明です。`keywords` に検索用の別名を配列で入れられます。`group` はサイドバーの分類、`nav` は上部に表示する名前です。`parent` に上部のページのキーを指定すると同じカテゴリーで表示します。
- `document` はコマンドに渡した文書の ID です。先頭ページの本文を表示し、画像・データもその文書から使います。短い本文は代わりに `source` に Markdown で書けます。
- `sections` は上から順に並びます。`type` は `actions`（ボタン）、`cards`（カード）、`links`（一覧）、`tabs`（切り替え）、`markdown`（本文）です。各節の `title` は省略できます。
- リンクの `to` はページか見本のキーです。文書全体は `doc:weekly`、外部は HTTPS の URL にして、どちらも `title` を添えます。サイトの `repository` に GitHub リポジトリの HTTPS URL を指定するとヘッダーから開けます。
- タブは1ページに1組です。各タブに `key` と `title` を付け、`source` に Markdown を書くか、`preview` に見本のキーを指定します。両方を指定すると本文の下に見本を表示します。
- 見本を並べるときは `items` にキー、名前、分類、本文を登録し、一覧ページを1つだけ `gallery: true` にします。見本が不要なら両方とも省略できます。

画像・データ・操作デモを含む本文は文書ファイルに置きます。ページ上のタブと本文は、そのページの `document` のデータを共有します。指定がないページと見本一覧では、コマンドの先頭の文書が参照元です。サイトの構成とリンクは書き出し時に検査します。
