---
name: design-spec
description: 依頼(Linear のイシューでも、その場の依頼でもよい)を実装する前に、その設計を設計スペック(JSON)に書き出し、specview のビューアで人にレビューしてもらうときに使う。実装後に設計どおりかを人に見せる実装レビューにも使う。/design-spec <依頼またはイシュー> や「設計を起こして」「実装レビューして」で起動。どのリポジトリでも使える。
---

# design-spec

依頼1件ぶんの設計を、1つの JSON(設計スペック)に書いて人に見せる。構成図・シーケンス図・表は specview のビューアがこの JSON から描くので、自分で図を描かない。
スペックはレビューのための使い捨て。版管理や保守はしない。

## 使うとき・使わないとき

- 使う: 部品・API・データ・処理の流れのどれかが新しくなる、または変わる依頼。実装前に人の合意をとりたいとき。
- 使わない: 文言やスタイルだけの修正、1ファイルで完結する小さなバグ修正など、図にしても判断材料が増えないもの。そのときは使わない理由を一言伝えて実装に進む。

## 依頼の受け取り

- `/design-spec` の後ろの文字列(`$ARGUMENTS`)が依頼。空なら会話の直前の依頼を使う。
- イシューID(例: `SHI-123`)や Linear の URL で、Linear のツールが使えるならイシュー本文とコメントを読む。使えなければ、依頼文として扱う。
- 依頼の目的・対象の利用者・完了条件が読み取れないときは、書き始める前に一問だけ聞く。細部の不明点は聞かずに `questions` に入れて進める。

## specview の呼び出し

CLI は `specview`。PATH になければ specview リポジトリ(`SPECVIEW_HOME`)の中を直接呼ぶ。シェルは呼び出しごとに新しいので、毎回この関数を定義してから `sv …` で呼ぶ(bash・zsh どちらでも動く)。

```sh
sv() { if command -v specview >/dev/null; then specview "$@"; else node "${SPECVIEW_HOME:-$HOME/shinaps/specview-project/specview}/packages/cli/bin/specview.js" "$@"; fi; }
```

- `sv check [file|dir...]` 検証(既定は `.specview`)。エラーがあれば終了コード1。
- `sv publish <file> -o <out.html>` スペックを埋め込んだ単一 HTML を書き出す(外部への通信なし)。
- `sv serve [dir] [--port 4173]` ローカルで開く。保存すると自動で再読み込み。
- どちらも見つからない、または「ビルドされていません」と出たら、specview の場所(`SPECVIEW_HOME`)とインストール手順(specview の README の「エージェント向け: インストール手順」)を伝えて止まる。勝手にインストールしない。

## 手順

1. **id を決める。** イシューがあればそのID(`SHI-123`)、なければ依頼を表す短い英小文字のスラッグ(`photo-upload`)。イシューがあるときだけ `feature.ticket` に `{ id, url }` を入れる。
2. **コードを読む。** 変わる部品・API・テーブル・インフラの設定(wrangler、Terraform、各クラウドの設定ファイルなど)を、設計を決められるところまで読む。既存の名前(リソース名・バインディング名・パス・テーブル名)はコードと合わせる。
3. **書く。** `.specview/<id>.json`。スペックはコミットしないので、`.specview/` が git に無視されていなければ、利用者のグローバルの ignore に登録する(リポジトリの `.gitignore` は触らない。確認は要らない)。

   ```sh
   if git rev-parse --is-inside-work-tree >/dev/null 2>&1 && ! git check-ignore -q .specview/x.json; then
     f=$(git config --global --get core.excludesFile); f=${f/#\~/$HOME}; f=${f:-${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore}
     mkdir -p "$(dirname "$f")" && printf '\n.specview/\n' >> "$f"
   fi
   ```
4. **検証する。** `sv check .specview/<id>.json` を、error も warn もなくなるまで直す。warn を残すのは意図があるときだけで、その理由は `questions` か `assumptions` に書く。
5. **見せる。** `sv publish .specview/<id>.json -o .specview/<id>.html` を実行し、
   - claude.ai のアーティファクトを公開できるツールがあれば、その HTML をアーティファクトとして公開し、URL を伝える。HTML は数MBあるので、**ファイルのパスを渡して送るツール(`publish_files` など)を使い、中身を読んだり本文として貼ったりしない**(トークンをほとんど使わずに済む)。URL(または slug)を `.specview/<id>.artifact` に1行で保存し、2回目以降は同じアーティファクトに新しい版として公開する。
   - なければ、既定のブラウザで開く(macOS は `open .specview/<id>.html`、Linux は `xdg-open`)。何度も直す見込みなら `sv serve .specview` を裏で起動し URL を伝えてもよい。
6. **短く報告する。** 3行以内で: 何が新規・変更か、未決事項(Q-n)、特に見てほしいところ。スペックの中身を文章で繰り返さない。

