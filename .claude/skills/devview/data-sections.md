# データのセクション早見表

データの書き方の決まりは `data.md`。

必須は **太字**。ID は種類ごとの連番。参照はすべて ID で書く。漏れ・食い違い・書き方の崩れは check が知らせるので、その指示に従って直す。

<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->
### `feature`

文書の題 title と、イシューIDか英小文字のスラッグの id

- **`id`**
- **`title`**
- `summary`
- `updated`(YYYY-MM-DD)
- `ticket {id, url}`(イシュー(url は材料にあるときだけ。仮の URL を作らない))

### `zones[]`・`views[].zones[]`

配置の境界(利用者の端末 / クラウドのアカウントやプロジェクト / リージョン / VPC / 外部 SaaS など)。コンポーネントの `zone` で所属させる

- **`id`**
- **`name`**
- `in`(外側のゾーンの id。入れ子にする(例: クラウド > リージョン > VPC))
- `provider`(そのクラウドのアカウントやプロジェクトなら、クラウドの名前の札を付ける)
- `service`(ゾーンの種類。「クラウド/種類」で書く(`aws/account`・`aws/region`・`aws/availability-zone`・`aws/vpc`・`aws/subnet-public`・`aws/subnet-private`・`gcp/project`・`gcp/region`・`gcp/zone`・`gcp/vpc`・`gcp/subnet`・`azure/subscription`・`azure/region`・`azure/resource-group`・`azure/vnet`・`azure/subnet`)。
  公式アイコンを取得していれば見出しに出す)

### `components[]`・`views[].components[]`

- **`id`**(英小文字)
- **`name`**
- **`kind`**
- `tech`
- `service`(使っているサービス。クラウドのサービスは「クラウド/サービス」で書き(例: `gcp/cloud-run`・`aws/s3`・`cloudflare/r2`)、図にクラウドの札を付ける。クラウドに属さないものは名前だけ(例: `kafka`・`datadog`)。tech がなければサービス名を出す)
- `icon`(アイコンにする画像(SVG / PNG)のパス。データの JSON からの相対パス。クラウドの公式アイコンとアイコン集のロゴは `devview icons` で取得すれば service から出るので書かない。それ以外の画像を使うとき、またはそれらの代わりに使うときに書く)
- `zone`
- `parent`(中に入っている親のコンポーネントの id(決済の中の API・DB など)。全体の構成図(`devview components`)と段階の図(`views[]`)では子を親の箱に畳み、子のつながりを親の線にまとめる(本数を札に出す)。`devview <親の id>` を置いた図では親の中身(子と、子とつながる外の相手)を描き、全体の図・段階の図の親の箱に「降りる」の印が付く。その場の構成図では畳まない)
- `change`
- `status`(障害の振り返りで、そのコンポーネントの状態。`down` 障害(止まった・失敗した) / `degraded` 劣化(遅い・一部失敗)。構成図の箱に赤(障害)・黄(劣化)の縁と札を付け、正常なコンポーネントと見分けられるようにする。change とは別に付けられる)
- `count`(同じ形のコンポーネントがいくつもあるときの数(例: 5つの業務システムなら 5)。1つの箱で描き、名前の後ろに「×5」と出す(箱を N 個並べると図が読めなくなるため))
- `metric {label, before, after, better}`(費用など1つの量の変更前後(例: `{ "label": "月額", "before": "¥320k", "after": "¥120k" }`)。箱に「月額 ¥320k → ¥120k 改善」と小さく出し、良くなったか悪くなったかを後ろの語(改善・悪化)で示す。前後は同じ単位で書く)
- `hub`(false で、5つ以上のコンポーネントから線が入ってもハブ(入る線を引かず、出る側のコンポーネントに「→ 名前」、このコンポーネントに「← 入ってくるコンポーネント」の札を出す)にせず線で描く(図の主役のイベントのバスなど)。ハブにするかは devview が数で決めるので、true は効かない(何から使われているかが図から読めなくなるため)。手順図では線を全部引く)
- `desc`
- `replacedBy`
- `attach`(この段階に添付する図(`V-n`。複数なら配列)。小さな印が付き、押すと全画面でその図が出る)

### `connections[]`・`views[].connections[]`

- **`from`**(コンポーネント id)
- **`to`**(コンポーネント id)
- `label`(短い動詞)
- `async`
- `both`(双方向)
- `change`

### `stories[]`

- **`id`** `US-n`
- **`who`**
- **`want`**
- `why`
- `acceptance[]`
- `refs[]`(実現する `F-n` / `E-n` / コンポーネント id)

