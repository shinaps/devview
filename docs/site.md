# ページの構成

文書と同名の JSON に `layout` を加えると、本文の下にタブやカードを並べられます。既存の JSON がある場合は同じファイルに追記します。

## 受注ガイドの例

同じフォルダに次の2ファイルを保存し、そのフォルダで実行します。指定した文書は全文が共有されます。

```sh
bunx @shinaps/devview publish weekly.md -o index.html
```

[weekly.md](../catalog/site/weekly.md) · [weekly.json](../catalog/site/weekly.json)

## ページの組み立て

- `layout.nav` は先頭ページのナビゲーション名、`layout.sections` は本文に続く部品です。左の境界をドラッグして本文幅を調整し、左に引き切ると全幅で読めます。
- `layout.pages` に続きのページを追加できます。各ページに英数字で始まる英数字・ハイフン・アンダースコアのキーを付けます。`weekly.detail.md` のような既存ページには同じキー（`detail`）で部品を追加できます。URL は `?part=キー` です。
- `title` はページ名、`heading` は本文の題、`description` は説明です。`keywords` に検索用の別名を配列で入れられます。`group` はサイドバーの分類、`nav` は上部に表示する名前です。`parent` に上部のページのキーを指定すると同じカテゴリーで表示します。
- `document` はコマンドに渡した文書の ID です。先頭ページの本文を表示し、画像・データもその文書から使います。短い本文は代わりに `source` に Markdown で書けます。
- `sections` は上から順に並びます。`type` は `actions`（ボタン）、`cards`（カード）、`links`（一覧）、`tabs`（切り替え）、`markdown`（本文）です。各節の `title` は省略できます。
- リンクの `to` はページか見本のキーです。文書全体は `doc:weekly`、外部は HTTPS の URL にして、どちらも `title` を添えます。`layout.repository` に GitHub リポジトリの HTTPS URL を指定するとヘッダーから開けます。
- タブは1ページに1組です。各タブに `key` と `title` を付け、`source` に Markdown を書くか、`preview` に見本のキーを指定します。両方を指定すると本文の下に見本を表示します。
- 見本を並べるときは `items` にキー、名前、分類、本文を登録し、一覧ページを1つだけ `gallery: true` にします。見本が不要なら両方とも省略できます。

画像・データ・操作デモを含む本文は文書ファイルに置きます。ページ上のタブと本文は、そのページの `document` のデータを共有します。指定がないページと見本一覧は、構成を書いた文書のデータを使います。構成とリンクは書き出し時に検査します。

別文書を参照する場合は、両方を含むフォルダを `devview serve` で開きます。共有時は `devview publish weekly.md report.md -o index.html` のように対象を明示してください。プレビューの保存ボタンからは、別文書を自動で同梱しません。
