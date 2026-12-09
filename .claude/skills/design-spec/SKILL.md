---
name: design-spec
description: 依頼(Linear のイシューでも、その場の依頼でもよい)を実装する前に、その設計を設計スペック(JSON)に書き出し、specview のビューアで人にレビューしてもらうときに使う。実装後に設計どおりかを人に見せる実装レビューにも使う。/design-spec <依頼またはイシュー> や「設計を起こして」「実装レビューして」で起動。どのリポジトリでも使える。
---

# design-spec

依頼1件ぶんの設計を、1つの JSON(設計スペック)に書いて人に見せる。図や表は specview のビューアがこの JSON から描くので、自分で図を描かない。スペックはレビューのための使い捨てで、保守しない。

## 使うとき

- 部品・API・データ・処理の流れのどれかが新しくなる・変わる依頼で、実装前に人の合意をとりたいとき。
- 図にしても判断材料が増えない小さな修正では使わず、その理由を一言伝えて実装に進む。

## 依頼の受け取り

- `/design-spec` の後ろの文字列(`$ARGUMENTS`)が依頼。空なら会話の直前の依頼を使う。イシューを指していて読めるツールがあれば、本文とコメントを読む。
- 目的・対象の利用者・完了条件が読み取れないときだけ、書く前に一問聞く。細部の不明点は `questions` に入れて進める。

## specview の呼び出し

シェルは呼び出しごとに新しいので、毎回この関数を定義してから `sv …` で呼ぶ。

```sh
sv() { if command -v specview >/dev/null; then specview "$@"; else node "${SPECVIEW_HOME:-$HOME/shinaps/specview-project/specview}/packages/cli/bin/specview.js" "$@"; fi; }
```

- `sv check [file|dir...]` 検証(既定は `.specview`)。`sv publish <file> -o <out.html>` 外部通信のない単一 HTML に書き出す。`sv serve [dir]` ローカルで開き、保存で再読み込み。
- 見つからない・「ビルドされていません」と出たら、specview の README の「エージェント向け: インストール手順」を伝えて止まる。勝手にインストールしない。

## 手順

1. **id を決める。** イシューがあればそのID、なければ依頼を表す短い英小文字のスラッグ。イシューがあれば `feature.ticket` に入れる。
2. **コードを読む。** 設計を決められるところまで読む。既存の名前(リソース・パス・テーブルなど)はコードと合わせる。
3. **書く。** `.specview/<id>.json`。スペックはコミットしない(`sv check` が `.specview/` を利用者のグローバルの git ignore に登録する)。
4. **検証する。** `sv check` の error と warn がなくなるまで直す。意図して残す warn は、理由を `questions` か `assumptions` に書く。
5. **見せる。** `sv publish .specview/<id>.json -o .specview/<id>.html`。アーティファクトを公開できるなら、HTML は数MBあるので中身を読まずにファイルのパスで送り、URL を `.specview/<id>.artifact` に残して2回目からは同じアーティファクトに出し直す。できなければブラウザで開く(何度も直すなら `sv serve`)。
6. **短く報告する。** 何が新規・変更か、未決事項、特に見てほしいところを3行以内で。スペックの中身を文章で繰り返さない。

## 指摘の反映

- 指摘はコメントかチャットで、要素の ID(HTML では `data-ref`)付きで届く。JSON は該当箇所だけを直し、check → publish → 同じ所に出し直して、何をどう直したかを1〜2文で返す。スレッドは閉じない。
- 前提(スコープ・使うサービス・データの持ち方)が変わる指摘は、直す前に一問確認する。承認されたら実装に入り、実装中に設計が大きく変わったら見せ直す。

## 実装レビュー

実装を終えたら(または頼まれたら)、承認したスペックに `review` を書き足して見せ直す。設計どおりかは自分で差分を読んで判断する。スペックがなければ依頼から設計を起こしてから付ける。