### `flows[]`

- **`id`** `F-n`
- **`title`**
- **`participants[]`**(手順図に出てくるコンポーネント id)
- **`steps[]`**

### `flows[].steps[]`

- **`from`**(participants のどれか)
- **`to`**(participants のどれか)
- **`label`**(何をするかを短く(例: 写真の URL をもらう)。図では「from → to: label」と1行で読む)
- `type`(`call` 既定 / `return` / `async`)
- `must`(見落とすと困る要点なら true。再生しなくても分かるよう、手順図のその手順のラベルを太字にして注意の色の地を敷く(say は指を置くと出る))
- **`say`**(手順の説明(1〜2文)。何が起きて、なぜそうするかを語るように書く。再生のときに図と一緒に出す)
- `when`(分岐の枝の条件(例: 上限内なら)。続けて書いた when のある手順は、どれか1つだけが起きる1つの分岐になり、図では 5a・5b と同じ番号の枝で描かれる。枝は2つ以上、同じ from から。同じ when をもう一度書いた手順はその枝の続き(5a → 6a)。when のない手順に戻ると、終わっていない枝の合流)
- `end`(その枝の流れがこの手順で終わるなら true(when のある手順の、その枝の最後に付ける)。図のラベルに「終わり」の札が付く)
- `timer`(時刻・時間の条件(例: `5分たったら`・`毎日 03:00`・`30秒ごと`)。その時間を待つ・その時刻に起動する手順に書く。図のラベルの番号の後ろに太字で出る(分岐の枝なら when と一緒に書ける))
- `parallel`(同時に走る手順なら true(例: 3つのストアの削除を並列に始める)。続けて parallel を付けた手順(2つ以上、when なし)が1つの並列のまとまりになり、再生では同時に光り、図では 5-1・5-2 と同じ番号に「並列」の札で描かれる。まとまりの次の parallel のない手順が合流(全部が済むのを待つ))
- `story` `US-n`
- `change`
- `attach`(この段階に添付する図(`V-n`。複数なら配列)。小さな印が付き、押すと全画面でその図が出る)

### `endpoints[]`

- **`id`** `E-n`
- **`method`**(REST は `GET` / `POST` / `PUT` / `PATCH` / `DELETE`。すべてのメソッドを受けるなら `ANY`(`*` も可)。手続き名で呼ぶ API(tRPC・GraphQL・gRPC など)は `query`(読む)/ `mutation`(変える)/ `subscription`(購読)/ `rpc`(そのほか)。
  サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は `event`(path にトピック、component に発行するサービス、consumers に受けるサービス、fields にペイロード))
- **`path`**(REST はパス(例: `/photos/:id`)。手続き型(query など)は手続き名(例: `expense.create`)。`event` はトピック(例: `order.created`))
- **`component`**(API を持つコンポーネント。`event` は発行するコンポーネント)
- `consumers[]`(`event` だけ: 受けるコンポーネント id の並び)
- `key`(`event` だけ: 順序や振り分けのキー(Kafka のキーなど。例: `order_id`))
- `payloadExample`(`event` だけ: 発行するペイロードの JSON 例。必須項目を含める)
- `fields[]`(`event` だけ: ペイロードの項目。書き方は request と同じ)
- `summary`
- `auth`
- `cache`(どこで・どれだけ・何で破棄するか。しないなら「しない」)
- `calls[]`(API をコピーしたときに含める経路(任意)。読み手に必要な流れは、API 一覧の前で文か手順図にする)
- `change`
- `before {method, path}`(変更(modified)の API の、変更前のメソッドとパス。変わった方だけを書く(例: `{ path: "/v1/charges" }`)。カードの見出しに、前の方を取り消し線で「POST /v1/charges → POST /v2/payments」と出す)
- `replacedBy`
- `request[]`
- `requestNoBody`(リクエスト本文がないときだけ true。本文があれば requestExample を書く)
- `requestExample`(リクエスト本文の JSON 例。実データや認証情報は入れない)
- `response {status, union, noBody, example, fields}`(返すもの。`event` 以外は status と example（分岐があれば union）を書く。本文なしなら example の代わりに noBody: true)
- `errors[]`(`status` と `code` のどちらかは書く。HTTP の数字がない API は `code` だけ)

### `endpoints[].fields[]`・`endpoints[].request[]`・`endpoints[].response.fields[]`・`endpoints[].errors[].headers[]`

