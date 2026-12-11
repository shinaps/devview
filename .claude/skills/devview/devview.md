# devview の手引き

devview は、人に見せたいことを1枚の文書にして見せる。文書は Markdown で、構成図・手順図・API・差分などの部品を埋め込める。部品の材料(データ)は同じ名前の JSON に書く。どちらも見せるための使い捨てで、保守しない。

依頼が「書き出さない」「devview のソースを読まない」などと言うときは、この手引きの手順(publish、devview の改善の push など)より依頼を優先する。

## devview の呼び出し

`devview …` で呼ぶ。PATH になければ(シェルは呼び出しごとに新しいので毎回)、先にこの行で代わりを定義する。

```sh
command -v devview >/dev/null || devview() { node "${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/packages/cli/bin/devview.js" "$@"; }
```

- `devview check [file|dir...]` 検証(既定は `.devview`)。`devview publish <file> -o <out.html>` 外部通信のない単一 HTML に書き出す。`devview serve [dir]` ローカルで開き、保存で再読み込み(書き出さずに描画を確かめるときもこれ)。
- `devview image <file> <要素の ID か図の題か見出しの文字> -o <out.png>` 図を PNG に書き出す(等倍の2倍、背景・見出し・凡例付き。`--orient down|right` で縦・横に決める。`--all` で全部の図を1つのフォルダに、`--dark` でダークの配色)。手元の Chrome を使う。
- 見つからない・「ビルドされていません」と出たら、devview の README の「エージェント向け: インストール手順」を伝えて止まる。勝手にインストールしない。

## 指摘の反映

- 指摘はコメントかチャットで、要素の ID(HTML では `data-ref`)付きで届く。文書かデータの該当箇所だけを直し、check → publish → 同じ所に出し直して、何をどう直したかを1〜2文で返す。スレッドは閉じない。
- 前提(スコープ・使うサービス・データの持ち方)が変わる指摘は、直す前に一問確認する。承認されたら実装に入り、実装中に設計が大きく変わったら見せ直す。

## devview 自体の改善

devview やこのスキルの問題に気づいたら、作業中のプロジェクトにワークアラウンドを書かず、`DEVVIEW_HOME` の devview リポジトリで直す。

- そのリポジトリの `CLAUDE.md` に従い、`pnpm verify` を通す。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- コミットメッセージに見つけたプロジェクト・イシューを書き、ほかの未コミットの変更を含めずに `origin main` に push する(合意済みなので確認は不要)。
- publish・serve が「ビルドより新しい」と出したら `pnpm --dir "$DEVVIEW_HOME" build`。本筋を止めるほど大きい改善は、伝えて後に回す。

## 見せ方

- `devview publish .devview/<id>.md -o .devview/<id>.html` は、外部通信のない単一 HTML に書き出す。アーティファクトを公開できるなら、HTML は数MBあるので中身を読まずにファイルのパスで送り、URL を `.devview/<id>.artifact` に残して2回目からは同じアーティファクトに出し直す。できなければブラウザで開く(何度も直すなら `devview serve`)。
- PR に図を貼るときは、`devview image .devview/<id>.md <要素の ID か図の題か見出しの文字> -o .devview/<名前>.png` で書き出し、`gh pr create --attach .devview/<名前>.png`(既存の PR には `gh pr edit` か `gh pr comment` に `--attach`)で添付する。本文に `![説明](.devview/<名前>.png)` と書いておくと、その所が上げた画像に置き換わる。`--attach` のない古い gh なら、画像はリポジトリにコミットせず、ファイルのパスを伝えて、人に PR の欄へドラッグしてもらう。
- `.devview/` はコミットしない(git リポジトリの中で、まだ無視されていなければ、`devview check` が利用者のグローバルの git ignore に `.devview/` を1行足して知らせる。それ以外のファイルは変えない)。

## 文書の書き方

人が読むのは文書1枚。上から読んで判断・理解できるように書く。

- **読む順に書く。** 結論 → 決めてほしいこと → 理由 → 詳細。最初の数行だけ読めば、何を決めればよいかわかるようにする。型の行の頭にある中身(進める順・どの段階から戻せないかなど)も結論の数行に入れる。読み手に決めてほしいこと(`ask` のある見るべき所・未決事項)は、期限のないものも含めて全部「決めてほしいこと」の節に置く。結論では推す案を言い切って ID を添え(「1つのテーブル + RLS を推す([[Q-1]])」)。最初の `# 題` が題名になる(データがあれば `feature.title`)。
- **詰めるより分かりやすさ。** 言わなくてもわかる説明は消し、理解に要るものはその情報に合った部品で見せる。
- **量は読み手と読む時間から決める。** 依頼に読み手(上の人・非エンジニア・当番)や読む時間(朝会の5分・夜中の対応)があれば、そこから逆算する。型ごとの目安は下の「読みやすい文書の組み立て」の各型に書いた。check の2500字は上限で、目標ではない(数えるのは囲みの外の空白以外の字で、表・見出し・箇条書きも入る)。細部は部品に任せる。
- **推測と実測を混ぜない。** 推測や試算の数は値に「約」「試算」を付け、計算の元を補足か前提(`assumptions`)に書く(前提に書いた断りを地の文で繰り返さない)。
- **1つの事実は文書の1か所に。** 部品に出る数・事実・案・注意を、地の文・囲み・指標のカード・別の表・別の部品で繰り返さない。合う部品を1つ選んで置き、ほかからは `[[ID]]` のチップで指す。地の文に書くのは部品にないこと(部品どうしのつながり、何に注目して読むか)だけで、部品の前の1文は「何を見るか」(例: 「赤い線が今回止めた経路」)を言い、部品の数や中身を前でも後でも読み上げない(図の下の箇条書き、グラフ・トレースの値、経緯の語り直しも読み上げ)。見出しは話題の切れ目に置き、部品1つごとには付けない。データでも、`title` は何が起きているか、`why` は何に効くか、`ask` は決めてほしいことだけを書く。よくある重なり:
  - 表・影響・グラフ・問いに出る数を、冒頭の指標のカードで数え直す(指標のカードには、ほかの部品に出ない決め手の数だけを置く)。
  - 問いの案(短所・推す案・決める人)を、影響のカード・チェックリスト・担当表・囲みに写す(手順の行からは [[Q-1]] で指す)。
  - 照合表・要件の ✓✗ 表・まとめの表・原因の表に、判断・見るべき所・レビューの結果・案の比較 `metrics`・トレースの区間を写す(列には `[[D-1]]` のようにチップだけ)。資料の穴の指摘も、補った中身は部品に任せ、穴の所在だけを書く。
- **図は、図でしか見えないことがあり、その図で読み手の判断が変わるときだけ。** つながり・順・移り変わり・量の変化のように、文や表では追いにくいことを見せる図を話題ごとに1つ選ぶ。下の条件を字面で満たしても、図がなくても判断が変わらないなら置かない。
  - 手順図 `flow` は、実行時の部品(サービス・DB・外部)どうしのやりとりで、今回作る・変える・問題が起きる流れ。流れが変わらない所、1つのプロセスの中の呼び出し、部品どうしのやりとりでない段階(デプロイの1回目・2回目)には置かない。競合や順番の説明は見るべき所・影響の `why` に書く。
  - 構成図 `architecture` は、実行時の部品のつながりで、構成が新しい・変わる・障害の位置を示すとき。コードの責務の境界・依存の向きはクラス図 `class`、ファイルの移動はファイルツリー `file-tree`、テーブルの構造は ER図 `er`。
  - タイムライン `timeline` は、経緯の振り返りが目的で、出来事が多く間隔に意味があるとき。調査の経緯は書かない。これからの予定はガントチャート `gantt`(材料の日付か、提案する日程があるとき。提案なら前提で断る。日付がなければ段階表)、日付が2〜4個なら文か表の列で足りる。