## レビューの指摘の反映

- 指摘はビューアではなく、ホストのコメント機能(アーティファクトのコメントなど)かチャットで届く。コメントが付いた要素のID(`US-1`、`E-2`、部品の id、テーブル名など。HTML では `data-ref`)を手がかりに、該当箇所を直す。
- 直すときはスペックの JSON を丸ごと書き直さず、該当箇所だけを編集する。直したら check → publish → 同じアーティファクト(または同じファイル)に出し直す。コメントには、何をどう直したかを1〜2文で返信する。スレッドは閉じない(閉じるのは人)。
- 指摘が設計の前提を変えるとき(スコープ、使うサービス、データの持ち方)は、直す前に一問だけ確認する。
- 承認されたら実装に入る。実装中に設計が大きく変わったら、スペックを直して見せ直す。

## 実装レビュー

実装を終えたら(または「実装レビューして」と頼まれたら)、承認したスペック `.specview/<id>.json` に `review` を書き足して見せ直す。設計どおりかは仕組みでは判定しない。自分でコードと差分を読んで判断する。スペックがなければ、元の依頼(イシュー)から設計を起こし、そのうえで `review` を付ける。

1. **差分を全部読む。** 実装のブランチ・PR の差分を、スペックの要素と照らしながら読む。
2. **見るべき所(`review.focus`)を選ぶ。** 差分の中から、人が判断すべき所だけを大事な順に 3〜7 件ほど選ぶ。選ぶのは、体験(`ux`)・設計(`design`)・拡張性(`extensibility`)・性能(`performance`)・セキュリティ(`security`)・データ(`data`)・信頼性(`reliability`、エラー処理や再試行)に効く所と、消したコード・リファクタリングのうち挙動や設計に影響する所(`cleanup`。呼び出し元が残っていないか、置き換え先で同じことができるか)。コメント・整形・型の整理・名前の変更・テストの機械的な更新のような、判断の要らない変更は選ばない(`review.omitted` に1文でまとめる)。
   - 設計の `impacts` に書いていない影響がコードにあれば、`aspect: "impact"` で出し、受け入れるかを `ask` で聞く。
   - 1件ごとに `title`(何がどうなっているか)、`aspect`、`why`(なぜ見るべきか、何に効くか)、人に決めてほしいことがあれば `ask`、関係する設計の要素 `targets`、`code` を書く。
   - `code` には、人がその判断を下すのに照らし合わせる箇所をすべて、読む順に並べる。変えたファイルが1つでも、それと食い違うと壊れる定義や使う側があれば添える。
   - `code` には、その判断に要る部分だけの差分を `diff` に入れる(unified 形式の行。`@@` の見出しと前後数行を含め、1か所 20 行ほどまで)。`path`(リポジトリのルートからの相対パス)と `line` も。差分を丸ごと貼らない。外部のリンクは書かない。`publish` が `path` のファイルの中身を HTML に埋め込み、ビューアの右のパネルでファイル全体をその場で開けるようにする(書き出した HTML にファイルとリポジトリの絶対パスが入るので、秘密を含むファイルは指さない)。本物の `.env`(`.env`・`.env.local`・`.env.production`・`.envrc` など)の中身は `publish` も `serve` も入れない(`.env.example`・`.env.sample`・`.env.template` のような見本だけは入れる)。ただし `diff` に書いた行はそのまま HTML に入るので、`.env` の差分は値を `xxx` などに伏せて書く。コードの色付けは拡張子・ファイル名(`Dockerfile`・`Makefile`・`.env` など)から言語を決め、参照するファイルの言語の文法だけを HTML に入れる(shiki の全言語に対応)。手元で開いた HTML では右のパネルから、利用者が選んだエディタ(VS Code・Cursor・WebStorm など)でその行を開ける(アーティファクトの中ではエディタを起動できないので、パスと行のコピーになる)。使うエディタはビューアで一度選べば覚えるので、利用者に聞かなくてよい。
3. **設計との照合(`review.items`)を書く。** 新規・変更・削除の部品・エンドポイント・テーブル・バケットと、すべてのストーリーについて1件ずつ。削除は、実際に消えていれば `ok`、コードや設定が残っていれば `missing`。`status` は `ok`(設計どおり)/ `diff`(設計と違う)/ `missing`(未実装・未完了)。`diff` と `missing` には、何がどう違う・何が残っているかを `note` に1〜2文で書き、`code` に場所を付ける。
4. **全体を書く。** `review.summary` に実装の全体像を1〜2文、`review.source` にレビューした実装(ブランチとコミット、PR の URL)、`review.updated` に日付。
5. 設計のほうは書き換えない。違いは `note` や見るべき所に残し、人が受け入れるか直すかを決める。受け入れると決まったら、そのとき設計を実装に合わせて直し、その要素を `ok` にする。
6. check(照合から漏れた新規・変更の要素やストーリー、説明のない違い、コードのない見るべき所は warn)→ publish → 同じアーティファクトに出し直す。報告は、見るべき所の題と、決めてほしいことだけを短く。