- **`name`**
- `in`(`path` / `query` / `header` / `body` 既定)
- **`type`**
- **`required`**(項目の省略可否。必ず含めるなら true (Required)、省略できるなら false (Optional)。null の許可とは別に指定する)
- `null`(null を返す・受けるなら true)
- `desc`
- `details`(説明欄に添える Markdown。コード例・ファイルツリー・指標のカードも置ける)
- `change`
- `before {type, required, in, null}`(変更(modified)の項目の、変更前の値。変わった属性だけを書く(例: `{ type: "string" }`)。API の表で、前の値を取り消し線で今の値と並べる。名前を変えたときは renamedFrom に書く)
- `renamedFrom`(名前を変えた項目の、変更前の名前(例: `source` を `payment_method` にしたなら、name は `payment_method`、renamedFrom は `source`)。change は `modified` にする。削除と新規の2行に分けず、1行で「source → payment_method」と出す)
- `fields[]`(中身を入れ子で)

### `endpoints[].calls[]`

- `from`(省くとこの API のコンポーネント)
- **`to`**(コンポーネント id)
- `label`(短い動詞)
- `async`
- `both`(双方向)
- `change`

### `endpoints[].response.union.common[]`・`endpoints[].response.union.variants[].fields[]`

- **`name`**
- **`type`**(`string` / `number` / `integer` / `boolean`)
- **`required`**
- `null`
- `values[]`
- `desc`

### `endpoints[].response.union.variants[]`

- **`value`**
- **`fields[]`**
- **`example`**

### `endpoints[].errors[]`

- `status`(HTTP の状態(例: `404`))
- `example`
- `code`(エラーの名前(例: `UNAUTHORIZED`))
- `desc`
- `change`
- `headers[]`(そのエラーのときに返すヘッダ(例: 429 の `Retry-After`)。書き方は項目と同じ)

### `data.tables[]`

- **`store`**(コンポーネント id)
- **`name`**
- `file`
- `change`
- `replacedBy`
- `desc`(テーブルの説明(何が1行か・何に使うか)。カードとER図の箱の見出しの下に出す)
- `retention`(保持期限(例: `400日`、`無期限`、`パーティションごとに90日`)。カードとER図の箱に出す)
- `accessedBy[]`(コンポーネント id)
- `columns[]`
- `indexes[]`(索引(複合索引も1つで)。カードと ER図の箱に1つの索引として出す。複合索引の列に key の IDX を付けない(単独の索引があるように見える))

### `data.tables[].columns[]`

- **`name`**
- **`type`**
- `key`(`PK`(主キー) / `UQ`(一意) / `IDX`(1列だけの索引。複合索引はテーブルの indexes に) / `PART`(パーティションのキー) / `CLUSTER`(クラスタのキー)を空白で区切って(例: `PK`、`UQ IDX`、`PART`)。複合主キーは、組になる列それぞれに `PK` を付ける(札に「複合」と出る)。外部キーは `ref` に書く)
- `ref`(外部キーの参照先。`テーブル名.列名` か `テーブル名`(主キーを指す)。ER図に線を引き、`UQ`(またはその列だけの一意の索引)なら1対1、なければ1対多で描く)
- `null`(NULL を許すなら true。外部キーなら「相手がいなくてもよい」(0か1)として描く)
- `desc`
- `details`(説明欄に添える Markdown。コード例・ファイルツリー・指標のカードも置ける)
- `values[]`(取りうる値(例: `["pending", "paid", "cancelled"]`)。テーブルのカードの列に並べて出す。状態遷移図に `column: テーブル名.列名` と書くと、check が図の状態と照らし、カードとER図の列から図へ札で移れる)
- `change`
- `before {name, type, key, ref, null}`(変更(modified)の列の、変更前の値。変わった属性だけを書く(例: `{ type: "INTEGER" }`)。ER図で、変わった所を強調する。列の名前を変えたときは renamedFrom に書く)
- `renamedFrom`(名前を変えた列の、変更前の列名(例: `is_admin` を `role` にしたなら、name は `role`、renamedFrom は `is_admin`)。change は `modified` にする。ER図の変更前の側に前の名前で出す。型などほかの属性の変更は before に書く)
- `fields[]`(中身を入れ子で)

### `data.tables[].indexes[]`

- `name`(索引の名前)
- **`columns[]`**(列名を索引の順に。降順は `created_at DESC`)
- `unique`(一意の索引なら true)
- `desc`
- `change`
- `before {columns, unique}`(変更(modified)の索引の、変更前の値。変わった属性だけを書く)