- **決めてほしいこと・波及の置き場所。** 人が案を選ぶ必要があり、決まりや材料から答えが出ないことは、判断・未決事項(`questions`。案ごとの長所・短所・推す案・決める人・期限が並ぶ)に書き、囲みや表の列で代えない。決めることがなければ問いは作らない。依頼に名前のある読み手に決めることがあれば、その人ごとに分けて問いにし、連名にしない(直し方の順を選んでほしいときも、表に並べるだけで済ませず順を問いにし、案から表の行を指す)。決める人 `owner` と期限 `due` は依頼・材料の言葉のまま書き(「木曜の定例」を暦日に直さない)、なければ `未定` と書く。人や日付を作らず、期限が分からないことを問いを消す理由にしない。対策表の `決定待ち`(担当・期限が未定なだけ)は表で足り、案を比べる行だけ問いにしてその行から [[Q-n]] を指す。案を月額・工数・遅延などの数で比べるなら案の比較(問いに `metrics`(項目と `better`)、案に `values`)。3つ以上の観点で並べて比べる一覧(方式・製品の比較など)は比較表、2つの状態(変更前と変更後)を左右に見せるのは前後の比較 `compare`。推す案(か決めたこと)を実行したときに既存のデータ・ほかの処理・費用・体験・業務に残る波及のうち、問いの短所に書いたこと以外で、戻せるかや範囲を判断してほしいことは、表の列(「影響」「注意」など)に書いて済ませず影響のカード(`impacts`)にする。表は、判断を求めない仕様の並び(障害の種類ごとの再送の間隔・回数など)に使う。
- **意味を書き、見せ方は任せる。** データには何があるか・何が変わるか・何を決めてほしいかを書く。図の向き・左右の分け方・配置・大きさは devview がデータと表示する場所から決めるので、指定しない。
- **見落とすと困ることは本文に。** 吹き出し・再生・図の端の小さな字にしか出ない事実は、地の文か囲み(`> [!WARNING]` など)に書く。
- **文書だけで全部わかるように書く。** 部品は詳しい中身を最初から全部出し、押して開く所はない。判断に要る詳細は、読む流れの中でその話をしている所に部品として置く(後ろの一覧や別の場所に追いやらない)。
- 手順の説明は `say` に書く。見落とすと困る手順には `must: true` を付ける(図のその手順のラベルに印と say が出るので、本文に書き写さない)。どれか1つだけが起きる手順(分岐。上限内なら転送・超えたら 429 など)は、順に並べず、枝の手順に条件 `when` を付けて続けて書く(順に並べると、再生で両方が起きるように読める)。枝の後に続く手順は同じ `when` を付けて続けて書き(その枝の続き)、その枝で流れが終わる手順には `end: true` を付ける。`when` のない手順に戻ると、終わっていない枝の合流。「5分たったら」「毎日 03:00」のように待つ・時刻で起動する手順は、ラベルや `when` に埋めず `timer` に書く(図に時計の札が付く)。手順が多い流れは、続きの手順図に区切って描かれる(書き方は同じ)。
- 書けるものの一覧と描かれ方の説明は、この手引きと同じフォルダの部品カタログ `catalog.md` にある(devview リポジトリの `catalog/parts.md` へのリンク。開けなければ `DEVVIEW_HOME`(既定は `~/shinaps/devview-project/devview`)の `catalog/parts.md` を読む。行は同じ)。利用者は「sankey で」のようにキーで、または「手順図で」のように名前で頼む。下の早見表でキーか名前から書き方を引き、迷ったらカタログのその行の節だけを、行の範囲で読む(Read の offset と limit)。`/` の付いたキー(`architecture/status` など)と括弧の付いた名前(「構成図(障害)」など)は、同じ部品の変わり種で、`/` の前が元の部品のキー。この手引きでは、表現の名前の後ろにキーを添える(手順図 `flow`)。

<!-- 表現の名前: catalog/parts.md から生成。手で直さず pnpm skill を実行する -->
**構造・つながり**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `architecture` | 構成図 | `devview components`(全体)か `devview <部品の ID>`(その部品を強調)。データの `components`・`connections`・`zones` | 1662–1685 |
| `architecture/diff` | 構成図(新規・変更・削除) | 部品・つながりの `change` | 1686–1731 |
| `architecture/hub` | 構成図(ハブ) | 部品の `hub: true`(5つ以上の部品から線が入る部品は自動) | 1732–1779 |
| `architecture/metric` | 構成図(量の変化) | 部品の `metric`(`label`・`before`・`after`) | 1780–1817 |
| `architecture/status` | 構成図(障害) | 部品の `status`(`down` / `degraded`) | 1818–1855 |
| `architecture/infra` | 構成図(インフラ) | 部品の `service`、ゾーンの `provider`・`in`。データなしなら `devview` の囲みの中に zones・components・connections の JSON | 1856–1962 |
| `architecture/icons` | 構成図(ロゴのアイコン) | 部品の `service`(`kafka`・`datadog` など)と `devview icons` | 1963–2040 |
| `class` | クラス図 | データの `models` と `devview <図の id>` | 2045–2078 |
| `file-tree` | ファイルツリー | `tree` の囲み | 888–911 |

**流れ・手順**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `flow` | 手順図 | データの `flows` と `devview F-n` | 1413–1421 |
| `flow/branch` | 手順図(分岐) | 手順の `when`(その枝で終わる手順は `end: true`) | 1422–1453 |
| `flow/timer` | 手順図(時刻) | 手順の `timer` | 1454–1470 |
| `flow/parallel` | 手順図(並列) | 手順の `parallel: true` | 1471–1488 |
| `flow/long` | 手順図(長い流れ) | 手順図と同じ(8手順以上は自動で区切る) | 1489–1510 |
| `flow/stages` | 手順図(段階ごとの図) | 手順・部品の `attach: "V-n"` とデータの `views` | 1511–1546 |
| `story` | ストーリー | データの `stories` と `devview US-n` | 1406–1412 |
| `journey` | ユーザージャーニー | `journey` の囲み | 764–791 |
| `state-machine` | 状態遷移図 | `states` の囲み(テーブルの列なら `column: テーブル名.列名`) | 840–887 |
| `timeline` | タイムライン | `timeline` の囲み | 314–371 |
| `trace` | トレース | `trace` の囲み | 638–697 |

**API・データ**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `api` | API | データの `endpoints` と `devview E-n` | 1200–1226 |
| `api/error-headers` | API(エラーのヘッダ) | エラーの `headers`、すべてのメソッドなら `method: "ANY"` | 1245–1267 |
| `api/diff` | API(変更前後) | API の `change: "modified"` と `before`、項目の `before`・`renamedFrom` | 1268–1290 |
| `event` | イベント | `endpoints` の `method: "event"`(`consumers`・`key`・`fields`) | 1227–1244 |
| `table` | テーブル | データの `data.tables`・`data.buckets` と `devview <テーブル名>` | 1291–1331 |
| `table/indexes` | テーブル(索引) | テーブルの `indexes` | 1332–1359 |
| `er` | ER図 | `devview tables` か、外部キーでつながったテーブル名を2つ以上 | 1360–1381 |
| `er/diff` | ER図(変更前後) | 列の `change` と `before` | 1382–1393 |
| `er/rename` | ER図(列の改名) | 列の `renamedFrom` | 1394–1405 |

**量・割合・推移**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `metric-cards` | 指標のカード | `stats` の囲み | 912–929 |
| `line-chart` | 折れ線グラフ | `chart` の囲み(しきい値は `=`、出来事は `@` の行) | 372–581 |
| `line-chart/stacked` | 折れ線グラフ(積み上げ) | `chart stacked` の囲み | 582–607 |
| `waterfall` | 増減グラフ | `chart waterfall` の囲み(ウォーターフォール) | 608–637 |
| `pie` | 円グラフ | `pie` の囲み(穴あきは `pie donut`) | 1148–1195 |
| `sankey` | サンキー | `sankey` の囲み | 1068–1147 |
| `breakdown-table` | 内訳表 | Markdown の表の最後の行の1列目を `合計`(か `計`)にする | 294–313 |

**計画・進み具合**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `gantt` | ガントチャート | `gantt` の囲み | 698–763 |
| `phase-table` | 段階表 | 段階・やること・進む基準・戻し方の列の Markdown の表 | 276–293 |
| `action-table` | 対策表 | Markdown の表のセルに `済み`・`作業中`・`未着手`・`決定待ち` だけを書く | 256–275 |
| `checklist` | チェックリスト | `- [ ]` と `- [x]` の箇条書き | 170–183 |

**変更・差分**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `diff` | 差分 | `diff <パス>:<行>` の囲み(中身は unified 形式) | 2079–2120 |
| `compare` | 前後の比較 | `compare` の囲み(後ろに左右の見出し、中を `---` の行で左右に分ける) | 930–1001 |
| `screenshot` | スクリーンショット | 1行だけの `![説明](文書からの相対パス)`(前後の比較の左右にも置ける) | 1002–1027 |
| `branch-graph` | ブランチ図 | `gitgraph` の囲み | 792–839 |

**判断・確認すること**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `decision` | 判断・未決事項 | データの `decisions`・`questions` と `devview D-n Q-n` | 1571–1593 |
| `option-metrics` | 案の比較 | 問いの `metrics` と案の `values` | 1594–1623 |
| `comparison-table` | 比較表 | Markdown の表 | 226–255 |
| `check-matrix` | ○×表 | Markdown の表のセルに `✓`・`✗`・`△`・`—` だけを書く | 208–225 |
| `quadrant` | 象限図 | `quadrant` の囲み | 1032–1067 |
| `impact` | 影響のカード | データの `impacts` と `devview I-n` | 1547–1558 |
| `review-focus` | レビューの注目点 | データの `review.focus` と `devview R-n` | 1559–1570 |
| `list` | 種類ごとの一覧 | `devview api`・`devview data`・`devview review` など、種類の名前を1つ | 1624–1649 |
| `assumptions` | 前提 | データの `assumptions` と `devview assumptions` | 1650–1661 |

**文章の書き方**

| キー | 名前 | 書き方 | 行 |
| --- | --- | --- | --- |
| `prose` | 見出し・段落・箇条書き | Markdown の `#`〜`######`・段落・`-`・`1.` | 108–139 |
| `inline` | 強調・コード・引用・リンク | `**強調**`・`コード`・`>`・`[文](#要素の ID か見出し)` | 140–157 |
| `chip` | 要素へのチップ | `[[ID]]` | 158–167 |
| `callout` | 囲み | `> [!IMPORTANT]`・`> [!WARNING]`・`> [!CAUTION]`・`> [!NOTE]`・`> [!TIP]` | 184–207 |
| `code` | コードブロック | 言語の名前の囲み(`sh`・`json` など) | 2121–2157 |
| `runbook-example` | 例: 運用手順 | 見出し・囲み・チェックリスト | 2158–2190 |
<!-- 表現の名前ここまで -->

