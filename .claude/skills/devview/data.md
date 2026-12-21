# データの書き方

データの各セクションと項目は `data-sections.md`(スキーマから生成)で引く。

部品を使うときだけ書く。書くのは、文書で見せる要素と、それを描くのに要る最小限(構成図のコンポーネントやつながりなど)だけ。

- 本文の先頭に `# 題` があり、同名の JSON に部品だけを書く場合、CLI はファイル名を ID に使う。`feature` は別の ID や概要などを指定するときに書く。
- 新規・変更・削除には `change` を付ける。削除も外さずに `change: "removed"` で残し、引き継ぐ要素があれば `replacedBy`、`desc` に理由を書く。
- 希望・事実を聞く questions は `"survey":true` を付け、推奨を置かない。分岐は子の `"when":{"question":"Q-1","option":1}` で先に定義した問いと案番号（1始まり）を指定する。
- 文章は日本語で短く。`summary` と `desc` は1文、`label` は短い動詞句。決めていないことは `questions`、決めたことと理由は本文に書く。
- 既存の `impacts` は図との関連を保持するために使う。既存のデータ・ほかの処理・費用・利用者の体験に波及するもの。`when` と `then` は具体的に1文ずつ、`targets` にはきっかけ側と受ける側の両方。わかれば `scope`・`reversible`(`yes` / `partial` / `no`)と理由の `reversibleWhy`・`cost` も。

### ページの構成

`weekly.md` の本文に `weekly.json` の `layout` を追加。先頭ページは `layout.nav`、`layout.sections` で構成し、`check`・`serve`・`publish` は通常どおり。例は `catalog.md` の「ページ」。公開対象だけを指定する。

- 追加ページは `layout.pages`。各ページは一意の `key`（トップは空文字）、`title`、任意の `nav`（上部の表示名）・`group`（左の分類）。本文は `document`（指定した文書の ID）または `source`（短い Markdown）。
- `sections` は上から順に配置。`type` が `cards`・`actions`・`links` なら `links: [{ "to": "ページのキー" }]`。文書全体の `doc:weekly` と外部 HTTPS はリンクに `title` も付ける。`tabs` は1ページに1組で、各タブに `key`、`title`、`source` か `preview`（見本のキー）。`markdown` は `source` を指定。
- 見本一覧を置く場合だけ、`gallery: true` のページ1つと、`layout.items`（各見本は `key`・`group`・`name`・Markdown の `body`）を指定する。見本全体を `select` で囲むと各例を縦に表示する。

### 実装レビューのデータ

- 新規の注目点は本文の箇条書き。既存の `review.focus`(レビューの注目点)は、人が判断すべき所だけを大事な順に。観点は `aspect`。判断の要らない変更は `review.omitted` に1文でまとめる。設計の `impacts` にない影響がコードにあれば `aspect: "impact"` で出し、受け入れるかを `ask` で聞く。
- `code` には、その判断で照らす箇所を読む順にすべて並べる(食い違うと壊れる定義や使う側も)。各箇所は `path`・`line` と、要る部分だけの `diff`。ファイルの中身は HTML に入らず、`diff` だけが書いたまま入るので、秘密の値は伏せる(本物の `.env` の差分で、秘密らしい名前(KEY・TOKEN・PASSWORD など)の値が見えていれば check がエラーにする。`xxx` か `***` に伏せる)。
- 設計の文書がない(実装だけを見せる)ときも、照合の元は同じデータに書く。作ったものを要素(コンポーネント・API・テーブル・ストーリーなど)として `change` 付きで書き、その要素に `review.items` を付ける。元にした要件(イシューや依頼の受け入れ条件)はストーリーの `acceptance` に書き、照合の `note` にどう確かめたかを書く。設計がないことは本文の冒頭に1文で書く。
- `review.items` は、新規・変更・削除の要素とストーリーに1件ずつ `ok` / `diff`(設計と違う)/ `missing`(未実装・削除が残っている)。`diff` と `missing` には `note` と `code`。`ok` でも、測った値など確かめた根拠があれば `note` に書く(一覧にその行が出る)。設計は書き換えず、違いを受け入れると決まってから直す。

### よくある迷い

- 外部の SaaS(メール配信など)で `service` の一覧(`data-sections.md` の「値の一覧」)にないものは、コンポーネントに `kind: "external"` と、`tech` にサービスの名前を書く。
- 要素を指す欄(`decisions`・`impacts`・`questions`・`review.focus` の対象)には、どれも要素の ID か `テーブル名.列名` を書ける。新規の列も、データに書いてあれば指せる。

