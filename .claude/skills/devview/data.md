# データの書き方

データの各セクションと項目は `data-sections.md`(スキーマから生成)で引く。

部品を使うときだけ書く。書くのは、文書で見せる要素と、それを描くのに要る最小限(構成図のコンポーネントやつながりなど)だけ。

- 新規・変更・削除には `change` を付ける。削除も外さずに `change: "removed"` で残し、引き継ぐ要素があれば `replacedBy`、`desc` に理由を書く。
- 希望・事実を聞く questions は `"survey":true` を付け、推奨を置かない。分岐は子の `"when":{"question":"Q-1","option":1}` で先に定義した問いと案番号（1始まり）を指定する。
- 文章は日本語で短く。`summary` と `desc` は1文、`label` は短い動詞句。決めていないことは `questions`、判断の分かれ目は `decisions`(`why` と採らなかった `alt`)。
- **影響(波及・副作用)は `impacts` に書く。** 既存のデータ・ほかの処理・費用・利用者の体験に波及するもの。`when` と `then` は具体的に1文ずつ、`targets` にはきっかけ側と受ける側の両方。わかれば `scope`・`reversible`(`yes` / `partial` / `no`)と理由の `reversibleWhy`・`cost` も。

### 実装レビューのデータ

- `review.focus`(レビューの注目点)は、人が判断すべき所だけを大事な順に。観点は `aspect`。判断の要らない変更は `review.omitted` に1文でまとめる。設計の `impacts` にない影響がコードにあれば `aspect: "impact"` で出し、受け入れるかを `ask` で聞く。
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

- サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は、`endpoints` に `method: "event"` で書く。`path` にトピック、`component` に発行するサービス、`consumers` に受けるサービス、`key` に順序のキー、`fields` にペイロード。カードは「発行 注文サービス → order.created → 受ける 在庫・決済」と読める。`subscription` は購読する API の書き方で、イベントに使うと発行する側が購読しているように読める(check が知らせる)。

### 項目と列

- 1行に1つ。中身は `fields` に入れ子で書き、配列は `type` で示す(`Photo[]`)。
- 変わる項目だけに `change` を付ける(既存の API に1つ足すなら、API は `modified`、足したものは `new`)。
- 複合主キーは、組になる列それぞれに `key: "PK"` を付ける(カードとER図の札に「複合」と出る)。パーティション・クラスタのキーは `PART` / `CLUSTER` で書き、`IDX` で代用しない。複合索引は列ごとの `IDX` ではなく、テーブルの `indexes` に1つで書く(`columns` は索引の順、降順は `"created_at DESC"`、一意は `unique: true`)。テーブルの説明は `desc`、保持期限は `retention` に書く。
  列の `desc`(単位・時間帯・意味)はカードにもER図にも常に出るので、新人が読んで迷う列には必ず書く。

### ストーリーと手順図

- ストーリーは利用者から見た価値の単位。受け入れ条件は確かめられる文で書く。
- 手順には実現するストーリーを `story` で付ける。再生すると図の線のそばに `say` が吹き出しで出るので、流れを人に説明したい手順図では、何が起きて、なぜそうするのかを `say` に1〜2文で語るように書く。返り値が大事なときだけ `type: "return"`、非同期は `type: "async"`(つながりにも `async: true`)。コンポーネントの中の処理は `from` と `to` に同じコンポーネントを書く(箱の自分への矢印で描く)。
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
  "stories": [{ "id": "US-1", "who": "利用者", "want": "写真をアップロードしたい", "why": "あとで見返すため", "acceptance": ["10MB までの JPEG を上げられる"], "refs": ["F-1", "E-1"] }],
  "flows": [{ "id": "F-1", "title": "アップロード", "participants": ["web", "server", "photos"], "steps": [
    { "from": "web", "to": "server", "label": "URL発行", "story": "US-1" },
    { "from": "server", "to": "web", "label": "URL", "type": "return", "story": "US-1" },
    { "from": "web", "to": "photos", "label": "PUT", "story": "US-1", "must": true, "say": "画面はもらった URL に写真を直接送ります。Worker を通らないので、大きさの上限にかかりません。" }
  ] }],
  "endpoints": [{ "id": "E-1", "method": "POST", "path": "/photos/upload-url", "component": "server", "summary": "署名付きURLを返す。", "auth": "セッション", "cache": "しない",
    "calls": [{ "from": "web", "to": "server", "label": "POST /photos/upload-url" }, { "to": "photos", "label": "署名付きURLを作る" }], "change": "new",
    "request": [{ "name": "size", "type": "number", "required": true, "desc": "バイト数。" }],
    "response": { "status": "200", "fields": [{ "name": "url", "type": "string", "required": true, "desc": "PUT 先。" }] },
    "errors": [{ "status": "413", "code": "too_large", "desc": "10MB を超えている。" }] }],
  "decisions": [{ "id": "D-1", "title": "R2 へ直接上げる", "why": "Worker のリクエストサイズ上限を避ける。", "alt": "Worker が受けて R2 に書く", "targets": ["E-1"] }],
  "impacts": [{ "id": "I-1", "when": "アップロード用の URL を発行したとき", "then": "期限の5分間は同じ URL で何度でも上書きできる。",
    "scope": "発行した URL ごと", "reversible": "no", "reversibleWhy": "上書きされた画像は残らない", "targets": ["E-1", "photos"] }],
  "questions": [{ "id": "Q-1", "target": "US-1", "text": "HEIC も受け付けるか。" }],
  "assumptions": ["認証は既存のセッションを使う"]
}
```

より大きな例は devview リポジトリの `examples/`(文書は `.md`、データは `.json`)。