### 読みやすい文書の組み立て

書き手は「何を伝えるか」を決め、見せ方は devview に任せる。型ごとの読む順と量のめやす。型に挙げた部品は、その事柄が今回の材料にあれば使い、省くのは事柄がないときだけ(見出しはそろえなくてよい)。型の並びは最低限で、型にない事柄(しきい値に対する推移・状態の移り変わりなど)が材料にあれば、上の図の条件に合う部品を足す。決めてほしいことは、あるときだけ結論の直後に置く。どの型にも合わなければ、いちばん近い型をなぞらず、伝えたいことに合う部品を選ぶ:

- **設計・判断を頼む**(2000字前後): 結論と推す案(1〜2文)→ 決めてほしいこと(判断・未決事項 `decision`。数で比べるなら案の比較 `option-metrics`)→ 構成が新しい・変わるなら構成図(新規・変更・削除) `architecture/diff` 1枚 → 作る・変わる流れ(手順図 `flow`)→ 状態を持つデータで移り変わりが今回の判断に効くものは状態遷移図 `state-machine`(取りうる値が3つ以上の status 列のうち、問いの案で線が変わる列。`column:` と問いの `target` をその列にする)、段階ごとの満足度やつまずきの材料があればユーザージャーニー `journey` → データの変更(ER図(変更前後) `er/diff`)→ 影響のカード `impact`・前提 `assumptions`。
- **実装レビュー**(約1000字。中身は見るべき所のカードにある): 何を作ったか(1〜2文)→ 特に見てほしい所(レビューの注目点 `review-focus`)→ 設計と違う所・未実装(種類ごとの一覧 `list` の `devview review`)→ 変わった API(変更前後) `api/diff`・テーブル `table`、流れが変わったときだけ手順図 `flow` → 影響のカード `impact`。照合の元は受け入れ条件か設計で、古い資料は「〜を正とする」の1文で済ませる。
- **リファクタリング・境界の引き直し**(1500字まで): 結論と進める順 → 決めてほしいこと → 責務と依存の向きの前後(クラス図 `class` の `change`)→ 移る・増える・消えるファイル(ファイルツリー `file-tree`)→ 段階表 `phase-table` → 影響のカード `impact`。実行時の構成が変わらないなら、構成図・手順図は置かない。
- **性能の改善**(上の人への報告は1500字まで): 結論(何がどれだけ良くなる・なったか。ほかの部品に出ない決め手の数は指標のカード `metric-cards`)→ どこで時間を使っているか(トレース `trace`。直す前と後は根を2つ)→ 指標の推移(折れ線グラフ `line-chart`)→ 決めてほしいこと → 影響のカード `impact`。
- **費用の削減**(1500字まで): 結論と削減の見込み → サービス・費目ごとの推移(折れ線グラフ(積み上げ) `line-chart/stacked`。依頼が一部の月を除けと言っても推移は置き、除く月を1文で断る)→ 増減の内訳(増減グラフ `waterfall`)か部品ごとの前後(構成図(量の変化) `architecture/metric`)→ 決めてほしいこと(案の比較 `option-metrics`)→ 戻せない・縛られる契約などは影響のカード `impact`。
- **セキュリティの見直し・監査**(1500字まで): 依頼の前提より重い事実(すでに起きている被害など)は冒頭に → 管理策・権限の今の状態(○×表 `check-matrix`)→ 直す順(対策表 `action-table`。○×表の行を指す。役割が違うので両方置く)→ 決めてほしいこと → 漏えい・業務の停止など戻せない被害の範囲は影響のカード `impact`。
- **運用手順・ランブック**(約1000字): いつ使うか・戻す基準(見出しを付けた囲み `callout`)→ 原因で対処が変わるなら、手順の前に見分けの表(見るもの・値・次の手順)→ 手順(チェックリスト `checklist`。注意はその手順の直前に置く)→ 確かめ方(コードブロック `code`。回復の形を示す値が材料にあれば折れ線グラフ `line-chart`)→ 戻し方・一時的に変えた設定の後片付け。
- **障害の振り返り**(2000字まで): 何が起きたか・影響(ほかの部品に出ない数だけ指標のカード `metric-cards`)→ 決めてほしいこと → 経緯(出来事が多ければタイムライン `timeline`。段階の札付き)→ 原因の指標の推移(折れ線グラフ `line-chart`。障害の時間帯は `@ 開始..終了` の網。原因でない指標は載せない)→ 原因(トレース `trace`・差分 `diff`・構成図(障害) `architecture/status`)→ 再発防止策(対策表 `action-table`。`| 対策 | 担当 | 期限 | 状態 |`。原因に効かない対策は対象外と1行で)。
- **移行・段階的な切り替え**(1500字まで): 結論と、どの段階から戻せないか → 段階表 `phase-table`(`| 段階 | やること | 進む基準 | 戻し方 |`。日付のある計画はガントチャート `gantt`)→ 段階ごとの手順(チェックリスト `checklist`)。段階ごとにテーブルや構成の形が変わるなら、必ず段階表の行の頭に `[[V-1]]` と書いて段階の図(`views[]`)を添える(ガントチャートの行なら `attach V-1`)。2段階目からの図は `base` で前の図を元にし、変わる列だけを書く。
- **原因の調査・調査の答え**(約1000字。多段の処理なら1500字まで): 答え(原因と根拠を1〜2文。退けた説は1文)→ 多段の処理なら全体の動き(手順図 `flow` か構成図 `architecture`)→ 原因の所(時間はトレース `trace`、件数がどこで落ちるかはサンキー `sankey`、コードは差分 `diff`、数の比べは表)→ 急ぐ理由と期限(囲み `> [!WARNING]`)→ 直し方を選ぶ必要があれば決めてほしいこと。振り返りではないので、タイムライン・対策表は置かない。
- **運用の見直し**(アラート・依存・負債など今ある項目の整理。1500字まで): 結論(消す・残す・直す)→ 項目を2つの量で分ける(象限図 `quadrant`。項目ごとの数と判断は表)→ 見落とした件があれば、新しい決まりで拾えたか(指標としきい値の推移の折れ線グラフ `line-chart`)→ 判断の後の作業(対策表 `action-table`。表の判断・問いを写さない)→ 決めてほしいこと。新しく足すものの決まり(しきい値・通知先など)は表。
- **短い共有**(約800字): 結論 → 振り分け・根拠の表1つ → 見落とすと困る判断・期限(囲み `callout`)→ 手順があればチェックリスト `checklist`。決めることがなければ問い・影響のカードは置かない。
- **案内・オンボーディング**: 全体の構成(構成図 `architecture`)→ ディレクトリ(ファイルツリー `file-tree`)→ 代表的な流れ1本(手順図 `flow`)→ 主なテーブル(ER図 `er`)→ 動かし方(コードブロック `code`)→ つまずきやすい所。

組み立てのコツ:

- 構成図は、全体を見せたいなら `devview components`、話題の部品だけを目立たせたいなら `devview server db`(全体の図の中で、書いた部品とその線を強調する)。部品の id に一覧の種類の名前(`api`・`data`・`review` など)を使うと、`devview api` と1つだけ書いたときに一覧になるので、`server`・`api-server` のように重ならない名前にする。
- 全体の構成図は1枚で足りる。フローの図は参加する部品だけに絞って描かれる。
- 本文の図(構成図・手順図・ER 図・状態遷移図・箱と線の図)は縮図で、読み手は押して「大きく見る」画面で読む。向きは読み手が変えられるので、横長に見せるために図を分けたり部品を減らしたりしない。

文書だけで使えるもの(Markdown。名前の後ろの `…` はキーで、書き方はその後ろ):