### セクションの決まり

- コンポーネント・ゾーンの `id`、テーブル・バケットの `name`、ストーリー・手順図・API・判断・影響・未決事項の `id` は1つの名前空間で、重ねられない(文の中の `[[orders]]` がどれか決まらないため)。コンポーネント `orders` とテーブル `orders` は並べられないので、コンポーネントを `orders-api`・`orders-db` のように役割で分ける。
- ストレージ・DB・キューなどのリソースは1つずつコンポーネントにする。
- 自前の Kafka は `kind: "stream"`・`service: "kafka"`(マネージドなら `service` に `aws/msk`・`gcp/managed-kafka`)。IdP は `idp`、監視・ログ・ダッシュボードは `monitor`。
- クラウドのリソースや外部のサービス・ソフトウェアには `service`(`data-sections.md` の「値の一覧」から)を書く。一覧にないサービスは `tech` に名前だけ書く。アイコンは `icon` に書かない。利用者が `devview icons` で取得してあれば、`service`(ゾーンは `service` か `provider`)から自動で出る。Azure の取得には規約への同意が要るので、エージェントは `--accept azure` を付けず、利用者に任せる。
- アイコンは 公式 → アイコン集のロゴ → 種類のアイコン の順に出る。公式アイコンのないもの(Cloudflare・Kafka・Datadog など)は、`devview icons` が Iconify のアイコン集(logos・simple-icons)を npm から取得して描く。devview には同梱しない。Cloudflare は固有のロゴのある Workers・Pages だけロゴで、R2・D1・KV・Queues などは種類のアイコンになる(`kind` を合わせて書く)。

### イベント

- API の `auth` はセッション Cookie や Authorization ヘッダーなどの方式を、`cache` は対象と期間や「しない」を記す。同じ並びで共通する値は「共通の通信条件」にまとまる。
- API の各項目（子項目・イベント・エラーのヘッダを含む）には、仕様を確かめて `required: true`（Required）か `required: false`（Optional）を明記する。パスは必ず true。値に null を許す場合だけ別に `null: true`。例に含まれているだけで必須と推測しない。
- API の項目とテーブルの列は `desc` を要約にし、必要なら `details` に Markdown で補足する。コード例・`tree`・`stats` を本文と同じ囲みで書ける。オブジェクトの子は `fields`、実際に送受信する値は本文例にも書く。
- 判別キーで応答が分かれる場合は `response.example` の代わりに `response.union` を使う。`name` は大文字で始まる型名、`discriminator` は判別キー、`common` は共通項目。`variants` に異なる文字列の `value`・固有の `fields`・完全な `example` を2組以上書く。項目は string（候補は `values`）・integer・number・boolean、各項目の `required` は必須。判別キーは項目に重ねない。
- 通常の API は送信と応答の本文例を `requestExample` と `response.example` に書く。実データを避け、定義した必須項目を含む架空の例にする。本文のない側だけ `requestNoBody: true` または `response.noBody: true` とする。例えば本文のない取得と応答なら `"requestNoBody": true, "response": { "status": "204", "noBody": true }`。JSON の null は本文に数える。イベントは送信・応答の組を使わず、受け手を必ず書く。
- サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は、`endpoints` に `method: "event"` で書く。`path` にトピック、`component` に発行するサービス、`consumers` に受けるサービス、`key` に順序のキー、`payloadExample` に実際に送る JSON の架空の例、`fields` にペイロード。
  発行元と受け手は用途の説明に含め、流れを求められたら手順図を添える。`subscription` は購読する API の書き方で、イベントに使うと発行する側が購読しているように読める(check が知らせる)。

### 項目と列

- 1行に1つ。中身は `fields` に入れ子で書き、配列は `type` で示す(`Photo[]`)。
- 変わる項目だけに `change` を付ける(既存の API に1つ足すなら、API は `modified`、足したものは `new`)。
- 複合主キーは、組になる列それぞれに `key: "PK"` を付ける(カードとER図の札に「複合」と出る)。パーティション・クラスタのキーは `PART` / `CLUSTER` で書き、`IDX` で代用しない。複合索引は列ごとの `IDX` ではなく、テーブルの `indexes` に1つで書く(`columns` は索引の順、降順は `"created_at DESC"`、一意は `unique: true`)。テーブルの説明は `desc`、保持期限は `retention` に書く。
  列の `desc`(単位・時間帯・意味)はカードにもER図にも常に出るので、新人が読んで迷う列には必ず書く。