### `data.buckets[]`

- **`store`**(コンポーネント id)
- **`name`**
- `key`(例: `{user_id}/{uuid}`)
- `change`
- `replacedBy`
- `rules[]`

### `decisions[]`

- **`id`** `D-n`
- **`title`**
- `why`
- `alt`(採らなかった案)
- `targets[]`(任意の ID か「テーブル名.列名」)

### `impacts[]`

- **`id`** `I-n`
- **`when`**(きっかけ)
- **`then`**(起きること)
- `why`
- `scope`(範囲: どのデータの何件に効くか)
- `reversible`(元に戻せるか: `yes` / `partial`(一部だけ) / `no`。わからなければ書かない)
- `reversibleWhy`(戻せる・戻せない理由や、戻すときの手順(1文))
- `cost`(費用・負荷の増減(例: `月額 +12万円`・`月額 -38万円(試算)`)。増減が分かるように書く)
- `targets[]`(任意の ID か「テーブル名.列名」。きっかけ側と受ける側の両方)

### `questions[]`

- **`id`** `Q-n`
- `survey`(希望や事実を尋ね、推奨を示さない質問)
- `when {question, option}`(先に置いた問いの案を選んだときだけ表示。question は Q-n、option は1から数える)
- `target`(関係する要素の ID か「テーブル名.列名」(事業の判断など、合う要素がなければ書かない))
- **`text`**
- `options[]`(比べてほしい案と、それぞれの長所・短所)
- `metrics[]`(案を数で比べる項目(月額・工数・遅延など)。案の values と合わせて書くと、行が案・列が項目の表を出す(どの案にも値のない項目は出ない))
- `recommend`(推す案の番号(options の1から)。案の下に「案n を推す。」と出す(推す案を示すのはこの1文だけ))
- `reason`(推す理由(1〜2文)。recommend と一緒に書く。「案n を推す。」に続けて出す)
- `owner`(決める人か役割(依頼・材料から読み取れる人。依頼者なら `依頼者`、仕様の未定ならその作者。例: `PM`・`山田`。手掛かりがなければ `未定`))
- `due`(いつまでに決めてほしいか(依頼・材料の言葉のまま。例: `2026-12-20`・`木曜の定例`。なければ `未定`))

### `questions[].options[]`

- **`title`**
- `pros`(長所(1文))
- `cons`(短所(1文))
- `values`(比べる数(例: `{ "月額": 320000, "工数": 5 }`)。名前は未決事項の metrics に書いたもの。数のまま書く(桁区切りと単位は表が付ける))

### `questions[].metrics[]`

- **`name`**(項目の名前(案の values の名前))
- `unit`(単位(例: `円`・`人日`・`ms`)。表の項目名の下に出す)
- `better`(`lower` 小さいほど良い(既定) / `higher` 大きいほど良い。表で列ごとにいちばん良い値を太字にする(`higher` の列だけ見出しに「多いほど良い」と出す))

### `assumptions[]`