ビューアでは「実装レビュー」のビューに、見るべき所(説明・決めてほしいこと・設計の要素・差分を1枚のカード)と設計との違いが並ぶ。図・一覧・インスペクタにも状態のアイコンが付く。

レビューが済めばスペックは捨ててよい(`.specview/` に残しても git には入らない)。

## specview 自体の改善

使っていて specview の問題(図の崩れ、足りないフィールド、使いにくい UI、check の誤検知、このスキルの不足)に気づいたら、その場で specview を直す。

- 直す場所は `SPECVIEW_HOME` の specview リポジトリ(作業中のプロジェクトとは別の git リポジトリ)。作業中のプロジェクトにワークアラウンドを書かない。
- 直したら specview リポジトリで `pnpm typecheck && pnpm build && node packages/cli/bin/specview.js check examples && pnpm smoke` を通す(smoke は書き出した HTML と serve を実際のブラウザで全部触る)。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- コミットメッセージに、どのプロジェクト・イシューで見つかったかを書き、`origin main` に push する(利用者の合意済みなので確認は不要)。specview リポジトリの他の未コミットの変更は含めない。
- CLI とスキルはそのリポジトリへのリンクなので、build 後の次の publish と次のスキル読み込みから反映される。publish・serve が「ビルドより新しい」と注意を出したら `pnpm --dir "$SPECVIEW_HOME" build` を実行する。
- 本筋の作業を止めるほど大きい改善なら、内容を利用者に伝えて後に回す。

## スペックの書き方

### 全体の方針

- 書くのは、この依頼で新しくなる・変わるものと、それを理解するのに要る最小限の既存部分だけ。システム全体を描かない。
- 項目は作業範囲にあるものだけ書く。API の変わらない依頼なら `endpoints`、データの変わらない依頼なら `data` は空でよい(ビューアは中身のないビューをサイドバーに出さない)。埋めるために既存のものを書き足さない。
- 新規・変更・削除には `change: "new" | "modified" | "removed"` を付ける。既存のままなら付けない。
- 削除・リファクタリングも設計の一部として書く。消える部品・つながり・エンドポイント・テーブル・バケット・フローのステップ・フィールドは、スペックから外さずに `change: "removed"` で残す(ビューアが取り消し線で描き、概要の「なくなるもの」に集める)。役目を引き継ぐ要素があれば `replacedBy` にその ID を書き、`desc` になぜ消すかを1文で書く。
- 文章は日本語で短く。`summary` と `desc` は1文、`label` は2〜6文字程度の動詞句(「保存」「URL発行」)。UI を見ればわかることや、名前の言い換えは書かない(不要なら `desc` は省略してよい)。
- 決めていないことは `questions`、確かめていない前提は `assumptions`。推測を事実のように書かない。
- 判断の分かれ目は `decisions` に、理由(`why`)と採らなかった案(`alt`)を添えて書く。
- **影響(波及・副作用)は `impacts` に書き出す。** 変更が、既存のデータ・ほかの処理・費用・利用者の体験に波及するもの(消える・作り直される・無効になる・移行が要る・負荷が増える など)。細部に書いただけでは人が見落とすので、新規・変更の要素ごとに自分で洗い出し、ここに集める。`when`(きっかけ)と `then`(起きること)は具体的に1文ずつ、`targets` にはきっかけ側と受ける側の両方(列は「テーブル名.列名」)。判断の材料として、わかれば `scope`(範囲)・`reversible`(元に戻せるか)・`cost`(費用・負荷)も書く。

### セクション早見表

必須は **太字**。ID は種類ごとの連番。参照はすべて ID で書き、存在しない ID は check がエラーにする。