- 見出し(`#` 〜 `######`。目次に載るのは `###` まで)・段落・箇条書き・**強調**・`コード`・引用・リンク(`https://` と `#要素ID` だけ)
- 見出しへのリンク `[手順 A](#手順-a-キューを止める)`(# の後ろは見出しの文字を空白・記号なしで `#手順Aキューを止める` と書いてもよい。行き先がなければ check が知らせる)
- チェックリスト `checklist` `- [ ] 手順` / `- [x] 済んだ手順`
- 囲み `callout` `> [!WARNING]`(注意)・`> [!CAUTION]`(危険)・`> [!NOTE]`(メモ)・`> [!TIP]`(ヒント)・`> [!IMPORTANT] 戻す基準`(判断を求めない決まり・基準)。次の行から中身。IMPORTANT には見出しを必ず書く(決めてほしいことは囲みでなく `questions` か `ask` に)
- 比較表 `comparison-table` `| 案 | 長所 | 短所 |`(2行目は `|---|---|---|`)
- タイムライン `timeline` `` ```timeline `` の中に `09:12 出来事` の行(時刻に空白を含むときは `2026-12-09 09:12 | 出来事`。`09:12 | 出来事` と書いてもよく、混ぜてもよい)。`09:12 | 検知 | 出来事` と3つに区切ると真ん中が段階の札になる(検知・判断・対処・復旧など。段階の始まりの行にだけ書く)
- 状態遷移図 `state-machine` `` ```states `` の中に `待機 -> 処理中: きっかけ` の行。状態を持つデータ・ジョブ・画面の決まりを見せる。テーブルの列の状態なら `column: orders.status` の行で列と結び、列に取りうる値 `values` を並べる(check が図の状態と照らしてずれを知らせ、列と図の間を札で移れる)。始まりは `[*] -> 下書き`、終わりは `取り消し -> [*]`(黒丸・二重丸で描かれる)
- ファイルツリー `file-tree` `` ```tree `` の中に2文字ずつ字下げしたパス(フォルダは `/` で終える)。名前の後ろに `+` `~` `-`(新規・変更・削除)と説明
- 指標のカード `metric-cards` `` ```stats `` の中に `1.8s | 説明 | 補足 | bad` の行(良し悪しは `good` / `bad` / `warn`。良し悪しを付けない行は4つ目を省く)
- 折れ線グラフ `line-chart` `` ```chart `` の1行目に `時刻 | 系列 | 系列`、続けて `09:00 | 0.2 | 0.1` の行。目標・しきい値・戻す基準が材料にあれば横線に、効いた出来事(デプロイ・ロールバック・設定の変更)は縦線に描く。`= 1 | しきい値` で横線(4つ目に危険な側を `above`(上回ったら)か `below`(下回ったら)と書くとその側に網が掛かる。アラート・SLO・戻す基準のように超えたら動く線には必ず書く(側のない線は目安として描く)。系列を省くなら `= 98.5 | 下回ったら戻す | | below`。しきい値は系列の列に書かない)、`@ 09:10 | 出来事` で縦線、`@ 09:10..09:40 | 障害の時間帯` で範囲に網、値を `9.0 [8.6..9.4]` と書けば信頼区間の帯(縦軸は1本。単位が違えば別のグラフに。同じ単位で桁が1つ違う(10倍以上)系列だけ自動で別のグラフに分かれる。共通の単位は系列名の末尾に `(万円)` のように書く)。分かれたとき、しきい値は値の桁の合うグラフに引くので、どの系列のものかを `= 5 | 5xx のアラート | 5xx の割合` と3つ目に書けばその系列のグラフに引く。サービス別の費用の推移のように、内訳を合計と一緒に見せるなら `` ```chart stacked `` と書く(書いた順に下から積み上げ、一番上の縁が合計)。値のないセルは空(か `-`)にすると、その点を描かずに線を切る(積み上げでは線を切らず 0 として積む)。系列名に `(見込み)` を付けた系列(`売上(見込み)(万円)` など)は破線で描く
- 増減グラフ `waterfall`(ウォーターフォール)は `` ```chart waterfall `` の1行目に `項目 | 値(万円)`、続けて `開始 | 120`・`NAT 削減 | -18`・`新機能 | +9`、最後に `合計 | 111` の行。間の行は符号を付ければ増減、付けなければ途中の合計(開始と合計は地から立て、増減は宙に浮かせて増減の色で描く。途中と最後の合計がそこまでの和と合わなければ check が知らせる)
- トレース `trace` `` ```trace `` の中に `区間 | 始まり | 長さ | slow` の行(2文字の字下げで入れ子)。リクエストに限らず、バッチ・ジョブ・パイプラインの段階ごとの所要時間に使う。数は ms で、`90s`・`7min` と単位を付けてもよい。直す前と後、遅い日と普通の日のように2つのリクエスト・実行を比べるときは、1つの `trace` に字下げなしの根を2つ並べる(`直す前 GET /orders | 0 | 4200` の下に区間、続けて `直した後 GET /orders | 0 | 380` の下に区間)
- ガントチャート `gantt` `` ```gantt `` の中に `名前 | 開始 | 期間か終了 | 担当 | 状態` の行。日付は `2026-12-01` の形だけ。開始は日付か `after 前の作業の名前`(`after A, B` も)、期間は `3d`・`2w`(終了の日付はその日を含む)、状態は `済み` / `作業中` / `未着手` / `遅れ`。`◆ 名前 | 日付か after 名前` でマイルストーン、`section 段階` で段階、`today 2026-12-10` で今日の線(済みでなく終わりが今日より前の作業は遅れになる)。日付のある移行や段階リリースの計画は、段階を section、判定や完了を ◆、順番を after で書く。段階ごとの図(`views[]`)は、行に `attach V-1` のセルを足して添付する(ジャーニーの行動も同じ)
- ユーザージャーニー `journey` `` ```journey `` の中に `section 段階` と `行動 | 満足度(1〜5。平均の 1.8 なども可) | 人, 人` の行。段階ごとの満足度やつまずきの材料(調査・問い合わせ・ファネル)があれば、体験のどこで落ちるかを文や囲みでなくこれで見せる。
- ブランチ図 `branch-graph` `` ```gitgraph `` の中に Mermaid と同じ語を1行に1つ: `commit 説明`・`branch 名前`・`checkout 名前`・`merge 名前`・`cherry-pick コミットの説明`・`tag 名前`(`commit`・`merge`・`cherry-pick` の後ろに `| v1.2.0` でタグ。最初のブランチは `main`)
- 象限図 `quadrant` `` ```quadrant `` に `横 | 工数 | 小さい | 大きい`・`縦 | 効果 | 低い | 高い` の軸、`右上 | すぐやる`(左上・左下・右下も)の象限の名前、`案の名前 | 0.2 | 0.8` の点(横・縦の位置を 0〜1 で)。今ある多くの項目(アラート・依存・負債など)を2つの量(発火回数と対応した割合など)で分け、消す・残す候補を見せる。選ぶ案を工数・額の数で比べるなら、象限図でなく案の比較 `option-metrics` にする。点は判断の範囲にある項目だけにし、範囲外は1文で済ませる
- サンキー `sankey` `` ```sankey `` の1行目に `元 | 先 | 費用(万円)`、続けて `売上 | 原価 | 420` の流れの行。帯の太さが量に比例する(費用の内訳や利用者の流れに)。同じ名前の行き先は1つにまとまるので、元ごとに分けるなら `本番/計算` と元の名前と `/` を前に付ける(図には「計算」と出る)。輪になる流れ・入るより多く出る節は check が知らせる
- 円グラフ `pie` `` ```pie ``(穴あきは `` ```pie donut ``)の1行目に `項目 | 費用(万円)`、続けて `計算 | 380` の行(`46%` と % で書いてもよい。% の合計が 100 にならなければ check が知らせる)。割合を比べたい(月ごと・案ごと)なら、円を並べず `` ```chart stacked `` の積み上げにする
- ○×表 `check-matrix`: 表のセルに記号1つ(`✓` `✗` `△` `—`)だけ書くと色が付く(権限・網羅の表に)。拒否されて安全な所や対象外の所は、危ない所の `✗`(赤)でなく `—` にする。`済み` / `作業中` / `未着手` / `決定待ち` だけを書くと色つきのピルになる(対策表の状態に)。セルでも `[[ID]]` のチップが使える
- 内訳表 `breakdown-table`: 表の最後の行の1列目を `合計` か `計` にすると、合計の行として太字で上に線を引いて区切る。数値の列(カンマ・単位・符号 `+` `-` `▲` を読む)の和が合わなければ check が知らせる(和を取らない列は、合計の行のその列を空か `-` に)
- 前後の比較 `compare` `` ```compare 変更前 | 変更後 `` の中を `---` の行で左右に分ける(中身は Markdown)。左右に `trace`・`chart`・`stats`・`states`・`tree`・`timeline`・コードの囲みも置ける。そのときは外側を4つの `` ` `` で囲む(`` ````compare 変更前 | 変更後 `` 〜 ` ```` `)。構成図・ER図・要素のカード・一覧・差分は幅が足りないので、比較の外に置く
- 差分 `diff` `` ```diff path/to/file.ts:58 `` の中に unified 形式の差分。左右に並べて出す。秘密の値は伏せる
- スクリーンショット `screenshot` 1行だけの `![画面の何を見せるか](shots/upload.png)`。図では伝わらない実物の画面(変更の前後・不具合の再現)を見せる。パスは文書からの相対パスで、文書のフォルダの中に置いた png・jpg・webp・gifを HTML に埋め込む。外の URL は読めない。説明は必ず書く。Retina のスクリーンショットは名前に `@2x` を付けると半分の大きさで描く。貼る前に、秘密の値(トークン・鍵など)や個人の情報が写っていないか確かめ、写っていれば切り取るか伏せる
- ほかの言語の囲みは、その言語で色を付けたコードとして出す(API の例は `json`、コマンドは `sh`)

データ(JSON)の要素を使うもの:

- `` ```devview E-1 api files users photos `` : 見せたい要素の ID を並べるだけ。部品は ID の種類で決まる。部品・ゾーンは1枚の構成図にまとめて強調し、外部キーでつながったテーブルは ER 図、ほかは API・影響・ストーリーなどその種類の部品になる。見るべき所(`R-n`)も指せる
- `` ```devview components `` / `` ```devview tables `` : 全体の構成図 / すべてのテーブルの ER 図
- `` ```devview api `` : 種類の名前を1つだけ書くと一覧。`api` / `stories` / `data` / `impacts` / `decisions` / `questions` / `review`(実装レビューの結果)
- 同じ要素のカード(ストーリー・手順図・API・テーブル・影響・判断・未決事項・見るべき所)は、文書の最初に置いた所にだけ描かれ、2回目からは前のカードへのチップになる(一覧も同じ。ストーリーを描くとその手順図も描いたことになる)。前に置いた要素を一覧から外したり、同じカードをもう一度置いて念を押したりしなくてよい。詳しく見せたい所に先に置く
- `` ```devview assumptions `` : 前提(`assumptions`)をその所に出す(置かなければ文書の終わりに出る。1つの文書に1つだけ)。手順より前に要る前提は、その手順の前に `devview assumptions` を置く
- 構成図は、部品の `service` でクラウドのサービスを、ゾーンの `provider` と `in` でアカウント・リージョン・VPC の入れ子を書けば、インフラ構成図(構成図(インフラ) `architecture/infra`)になる。データとは別の構成図を1枚だけ見せたいときは、`` ```devview `` の中に `{ "zones": [...], "components": [...], "connections": [...] }` を書く
- テーブルの列に `change`(新規・変更・削除)と、変更の列の `before`(変わった属性の変更前の値だけ)を書けば、変わったテーブルは ER 図で自動で左に変更前・右に変更後の箱に分かれる(ER図(変更前後) `er/diff`)。列の名前を変えたときは、`name` に今の名前、`renamedFrom` に前の名前を書く(`before` の `name` や `desc` には書かない)。段階ごとの図(`views[]`)は、`base: "V-1"` で前の図を元にして、足す列・変える列(書いた属性だけ。`before` は前の図との違いから作られる)・消す列(`change: "removed"`)だけを書く(変わらないテーブルや列を段階ごとに書き写さない)
- 文の中の `[[E-1]]` は、その要素へのチップになる(名前だけ。中身はその要素の部品を置いて見せる)。部品・テーブルはアイコンと名前で出るので、部品の ID(`[[server]]`)やテーブル名、`[[テーブル名.列名]]` をそのまま書けばよい。`Q-1`・`I-2` のような「英大文字-数字」の ID は、`[[ ]]` を付けなくても実在すればチップになる(囲みや表の中も同じ。部品の ID・テーブル名は普通の語と区別できないので `[[ ]]` で書く)
- 構成図の `change`(構成図(新規・変更・削除) `architecture/diff`)は、箱の縁の色とピルで出る。つながりは削除だけが赤い破線で、新規・変更のつながりはつなぐ部品の `change` で示す
- 同じ形の部品が N 個あるとき(5つの業務システムなど)は、1つの部品に `count: 5` を書く(名前に「×5」が付いた1つの箱になる)
- 監視・ログ・秘密の値・正本の DB のように多くの部品から線が入る行き先は、線を引かずに札にまとめて描かれる(構成図(ハブ) `architecture/hub`)。5つ以上の部品から線が入れば自動。少なくても束ねたい行き先には `hub: true`、図の主役で線で見せたい部品には `hub: false` を書く。部品の多い図で線の束が部品を縫うなら、まず `hub: true` を検討する(線を減らすために部品やつながりを消さない)
- 箱と線の図は、図を1つの要素としてデータに書き、`` ```devview <図の id> `` で置く。図の中の箱の id は図の中だけの名前(文書の `[[ID]]` にはならない)
  - クラス図 `class`・ドメインモデルは `models`: 箱の `kind`(`class`・`interface`・`abstract`・`enum`・`aggregate`・`entity`・`value`)、`attrs`・`methods`、`relations` の `kind`(継承・実装・合成・集約・関連・依存)と多重度。集約の中のエンティティ・値オブジェクトは `in` に集約ルートの id を書くと囲まれる。変更は ER 図と同じく `change` と `before`
- 費用の削減など、部品ごとに変わる1つの量(構成図(量の変化) `architecture/metric`)は、部品に `metric: { "label": "月額", "before": "¥320k", "after": "¥120k" }` を書く(大きいほど良い量は `better: "higher"`。前後は同じ単位で書く)。部品の名前に費用を書き込まない

データに書いたのに文書に出てこない要素と、チップだけで部品を置いていない要素は check が知らせる(部品・ゾーンは、チップで名指ししたのにどの図にも描かれていないときだけ)。

### よくある迷い

- 外部の SaaS(メール配信など)で `service` の一覧にないものは、部品に `kind: "external"` と、`tech` にサービスの名前を書く。
- 要素を指す欄(`decisions`・`impacts`・`questions`・`review.focus` の対象)には、どれも要素の ID か `テーブル名.列名` を書ける。新規の列も、データに書いてあれば指せる。

## データの書き方

部品を使うときだけ書く。書くのは、文書で見せる要素と、それを描くのに要る最小限(構成図の部品やつながりなど)だけ。

- 新規・変更・削除には `change` を付ける。削除も外さずに `change: "removed"` で残し、引き継ぐ要素があれば `replacedBy`、`desc` に理由を書く。
- 文章は日本語で短く。`summary` と `desc` は1文、`label` は短い動詞句。推測を事実のように書かない。決めていないことは `questions`、判断の分かれ目は `decisions`(`why` と採らなかった `alt`)。
- **影響(波及・副作用)は `impacts` に書く。** 既存のデータ・ほかの処理・費用・利用者の体験に波及するもの。`when` と `then` は具体的に1文ずつ、`targets` にはきっかけ側と受ける側の両方。わかれば `scope`・`reversible`(`yes` / `partial` / `no`)と理由の `reversibleWhy`・`cost` も。

### 実装レビューのデータ

- `review.focus`(見るべき所)は、人が判断すべき所だけを大事な順に。観点は `aspect`。判断の要らない変更は `review.omitted` に1文でまとめる。設計の `impacts` にない影響がコードにあれば `aspect: "impact"` で出し、受け入れるかを `ask` で聞く。
- `code` には、その判断で照らす箇所を読む順にすべて並べる(食い違うと壊れる定義や使う側も)。各箇所は `path`・`line` と、要る部分だけの `diff`。ファイルの中身は HTML に入らず、`diff` だけが書いたまま入るので、秘密の値は伏せる(本物の `.env` の差分は check が知らせる)。
- 設計の文書がない(実装だけを見せる)ときも、照合の元は同じデータに書く。作ったものを要素(部品・API・テーブル・ストーリーなど)として `change` 付きで書き、その要素に `review.items` を付ける。元にした要件(イシューや依頼の受け入れ条件)はストーリーの `acceptance` に書き、照合の `note` にどう確かめたかを書く。設計がないことは本文の冒頭に1文で書く。
- `review.items` は、新規・変更・削除の要素とストーリーに1件ずつ `ok` / `diff`(設計と違う)/ `missing`(未実装・削除が残っている)。`diff` と `missing` には `note` と `code`。`ok` でも、測った値など確かめた根拠があれば `note` に書く(一覧にその行が出る)。設計は書き換えず、違いを受け入れると決まってから直す。

### セクション早見表

必須は **太字**。ID は種類ごとの連番。参照はすべて ID で書く。漏れ・食い違い・書き方の崩れは check が知らせるので、その指示に従って直す。

<!-- 早見表: スキーマから生成。手で直さず pnpm skill を実行する -->
| セクション | 中身 |
| --- | --- |
| `feature` | **`id`**, **`title`**, `summary`, `updated`(YYYY-MM-DD), `ticket {id, url}`(イシュー(url は材料にあるときだけ。仮の URL を作らない))。文書の題 title と、イシューIDか英小文字のスラッグの id |
| `zones[]`・`views[].zones[]` | **`id`**, **`name`**, `in`(外側のゾーンの id。入れ子にする(例: クラウド > リージョン > VPC)), `provider`(そのクラウドのアカウントやプロジェクトなら、クラウドの名前の札を付ける), `service`(ゾーンの種類。「クラウド/種類」で書く(`aws/account`・`aws/region`・`aws/availability-zone`・`aws/vpc`・`aws/subnet-public`・`aws/subnet-private`・`gcp/project`・`gcp/region`・`gcp/zone`・`gcp/vpc`・`gcp/subnet`・`azure/subscription`・`azure/region`・`azure/resource-group`・`azure/vnet`・`azure/subnet`)。公式アイコンを取得していれば見出しに出す)。配置の境界(利用者の端末 / クラウドのアカウントやプロジェクト / リージョン / VPC / 外部 SaaS など)。部品の `zone` で所属させる |
| `components[]`・`views[].components[]` | **`id`**(英小文字), **`name`**, **`kind`**, `tech`, `service`(使っているサービス。クラウドのサービスは「クラウド/サービス」で書き(例: `gcp/cloud-run`・`aws/s3`・`cloudflare/r2`)、図にクラウドの札を付ける。クラウドに属さないものは名前だけ(例: `kafka`・`datadog`)。tech がなければサービス名を出す), `icon`(アイコンにする画像(SVG / PNG)のパス。データの JSON からの相対パス。クラウドの公式アイコンとアイコン集のロゴは `devview icons` で取得すれば service から出るので書かない。それ以外の画像を使うとき、またはそれらの代わりに使うときに書く), `zone`, `change`, `status`(障害の振り返りで、その部品の状態。`down` 障害(止まった・失敗した) / `degraded` 劣化(遅い・一部失敗)。構成図の箱に赤(障害)・黄(劣化)の縁と札を付け、正常な部品と見分けられるようにする。change とは別に付けられる), `count`(同じ形の部品がいくつもあるときの数(例: 5つの業務システムなら 5)。1つの箱で描き、名前の後ろに「×5」と出す(箱を N 個並べると図が読めなくなるため)), `metric {label, before, after, better}`(費用など1つの量の変更前後(例: `{ "label": "月額", "before": "¥320k", "after": "¥120k" }`)。箱に「月額 ¥320k → ¥120k 改善」と小さく出し、良くなったか悪くなったかを後ろの語(改善・悪化)で示す。前後は同じ単位で書く), `hub`(多くの部品から線が入る行き先(監視・ログ・秘密の値・正本の DB など)なら true。入る線を引かず、出る側の部品に「→ 名前」の札を、この部品に入ってくる部品の一覧を出す(平行な線の束で図が読めなくならないように)。書かなければ5つ以上の部品から線が入る部品をそう扱う。false でまとめない。手順図では線を全部引く), `desc`, `replacedBy`, `attach`(この段階に添付する図(`V-n`。複数なら配列)。小さな印が付き、押すと全画面でその図が出る) |
| `connections[]`・`views[].connections[]` | **`from`**(部品 id), **`to`**(部品 id), `label`(短い動詞), `async`, `both`(双方向), `change` |
| `stories[]` | **`id`** `US-n`, **`who`**, **`want`**, `why`, `acceptance[]`, `refs[]`(実現する `F-n` / `E-n` / 部品 id) |
| `flows[]` | **`id`** `F-n`, **`title`**, **`participants[]`**(フローに出てくる部品 id), **`steps[]`** |
| `flows[].steps[]` | **`from`**(participants のどれか), **`to`**(participants のどれか), **`label`**(何をするかを短く(例: 写真の URL をもらう)。図では「from → to: label」と1行で読む), `type`(`call` 既定 / `return` / `async`), `must`(見落とすと困る要点なら true。再生しなくても読めるよう、手順図のその手順のラベルに印を付け、その下に say を出す), `say`(その手順の説明(1〜2文)。何が起きて、なぜそうするかを語るように書く。再生のときに図と一緒に出す), `when`(分岐の枝の条件(例: 上限内なら)。続けて書いた when のある手順は、どれか1つだけが起きる1つの分岐になり、⑤a・⑤b と同じ番号の枝で描かれる。枝は2つ以上、同じ from から。同じ when をもう一度書いた手順はその枝の続き(⑤a → ⑥a)。when のない手順に戻ると、終わっていない枝の合流), `end`(その枝の流れがこの手順で終わるなら true(when のある手順の、その枝の最後に付ける)。図のラベルに「終わり」の札が付く), `timer`(時刻・時間の条件(例: `5分たったら`・`毎日 03:00`・`30秒ごと`)。その時間を待つ・その時刻に起動する手順に書く。図のラベルの頭に時計の印の札で出る(分岐の枝なら when と一緒に書ける)), `parallel`(同時に走る手順なら true(例: 3つのストアの削除を並列に始める)。続けて parallel を付けた手順(2つ以上、when なし)が1つの並列のまとまりになり、再生では同時に光り、⑤-1・⑤-2 と同じ番号に「並列」の札で描かれる。まとまりの次の parallel のない手順が合流(全部が済むのを待つ)), `story` `US-n`, `change`, `attach`(この段階に添付する図(`V-n`。複数なら配列)。小さな印が付き、押すと全画面でその図が出る) |
| `endpoints[]` | **`id`** `E-n`, **`method`**(REST は `GET` / `POST` / `PUT` / `PATCH` / `DELETE`。すべてのメソッドを受けるなら `ANY`(`*` も可)。手続き名で呼ぶ API(tRPC・GraphQL・gRPC など)は `query`(読む)/ `mutation`(変える)/ `subscription`(購読)/ `rpc`(そのほか)。サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は `event`(path にトピック、component に発行するサービス、consumers に受けるサービス、fields にペイロード)), **`path`**(REST はパス(例: `/photos/:id`)。手続き型(query など)は手続き名(例: `expense.create`)。`event` はトピック(例: `order.created`)), **`component`**(API を持つ部品。`event` は発行する部品), `consumers[]`(`event` だけ: 受ける部品 id の並び。カードに「発行 A → トピック → 受ける B・C」と出す), `key`(`event` だけ: 順序や振り分けのキー(Kafka のキーなど。例: `order_id`)), `fields[]`(`event` だけ: ペイロードの項目。書き方は request と同じ), `summary`, `auth`, `cache`(どこで・どれだけ・何で破棄するか。しないなら「しない」), `calls[]`(この API の処理がたどる部品のつながり。呼び出し元からその先のストアまで。新規・変更の API には書く(API のカードに、呼び出し元からストアまでの流れを手順図か1行で出すのに使う。書かないと check が注意する)), `change`, `before {method, path}`(変更(modified)の API の、変更前のメソッドとパス。変わった方だけを書く(例: `{ path: "/v1/charges" }`)。カードの見出しに、前の方を取り消し線で「POST /v1/charges → POST /v2/payments」と出す), `replacedBy`, `request[]`, `response {status, fields}`(返すもの。`event` 以外は書く), `errors[]`(`status` と `code` のどちらかは書く。HTTP の数字がない API は `code` だけ) |
| `endpoints[].fields[]`・`endpoints[].request[]`・`endpoints[].response.fields[]`・`endpoints[].errors[].headers[]` | **`name`**, `in`(`path` / `query` / `header` / `body` 既定), **`type`**, `required`, `null`(null を返す・受けるなら true), `desc`, `change`, `before {type, required, in, null}`(変更(modified)の項目の、変更前の値。変わった属性だけを書く(例: `{ type: "string" }`)。API の表で、前の値を取り消し線で今の値と並べる。名前を変えたときは renamedFrom に書く), `renamedFrom`(名前を変えた項目の、変更前の名前(例: `source` を `payment_method` にしたなら、name は `payment_method`、renamedFrom は `source`)。change は `modified` にする。削除と新規の2行に分けず、1行で「source → payment_method」と出す), `fields[]`(中身を入れ子で) |
| `endpoints[].calls[]` | `from`(省くとこの API の部品), **`to`**(部品 id), `label`(短い動詞), `async`, `both`(双方向), `change` |
| `endpoints[].errors[]` | `status`(HTTP の状態(例: `404`)), `code`(エラーの名前(例: `UNAUTHORIZED`)), `desc`, `change`, `headers[]`(そのエラーのときに返すヘッダ(例: 429 の `Retry-After`)。書き方は項目と同じ) |
| `data.tables[]` | **`store`**(部品 id), **`name`**, `file`, `change`, `replacedBy`, `desc`(テーブルの説明(何が1行か・何に使うか)。カードとER図の箱の見出しの下に出す), `retention`(保持期限(例: `400日`、`無期限`、`パーティションごとに90日`)。カードとER図の箱に出す), `accessedBy[]`(部品 id), `columns[]`, `indexes[]`(索引(複合索引も1つで)。カードと ER 図の箱に1つの索引として出す。複合索引の列に key の IDX を付けない(単独の索引があるように見える)) |
| `data.tables[].columns[]` | **`name`**, **`type`**, `key`(`PK`(主キー) / `UQ`(一意) / `IDX`(1列だけの索引。複合索引はテーブルの indexes に) / `PART`(パーティションのキー) / `CLUSTER`(クラスタのキー)を空白で区切って(例: `PK`、`UQ IDX`、`PART`)。複合主キーは、組になる列それぞれに `PK` を付ける(札に「複合」と出る)。外部キーは `ref` に書く), `ref`(外部キーの参照先。`テーブル名.列名` か `テーブル名`(主キーを指す)。ER図に線を引き、`UQ`(またはその列だけの一意の索引)なら1対1、なければ1対多で描く), `null`(NULL を許すなら true。外部キーなら「相手がいなくてもよい」(0か1)として描く), `desc`, `values[]`(取りうる値(例: `["pending", "paid", "cancelled"]`)。テーブルのカードの列に並べて出す。状態遷移図に `column: テーブル名.列名` と書くと、check が図の状態と照らし、カードとER図の列から図へ札で移れる), `change`, `before {name, type, key, ref, null}`(変更(modified)の列の、変更前の値。変わった属性だけを書く(例: `{ type: "INTEGER" }`)。ER図で、変わった所を強調する。列の名前を変えたときは renamedFrom に書く), `renamedFrom`(名前を変えた列の、変更前の列名(例: `is_admin` を `role` にしたなら、name は `role`、renamedFrom は `is_admin`)。change は `modified` にする。ER図の変更前の側に前の名前で出す。型などほかの属性の変更は before に書く), `fields[]`(中身を入れ子で) |
| `data.tables[].indexes[]` | `name`(索引の名前), **`columns[]`**(列名を索引の順に。降順は `created_at DESC`), `unique`(一意の索引なら true), `desc`, `change`, `before {columns, unique}`(変更(modified)の索引の、変更前の値。変わった属性だけを書く) |
| `data.buckets[]` | **`store`**(部品 id), **`name`**, `key`(例: `{user_id}/{uuid}`), `change`, `replacedBy`, `rules[]` |
| `decisions[]` | **`id`** `D-n`, **`title`**, `why`, `alt`(採らなかった案), `targets[]`(任意の ID か「テーブル名.列名」) |
| `impacts[]` | **`id`** `I-n`, **`when`**(きっかけ), **`then`**(起きること), `why`, `scope`(範囲: どのデータの何件に効くか), `reversible`(元に戻せるか: `yes` / `partial`(一部だけ) / `no`。わからなければ書かない), `reversibleWhy`(戻せる・戻せない理由や、戻すときの手順(1文)), `cost`(費用・負荷の増減(例: `月額 +12万円`・`月額 -38万円(試算)`)。符号か「増・減」の語で向きを読み、読めなければ向きを言わずに出す), `targets[]`(任意の ID か「テーブル名.列名」。きっかけ側と受ける側の両方) |
| `questions[]` | **`id`** `Q-n`, `target`(関係する要素の ID か「テーブル名.列名」(事業の判断など、合う要素がなければ書かない)), **`text`**, `options[]`(案(比べてほしい選択肢)。カードに案ごとの長所・短所を並べる), `metrics[]`(案を数で比べる項目(月額・工数・遅延など)。案の values と合わせて書くと、カードに行が案・列が項目の表を出す(どの案にも値のない項目は出ない)), `recommend`(推す案の番号(options の1から)。カードで問いの下に「案n を推す。」と出す(推す案を示すのはこの1文だけ)), `reason`(推す理由(1〜2文)。recommend と一緒に書く。カードで「案n を推す。」に続けて出す), `owner`(決める人か役割(依頼・材料にある人。例: `PM`・`山田`。なければ `未定`)。カードの見出しの下に出す), `due`(いつまでに決めてほしいか(依頼・材料の言葉のまま。例: `2026-12-20`・`木曜の定例`。なければ `未定`)。カードの見出しの下に出す) |
| `questions[].options[]` | **`title`**, `pros`(長所(1文)), `cons`(短所(1文)), `values`(比べる数(例: `{ "月額": 320000, "工数": 5 }`)。名前は問いの metrics に書いたもの。数のまま書く(桁区切りと単位は表が付ける)) |
| `questions[].metrics[]` | **`name`**(項目の名前(案の values の名前)), `unit`(単位(例: `円`・`人日`・`ms`)。表の項目名の下に出す), `better`(`lower` 小さいほど良い(既定) / `higher` 大きいほど良い。表で列ごとにいちばん良い値を太字にする(`higher` の列だけ見出しに「多いほど良い」と出す)) |
| `assumptions[]` | 前提(文字列)。文書に `` ```devview assumptions `` を置けばその所に、置かなければ文書の終わりに「前提」として必ず出るので、本文に書き写さない |
| `review` | `updated`, `source`(ブランチ・コミット・PR), `summary`(実装の全体像を1〜2文), `focus[]`(見るべき所。大事な順), `omitted`(判断の要らない変更の要約), `items[]`(設計との照合)。実装後に足す |
| `review.focus[]` | **`id`** `R-n`, **`title`**, **`aspect`**, `why`(なぜ見るべきか、何に効くか), `ask`(人に決めてほしいこと。書くとカードの ID がオレンジになり、題のすぐ下に出る。title・why と同じことを書かない), `targets[]`(関係する設計の要素の ID か「テーブル名.列名」), `code[]`(照らし合わせる箇所を読む順に) |
| `review.focus[].code[]`・`review.items[].code[]` | **`path`**(リポジトリのルートからの相対パス), `line`, `diff`(unified 形式の、判断に要る部分) |
| `review.items[]` | **`target`**(要素の ID), **`status`**(`ok` / `diff` / `missing`), `note`(ok なら確かめた根拠(測った値など)、diff なら設計とどう違うか、missing なら何が残っているか), `code[]` |
| `models[]` | **`id`**(図の ID(英小文字。文書には devview の囲みの後ろにこの ID を書いて置く)), `title`(図の題), **`boxes[]`**, `relations[]`。クラス図・ドメインモデル。集約ルート(kind: aggregate)と `in` で指した箱は集約の境界で囲む。change・before を書けば ER 図と同じ色で変更前後を描く |
| `models[].boxes[]` | **`id`**(図の中の名前(関係の from・to で指す)), `name`(箱に出す名前。省けば id), `kind`(`class` 既定 / `interface` / `abstract` / `enum` / `aggregate`(集約ルート) / `entity` / `value`(値オブジェクト)), `in`(その箱が属する集約のルート(kind: aggregate の箱の id)。集約の境界の囲みに入る), `desc`(1文。箱の見出しの下に出る), `attrs[]`(属性(enum なら値)), `methods[]`(メソッド(主なものだけ)), `change`, `before {name, kind}`(変更(modified)の箱の、変更前の名前・種類), `attach`(この箱に添付する図(`V-n`。複数なら配列)。箱の下に小さな印が付き、押すと全画面でその図が出る) |
| `models[].boxes[].attrs[]`・`models[].boxes[].methods[]` | **`name`**(属性名(enum なら値の名前。メソッドなら `place(items)` のように引数ごと)), `type`(型(メソッドなら戻り値の型)), `vis`(可視性。`+` 公開 / `-` 非公開 / `#` 継承先まで / `~` パッケージ内), `static`(クラスに1つの属性・メソッドなら true(下線で描く)), `change`, `before {name, type, vis}`(変更(modified)の、変更前の値。変わった属性だけを書く) |
| `models[].relations[]` | **`from`**(箱の id。継承・実装は子の側、合成・集約は全体(持つ側)、関連・依存は使う側), **`to`**(箱の id。継承・実装は親の側、合成・集約は部分(持たれる側)、関連・依存は使われる側), `kind`(`inherits` 継承(白抜きの三角) / `implements` 実装(破線と白抜きの三角) / `composition` 合成(黒い菱形) / `aggregation` 集約(白い菱形) / `association` 関連 既定(矢印) / `dependency` 依存(破線の矢印)), `label`(関係の名前(短い動詞)), `fromMult`(from の端の多重度(`1` / `0..1` / `1..*` / `*`)), `toMult`(to の端の多重度), `change`, `before {kind, label, fromMult, toMult}`(変更(modified)の関係の、変わった値の変更前) |
| `views[]` | **`id`** `V-n`, **`title`**(印とモーダルに出す題(例: 段階1 列を足す)), `ids[]`(見せる要素の ID(文書の devview の囲みに並べるものと同じ)), `base`(元にする前の図(`V-n`)。元の図の段階を終えた後のテーブル(削除した列・テーブルを除き、change を外したもの)に、この図の tables を差として重ねる。差には足す列(元にない名前)・変える列(同じ名前か renamedFrom。書いた属性だけ差し替え、before は元との違いから作る)・消す列(`change: "removed"`)だけを書く。列の説明(desc)はその段階のものなので引き継がない), `tables[]`(その段階のテーブル定義のスナップショット(base を書いたら差だけ)。ER 図で描く(change・before で変わった所を強調)), `zones[]`(その段階の構成のスナップショット(インラインの構成図と同じ書き方)), `components[]`, `connections[]` |
| `views[].tables[]` | `data.tables[]` と同じ書き方。`base` を書いた図では差だけを書き、元の図にあるテーブル・列の `store`・`type` は省ける |

- `change` は `new` / `modified` / `removed`。既存のままなら付けない。
- `aspect`(見るべき所の観点)は `ux`(体験)・`design`(設計)・`extensibility`(拡張性)・`performance`(性能)・`security`(セキュリティ)・`data`(データ)・`reliability`(信頼性)・`cleanup`(削除・整理)・`impact`(設計にない影響)。
- `kind` は役割で選ぶ(アイコンと色だけに効く。サービス名は `service` か `tech` に)。どのクラウドでも役割の近いものを選ぶ: `client`(アプリ)・`worker`(サーバー・関数・コンテナ)・`storage`(オブジェクトストレージ)・`db`(DB)・`cache`(キーバリュー・キャッシュ)・`queue`(キュー)・`durable-object`(状態を持つ実行単位)・`postgres`(DB)・`ai`(モデルの API)・`file`(リポジトリ内のファイル)・`cli`(CLI)・`browser`(Web)・`agent`(AI エージェント)・`external`(外部サービス)・`cdn`(CDN・配信)・`gateway`(ロードバランサー・API ゲートウェイ)・`warehouse`(分析・データウェアハウス)・`secret`(秘密の値の保管)・`stream`(イベントストリーム(Kafka など))・`idp`(認証・ID プロバイダ)・`monitor`(監視・ログ・ダッシュボード)。
- `service`(使っているサービス)に書ける値。クラウドごとに、サービスと合う `kind`: Google Cloudは `gcp/cloud-run`(worker)・`gcp/cloud-functions`(worker)・`gcp/gke`(worker)・`gcp/compute-engine`(worker)・`gcp/app-engine`(worker)・`gcp/cloud-storage`(storage)・`gcp/cloud-sql`(postgres)・`gcp/alloydb`(postgres)・`gcp/spanner`(db)・`gcp/firestore`(db)・`gcp/bigtable`(cache)・`gcp/memorystore`(cache)・`gcp/pubsub`(queue)・`gcp/cloud-tasks`(queue)・`gcp/bigquery`(warehouse)・`gcp/vertex-ai`(ai)・`gcp/cloud-cdn`(cdn)・`gcp/load-balancing`(gateway)・`gcp/api-gateway`(gateway)・`gcp/secret-manager`(secret)・`gcp/managed-kafka`(stream)・`gcp/identity-platform`(idp)・`gcp/cloud-monitoring`(monitor)・`gcp/cloud-logging`(monitor)・`gcp/looker-studio`(monitor)。AWSは `aws/lambda`(worker)・`aws/ecs`(worker)・`aws/fargate`(worker)・`aws/eks`(worker)・`aws/ec2`(worker)・`aws/step-functions`(worker)・`aws/s3`(storage)・`aws/rds`(postgres)・`aws/aurora`(postgres)・`aws/dynamodb`(db)・`aws/elasticache`(cache)・`aws/sqs`(queue)・`aws/sns`(queue)・`aws/eventbridge`(queue)・`aws/kinesis`(queue)・`aws/redshift`(warehouse)・`aws/athena`(warehouse)・`aws/bedrock`(ai)・`aws/cloudfront`(cdn)・`aws/elb`(gateway)・`aws/api-gateway`(gateway)・`aws/secrets-manager`(secret)・`aws/msk`(stream)・`aws/cognito`(idp)・`aws/cloudwatch`(monitor)・`aws/quicksight`(monitor)。Azureは `azure/functions`(worker)・`azure/app-service`(worker)・`azure/container-apps`(worker)・`azure/aks`(worker)・`azure/blob-storage`(storage)・`azure/sql-database`(postgres)・`azure/cosmos-db`(db)・`azure/cache-for-redis`(cache)・`azure/service-bus`(queue)・`azure/event-hubs`(queue)・`azure/synapse`(warehouse)・`azure/openai`(ai)・`azure/front-door`(cdn)・`azure/application-gateway`(gateway)・`azure/key-vault`(secret)・`azure/entra-id`(idp)・`azure/monitor`(monitor)。Cloudflareは `cloudflare/workers`(worker)・`cloudflare/pages`(worker)・`cloudflare/containers`(worker)・`cloudflare/workflows`(worker)・`cloudflare/r2`(storage)・`cloudflare/d1`(db)・`cloudflare/kv`(cache)・`cloudflare/durable-objects`(durable-object)・`cloudflare/queues`(queue)・`cloudflare/hyperdrive`(gateway)・`cloudflare/vectorize`(db)・`cloudflare/workers-ai`(ai)・`cloudflare/ai-gateway`(gateway)・`cloudflare/analytics-engine`(warehouse)・`cloudflare/cdn`(cdn)・`cloudflare/secrets-store`(secret)。クラウドに属さないもの(名前だけで書く)は `kafka`(stream)・`redis`(cache)・`postgresql`(postgres)・`mysql`(db)・`mongodb`(db)・`elasticsearch`(db)・`rabbitmq`(queue)・`nginx`(gateway)・`datadog`(monitor)・`grafana`(monitor)・`prometheus`(monitor)・`sentry`(monitor)・`auth0`(idp)・`okta`(idp)・`stripe`(external)・`github`(external)・`slack`(external)・`vercel`(worker)・`supabase`(postgres)・`openai`(ai)。一覧にないサービスは `tech` に名前だけ書く。
<!-- 早見表ここまで -->
- 部品・ゾーンの `id`、テーブル・バケットの `name`、ストーリー・フロー・API・判断・影響・未決事項の `id` は1つの名前空間で、重ねられない(文の中の `[[orders]]` がどれか決まらないため)。部品 `orders` とテーブル `orders` は並べられないので、部品を `orders-api`・`orders-db` のように役割で分ける。
- ストレージ・DB・キューなどのリソースは1つずつ部品にする。
- 自前の Kafka は `kind: "stream"`・`service: "kafka"`(マネージドなら `service` に `aws/msk`・`gcp/managed-kafka`)。IdP は `idp`、監視・ログ・ダッシュボードは `monitor`。
- クラウドのリソースや外部のサービス・ソフトウェアには `service`(早見表の一覧から)を書く。一覧にないサービスは `tech` に名前だけ書く。アイコンは `icon` に書かない。利用者が `devview icons` で取得してあれば、`service`(ゾーンは `service` か `provider`)から自動で出る。Azure の取得には規約への同意が要るので、エージェントは `--accept azure` を付けず、利用者に任せる。
- アイコンは 公式 → アイコン集のロゴ → 種類のアイコン の順に出る。公式アイコンのないもの(Cloudflare・Kafka・Datadog など)は、`devview icons` が Iconify のアイコン集(logos・simple-icons)を npm から取得して描く。devview には同梱しない。Cloudflare は固有のロゴのある Workers・Pages だけロゴで、R2・D1・KV・Queues などは種類のアイコンになる(`kind` を合わせて書く)。

### イベント

- サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は、`endpoints` に `method: "event"` で書く。`path` にトピック、`component` に発行するサービス、`consumers` に受けるサービス、`key` に順序のキー、`fields` にペイロード。カードは「発行 注文サービス → order.created → 受ける 在庫・決済」と読める。`subscription` は購読する API の書き方で、イベントに使うと発行する側が購読しているように読める(check が知らせる)。

### フィールドと列

- 1行に1つ。中身は `fields` に入れ子で書き、配列は `type` で示す(`Photo[]`)。
- 変わるフィールドだけに `change` を付ける(既存の API に1つ足すなら、API は `modified`、足したものは `new`)。
- 複合主キーは、組になる列それぞれに `key: "PK"` を付ける(カードとER図の札に「複合」と出る)。パーティション・クラスタのキーは `PART` / `CLUSTER` で書き、`IDX` で代用しない。複合索引は列ごとの `IDX` ではなく、テーブルの `indexes` に1つで書く(`columns` は索引の順、降順は `"created_at DESC"`、一意は `unique: true`)。テーブルの説明は `desc`、保持期限は `retention` に書く。列の `desc`(単位・時間帯・意味)はカードにもER図にも常に出るので、新人が読んで迷う列には必ず書く。

### ストーリーとフロー

- ストーリーは利用者から見た価値の単位。受け入れ条件は確かめられる文で書く。
- ステップには実現するストーリーを `story` で付ける。再生すると図の線のそばに `say` が吹き出しで出るので、流れを人に説明したいフローでは、何が起きて、なぜそうするのかを `say` に1〜2文で語るように書く。返り値が大事なときだけ `type: "return"`、非同期は `type: "async"`(つながりにも `async: true`)。部品の中の処理は `from` と `to` に同じ部品を書く(箱の自分への矢印で描く)。

### 段階に添付する図

- 段階ごとに図が移り変わるとき(例: デプロイの段階ごとの ER 図)は、`views[]` に段階ごとの図を `V-n` で書き、手順(`steps`)や部品に `attach: "V-1"`(複数なら配列)で添付する。図の中身は、その段階のテーブルを `tables` に直接(変わる列に `change`・`before`)、構成なら `zones`・`components`・`connections`、データの要素を見せるだけなら `ids` に ID を並べる。
- 添付した所に図の印が付き、押すと全画面で開いて、同じフローのほかの段階の図へ前 / 次で移れる。表の行やタイムラインの行に段階を添えるなら、セルや行に `[[V-1]]` と書く。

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
  "endpoints": [{ "id": "E-1", "method": "POST", "path": "/photos/upload-url", "component": "server", "summary": "署名付きURLを返す。", "auth": "セッション", "cache": "しない", "calls": [{ "from": "web", "to": "server", "label": "POST /photos/upload-url" }, { "to": "photos", "label": "署名付きURLを作る" }], "change": "new",
    "request": [{ "name": "size", "type": "number", "required": true, "desc": "バイト数。" }],
    "response": { "status": "200", "fields": [{ "name": "url", "type": "string", "required": true, "desc": "PUT 先。" }] },
    "errors": [{ "status": "413", "code": "too_large", "desc": "10MB を超えている。" }] }],
  "decisions": [{ "id": "D-1", "title": "R2 へ直接上げる", "why": "Worker のリクエストサイズ上限を避ける。", "alt": "Worker が受けて R2 に書く", "targets": ["E-1"] }],
  "impacts": [{ "id": "I-1", "when": "アップロード用の URL を発行したとき", "then": "期限の5分間は同じ URL で何度でも上書きできる。", "scope": "発行した URL ごと", "reversible": "no", "reversibleWhy": "上書きされた画像は残らない", "targets": ["E-1", "photos"] }],
  "questions": [{ "id": "Q-1", "target": "US-1", "text": "HEIC も受け付けるか。" }],
  "assumptions": ["認証は既存のセッションを使う"]
}
```

より大きな例は devview リポジトリの `examples/`(文書は `.md`、データは `.json`)。