### ストーリーと手順図

- ストーリーは利用者から見た価値の単位。受け入れ条件は確かめられる文で書く。
- 目的は本文、受け入れ条件はチェックリスト。既存のストーリーを参照するときは `story` を使う。再生すると図の線のそばに `say` が吹き出しで出るので、戻りや分岐も含む全手順で、何が起きて、なぜそうするのかを `say` に1〜2文で語るように書く。返り値が大事なときだけ `type: "return"`、非同期は `type: "async"`(つながりにも `async: true`)。コンポーネントの中の処理は `from` と `to` に同じコンポーネントを書く(箱の自分への矢印で描く)。
  データの JSON を作らない文書でも、`` ```devview `` の囲みに `{ "components": [...], "flows": [...] }` を書けば同じ手順図になるので、処理の流れを状態遷移図で代用しない。

### 段階に添付する図

- 段階ごとに図が移り変わるとき(例: デプロイの段階ごとの ER図)は、`views[]` に段階の図を `V-n` で書き、手順(`steps`)やコンポーネントに `attach: "V-1"`(複数なら配列)で添付する。図の中身は、その段階のテーブルを `tables` に直接(変わる列に `change`・`before`)、構成なら `zones`・`components`・`connections`、データの要素を見せるだけなら `ids` に ID を並べる。
- 添付した所に図の印が付き、押すと全画面で開いて、同じ手順図のほかの段階の図へ前 / 次で移れる。表の行やタイムラインの行に段階を添えるなら、セルや行に `[[V-1]]` と書く。


### ひな形

```json
{
  "feature": { "id": "photo-upload", "title": "写真のアップロード", "summary": "利用者が写真を上げ、一覧で見られるようにする。", "updated": "2026-12-08" },
  "zones": [{ "id": "user", "name": "利用者の端末" }, { "id": "cf", "name": "Cloudflare" }],
  "components": [
    { "id": "web", "name": "Web", "kind": "browser", "tech": "React", "zone": "user", "change": "modified", "desc": "アップロード画面を足す。" },
    { "id": "server", "name": "API", "kind": "worker", "tech": "Workers", "zone": "cf", "change": "modified", "desc": "署名付きURLを発行する。" },
    { "id": "photos", "name": "PHOTOS", "kind": "storage", "tech": "R2", "zone": "cf", "change": "new", "desc": "写真の原本を置く。" }
  ],
  "connections": [{ "from": "web", "to": "server", "label": "API呼出" }, { "from": "web", "to": "photos", "label": "PUT" }],
  "flows": [{ "id": "F-1", "title": "アップロード", "participants": ["web", "server", "photos"], "steps": [
    { "from": "web", "to": "server", "label": "URL発行", "say": "送信先を決めるために署名付き URL を依頼します。" },
    { "from": "server", "to": "web", "label": "URL", "say": "画面が保存先に直接送れるよう、署名した URL を返します。", "type": "return" },
    { "from": "web", "to": "photos", "label": "PUT", "must": true, "say": "画面はもらった URL に写真を直接送ります。Worker を通らないので、大きさの上限にかかりません。" }
  ] }],
  "endpoints": [{ "id": "E-1", "method": "POST", "path": "/photos/upload-url", "component": "server", "summary": "署名付きURLを返す。", "auth": "セッション", "cache": "しない",
    "calls": [{ "from": "web", "to": "server", "label": "POST /photos/upload-url" }, { "to": "photos", "label": "署名付きURLを作る" }], "change": "new",
    "requestExample": { "size": 245760 },
    "request": [{ "name": "size", "type": "number", "required": true, "desc": "バイト数。" }],
    "response": { "status": "200", "example": { "url": "https://example.org/put/abc" }, "fields": [{ "name": "url", "type": "string", "required": true, "desc": "PUT 先。" }] },
    "errors": [{ "status": "413", "code": "too_large", "example": { "code": "too_large" }, "desc": "10MB を超えている。" }] }],
  "questions": [{ "id": "Q-1", "text": "どの画像形式を使いますか。", "survey": true, "owner": "利用者", "due": "未定" }]
}
```

より大きな例は devview リポジトリの `examples/`(文書は `.md`、データは `.json`)。