| セクション | 中身 |
| --- | --- |
| `feature` | **`id`**, **`title`**, `summary`, `updated`(YYYY-MM-DD), `ticket {id, url}` |
| `zones[]` | **`id`**, **`name`**。配置の境界(利用者の端末 / クラウドのアカウントやプロジェクト / 外部 SaaS など)。部品の `zone` で所属させる |
| `components[]` | **`id`**(英小文字), **`name`**, **`kind`**, `tech`, `zone`, `change`, `desc`, `replacedBy` |
| `connections[]` | **`from`**, **`to`**(部品 id), `label`(短い動詞), `async`, `both`(双方向), `change` |
| `stories[]` | **`id`** `US-n`, `who`, `want`, `why`, `acceptance[]`, `refs[]`(実現する `F-n` / `E-n` / 部品 id) |
| `flows[]` | **`id`** `F-n`, **`title`**, `participants[]`(部品 id, 図の左からの順), `steps[]` |
| `flows[].steps[]` | **`from`**, **`to`**(participants のどれか), **`label`**, `type`(`call` 既定 / `return` / `async`), `story`(`US-n`), `note`, `change` |
| `endpoints[]` | **`id`** `E-n`, **`method`**, **`path`**, **`component`**, `summary`, `auth`, `cache`(キャッシュのしかた。どこで・どれだけ・何で破棄するか。しないなら「しない」), `calls[]`(この API の処理がたどる部品のつながり。`{from?, to, label, async, change}` で書き方は `connections` と同じ。`from` を省くとこの API の部品から出る。呼び出し元 → API の部品 → その先のストア・キューまで書く。新規・変更の API には必ず書く。API のビューに構成図として出る), `change`, `request[]`, **`response {status, fields[]}`**, `errors[] {status, code, desc}`, `replacedBy` |
| `data.tables[]` | **`store`**(部品 id), **`name`**, `file`, `change`, `accessedBy[]`(部品 id), `columns[]`, `replacedBy` |
| `data.buckets[]` | **`store`**, **`name`**, `key`(例: `{user_id}/{uuid}`), `change`, `rules[]`, `replacedBy` |
| `decisions[]` | **`id`** `D-n`, **`title`**, `why`, `alt`, `targets[]`(任意の ID) |
| `impacts[]` | **`id`** `I-n`, **`when`**(きっかけ), **`then`**(起きること), `why`, `scope`(範囲), `reversible`(元に戻せるか), `cost`(費用・負荷), `targets[]`(任意の ID か「テーブル名.列名」) |
| `questions[]` | **`id`** `Q-n`, **`target`**(任意の ID), **`text`** |
| `assumptions[]` | 文字列 |
| `review` | 実装後に足す。`updated`, `source`, `summary`, `focus[]`(**`id`** `R-n`, **`title`**, **`aspect`**(`ux` / `design` / `extensibility` / `performance` / `security` / `data` / `reliability` / `cleanup` / `impact`), `why`, `ask`, `targets[]`, `code[]`), `omitted`, `items[]`(**`target`**, **`status`**: `ok` / `diff` / `missing`, `note`, `code[]`)。`code` の要素は `{ path, line, diff }`(`path` はリポジトリのルートからの相対パス) |

- `kind` は部品の役割を表す(図のアイコンと色だけに効き、サービス名は `tech` に書く)。名前は Cloudflare 由来だが、ほかのクラウドも役割の近いものを選ぶ。
  - 画面: `browser`(Web)、`client`(アプリ)。処理: `worker`(サーバー・関数・コンテナ。Cloud Run、Lambda など)、`cli`、`agent`(AI エージェント)、`ai`(モデルの API)
  - データ: `r2`(オブジェクトストレージ。GCS、S3 など)、`kv`(キーバリュー・キャッシュ)、`d1` / `postgres`(DB。Cloud SQL、RDS、Firestore など)、`durable-object`(状態を持つ実行単位)、`queue`(キュー・Pub/Sub)、`file`(リポジトリ内のファイル)
  - そのほか: `external`(外部サービス)
- バケット・DB・キューなどのリソースは1つずつ部品にし、`name` を設定ファイルのリソース名やバインディング名に合わせる。部品の `id`・ゾーンの `id`・テーブルとバケットの `name` は参照に使う1つの名前空間なので、重ねない(部品 `photos` とバケット `photos` は check のエラー)。
- HTTP の `status` は文字列で書く(`"200"`)。
- フィールド(`request` / `response.fields` の要素)は `{ name, in?, type, required?, desc, change?, fields? }`。`in` は `path` / `query` / `header` / `body`(既定)。列(`columns` の要素)は `{ name, type, key, desc, change?, fields? }`。`key` は `PK` / `FK` / `IDX` など。

### フィールドと列

- 1行に1つ。オブジェクトや配列の要素の中身は `fields` に入れ子で書く。名前に `[]`・`a.b`・`a / b` を使わない。配列であることは `type` で示す(`Photo[]`)。
- 変わるフィールドだけに `change` を付ける。既存のエンドポイントに1つ足すなら、エンドポイントは `modified`、足したフィールドは `new`。

### ストーリーとフロー

- ストーリーは利用者から見た価値の単位。受け入れ条件は確かめられる文で書く。
- フローのステップには、それが実現するストーリーを `story` で付ける(図では続くステップが帯でまとまる)。補足は `note` に1文で(図ではホバーで出る)。
- 返り値が大事なときだけ `type: "return"` のステップを書く。非同期(キュー・イベント)は `type: "async"`、つながりにも `async: true`。
- フローとエンドポイントはどれかのストーリーの `refs` に入れる(入れないと check が warn を出す)。新規・変更の部品は、どれかのフローかエンドポイントに出す。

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