新規の前提は本文に箇条書き。既存の前提は文書に `` ```devview assumptions `` を置けばその所に、置かなければ文書の終わりに「前提」として必ず出るので、本文に書き写さない

### `review`

実装後に足す

- `updated`
- `source`(ブランチ・コミット・PR)
- `summary`(実装の全体像を1〜2文)
- `focus[]`(既存の指摘への参照用。新しい指摘は本文に箇条書き)
- `omitted`(判断の要らない変更の要約)
- `items[]`(設計との照合)

### `review.focus[]`

- **`id`** `R-n`
- **`title`**
- **`aspect`**
- `why`(なぜ見るべきか、何に効くか)
- `ask`(人に決めてほしいこと。書くとカードの ID がオレンジになり、題のすぐ下に出る。title・why と同じことを書かない)
- `targets[]`(関係する設計の要素の ID か「テーブル名.列名」)
- `code[]`(照らし合わせる箇所を読む順に)

### `review.focus[].code[]`・`review.items[].code[]`

- **`path`**(リポジトリのルートからの相対パス)
- `line`
- `diff`(unified 形式の、判断に要る部分)

### `review.items[]`

- **`target`**(要素の ID)
- **`status`**(`ok` / `diff` / `missing`)
- `note`(ok なら確かめた根拠(測った値など)、diff なら設計とどう違うか、missing なら何が残っているか)
- `code[]`

### `models[]`

クラス図・ドメインモデル。集約ルート(kind: aggregate)と `in` で指した箱は集約の境界で囲む。change・before を書けば ER図と同じ色で変更前後を描く

- **`id`**(図の ID(英小文字。文書には devview の囲みの後ろにこの ID を書いて置く))
- `title`(図の題)
- **`boxes[]`**
- `relations[]`

### `models[].boxes[]`

- **`id`**(図の中の名前(関係の from・to で指す))
- `name`(箱に出す名前。省けば id)
- `kind`(`class` 既定 / `interface` / `abstract` / `enum` / `aggregate`(集約ルート) / `entity` / `value`(値オブジェクト))
- `in`(その箱が属する集約のルート(kind: aggregate の箱の id)。集約の境界の囲みに入る)
- `desc`(1文。箱の見出しの下に出る)
- `attrs[]`(属性(enum なら値))
- `methods[]`(メソッド(主なものだけ))
- `change`
- `before {name, kind}`(変更(modified)の箱の、変更前の名前・種類)
- `attach`(この箱に添付する図(`V-n`。複数なら配列)。箱の下に小さな印が付き、押すと全画面でその図が出る)

### `models[].boxes[].attrs[]`・`models[].boxes[].methods[]`

- **`name`**(属性名(enum なら値の名前。メソッドなら `place(items)` のように引数ごと))
- `type`(型(メソッドなら戻り値の型))
- `vis`(可視性。`+` 公開 / `-` 非公開 / `#` 継承先まで / `~` パッケージ内)
- `static`(クラスに1つの属性・メソッドなら true(下線で描く))
- `change`
- `before {name, type, vis}`(変更(modified)の、変更前の値。変わった属性だけを書く)

### `models[].relations[]`

- **`from`**(箱の id。継承・実装は子の側、合成・集約は全体(持つ側)、関連・依存は使う側)
- **`to`**(箱の id。継承・実装は親の側、合成・集約は部分(持たれる側)、関連・依存は使われる側)
- `kind`(`inherits` 継承(白抜きの三角) / `implements` 実装(破線と白抜きの三角) / `composition` 合成(黒い菱形) / `aggregation` 集約(白い菱形) / `association` 関連 既定(矢印) / `dependency` 依存(破線の矢印))
- `label`(関係の名前(短い動詞))
- `fromMult`(from の端の多重度(`1` / `0..1` / `1..*` / `*`))
- `toMult`(to の端の多重度)
- `change`
- `before {kind, label, fromMult, toMult}`(変更(modified)の関係の、変わった値の変更前)

### `views[]`

- **`id`** `V-n`
- **`title`**(印とモーダルに出す題(例: 段階1 列を足す))
- `ids[]`(見せる要素の ID(文書の devview の囲みに並べるものと同じ))
- `base`(元にする前の図(`V-n`)。元の図の段階を終えた後のテーブル(削除した列・テーブルを除き、change を外したもの)に、この図の tables を差として重ねる。差には足す列(元にない名前)・変える列(同じ名前か renamedFrom。書いた属性だけ差し替え、before は元との違いから作る)・消す列(`change: "removed"`)だけを書く。列の説明(desc)はその段階のものなので引き継がない)
- `tables[]`(その段階のテーブル定義のスナップショット(base を書いたら差だけ)。ER図で描く(change・before で変わった所を強調))
- `zones[]`(その段階の構成のスナップショット(インラインの構成図と同じ書き方))
- `components[]`
- `connections[]`

### `views[].tables[]`

`data.tables[]` と同じ書き方。`base` を書いた図では差だけを書き、元の図にあるテーブル・列の `store`・`type` は省ける

### 値の一覧

- `change` は `new` / `modified` / `removed`。既存のままなら付けない。
- `aspect`(注目点の観点)は `ux`(体験)・`design`(設計)・`extensibility`(拡張性)・`performance`(性能)・`security`(セキュリティ)・`data`(データ)・`reliability`(信頼性)・`cleanup`(削除・整理)・`impact`(設計にない影響)。
- `kind` は役割で選ぶ(アイコンと色だけに効く。サービス名は `service` か `tech` に)。どのクラウドでも役割の近いものを選ぶ: `client`(アプリ)・`worker`(サーバー・関数・コンテナ)・`storage`(オブジェクトストレージ)・`db`(DB)・`cache`(キーバリュー・キャッシュ)・`queue`(キュー)・`durable-object`(状態を持つ実行単位)・`postgres`(DB)・`ai`(モデルの API)・`file`(リポジトリ内のファイル)・`cli`(CLI)・`browser`(Web)・
  `agent`(AI エージェント)・`external`(外部サービス)・`cdn`(CDN・配信)・`gateway`(ロードバランサー・API ゲートウェイ)・`warehouse`(分析・データウェアハウス)・`secret`(秘密の値の保管)・`stream`(イベントストリーム(Kafka など))・`idp`(認証・ID プロバイダ)・`monitor`(監視・ログ・ダッシュボード)。