1. **差分を全部読み、スペックの要素と照らす。**
2. **見るべき所(`review.focus`)を、人が判断すべき所だけ大事な順に選ぶ。** 観点は `aspect` の値のとおり。判断の要らない変更は選ばず、`review.omitted` に1文でまとめる。
   - 設計の `impacts` にない影響がコードにあれば、`aspect: "impact"` で出し、受け入れるかを `ask` で聞く。
   - `code` には、その判断で照らし合わせる箇所をすべて読む順に並べる。変えたファイルが1つでも、食い違うと壊れる定義や使う側があれば添える。各箇所は `path`・`line` と、要る部分だけの `diff`(unified 形式)。
   - `path` のファイルの中身は HTML に埋め込まれるので、秘密を含むファイルは指さない(本物の `.env` の中身は自動で除かれ、見本だけが入る)。`diff` は書いたまま入るので、秘密の値は伏せる。
3. **設計との照合(`review.items`)を書く。** 新規・変更・削除の要素とすべてのストーリーに1件ずつ、`ok` / `diff`(設計と違う)/ `missing`(未実装・削除が残っている)。`diff` と `missing` には `note` と `code` を付ける。
4. **全体を書く。** `summary`(1〜2文)、`source`(ブランチ・コミット・PR)、`updated`。
5. 設計は書き換えない。違いは人が受け入れるか直すかを決め、受け入れたらそのとき設計を直して `ok` にする。
6. check → publish → 出し直す。報告は見るべき所の題と、決めてほしいことだけ。

## specview 自体の改善

specview やこのスキルの問題に気づいたら、作業中のプロジェクトにワークアラウンドを書かず、`SPECVIEW_HOME` の specview リポジトリで直す。

- そのリポジトリの `CLAUDE.md` に従い、`pnpm verify` を通す。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- コミットメッセージに見つけたプロジェクト・イシューを書き、ほかの未コミットの変更を含めずに `origin main` に push する(合意済みなので確認は不要)。
- publish・serve が「ビルドより新しい」と出したら `pnpm --dir "$SPECVIEW_HOME" build`。本筋を止めるほど大きい改善は、伝えて後に回す。

## スペックの書き方

### 全体の方針

- 書くのは、この依頼で新しくなる・変わるものと、それを理解するのに要る最小限の既存部分だけ。作業範囲にない項目は空でよい(中身のないビューは出ない)。埋めるために既存のものを書き足さない。
- 新規・変更・削除には `change` を付ける。削除・リファクタリングも外さずに `change: "removed"` で残し、引き継ぐ要素があれば `replacedBy`、`desc` に理由を書く。
- 文章は日本語で短く。`summary` と `desc` は1文、`label` は短い動詞句。UI を見ればわかることや名前の言い換えは書かない。
- 決めていないことは `questions`、確かめていない前提は `assumptions`、判断の分かれ目は `decisions`(`why` と採らなかった `alt`)。推測を事実のように書かない。
- **影響(波及・副作用)は `impacts` に書き出す。** 変更が既存のデータ・ほかの処理・費用・利用者の体験に波及するもの。細部に書いただけでは見落とされるので、新規・変更の要素ごとに自分で洗い出して集める。`when` と `then` は具体的に1文ずつ、`targets` にはきっかけ側と受ける側の両方。わかれば `scope`・`reversible`・`cost` も書く。

### セクション早見表

必須は **太字**。ID は種類ごとの連番。参照はすべて ID で書く。漏れ・食い違い・書き方の崩れは check が知らせるので、その指示に従って直す。

