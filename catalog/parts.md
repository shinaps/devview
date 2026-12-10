文書(`.devview/<id>.md`)で使える書き方と部品の一覧です。各項目は、上が描かれ方、下がその書き方(枠の中の文書のソース)です。部品は詳しい中身を最初から全部出し、押して開く所はありません。文書だけで全部わかるように、詳細は読む流れの所に部品として置きます。「地の文」と「文書だけで使える部品」はデータなしで使えます。データを使う部品の中身は、サンプル「写真のアップロード」のものです。

## 地の文

### 見出し・段落・箇条書き

### 決めてほしいこと

URL の期限は5分にしました。理由は次の2つです。

- 漏れたときの被害を短くする
- アップロードには十分な長さ

1. 期限を決める
2. サイズの上限を決める

````markdown
### 決めてほしいこと

URL の期限は5分にしました。理由は次の2つです。

- 漏れたときの被害を短くする
- アップロードには十分な長さ

1. 期限を決める
2. サイズの上限を決める
````

### 強調・コード・引用・リンク

`#` の後ろに要素の ID を書くとその部品へ、見出しの id を書くとその見出しへ飛びます。見出しの id は見出しの文字の英字を小文字に、空白を `-` にし、記号を落としたものです(「## 手順 A: 止める」なら `#手順-a-止める`)。見出しの文字をそのまま書いても(`#手順A止める`)飛べます。

**ここが一番大事です。** 列は `thumb_key` です。

> 消した写真は戻せません。

[公式の説明](https://developers.cloudflare.com/r2/) と [API の E-1](#E-1) と [囲みの書き方](#囲み)

````markdown
**ここが一番大事です。** 列は `thumb_key` です。

> 消した写真は戻せません。

[公式の説明](https://developers.cloudflare.com/r2/) と [API の E-1](#E-1) と [囲みの書き方](#囲み)
````

### 要素へのチップ

文の中で `[[ID]]` と書くと、その要素へのチップになります。部品・ゾーンは種類のアイコンと名前、テーブル・列(`テーブル名.列名`)は置き場所のアイコンと名前、API・判断・見るべき所などは ID で出ます。指を置くと概要が出て、押すと文書の中のその要素へ移ります。チップは名前だけなので、中身はその要素の部品を文書に置いて見せます(チップだけで部品のない要素は check が知らせます。部品・ゾーンは、文書のどこかの図に描かれていれば足ります。データの構成図が1つあれば全部の部品が描かれます)。引けない ID は check がエラーにします。`D-1`・`Q-1` のような「英大文字-数字」の ID は、`[[ ]]` を付けなくても、その文書にあればチップになります(囲み・表の中も同じ。カードの説明の文と同じ扱いです)。部品の ID やテーブル名は普通の語と区別できないので `[[ ]]` で書きます。

[[api]] の登録は [[E-2]]、テーブルは [[photos]]、列は [[photos.id]]、見るべき所は [[R-1]] です。決める前に Q-1 を見てください。

````markdown
[[api]] の登録は [[E-2]]、テーブルは [[photos]]、列は [[photos.id]]、見るべき所は [[R-1]] です。決める前に Q-1 を見てください。
````

## 文書だけで使える部品

### チェックリスト

読み手が押してチェックでき、文書ごとに覚えます(保存先を使えない埋め込みの枠では、開いている間だけ)。`[x]` の項目は、はじめからチェックした状態で出ます。

- [x] ステージングで動作を確かめる
- [ ] 本番に出す
- [ ] 30 分間エラー率を見る

````markdown
- [x] ステージングで動作を確かめる
- [ ] 本番に出す
- [ ] 30 分間エラー率を見る
````

### 囲み

`> [!種類]` の次の行から中身を書きます。種類は `IMPORTANT`(決めてほしいこと)・`WARNING`(注意)・`CAUTION`(危険)・`NOTE`(メモ)・`TIP`(ヒント)です。`> [!IMPORTANT] 戻す基準` のように種類の後ろに見出しを書くと、既定の見出しの代わりにそのまま出ます(決めてほしいことではない決まりや基準を目立たせるとき)。`IMPORTANT` は文書の中でいちばん強い囲みで、太い左の罫と色の地で出します(エスカレーションの基準など、読み落とすと困ることに使う)。アイコンは感嘆符で、未決事項(問い)の「?」は使いません。

> [!IMPORTANT]
> 原本を即時に消すか、30 日残すかを決めてください。

> [!IMPORTANT] 戻す基準
> 5xx の割合が 1% を超えたら、前の版に戻す。

> [!WARNING]
> 切り戻すと、この間に上げた写真は一覧から見えなくなります。

````markdown
> [!IMPORTANT]
> 原本を即時に消すか、30 日残すかを決めてください。

> [!IMPORTANT] 戻す基準
> 5xx の割合が 1% を超えたら、前の版に戻す。

> [!WARNING]
> 切り戻すと、この間に上げた写真は一覧から見えなくなります。
````

### 表

セルに記号を1つだけ書くと、色が付きます(`✓` `○` はあり、`✗` `×` はなし、`△` は一部、`—` `-` は当てはまらない)。権限(ロール × 操作)や、テストの網羅(観点 × ケース)の表を一目で読めます。当てはまらない所(拒否されて安全な所、対象外の所)は灰色の `—` にします(`✗` にすると、危ない所と同じ赤に見えます)。

| 操作 | 閲覧者 | 編集者 | 管理者 |
|---|---|---|---|
| 写真を見る | ✓ | ✓ | ✓ |
| 写真を消す | ✗ | △ | ✓ |
| 監査ログを見る | — | — | ✓ |

| 案 | 長所 | 短所 |
|---|---|---|
| 即時に消す | 実装が簡単 | 誤操作を戻せない |
| 30 日残す | ごみ箱を作れる | 保存の費用が増える |

セルの中のコードと識別子は語の途中では折れず、`_` `-` `.` `/` の後と、キャメルケースの切れ目でだけ折れます。

| 値 | 意味 | しきい値 |
|---|---|---|
| `ApproximateAgeOfOldestMessage` | いちばん古いメッセージの待ち時間 | 900 秒 |
| `authentication_error` | 認証の失敗 | 1% |

````markdown
| 操作 | 閲覧者 | 編集者 | 管理者 |
|---|---|---|---|
| 写真を見る | ✓ | ✓ | ✓ |
| 写真を消す | ✗ | △ | ✓ |
| 監査ログを見る | — | — | ✓ |
````

````markdown
| 案 | 長所 | 短所 |
|---|---|---|
| 即時に消す | 実装が簡単 | 誤操作を戻せない |
| 30 日残す | ごみ箱を作れる | 保存の費用が増える |
````

````markdown
| 値 | 意味 | しきい値 |
|---|---|---|
| `ApproximateAgeOfOldestMessage` | いちばん古いメッセージの待ち時間 | 900 秒 |
| `authentication_error` | 認証の失敗 | 1% |
````

セルに `済み`・`作業中`・`未着手`・`決定待ち` だけを書くと、色つきのピルになります(済みは緑、作業中は青、決定待ちは橙、未着手は灰色)。障害の再発防止策や対応の一覧を、担当・期限と並べて書きます。セルの中でも `[[ID]]` のチップが使えます。

| 対策 | 担当 | 期限 | 状態 |
|---|---|---|---|
| [[api]] の鍵の入れ替えを2段階にする | 山田 | 2026-12-20 | 作業中 |
| 署名の失敗をアラートにする | 佐藤 | 2026-12-15 | 済み |
| [[E-1]] の再試行の回数を決める | PM | 未定 | 決定待ち |
| 鍵の手順書を直す | 山田 | 2027-01-10 | 未着手 |

````markdown
| 対策 | 担当 | 期限 | 状態 |
|---|---|---|---|
| [[api]] の鍵の入れ替えを2段階にする | 山田 | 2026-12-20 | 作業中 |
| 署名の失敗をアラートにする | 佐藤 | 2026-12-15 | 済み |
| [[E-1]] の再試行の回数を決める | PM | 未定 | 決定待ち |
| 鍵の手順書を直す | 山田 | 2027-01-10 | 未着手 |
````

時刻のない段階の計画(移行の段階など)も表で書きます。段階ごとに、やること・次へ進む基準・戻し方を1行に並べると、どこで止めて戻すかが一目で読めます(時系列は時刻のある出来事の記録に使います)。

| 段階 | やること | 進む基準 | 戻し方 |
|---|---|---|---|
| 1. 二重書き | 新旧の両方に書く | 1週間、差分が0件 | 新への書き込みを止める |
| 2. 読み替え | 読む先を新に替える(1%→100%) | エラー率 0.1% 未満 | 読む先を旧に戻す |
| 3. 旧の停止 | 旧への書き込みを止める | 30日、旧を読む呼び出しが0件 | 旧への書き込みを再開する |

````markdown
| 段階 | やること | 進む基準 | 戻し方 |
|---|---|---|---|
| 1. 二重書き | 新旧の両方に書く | 1週間、差分が0件 | 新への書き込みを止める |
| 2. 読み替え | 読む先を新に替える(1%→100%) | エラー率 0.1% 未満 | 読む先を旧に戻す |
| 3. 旧の停止 | 旧への書き込みを止める | 30日、旧を読む呼び出しが0件 | 旧への書き込みを再開する |
````

### 時系列

`timeline` の囲みに「時刻 出来事」の行を書きます。時刻に空白を含むときは `|` で区切ります。出来事の中でも `[[ID]]` などが使えます。

```timeline
09:12 アップロードの失敗がふえ、アラートが鳴る
09:20 [[api]] の URL 発行が 500 を返していると特定
2026-12-09 09:41 | 署名の鍵を戻して復旧
```

````markdown
```timeline
09:12 アップロードの失敗がふえ、アラートが鳴る
09:20 [[api]] の URL 発行が 500 を返していると特定
2026-12-09 09:41 | 署名の鍵を戻して復旧
```
````

「時刻 | 段階 | 出来事」と3つに区切ると、真ん中が段階の札になります(検知・判断・対処・復旧など、名前は自由)。段階の始まりの行にだけ書き、続く行は札なしにします。

```timeline
09:12 | 検知 | アップロードの失敗がふえ、アラートが鳴る
09:20 | 判断 | [[api]] の URL 発行が 500 を返していると特定
09:24 鍵の入れ替えが原因とみて、戻すと決める
2026-12-09 09:41 | 復旧 | 署名の鍵を戻して復旧
```

````markdown
```timeline
09:12 | 検知 | アップロードの失敗がふえ、アラートが鳴る
09:20 | 判断 | [[api]] の URL 発行が 500 を返していると特定
09:24 鍵の入れ替えが原因とみて、戻すと決める
2026-12-09 09:41 | 復旧 | 署名の鍵を戻して復旧
```
````

### 時系列グラフ

`chart` の囲みの1行目に「時刻 | 系列 | 系列」の見出し、続けて「時刻 | 値 | 値」の行を書きます。`= 値 | ラベル` でしきい値の横線、`@ 時刻 | 出来事` で出来事の縦線を引きます(時刻は行の時刻でなくても、行の範囲の中なら前後の行の間に引きます)。障害の振り返りや負荷の推移で、線の動きと出来事の前後を読ませます。縦軸は1本(二軸にはしない)なので、単位の違う数は別のグラフにします。同じ単位の系列は、同じ増え方が同じ傾きに見えるよう1つの縦軸に描きます。桁が1つ違う系列(一番大きい系列の最大値がほかの系列の最大値の10倍以上。小さい系列の動きが線の太さほどにしか見えなくなる差)だけは、近い桁の系列ごとに小さなグラフへ自動で分かれて縦に並び(横軸はそろう)、しきい値は値の桁が合うグラフにだけ引かれます。系列は6つまで別の色で描き、7つ目からは同じ色の点線になります(破線は見込みの印。check が知らせます)。系列名の末尾に全系列で同じ括弧書き(`(万円)`・`(ms)` など)があれば、凡例から外して縦軸の上に1回だけ出します(分かれたときは、各グラフの見出しの最後に1回)。分かれたグラフには、それぞれ系列名と単位の見出しが付きます。縦軸は値の範囲に合わせ、0 からは始めません(小さな差も線の傾きで見えるように)。1列目が時刻・日付(`2026-01-05`・`2026/1/5`・`1月5日`・`12/3` など)なら、横軸は間隔どおりに描きます。マウスを乗せると、その時刻の値が出ます。

```chart
時刻 | エラー率(%) | 5xx の割合(%)
09:00 | 0.2 | 0.1
09:10 | 0.3 | 0.1
09:20 | 2.4 | 1.9
09:30 | 3.1 | 2.6
09:40 | 0.4 | 0.2
09:50 | 0.3 | 0.1
= 1 | しきい値 1%
@ 09:10 | 鍵を入れ替え
@ 09:40 | 鍵を戻す
```

````markdown
```chart
時刻 | エラー率(%) | 5xx の割合(%)
09:00 | 0.2 | 0.1
09:10 | 0.3 | 0.1
09:20 | 2.4 | 1.9
09:30 | 3.1 | 2.6
09:40 | 0.4 | 0.2
09:50 | 0.3 | 0.1
= 1 | しきい値 1%
@ 09:10 | 鍵を入れ替え
@ 09:40 | 鍵を戻す
```
````

桁が1つ違う系列(合計と、その1割に満たない費用)は、近い桁の系列ごとのグラフに分かれます。

```chart
月 | 合計(万円) | CloudWatch(万円) | NAT(万円)
2026-07 | 405 | 28 | 39
2026-08 | 421 | 29 | 41
2026-09 | 440 | 31 | 43
2026-10 | 458 | 32 | 44
2026-11 | 480 | 34 | 46
= 400 | 予算 400 万円
```

````markdown
```chart
月 | 合計(万円) | CloudWatch(万円) | NAT(万円)
2026-07 | 405 | 28 | 39
2026-08 | 421 | 29 | 41
2026-09 | 440 | 31 | 43
2026-10 | 458 | 32 | 44
2026-11 | 480 | 34 | 46
= 400 | 予算 400 万円
```
````

費用の内訳を合計と一緒に見せるときは、`chart` の後ろに `stacked` と書きます。系列を書いた順に下から積み上げ、一番上の縁を合計の線にします。縦軸は 0 から始め(面の高さで内訳の大きさを比べるため)、桁では分けません。凡例と吹き出しは面の重なりと同じ上からの順で、吹き出しには合計も出ます。しきい値は合計に対して引きます。空のセルは線を切らず 0 として積みます(切ると上の系列が宙に浮くため)。負の値・信頼区間の帯・見込みの系列(実績の最後の行を両方の列に書くので二重に積まれる)は積み上げでは描けないので、check が知らせます。

```chart stacked
月 | 計算(万円) | DB(万円) | NAT(万円) | S3(万円) | 開発環境(万円)
2026-07 | 374 | 167 | 104 | 84 | 70
2026-08 | 378 | 168 | 106 | 86 | 70
2026-09 | 378 | 169 | 108 | 87 | 70
2026-10 | 380 | 170 | 109 | 89 | 70
2026-11 | 380 | 170 | 110 | 90 | 70
= 900 | 予算 900万円
```

````markdown
```chart stacked
月 | 計算(万円) | DB(万円) | NAT(万円) | S3(万円) | 開発環境(万円)
2026-07 | 374 | 167 | 104 | 84 | 70
2026-08 | 378 | 168 | 106 | 86 | 70
2026-09 | 378 | 169 | 108 | 87 | 70
2026-10 | 380 | 170 | 109 | 89 | 70
2026-11 | 380 | 170 | 110 | 90 | 70
= 900 | 予算 900万円
```
````

しきい値の3つ目に系列名(単位の括弧書きは省ける)を書くと、グラフが分かれても、その系列のグラフに引きます(書かなければ値の桁の合うグラフに引くので、5xx のアラートの線が失敗率のグラフに付くことがあります)。出来事の縦線は分かれたすべてのグラフに引き、名前は一番上のグラフにだけ出します。

```chart
時刻 | 失敗率(%) | 5xx(件/分)
09:00 | 0.2 | 3
09:10 | 0.3 | 4
09:20 | 2.4 | 41
09:30 | 3.1 | 55
09:40 | 0.4 | 6
= 1 | 失敗率のしきい値 1% | 失敗率
= 20 | 5xx のアラート | 5xx
@ 09:10 | 鍵を入れ替え
```

````markdown
```chart
時刻 | 失敗率(%) | 5xx(件/分)
09:00 | 0.2 | 3
09:10 | 0.3 | 4
09:20 | 2.4 | 41
09:30 | 3.1 | 55
09:40 | 0.4 | 6
= 1 | 失敗率のしきい値 1% | 失敗率
= 20 | 5xx のアラート | 5xx
@ 09:10 | 鍵を入れ替え
```
````

`@ 開始..終了 | 文` で、時間の範囲に網をかけます(「最初の数日は目新しさで高く出るので除く」「障害の時間帯」など)。出来事と同じく、行の時刻の間にも置けます。網は分かれたすべてのグラフにかけ、文は一番上のグラフにだけ出します。

```chart
時刻 | 失敗率(%) | 5xx(件/分)
09:00 | 0.2 | 3
09:10 | 0.3 | 4
09:20 | 2.4 | 41
09:30 | 3.1 | 55
09:40 | 0.4 | 6
@ 09:12..09:35 | 障害の時間帯
@ 09:38 | 鍵を戻した
```

````markdown
```chart
時刻 | 失敗率(%) | 5xx(件/分)
09:00 | 0.2 | 3
09:10 | 0.3 | 4
09:20 | 2.4 | 41
09:30 | 3.1 | 55
09:40 | 0.4 | 6
@ 09:12..09:35 | 障害の時間帯
@ 09:38 | 鍵を戻した
```
````

値の後ろに `[下限..上限]` を書くと、その系列に信頼区間の帯が付きます(A/B の結果など、点だけでは差が誤差の内か読めないとき)。帯を書かない行・系列は線だけになります。

```chart
日 | A 案(分) | B 案(分)
1月1日 | 62 [60..64] | 63 [61..65]
1月4日 | 64 [62..66] | 66 [64..68]
1月7日 | 65 [63..67] | 68 [66..70]
1月10日 | 64 [62..66] | 69 [67..71]
1月14日 | 65 [63..67] | 69 [67..71]
@ 1月1日..1月4日 | 目新しさで高く出るので除く
= 66 | 目標 66分
```

````markdown
```chart
日 | A 案(分) | B 案(分)
1月1日 | 62 [60..64] | 63 [61..65]
1月4日 | 64 [62..66] | 66 [64..68]
1月7日 | 65 [63..67] | 68 [66..70]
1月10日 | 64 [62..66] | 69 [67..71]
1月14日 | 65 [63..67] | 69 [67..71]
@ 1月1日..1月4日 | 目新しさで高く出るので除く
= 66 | 目標 66分
```
````

値のないセルを空(か `-`)にすると、その点を描かずに線を切ります。系列名に `(見込み)` を付けた系列は破線で描き、印を外して同じ名前の系列があれば同じ色にします(単位の括弧書きの前後どちらに書いてもよい)。実績と見込みを1本の線の続きに見せるには、実績の列は見込みの所を空に、見込みの列は実績の最後の行から値を書きます。

```chart
月 | 売上(万円) | 売上(見込み)(万円)
2026-07 | 405 |
2026-08 | 421 |
2026-09 | 446 |
2026-10 | 452 | 452
2026-11 | | 470
2026-12 | | 495
= 460 | 目標 460 万円
@ 2026-10 | 今月
```

````markdown
```chart
月 | 売上(万円) | 売上(見込み)(万円)
2026-07 | 405 |
2026-08 | 421 |
2026-09 | 446 |
2026-10 | 452 | 452
2026-11 | | 470
2026-12 | | 495
= 460 | 目標 460 万円
@ 2026-10 | 今月
```
````

### トレース

`trace` の囲みに「区間 | 始まり | 長さ」の行を書きます。数は ms で、`90s`・`7min` のように単位を付けても書けます。表示は長さに合わせて ms・s・min にします(分単位の遅延が「420000ms」と並ばないように)。2文字の字下げで入れ子にし、遅い区間には4つ目に `slow` と書くと赤くなります。1つのリクエストのどこで時間を使っているかを見せます。

```trace
POST /photos | 0 | 420
  認証 | 2 | 12
  R2 にあるか確かめる | 16 | 28
  photos に INSERT | 46 | 360 | slow
  署名付き URL を作る | 408 | 9
```

````markdown
```trace
POST /photos | 0 | 420
  認証 | 2 | 12
  R2 にあるか確かめる | 16 | 28
  photos に INSERT | 46 | 360 | slow
  署名付き URL を作る | 408 | 9
```
````

```trace
夜間の集計ジョブ | 0 | 7min
  対象の抽出 | 0 | 850
  集計 | 1s | 6min | slow
  書き出し | 6.2min | 45s
```

````markdown
```trace
夜間の集計ジョブ | 0 | 7min
  対象の抽出 | 0 | 850
  集計 | 1s | 6min | slow
  書き出し | 6.2min | 45s
```
````

直す前と後のように2つのリクエストを比べるときは、1つの `trace` に字下げなしの根を2つ並べます。同じ時間の軸に載るので、速くなった分がそのまま棒の長さの違いで見えます(比較の左右に別々のトレースを置くと、目盛りが左右で違い、棒の長さを比べられません)。

```trace
直す前 GET /photos | 0 | 1800
  photos を1件ずつ読む | 4 | 1500 | slow
  JSON にする | 1510 | 280
直した後 GET /photos | 0 | 240
  photos を IN で1回 | 4 | 90
  JSON にする | 100 | 130
```

````markdown
```trace
直す前 GET /photos | 0 | 1800
  photos を1件ずつ読む | 4 | 1500 | slow
  JSON にする | 1510 | 280
直した後 GET /photos | 0 | 240
  photos を IN で1回 | 4 | 90
  JSON にする | 100 | 130
```
````

### 状態遷移図

`states` の囲みに「状態 -> 状態: きっかけ」の行を書きます。画面・ジョブ・データの状態のように、どの状態から何をするとどこへ行くかを見せます。

```states
待機 -> アップロード中: 写真を選ぶ
アップロード中 -> 登録済み: PUT が成功
アップロード中 -> 失敗: URL の期限切れ
失敗 -> 待機: やり直す
```

````markdown
```states
待機 -> アップロード中: 写真を選ぶ
アップロード中 -> 登録済み: PUT が成功
アップロード中 -> 失敗: URL の期限切れ
失敗 -> 待機: やり直す
```
````

### ファイルツリー

`tree` の囲みに、2文字の字下げで入れ子にしたパスを書きます。フォルダは名前を `/` で終えます。名前の後ろに `+`(新規)・`~`(変更)・`-`(削除)と説明を添えられます。実装レビューで触った所や、設計でどこに何を置くかを見せます。

```tree
api/src/
  routes/
    photos.ts ~ URL 発行と登録に分けた
    upload.ts - 直接受け取る旧 API
  lib/
    sign.ts + 署名付き URL を作る
```

````markdown
```tree
api/src/
  routes/
    photos.ts ~ URL 発行と登録に分けた
    upload.ts - 直接受け取る旧 API
  lib/
    sign.ts + 署名付き URL を作る
```
````

### 数値

`stats` の囲みに「値 | 説明 | 補足 | 良し悪し」の行を書きます。良し悪しは `good` / `bad` / `warn` で、数字の色になります(書かなければふつうの色)。しきい値・目標・計測の結果のように、判断の決め手になる数を大きく見せます。

```stats
0.4% | エラー率 | しきい値 1% | good
1.8s | p95 の応答時間 | 目標 1s を超えた | bad
12万件 | 作り直す写真 | 一覧を開いたとき | warn
```

````markdown
```stats
0.4% | エラー率 | しきい値 1% | good
1.8s | p95 の応答時間 | 目標 1s を超えた | bad
12万件 | 作り直す写真 | 一覧を開いたとき | warn
```
````

### 左右の比較

`compare` の後ろに左右の見出しを `|` で区切って書き、中身を `---` の行で左右に分けます。中身は Markdown です。変更前と変更後、案 A と案 B のように、同じ観点の2つを並べます。左右の項目(箇条書きの項目か、空行で区切った塊)の数が同じなら、同じ順の項目を同じ行に並べ、行の高さをそろえます。

```compare 変更前 | 変更後
- Worker が写真を受け取って R2 に書く
- 10MB を超えると落ちる
---
- 画面が署名付き URL で R2 に直接送る
- Worker は中身を通さない
```

````markdown
```compare 変更前 | 変更後
- Worker が写真を受け取って R2 に書く
- 10MB を超えると落ちる
---
- 画面が署名付き URL で R2 に直接送る
- Worker は中身を通さない
```
````

左右には、`trace`・`chart`・`stats`・`states`・`tree`・`timeline`・コードの囲みも置けます。そのときは比較の外側を4つの `` ` `` で囲みます(中の囲みの ``` で比較が閉じないように)。左右の文と部品の数が同じなら、文は文、部品は部品で同じ行に並びます。本文の列が狭いときは上下に積みます。構成図・ER図・要素のカード・一覧・差分は、片側の幅では読めないので比較の外に置きます。

````compare 変更前 | 変更後
写真を1件ずつ読む

```ts
for (const id of ids)
  list.push(await db.photo(id))
```

```stats
1.8s | p95 | 20件のとき | bad
```
---
まとめて1回で読む

```ts
const list = await db.photos(ids)
```

```stats
0.24s | p95 | 20件のとき | good
```
````

`````markdown
````compare 変更前 | 変更後
写真を1件ずつ読む

```ts
for (const id of ids)
  list.push(await db.photo(id))
```

```stats
1.8s | p95 | 20件のとき | bad
```
---
まとめて1回で読む

```ts
const list = await db.photos(ids)
```

```stats
0.24s | p95 | 20件のとき | good
```
````
`````

## 要素の部品

囲みの1行目に `devview` と ID を書くと、ID の種類に合った部品が出ます。

### API

API ごとのカードに、説明・受け取る項目・返す項目・エラー・キャッシュをすべて出します。処理がたどる部品(`calls`)は、カードの下に部品の名前のチップを矢印でつないだ1行の流れで出し、矢印に各手順のラベル(`label`)を添えます。前の行き先から出ない手順(API が2つの部品を順に呼ぶなど)は、区切りを入れて呼ぶ側のチップから始め直します。1行で出すのは、次のどちらかのときです。

- 経路が、同じ文書に描いた手順図に含まれ、その手順図がこの API を指している(呼ぶ側 → 呼ばれる側の線がその順にフローの手順に出てきて、当たった手順のラベルか説明に API のパス・手続き名・ID が出てくるか、ストーリーがその手順図と API の両方を参照している)。同じ部品・同じ線の図を続けて描かず、1行の流れの横に「F-1 と同じ経路」のようにその手順図へのリンクを添えます。部品の並びが同じでも、手順図がこの API を指していなければ出しません(同じキューを別の用事で通る手順図に「同じ経路」と出ないように)。
- 部品が3つ以下の一本道(例: Web → API → DB)。

どちらでもない経路(部品が4つ以上か途中で分かれ、手順図にもない)は、フローと同じ手順図で、構成図の上の通る線に番号とラベルを付けて見せます(再生もできます)。

```devview E-1 E-2 E-3
```

tRPC・GraphQL・gRPC のような手続き名で呼ぶ API は、`method` に `query`(読む)・`mutation`(変える)・`subscription`(購読)・`rpc`(そのほか)を、`path` に手続き名(例: `photo.rename`)を書きます。カードではメソッドの札にその値を、パスの所に手続き名を出します。エラーは `status`(HTTP の数字)と `code`(エラーの名前)のどちらかを書けばよく、数字のないエラーは名前を赤い列に出します。

```devview E-9
```

````markdown
```devview E-1 E-2 E-3
```
````

````markdown
```devview E-9
```
````

### イベント

サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は、`method` を `event` にします。`path` にトピック、`component` に発行するサービス、`consumers` に受けるサービス、`key` に順序のキー、`fields` にペイロードを書きます。カードは「発行 API → photo.uploaded → 受ける サムネイル」と、発行する側からトピックを通って受ける側へ読め、キーとペイロードの表が続きます。`subscription` で書くと、ペイロードが「返す」に入り、発行する側が購読しているように読めるので、check が `event` に促します。

```devview E-12
```

````markdown
```devview E-12
```
````

```json
{ "id": "E-12", "method": "event", "path": "photo.uploaded", "component": "api", "consumers": ["thumbs"], "key": "photo_id", "change": "new",
  "summary": "写真を登録した。サムネイルを作らせる。",
  "fields": [{ "name": "photo_id", "type": "string", "required": true }, { "name": "owner_id", "type": "string", "required": true }] }
```

### エラーのヘッダ・すべてのメソッド

エラーのときだけ返すヘッダ(429 の `Retry-After` など)は、エラーの `headers` に項目と同じ書き方で書きます。エラーの下に返す項目と同じ表で出ます。足した・消したエラーは `change` を書くと、項目と同じくピルが付き、消したエラーは数字と名前に取り消し線が引かれます。公開 API のすべてのように、どのメソッドでも受ける API は `method` を `ANY`(`*` でも同じ)にします。

```devview E-11
```

````markdown
```devview E-11
```
````

```json
{ "id": "E-11", "method": "ANY", "path": "/v1/*", "change": "modified",
  "errors": [
    { "status": "429", "code": "rate_limited", "desc": "上限を超えた", "change": "new",
      "headers": [{ "name": "Retry-After", "type": "integer", "required": true, "desc": "再試行まで待つ秒数" }] },
    { "status": "503", "code": "maintenance", "desc": "メンテナンス中", "change": "removed" }
  ] }
```

文の中の API のチップ(`[[E-10]]` など)に指を置くと、受け取る項目と返す項目が、カードと同じ変更の区分(新規・削除のピル、削除の取り消し線、改名と型の変更の「前 → 今」)つきで出ます(区分なしで並べると、消した項目が今もあるように読めるため)。

### API の変更前と変更後

版を上げた API は、削除と新規の2枚に分けず、変更(`modified`)の1枚に書きます。前のメソッドやパスは `before`(変わった方だけ)に書くと、見出しに「POST /v1/charges → POST /v2/payments」と前の方が取り消し線で出ます。項目も、テーブルの列と同じく、変わった属性の前の値を `before` に、前の名前を `renamedFrom` に書きます。表では前の型が取り消し線で今の型と並び(`string → integer`)、改名は1行の「source → payment_method」で出ます。null を返す項目は `null: true` で型の横に「null」と出ます。

```devview E-10
```

````markdown
```devview E-10
```
````

```json
{ "id": "E-10", "method": "POST", "path": "/v2/payments", "before": { "path": "/v1/charges" }, "change": "modified",
  "request": [
    { "name": "amount", "type": "integer", "change": "modified", "before": { "type": "string" } },
    { "name": "payment_method", "renamedFrom": "source", "type": "string", "change": "modified" }
  ],
  "response": { "status": "201", "fields": [{ "name": "captured_at", "type": "string", "null": true, "change": "modified", "before": { "null": false } }] } }
```

変更の項目に `before` も `renamedFrom` もないとき、削除と新規の項目の対の説明に「改名」などの言葉があるときは、`check` が書き方を知らせます。

### テーブル・バケット

```devview photos uploads
```

テーブルのカードの見出しには、置き場所(`store` に書いた部品)の種類のアイコンと名前が出ます(BigQuery の raw・clean・mart のように、同じ種類の置き場所が並ぶときに、どこのテーブルか分かります)。列は名前・型・札・説明の順に並び、同じ文書のカードどうしで列の始まりがそろいます。列の説明(`desc`)は常に出ます。

テーブル自体の説明は `desc`、保持期限は `retention`(文字列)に書くと、見出しの下に出ます。テーブルの説明・保持期限・列の説明・バケットの決まりの文でも、`[[ID]]` はチップになります。列の `key` には `PK`(主キー)・`UQ`(一意)・`IDX`(1列だけの索引)に加えて、`PART`(パーティションのキー)と `CLUSTER`(クラスタのキー)を書けます(`IDX` で代用しません)。どれも札で出て、指を置くと意味が出ます。`PART`・`CLUSTER` の列は、見出しの下に同じ札で1行にまとめても出ます(クラスタは列の並びの順に矢印でつなぎます)。複合主キーは、組になる列それぞれに `"key": "PK"` を付けます。札は「PK 複合」になり、指を置くと組になる列が出ます(ER 図では「PK(複合)」)。複合主キーの1列は単独では一意でないので、外部キーでも1対1ではなく1対多の線で描きます。

```json
{ "store": "db", "name": "audit_logs", "desc": "テナントの中の操作の記録。1行が1回の操作。", "retention": "400日(日ごとのパーティションを消す)",
  "columns": [
    { "name": "tenant_id", "type": "TEXT", "key": "CLUSTER", "ref": "tenants.id" },
    { "name": "created_at", "type": "TEXT", "key": "PART", "desc": "UTC。日ごとのパーティションのキー。" }
  ] }
{ "store": "db", "name": "product_tags",
  "columns": [
    { "name": "product_id", "type": "TEXT", "key": "PK", "ref": "products.id" },
    { "name": "tag_id", "type": "TEXT", "key": "PK", "ref": "tags.id" }
  ] }
```

```devview audit_logs
```

```devview product_tags
```

````markdown
```devview photos uploads
```
````

````markdown
```devview audit_logs
```

```devview product_tags
```
````

### 索引

複合索引は、列ごとの `IDX` ではなく、テーブルの `indexes` に1つの索引として書きます(列ごとの札だと、単独の索引がいくつもあるように見えるため)。`columns` に列名を索引の順に並べ、降順は `"created_at DESC"` と書きます。一意の索引は `unique: true` です。カードでは見出しの下に、ER 図では箱の見出しの下に、索引1つが1行で「IDX member_id, last_seen_at DESC」のように出ます(一意なら `UQ`)。足した・消した索引は `change` を書くとピルが付き、消した索引は取り消し線で出ます。列の並びを変えた索引は `change: "modified"` と `before: { "columns": [...] }` で、カードに前の並びが取り消し線で並びます。名前(`name`)はカードに出て、ER 図では指を置くと出ます。

```devview sessions
```

```devview sessions members
```

```json
{ "store": "db", "name": "sessions", "change": "modified", "retention": "最後に使ってから30日([[api]] が毎晩消す)",
  "columns": [{ "name": "id", "type": "TEXT", "key": "PK" }, { "name": "member_id", "type": "TEXT", "ref": "members.id" }, { "name": "last_seen_at", "type": "TEXT" }],
  "indexes": [
    { "name": "sessions_member_seen", "columns": ["member_id", "last_seen_at DESC"], "change": "new" },
    { "name": "sessions_member", "columns": ["member_id"], "change": "removed" },
    { "name": "sessions_id_member", "columns": ["id", "member_id"], "unique": true }
  ] }
```

````markdown
```devview sessions
```

```devview sessions members
```
````

### ER図

`devview` の後ろに外部キーでつながったテーブルを2つ以上書くと、ER 図になります(テーブル1つならテーブルの部品)。すべてのテーブルの ER 図は `devview tables` と書きます。データの列に、外部キーの参照先(`ref`: `テーブル名.列名`)と NULL を許すか(`null`)を書くと線を引きます。線の端の印と「1」「N」「0..1」で何対何かを読めます(外部キーの列が `UQ` か、その列だけの一意の索引(`indexes`)があれば1対1)。列の変わったテーブルは箱が変更前と変更後の左右に分かれるので(下の「ER図の変更前と変更後」)、マイグレーションのレビューにも使えます。列の説明(`desc`)は、テーブルのカードと同じく、指を置かなくても列の下に小さく常に出ます(長い説明は箱の中で折り返し、箱が縦に伸びます)。箱の見出しには置き場所の部品の名前が小さく出て、テーブルの説明(`desc`)と保持期限(`retention`)は見出しの下に出ます。

```devview photos users
```

テーブルが多くても読めるように、テーブルは列の幅に入るだけ横にも並び(横に並ばない広いテーブルは上下に積みます)、線は参照される列の行と外部キーの列の行を、両端のテーブルの近い辺どうしで直交の線で短く結びます。1つのテーブルに入る線は列の行ごとに分かれます。テーブルに指を置くと、そのテーブルの線とつながる相手だけが強調されます。図は構成図と同じく、ボタンか Ctrl/⌘ + ホイール(ピンチ)で拡大縮小し、ドラッグで動かせます。次は EC(マルチテナントの SaaS)の15個のテーブルです。1対多・1対1(`payments.order_id` は `UQ`、`member_profiles.member_id` は主キー)・多対多の中間テーブル(`product_tags`)・自己参照(`categories.parent_id`、`members.invited_by`)・同じテーブルへの複数の外部キー(`orders` の届け先と請求先)を含みます。

```devview plans tenants members member_profiles addresses stores categories products tags product_tags orders order_items payments shipments audit_logs
```

````markdown
```devview tables
```
````

````markdown
```devview plans tenants members member_profiles addresses stores categories products tags product_tags orders order_items payments shipments audit_logs
```
````

### ER図の変更前と変更後

列に変更のあるテーブル(列に `change` があるもの)は、どの ER 図でも箱が左右に分かれ、「変更前」「変更後」の見出しが付きます。書き方を変える必要はありません。箱の左が変更前、右が変更後の列の定義で、ファイルの差分の左右表示と同じ読み方です。同じ列は同じ行に並び、追加した列は右だけに緑で、削除した列は左だけに赤で出て、反対側は空き行になります。変更した列(`change: "modified"`)は両側に並び、反対側にない語だけが濃く強調されます(索引を足したなら `IDX` だけ、型を変えたなら型だけ)。変更前の値は、列の `before` に変わった属性だけを書きます(例: `"before": { "type": "REAL", "null": true }`)。変わっていないテーブルはふつうの箱のままです。テーブルごと新規・削除したテーブルは、片側が丸ごと空になるので左右に分けず、1つの箱の見出しにピルが付きます(新規は緑、削除は赤の点線の縁)。列の説明は、今の定義の側(変更後。削除する列は変更前)の列名の下に1度だけ出ます。参照先を変えた外部キーは、前の線を赤の点線、今の線を緑で引きます。関係をたどりながら、変わったテーブルだけを読み比べられます。マイグレーションのレビューに使います。

```devview orders addresses members payments audit_logs tenants
```

````markdown
```devview orders addresses members payments audit_logs tenants
```
````

### 列の名前の変更

列の名前を変えたときは、`name` に今の名前、`renamedFrom` に前の名前を書き、`change` を `modified` にします(例: `{ "name": "label", "renamedFrom": "name", "change": "modified" }`)。ER 図の左右に分けた箱では、変更前の側に前の名前、変更後の側に今の名前が同じ行に並び、名前が濃く強調されます(名前に指を置くと「名前を変更: 前 → 今」と出ます)。テーブルの部品では、今の名前の横に前の名前が打ち消し線で添えられます。型などほかの属性も変えたなら、`before` に書きます(`before` の `name` は使わず、`renamedFrom` に書きます)。

```devview tags product_tags
```

````markdown
```devview tags product_tags
```
````

### ストーリーとフロー

ストーリーとフローは同じ部品です。上に誰が・何をしたいか・なぜと受け入れ条件、下に手順図を出します。手順図は、その手順に出てくる部品(と、それを囲むゾーン)だけの構成図と、その下の再生の操作です。構成図では、フローがたどる線に、接続のラベルの代わりに手順の番号とラベル(「① 招待を受け入れる」)が付き、再生しなくても何をするかが読めます。同じ線を通る手順が複数あれば、手順ごとに1行ずつ、番号順に縦に積みます(1行に並べると1つの文に読めるため)。ラベルは部品やほかのラベルに重ならない場所に置き、省略しません。描く線は手順が通る線だけで、流れに出てこない接続の線は描きません。手順は、その手順の向きの線に載ります(戻りの手順は戻る向きの線に載り、矢じりは白抜きです)。構成図に線のない手順は、その手順の線を足して描きます。送り手と受け手が同じ部品の手順(自分自身への手順)は、その部品の箱の中に、ループの矢印と番号とラベルの行で出ます。図の下の再生ボタンを押すと、手順が1つずつ順に光り、線の上をやりとりの向きに点が流れます(返す手順は戻る向き)。再生中は、光っている手順のラベルの行と線(自分自身への手順はその部品)のそばに吹き出しで、その手順と説明(データの `say`)が出て、図の動きと一緒に読めます。吹き出しは光っている線とラベルを隠しません。説明の長い手順は長めに見せます。下のバーは手順ごとに区切られ(区切りの数は手順の数と同じ。分岐は1つと数えます)、時間とともに伸びて区切りを越えると次の手順に変わります。区切りの間を押すとその手順に移ります。前へ・次へ・速さでも動かせ、スペースで再生/停止、←→で1手順ずつ進みます。再生する前のバーの右には手順の数(「5手順」)、再生中はいまの手順の番号(「2 / 5」)が出ます。いまの手順が画面の外(図が背が高いときや、続きの手順図)や図の枠の外にあるときは、その手順のラベルと吹き出しが見える所まで本文と図が滑らかに送られます(見えていれば動きません。動きを減らす設定では瞬時に送ります)。ストーリーの ID ならそのフローをすべて、フローの ID ならそのフローの手順図だけを描きます(ストーリーの見出しは付けません)。文書のほかの場所にフローの ID で置いた手順図は、ストーリーの部品では描き直さず、そこへのチップにします。

```devview US-1
```

```devview F-1
```

見落とすと困る手順には `must: true` を付けます。図の線のその手順のラベルに印(⚠)が付いて色が変わり、同じ箱のすぐ下に説明(`say`)が要点の文の行で続くので、再生しなくても図の中で読めます(本文に書き写す必要はありません。図の下に手順や注意の一覧は出しません。再生中の吹き出しには、図にある要点の文を繰り返しません)。

どれか1つだけが起きる手順(分岐)は、枝の手順に条件 `when` を付けて続けて書きます(枝は2つ以上、同じ部品から)。枝は同じ番号に a・b を付けた手順(⑤a・⑤b)になり、線のラベルの番号の後ろに条件の札(黒地)が付きます。再生では分岐を1つの場面として、枝を同時に光らせ、線の上の点を枝ごとに交互に流し、吹き出しに枝を条件つきで並べます(順に光らせると、両方が起きるように読めるため)。手順の数(「5手順」)とバーの区切りは、分岐を1つと数えます。

```devview F-8
```

```json
{
  "steps": [
    { "from": "api", "to": "db", "label": "INSERT", "when": "期限内なら" },
    { "from": "api", "to": "files", "label": "送られた写真を消す", "when": "切れていたら" }
  ]
}
```

手順が多い流れ(8手順以上)は、続きの手順図に区切って縦に並べて描かれます。1枚に6手順ほどずつで、番号は通しで振り、それぞれの図の上に「①〜⑥」のようにどの手順の図かが出ます。1枚に全部を描くと、同じ組の行き来や戻りの線とラベルが図のあちこちに散って順番を追えないためです。再生の操作は最後の図の下に1つで、続きの図のどの手順にも進めます(進めた手順が画面の外なら、そこまで送ります)。区切り方は手順の数で自動で決まり、書き方は短い流れと同じです。

```devview F-9
```

````markdown
```devview F-9
```
````

````markdown
```devview US-1
```
````

````markdown
```devview F-1
```
````

### 影響

きっかけと起きることを左に、判断の材料を右に1文ずつ出します。元に戻せるか(`reversible`: `yes` / `partial` / `no` と、理由の `reversibleWhy`)・費用や負荷(`cost`)・範囲(`scope`)は、「取り消しても元に戻せない。〜」のように問いの答えの文で読めます。戻せない・一部しか戻せないものは、カードの縁と札を赤くして目立たせます。費用・負荷が増えるものは見出しの札で知らせますが、取り消せば戻せるなら縁は赤くしません(I-1 は戻せて費用が増える影響、I-2 は戻せない影響です)。

```devview I-1 I-2
```

````markdown
```devview I-1 I-2
```
````

### 実装レビューの見るべき所

```devview R-2
```

````markdown
```devview R-2
```
````

### 判断・未決事項

判断は、何を選んだか・なぜ・見送った案・対象を出します。未決事項は、決めてほしいことと対象に加え、`options`(案ごとの `title`・`pros`・`cons`)を書くと案を並べて比べられ、`recommend`(推す案の番号)を書くとその案に印が付きます。`reason`(推す理由)は推す案の中に、長所・短所の下に出ます。`owner`(決める人・役割)と `due`(期限)は、問いのすぐ下に人と時計のアイコンで出ます。本文に「PM が 12/20 までに」と散らして書かずに、ここに書きます。

文書の冒頭など、見出しより前に置いた未決事項の部品は、右の目次の「決めてほしいこと」から辿れます(書き方を変える必要はありません)。見出しの下に置いた部品は、その見出しから辿ります。

```devview D-1 Q-1
```

````markdown
```devview D-1 Q-1
```
````

```json
{ "id": "Q-1", "target": "US-1", "text": "HEIC も受け付けるか。", "owner": "PM", "due": "2026-12-20",
  "options": [
    { "title": "受け付けて、サーバーで JPEG に変える", "pros": "iPhone の写真をそのまま上げられる", "cons": "変換の処理と費用が増える" },
    { "title": "受け付けない(JPEG・PNG だけ)", "pros": "今の処理のままで済む", "cons": "iPhone の利用者は書き出し直しが要る" }
  ],
  "recommend": 1, "reason": "iPhone の利用者が多く、書き出し直しの手間で投稿をやめる人を減らしたいため。" }
```

決めてもらう案は `options` に書きます。3つ以上の観点で並べて比べる一覧は表、2つの状態を左右に見せるのは左右の比較(`compare`)にします。

## 一覧

`devview` の後ろに種類の名前を1つだけ書くと、データにあるその種類の要素を、埋め込んだときと同じ部品で全部並べます。種類は `api` / `stories` / `data` / `impacts` / `decisions` / `questions` / `review` です。

```devview review
```

実装レビューのデータ(`review.items`)があると、文書の題の直下に、照合の件数(設計どおり・設計と違う・未実装)の要約が自動で出ます。設計と違う・未実装があれば枠ごと赤くなり、件数を押すとこの一覧の中のその状態の最初の項目へ移り、右の目次もこの一覧の節になります。冒頭の文と照合の結果が食い違っても、読み始めに気づけます。

一覧は、設計と違う・未実装を先に、理由とコードつきの行で並べます。設計どおりでも `note` に確かめた根拠(「注文500件の利用者で p95 0.38秒」のような測った値)を書いたものは、その後ろに同じ形の行で出ます。根拠のない設計どおりは名前のチップだけにまとめます。要素のチップに指を置くと、照合の結果と根拠もその要素の概要の下に出ます。ストーリーの受け入れ条件は、確かめたかどうかに関わらず、チェックの印ではなくただの点で並びます(確かめた結果は照合で読みます)。

```devview data
```

````markdown
```devview review
```
````

````markdown
```devview data
```
````

## 前提

データの前提(`assumptions`)は、ふつうは文書の終わりに「前提」として出ます。`devview assumptions` を置くと、終わりではなくその所に出ます。「Node 22 が要る」のように手順より前に読んでほしい前提は、その手順の前に置きます(1つの文書に1つだけ)。

```devview assumptions
```

````markdown
```devview assumptions
```
````

## 構成図

`devview` の後ろに部品(またはゾーン)の ID を書くと、構成図になり、書いた部品を強調します。全体の構成図は `devview components` と書きます。部品と API など種類の違う ID を並べても、部品は1枚の構成図に、ほかはその種類の部品にまとめて出します(書き手は部品を選びません)。役割(データの `desc`)のある部品は名前に青い点線の下線が付き(指を置くと形が「?」に変わります)、指を置くかキーボードで選ぶと、その箱のそばに吹き出しで役割が出ます(図の箱には名前と技術だけを入れ、線と部品を読みやすく保つため)。図の配置は枠に合わせて選びます。本文の列では等倍のまま列の幅に入るよう縦にも並べ、「大きく見る」で開くと横に広げます。図は最初から縮めず、枠の真ん中に置きます。

```devview api files
```

部品の ID だけを書いても、その部品を強調した構成図になります。

```devview web
```

````markdown
```devview api files
```
````

````markdown
```devview web
```
````

### 新規・変更・削除の部品

部品とつながりに `change` を書くと、構成図で見分けられます。新規の部品は緑の縁と「新規」、変更は橙の縁と「変更」、削除は赤い破線の縁と灰色の地と「削除」のピルが付きます。札は箱の内側の角に置きます。削除した部品に `replacedBy` を書くと、箱に「→ 〇〇 に置き換え」の行が付き、押すと置き換え先の部品へ移ります。使っている区分だけの色の凡例が、図の左下に出ます。つながりは削除だけが赤い細かい破線(ラベルに取り消し線)で、新規・変更のつながりは見た目が変わりません(つなぐ部品の `change` で示します)。非同期(`async`)のつながりは長い破線です。同じ形の部品がいくつもあるときは、1つの部品に `count` を書くと、名前に「×5」が付いた1つの箱になります。

```devview
{
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React"},
    {"id": "api", "name": "API", "kind": "worker", "tech": "Workers", "change": "modified"},
    {"id": "idp", "name": "認証", "kind": "idp", "service": "azure/entra-id", "change": "new"},
    {"id": "old", "name": "旧認証", "kind": "worker", "tech": "Express", "change": "removed", "replacedBy": "idp"},
    {"id": "jobs", "name": "業務システム", "kind": "external", "count": 5},
    {"id": "bus", "name": "イベント", "kind": "stream", "tech": "Kafka"}
  ],
  "connections": [
    {"from": "web", "to": "api", "label": "呼ぶ"},
    {"from": "api", "to": "old", "label": "セッション", "change": "removed"},
    {"from": "web", "to": "idp", "label": "ログイン", "change": "new"},
    {"from": "api", "to": "bus", "label": "出来事を流す", "async": true},
    {"from": "bus", "to": "jobs", "label": "配る", "async": true}
  ]
}
```

````markdown
```devview
{
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React"},
    {"id": "api", "name": "API", "kind": "worker", "tech": "Workers", "change": "modified"},
    {"id": "idp", "name": "認証", "kind": "idp", "service": "azure/entra-id", "change": "new"},
    {"id": "old", "name": "旧認証", "kind": "worker", "tech": "Express", "change": "removed", "replacedBy": "idp"},
    {"id": "jobs", "name": "業務システム", "kind": "external", "count": 5},
    {"id": "bus", "name": "イベント", "kind": "stream", "tech": "Kafka"}
  ],
  "connections": [
    {"from": "web", "to": "api", "label": "呼ぶ"},
    {"from": "api", "to": "old", "label": "セッション", "change": "removed"},
    {"from": "web", "to": "idp", "label": "ログイン", "change": "new"},
    {"from": "api", "to": "bus", "label": "出来事を流す", "async": true},
    {"from": "bus", "to": "jobs", "label": "配る", "async": true}
  ]
}
```
````

### 障害の起きた部品

障害の振り返りでは、部品に `status` を書くと、構成図で正常な部品と見分けられます。`"down"`(障害: 止まった・失敗した)は箱に赤い太い縁と右下の角に「障害」の札、`"degraded"`(劣化: 遅い・一部失敗)は黄色い縁と「劣化」の札が付きます。新規・変更・削除の `change` とは別の印なので、両方付けられます(下の CACHE は変更かつ劣化)。図の左下に、使っている状態だけの凡例(障害・劣化)が出るので、色の意味を本文で説明しなくて済みます。

```devview
{
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React"},
    {"id": "api", "name": "API", "kind": "worker", "tech": "Workers"},
    {"id": "db", "name": "DB", "kind": "postgres", "tech": "PostgreSQL", "status": "down", "desc": "接続の上限に達し、新しい接続を断った。"},
    {"id": "cache", "name": "CACHE", "kind": "cache", "tech": "KV", "status": "degraded", "change": "modified", "desc": "DB に読みに行く分が増え、応答が遅れた。"}
  ],
  "connections": [
    {"from": "web", "to": "api", "label": "呼ぶ"},
    {"from": "api", "to": "db", "label": "読み書き"},
    {"from": "api", "to": "cache", "label": "読む"}
  ]
}
```

````markdown
```devview
{
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React"},
    {"id": "api", "name": "API", "kind": "worker", "tech": "Workers"},
    {"id": "db", "name": "DB", "kind": "postgres", "tech": "PostgreSQL", "status": "down", "desc": "接続の上限に達し、新しい接続を断った。"},
    {"id": "cache", "name": "CACHE", "kind": "cache", "tech": "KV", "status": "degraded", "change": "modified", "desc": "DB に読みに行く分が増え、応答が遅れた。"}
  ],
  "connections": [
    {"from": "web", "to": "api", "label": "呼ぶ"},
    {"from": "api", "to": "db", "label": "読み書き"},
    {"from": "api", "to": "cache", "label": "読む"}
  ]
}
```
````

### インフラ構成図(クラウドのサービス)

構成図はインフラ構成図にも使えます。部品の `service` に「クラウド/サービス」を書くと、箱の左上にクラウドの札が付き、`tech` を書かなければサービス名が出ます(上の図の部品は `cloudflare/workers`・`cloudflare/r2` など)。Google Cloud・AWS・Azure・Cloudflare を同じ書き方で混ぜられます。

ゾーンには `provider`(そのクラウドのアカウントやプロジェクト)と `in`(外側のゾーン)を書けます。`in` で、クラウド > リージョン > VPC のように入れ子にします。同じクラウドのゾーンの中の部品には、札を繰り返しません。ゾーンの `service` には VPC・リージョン・サブネットなどの種類(`gcp/vpc`・`aws/region` など)を書けます。

```json
{ "id": "gcp", "name": "prod-project", "provider": "gcp" },
{ "id": "tokyo", "name": "asia-northeast1", "in": "gcp" },
{ "id": "vpc", "name": "VPC(非公開)", "in": "tokyo", "service": "gcp/vpc" },
{ "id": "api", "name": "API", "kind": "worker", "service": "gcp/cloud-run", "zone": "vpc" }
```

`devview icons` を一度実行すると、AWS・Google Cloud の公式アイコンを各社の配布元から取得し、利用者のマシン(`~/.cache/devview/icons`)に置きます。Azure は配布ページで規約への同意を求めるので、利用者本人が規約を読んで同意したときだけ、`devview icons --accept azure`(端末で実行したときは y/N の問いに y)で取得します。そのあとは `service` を書くだけで、部品の箱は種類のアイコンの代わりにそのサービスの公式アイコンで、ゾーンは見出しの名前の前に VPC・リージョン・アカウントの公式アイコン付きで描かれます(`provider` だけのゾーンはアカウント・プロジェクト・サブスクリプションのアイコン)。publish・serve は、キャッシュにあるもののうち、その文書で使ったものだけを HTML に埋め込みます。取得していないとき、対応表にないサービス、Cloudflare は、今までどおり自前のアイコンと札で描きます。部品に `icon` を書いたときは、そちらを優先します。

| 提供元 | 図での利用 | 同梱・再配布 | devview の扱い | 根拠 |
| --- | --- | --- | --- | --- |
| AWS Architecture Icons | 顧客・パートナーがアーキテクチャ図に使える | 書かれていない(サイト規約は個人的な閲覧に限る) | 同梱しない。`devview icons` で取得(配布ページに同意の画面はない) | [アイコン](https://aws.amazon.com/architecture/icons/)・[サイト規約](https://aws.amazon.com/terms/) |
| Google Cloud の製品アイコン | 図や技術文書に使える | 書かれていない | 同梱しない。`devview icons` で取得(同意の画面はない。Cookie の同意だけ) | [アイコン](https://cloud.google.com/icons) |
| Azure architecture icons | 図・研修資料・ドキュメントに使える | その用途に限る(ツールへの同梱は含まれない) | 同梱しない。配布ページで「I agree to the above terms」へのチェックを求めるので、利用者が同意したときだけ `devview icons --accept azure` で取得 | [アイコン](https://learn.microsoft.com/en-us/azure/architecture/icons/) |
| Cloudflare の製品アイコン | 図向けに配っていない。ロゴの利用は書面の許可が要る | ドキュメントの CC BY 4.0 はロゴ・商標を含まない | 取得しない(自前のアイコンと札) | [商標の規約](https://www.cloudflare.com/trademark/)・[ドキュメントのライセンス](https://github.com/cloudflare/cloudflare-docs#license-and-legal-notices) |
| Iconify の logos・npm の aws-icons など | 集約した第三者が CC0・MIT としている | 権利者の許諾ではない | 使わない | [Iconify logos](https://icon-sets.iconify.design/logos/) |

同梱してよいと規約で明らかなものはなかったため、devview は公式アイコンを1つも同梱しません。取得は利用者の操作で行い、インストール(`scripts/install.sh`)では自動で取得しません。エージェントは `--accept` を自分で付けず、同意するかは利用者に任せます。部品に自分で入手した画像を使うときは、`icon` にデータの JSON からの相対パスを書きます。

データの部品とは別の構成図を1枚だけ見せたいときは、`devview` の中に、zones・components・connections の JSON をその場で書きます(データに書いた部品とは混ざりません)。下は Google Cloud・Cloudflare・AWS を混ぜた例です。

```devview
{
  "zones": [
    {"id": "user", "name": "利用者の端末"},
    {"id": "cf", "name": "本番アカウント", "provider": "cloudflare"},
    {"id": "gcp", "name": "prod-project", "provider": "gcp"},
    {"id": "tokyo", "name": "asia-northeast1", "in": "gcp"},
    {"id": "vpc", "name": "VPC(非公開)", "in": "tokyo", "service": "gcp/vpc"},
    {"id": "aws", "name": "アーカイブ用アカウント", "provider": "aws"},
    {"id": "virginia", "name": "us-east-1", "in": "aws", "service": "aws/region"}
  ],
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React", "zone": "user", "desc": "利用者が開く画面。"},
    {"id": "edge", "name": "エッジ", "kind": "worker", "service": "cloudflare/workers", "zone": "cf", "desc": "静的ファイルを返し、API の呼び出しを Google Cloud へ流す。"},
    {"id": "cache", "name": "CACHE", "kind": "cache", "service": "cloudflare/kv", "zone": "cf", "desc": "公開ページの応答を短い間だけ持つ。"},
    {"id": "assets", "name": "ASSETS", "kind": "storage", "service": "cloudflare/r2", "zone": "cf", "change": "new", "desc": "画像と配布ファイルを置く。"},
    {"id": "lb", "name": "外部 LB", "kind": "gateway", "service": "gcp/load-balancing", "zone": "tokyo", "desc": "エッジからだけ受け付け、API へ振り分ける。"},
    {"id": "api", "name": "API", "kind": "worker", "service": "gcp/cloud-run", "zone": "vpc", "change": "modified", "desc": "業務の処理。VPC の中から DB に入る。"},
    {"id": "db", "name": "DB", "kind": "postgres", "service": "gcp/cloud-sql", "zone": "vpc", "desc": "注文と利用者を持つ。"},
    {"id": "events", "name": "EVENTS", "kind": "queue", "service": "gcp/pubsub", "zone": "tokyo", "change": "new", "desc": "注文の出来事を分析へ流す。"},
    {"id": "bq", "name": "分析", "kind": "warehouse", "service": "gcp/bigquery", "zone": "gcp", "change": "new", "desc": "出来事を貯めて集計する。"},
    {"id": "secrets", "name": "秘密の値", "kind": "secret", "service": "gcp/secret-manager", "zone": "gcp", "desc": "DB のパスワードと外部の API キー。"},
    {"id": "archive", "name": "ARCHIVE", "kind": "storage", "service": "aws/s3", "zone": "virginia", "desc": "1年を過ぎた注文の記録を長く保管する。"}
  ],
  "connections": [
    {"from": "web", "to": "edge", "label": "HTTPS"},
    {"from": "edge", "to": "cache", "label": "読む"},
    {"from": "edge", "to": "assets", "label": "配信", "change": "new"},
    {"from": "edge", "to": "lb", "label": "API"},
    {"from": "lb", "to": "api", "label": "振り分け"},
    {"from": "api", "to": "db", "label": "読み書き"},
    {"from": "api", "to": "secrets", "label": "読む"},
    {"from": "api", "to": "events", "label": "発行", "async": true, "change": "new"},
    {"from": "events", "to": "bq", "label": "取り込み", "async": true, "change": "new"},
    {"from": "api", "to": "archive", "label": "移す", "async": true}
  ]
}
```

`````markdown
```devview
{
  "zones": [
    {"id": "user", "name": "利用者の端末"},
    {"id": "cf", "name": "本番アカウント", "provider": "cloudflare"},
    {"id": "gcp", "name": "prod-project", "provider": "gcp"},
    {"id": "tokyo", "name": "asia-northeast1", "in": "gcp"},
    {"id": "vpc", "name": "VPC(非公開)", "in": "tokyo", "service": "gcp/vpc"},
    {"id": "aws", "name": "アーカイブ用アカウント", "provider": "aws"},
    {"id": "virginia", "name": "us-east-1", "in": "aws", "service": "aws/region"}
  ],
  "components": [
    {"id": "web", "name": "Web", "kind": "browser", "tech": "React", "zone": "user", "desc": "利用者が開く画面。"},
    {"id": "edge", "name": "エッジ", "kind": "worker", "service": "cloudflare/workers", "zone": "cf", "desc": "静的ファイルを返し、API の呼び出しを Google Cloud へ流す。"},
    {"id": "cache", "name": "CACHE", "kind": "cache", "service": "cloudflare/kv", "zone": "cf", "desc": "公開ページの応答を短い間だけ持つ。"},
    {"id": "assets", "name": "ASSETS", "kind": "storage", "service": "cloudflare/r2", "zone": "cf", "change": "new", "desc": "画像と配布ファイルを置く。"},
    {"id": "lb", "name": "外部 LB", "kind": "gateway", "service": "gcp/load-balancing", "zone": "tokyo", "desc": "エッジからだけ受け付け、API へ振り分ける。"},
    {"id": "api", "name": "API", "kind": "worker", "service": "gcp/cloud-run", "zone": "vpc", "change": "modified", "desc": "業務の処理。VPC の中から DB に入る。"},
    {"id": "db", "name": "DB", "kind": "postgres", "service": "gcp/cloud-sql", "zone": "vpc", "desc": "注文と利用者を持つ。"},
    {"id": "events", "name": "EVENTS", "kind": "queue", "service": "gcp/pubsub", "zone": "tokyo", "change": "new", "desc": "注文の出来事を分析へ流す。"},
    {"id": "bq", "name": "分析", "kind": "warehouse", "service": "gcp/bigquery", "zone": "gcp", "change": "new", "desc": "出来事を貯めて集計する。"},
    {"id": "secrets", "name": "秘密の値", "kind": "secret", "service": "gcp/secret-manager", "zone": "gcp", "desc": "DB のパスワードと外部の API キー。"},
    {"id": "archive", "name": "ARCHIVE", "kind": "storage", "service": "aws/s3", "zone": "virginia", "desc": "1年を過ぎた注文の記録を長く保管する。"}
  ],
  "connections": [
    {"from": "web", "to": "edge", "label": "HTTPS"},
    {"from": "edge", "to": "cache", "label": "読む"},
    {"from": "edge", "to": "assets", "label": "配信", "change": "new"},
    {"from": "edge", "to": "lb", "label": "API"},
    {"from": "lb", "to": "api", "label": "振り分け"},
    {"from": "api", "to": "db", "label": "読み書き"},
    {"from": "api", "to": "secrets", "label": "読む"},
    {"from": "api", "to": "events", "label": "発行", "async": true, "change": "new"},
    {"from": "events", "to": "bq", "label": "取り込み", "async": true, "change": "new"},
    {"from": "api", "to": "archive", "label": "移す", "async": true}
  ]
}
```
`````

## 差分

`diff` の後ろにパス(と行)を書き、中身に unified 形式の差分を書くと、変更前(左)と変更後(右)を同じ幅で並べて出します。`@@` の行は出さず、行番号を左右に出します。行が続かない所には細い区切りを入れます。長い行は折り返さず、左右それぞれ横にスクロールでき(片側を動かすともう片側も同じだけ動き、行番号は留まる)、枠の外に続きがある側の端はフェードして見えます。追加だけ(新規ファイルなど)・削除だけの差分は左右に分けず、枠の幅いっぱいの1枚で出します。

```diff api/src/routes/photos.ts:31
@@ -28,5 +28,6 @@ export const create = route.post(async (c) => {
   const row = await insertPhoto(c, key)
-  return c.json({ id: row.id }, 201)
+  const url = await sign(c.env.PHOTOS, key, { method: "GET", expiresIn: 3600 })
+  return c.json({ id: row.id, url }, 201)
 })
```

追加だけの差分は1枚で出ます。

```diff api/src/lib/sign.ts
@@ -0,0 +1,3 @@
+export async function sign(bucket: R2Bucket, key: string, opts: SignOptions) {
+  return bucket.createPresignedUrl(key, opts)
+}
```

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

````markdown
```diff api/src/lib/sign.ts
@@ -0,0 +1,3 @@
+export async function sign(bucket: R2Bucket, key: string, opts: SignOptions) {
+  return bucket.createPresignedUrl(key, opts)
+}
```
````

## ふつうのコード

`devview`・`diff` などの部品以外の言語の囲みは、その言語で色を付けたコードとして出します。API のリクエストやレスポンスの例は `json`、コマンドは `sh` のように書きます。どのコードにも右上にコピーのボタンが付きます。`sh`・`bash`・`console` などのシェルは、左の印からコマンドを1つずつ(行末の `\` で続く行も1つのコマンドとして)コピーできます。`<1つ前の版>` のように `<…>` で囲んだ差し替える所は、色を付けて出します。

```sh
kubectl -n orders rollout undo deploy order-worker \
  --to-revision=<1つ前の版>
kubectl -n orders rollout status deploy order-worker
```

````markdown
```sh
kubectl -n orders rollout undo deploy order-worker \
  --to-revision=<1つ前の版>
kubectl -n orders rollout status deploy order-worker
```
````


```json
{
  "id": "ph_01J9",
  "url": "https://files.example.com/u_1/ph_01J9.jpg",
  "createdAt": "2026-12-09T09:12:00Z"
}
```

````markdown
```json
{
  "id": "ph_01J9",
  "url": "https://files.example.com/u_1/ph_01J9.jpg",
  "createdAt": "2026-12-09T09:12:00Z"
}
```
````

## 例: 運用手順(文書だけ)

設計やコードに紐づかない文書も、文書だけで書けます。

### リリースの手順

> [!WARNING]
> 金曜の 17 時以降は出さない。

- [ ] main が緑になっているのを確かめる
- [ ] `pnpm release` を実行する
- [ ] 30 分間、エラー率が 1% を超えないか見る

| 状態 | すること |
|---|---|
| エラー率 1% 超 | すぐ切り戻す |
| 遅延のみ | 様子を見て、翌朝に調べる |

````markdown
### リリースの手順

> [!WARNING]
> 金曜の 17 時以降は出さない。

- [ ] main が緑になっているのを確かめる
- [ ] `pnpm release` を実行する
- [ ] 30 分間、エラー率が 1% を超えないか見る

| 状態 | すること |
|---|---|
| エラー率 1% 超 | すぐ切り戻す |
| 遅延のみ | 様子を見て、翌朝に調べる |
````