- `service`(使っているサービス)に書ける値。一覧にないサービスは `tech` に名前だけ書く。クラウドごとに、サービスと合う `kind`:
  - Google Cloudは `gcp/cloud-run`(worker)・`gcp/cloud-functions`(worker)・`gcp/gke`(worker)・`gcp/compute-engine`(worker)・`gcp/app-engine`(worker)・`gcp/cloud-storage`(storage)・`gcp/cloud-sql`(postgres)・`gcp/alloydb`(postgres)・`gcp/spanner`(db)・`gcp/firestore`(db)・`gcp/bigtable`(cache)・
    `gcp/memorystore`(cache)・`gcp/pubsub`(queue)・`gcp/cloud-tasks`(queue)・`gcp/bigquery`(warehouse)・`gcp/vertex-ai`(ai)・`gcp/cloud-cdn`(cdn)・`gcp/load-balancing`(gateway)・`gcp/api-gateway`(gateway)・`gcp/secret-manager`(secret)・`gcp/managed-kafka`(stream)・`gcp/identity-platform`(idp)・
    `gcp/cloud-monitoring`(monitor)・`gcp/cloud-logging`(monitor)・`gcp/looker-studio`(monitor)。
  - AWSは `aws/lambda`(worker)・`aws/ecs`(worker)・`aws/fargate`(worker)・`aws/eks`(worker)・`aws/ec2`(worker)・`aws/step-functions`(worker)・`aws/s3`(storage)・`aws/rds`(postgres)・`aws/aurora`(postgres)・`aws/dynamodb`(db)・`aws/elasticache`(cache)・`aws/sqs`(queue)・`aws/sns`(queue)・`aws/eventbridge`(queue)・
    `aws/kinesis`(queue)・`aws/redshift`(warehouse)・`aws/athena`(warehouse)・`aws/bedrock`(ai)・`aws/cloudfront`(cdn)・`aws/elb`(gateway)・`aws/api-gateway`(gateway)・`aws/secrets-manager`(secret)・`aws/msk`(stream)・`aws/cognito`(idp)・`aws/cloudwatch`(monitor)・`aws/quicksight`(monitor)。
  - Azureは `azure/functions`(worker)・`azure/app-service`(worker)・`azure/container-apps`(worker)・`azure/aks`(worker)・`azure/blob-storage`(storage)・`azure/sql-database`(postgres)・`azure/cosmos-db`(db)・`azure/cache-for-redis`(cache)・`azure/service-bus`(queue)・`azure/event-hubs`(queue)・
    `azure/synapse`(warehouse)・`azure/openai`(ai)・`azure/front-door`(cdn)・`azure/application-gateway`(gateway)・`azure/key-vault`(secret)・`azure/entra-id`(idp)・`azure/monitor`(monitor)。
  - Cloudflareは `cloudflare/workers`(worker)・`cloudflare/pages`(worker)・`cloudflare/containers`(worker)・`cloudflare/workflows`(worker)・`cloudflare/r2`(storage)・`cloudflare/d1`(db)・`cloudflare/kv`(cache)・`cloudflare/durable-objects`(durable-object)・`cloudflare/queues`(queue)・
    `cloudflare/hyperdrive`(gateway)・`cloudflare/vectorize`(db)・`cloudflare/workers-ai`(ai)・`cloudflare/ai-gateway`(gateway)・`cloudflare/analytics-engine`(warehouse)・`cloudflare/cdn`(cdn)・`cloudflare/secrets-store`(secret)。
  - クラウドに属さないもの(名前だけで書く)は `kafka`(stream)・`redis`(cache)・`postgresql`(postgres)・`mysql`(db)・`mongodb`(db)・`elasticsearch`(db)・`rabbitmq`(queue)・`nginx`(gateway)・`datadog`(monitor)・`grafana`(monitor)・`prometheus`(monitor)・`sentry`(monitor)・`auth0`(idp)・`okta`(idp)・`stripe`(external)・
    `github`(external)・`slack`(external)・`vercel`(worker)・`supabase`(postgres)・`openai`(ai)。
<!-- 早見表ここまで -->