<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->
| セクション | 中身 |
| --- | --- |
| `feature` | **`id`**, **`title`**, `summary`, `updated`(YYYY-MM-DD), `ticket {id, url}`(イシュー) |
| `zones[]` | **`id`**, **`name`**。配置の境界(利用者の端末 / クラウドのアカウントやプロジェクト / 外部 SaaS など)。部品の `zone` で所属させる |
| `components[]` | **`id`**(英小文字), **`name`**, **`kind`**, `tech`, `zone`, `change`, `desc`, `replacedBy` |
| `connections[]` | **`from`**(部品 id), **`to`**(部品 id), `label`(短い動詞), `async`, `both`(双方向), `change` |
| `stories[]` | **`id`** `US-n`, **`who`**, **`want`**, `why`, `acceptance[]`, `refs[]`(実現する `F-n` / `E-n` / 部品 id) |
| `flows[]` | **`id`** `F-n`, **`title`**, **`participants[]`**(部品 id, 図の左からの順), **`steps[]`** |
| `flows[].steps[]` | **`from`**(participants のどれか), **`to`**(participants のどれか), **`label`**, `type`(`call` 既定 / `return` / `async`), `note`, `story` `US-n`, `change` |
| `endpoints[]` | **`id`** `E-n`, **`method`**(`GET` / `POST` / `PUT` / `PATCH` / `DELETE`), **`path`**, **`component`**, `summary`, `auth`, `cache`(どこで・どれだけ・何で破棄するか。しないなら「しない」), `calls[]`(この API の処理がたどる部品のつながり。呼び出し元からその先のストアまで), `change`, `replacedBy`, `request[]`, **`response {status, fields}`**, `errors[]` |
| `endpoints[].calls[]` | `from`(省くとこの API の部品), **`to`**(部品 id), `label`(短い動詞), `async`, `both`(双方向), `change` |
| `endpoints[].request[]`・`endpoints[].response.fields[]` | **`name`**, `in`(`path` / `query` / `header` / `body` 既定), **`type`**, `required`, `desc`, `change`, `fields[]`(中身を入れ子で) |
| `endpoints[].errors[]` | **`status`**, **`code`**, `desc` |
| `data.tables[]` | **`store`**(部品 id), **`name`**, `file`, `change`, `replacedBy`, `accessedBy[]`(部品 id), `columns[]` |
| `data.tables[].columns[]` | **`name`**, **`type`**, `key`(`PK` / `FK` / `IDX` / `UQ` など。`→ 列名` か `→ テーブル名` と書くと、ビューアから参照先へ移れる), `desc`, `change`, `fields[]`(中身を入れ子で) |
| `data.buckets[]` | **`store`**(部品 id), **`name`**, `key`(例: `{user_id}/{uuid}`), `change`, `replacedBy`, `rules[]` |
| `decisions[]` | **`id`** `D-n`, **`title`**, `why`, `alt`(採らなかった案), `targets[]`(任意の ID) |
| `impacts[]` | **`id`** `I-n`, **`when`**(きっかけ), **`then`**(起きること), `why`, `scope`(範囲: どのデータの何件に効くか), `reversible`(元に戻せるか。わからなければ書かない), `cost`(費用・負荷の増え方), `targets[]`(任意の ID か「テーブル名.列名」。きっかけ側と受ける側の両方) |
| `questions[]` | **`id`** `Q-n`, **`target`**(任意の ID), **`text`** |
| `assumptions[]` | 文字列 |
| `review` | `updated`, `source`(ブランチ・コミット・PR), `summary`(実装の全体像を1〜2文), `focus[]`(見るべき所。大事な順), `omitted`(判断の要らない変更の要約), `items[]`(設計との照合)。実装後に足す |
| `review.focus[]` | **`id`** `R-n`, **`title`**, **`aspect`**, `why`(なぜ見るべきか、何に効くか), `ask`(人に決めてほしいこと), `targets[]`(関係する設計の要素), `code[]`(照らし合わせる箇所を読む順に) |
| `review.focus[].code[]`・`review.items[].code[]` | **`path`**(リポジトリのルートからの相対パス), `line`, `diff`(unified 形式の、判断に要る部分) |
| `review.items[]` | **`target`**(要素の ID), **`status`**(`ok` / `diff` / `missing`), `note`(diff なら設計とどう違うか、missing なら何が残っているか), `code[]` |

- `change` は `new` / `modified` / `removed`。既存のままなら付けない。
- `aspect`(見るべき所の観点)は `ux`(体験)・`design`(設計)・`extensibility`(拡張性)・`performance`(性能)・`security`(セキュリティ)・`data`(データ)・`reliability`(信頼性)・`cleanup`(削除・整理)・`impact`(設計にない影響)。
- `kind` は役割で選ぶ(アイコンと色だけに効く。サービス名は `tech` に)。値の名前は特定のクラウド由来だが、どのクラウドでも役割の近いものを選ぶ: `client`(アプリ)・`worker`(サーバー・関数・コンテナ)・`r2`(オブジェクトストレージ)・`d1`(DB)・`kv`(キーバリュー・キャッシュ)・`queue`(キュー)・`durable-object`(状態を持つ実行単位)・`postgres`(DB)・`ai`(モデルの API)・`file`(リポジトリ内のファイル)・`cli`(CLI)・`browser`(Web)・`agent`(AI エージェント)・`external`(外部サービス)。
<!-- 早見表ここまで -->
- ストレージ・DB・キューなどのリソースは1つずつ部品にする。

### フィールドと列

- 1行に1つ。中身は `fields` に入れ子で書き、配列は `type` で示す(`Photo[]`)。
- 変わるフィールドだけに `change` を付ける(既存の API に1つ足すなら、API は `modified`、足したものは `new`)。

### ストーリーとフロー

- ストーリーは利用者から見た価値の単位。受け入れ条件は確かめられる文で書く。
- ステップには実現するストーリーを `story` で付け、補足は `note` に1文で。返り値が大事なときだけ `type: "return"`、非同期は `type: "async"`(つながりにも `async: true`)。

### ひな形

```json
{
  "feature": { "id": "photo-upload", "title": "写真のアップロード", "summary": "利用者が写真を上げ、一覧で見られるようにする。", "updated": "2026-12-08" },
  "zones": [{ "id": "user", "name": "利用者の端末" }, { "id": "cf", "name": "Cloudflare" }],
  "components": [
    { "id": "web", "name": "Web", "kind": "browser", "tech": "React", "zone": "user", "change": "modified", "desc": "アップロード画面を足す。" },
    { "id": "api", "name": "API", "kind": "worker", "tech": "Workers", "zone": "cf", "change": "modified", "desc": "署名付きURLを発行する。" },
    { "id": "photos", "name": "PHOTOS", "kind": "r2", "tech": "R2", "zone": "cf", "change": "new", "desc": "写真の原本を置く。" }
  ],
  "connections": [{ "from": "web", "to": "api", "label": "API呼出" }, { "from": "web", "to": "photos", "label": "PUT" }],
  "stories": [{ "id": "US-1", "who": "利用者", "want": "写真をアップロードしたい", "why": "あとで見返すため", "acceptance": ["10MB までの JPEG を上げられる"], "refs": ["F-1", "E-1"] }],
  "flows": [{ "id": "F-1", "title": "アップロード", "participants": ["web", "api", "photos"], "steps": [
    { "from": "web", "to": "api", "label": "URL発行", "story": "US-1" },
    { "from": "api", "to": "web", "label": "URL", "type": "return", "story": "US-1" },
    { "from": "web", "to": "photos", "label": "PUT", "story": "US-1", "note": "Worker を通さず直接送る。" }
  ] }],
  "endpoints": [{ "id": "E-1", "method": "POST", "path": "/photos/upload-url", "component": "api", "summary": "署名付きURLを返す。", "auth": "セッション", "cache": "しない", "calls": [{ "from": "web", "to": "api", "label": "POST /photos/upload-url" }, { "to": "photos", "label": "署名付きURLを作る" }], "change": "new",
    "request": [{ "name": "size", "type": "number", "required": true, "desc": "バイト数。" }],
    "response": { "status": "200", "fields": [{ "name": "url", "type": "string", "required": true, "desc": "PUT 先。" }] },
    "errors": [{ "status": "413", "code": "too_large", "desc": "10MB を超えている。" }] }],
  "decisions": [{ "id": "D-1", "title": "R2 へ直接上げる", "why": "Worker のリクエストサイズ上限を避ける。", "alt": "Worker が受けて R2 に書く", "targets": ["E-1"] }],
  "impacts": [{ "id": "I-1", "when": "アップロード用の URL を発行したとき", "then": "期限の5分間は同じ URL で何度でも上書きできる。", "scope": "発行した URL ごと", "reversible": false, "targets": ["E-1", "photos"] }],
  "questions": [{ "id": "Q-1", "target": "US-1", "text": "HEIC も受け付けるか。" }],
  "assumptions": ["認証は既存のセッションを使う"]
}
```

より大きな例(データ・入れ子のフィールド・バケット込み)は specview リポジトリの `examples/cloudflare-upload.json`。
