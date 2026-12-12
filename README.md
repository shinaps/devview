# devview

エージェントが人に何かを見せたいときに、1枚の文書に組み立てて見せるためのツールです。設計・実装レビュー・運用手順・改善案・障害の振り返りなど、何にでも使えます。
文書は Markdown(`.devview/<id>.md`)で、構成図・手順図・API・データ・影響・差分・一覧・時系列などの部品を埋め込めます。部品の材料は同じ名前の JSON(`.devview/<id>.json`)に、文書で使う分だけ書きます(文書だけでもかまいません)。長い文書や、構成図の親から降りる先は、続きのページ `.devview/<id>.<page>.md` に分けられます(データは1つ。ページへは普通の Markdown のリンクで移ります)。
人間は文書を上から読みます。部品は詳しい中身を最初から全部出すので、文書だけで全部わかります。指摘はビューアには持たず、ホストのコメント機能(claude.ai のアーティファクトのコメントなど)かチャットで伝えます。
文書は見せたら捨てる使い捨てで、git には入れません。

> 開発中。版ごとの変更は `CHANGELOG.md` にあります(`devview --version` で入っている版がわかります)。

## 使い方

```sh
pnpm install
pnpm build                       # ビューアをビルド(単一 HTML)
pnpm check                       # .devview の文書とデータを検証
pnpm serve                       # http://127.0.0.1:4173 で表示(保存すると自動更新)
pnpm example                     # 同梱サンプル(このツール自身の設計)を表示
node packages/cli/bin/devview.js publish .devview/<id>.md -o out.html
node packages/cli/bin/devview.js image .devview/<id>.md <要素の ID か図の題か見出し> -o out.webp  # 図を WebP に(PR に貼る用。続きのページの図も探す。--all・--dark。-o に .png で PNG)
node packages/cli/bin/devview.js image .devview/<id>.md --page -o page.webp  # ページ全体を縦長の WebP に(--page <page> で続きのページ。長い文書は見出しの前で区切って -01・-02…)
node packages/cli/bin/devview.js image .devview/<id>.md --section <見出し> -o section.webp  # 見出しの節(次の同じ段以上の見出しの前まで)を WebP に(既定の名前は <id>-<見出し>.webp。長い節はページと同じく区切る)
node packages/cli/bin/devview.js image .devview/<id>.md --list --json  # 画像にできる図の一覧(渡し直すとその図だけに当たる指定・題・見出し・ページ・項目・既定の書き先)
node packages/cli/bin/devview.js image .devview/<id>.md <指定> --json --format png  # 書いたファイルの path・bytes・contentType・width・height・alt を JSON で(エージェントが貼り先へアップロードする用。-o を省くと OS の一時フォルダの devview-images/<id>/ に書く)
node packages/cli/bin/devview.js outline .devview/<id>.md  # 文書をレビューする側のための事実の一覧(節ごとの部品のキーと行・地の文の字数・同じ部品の続き・check の注意。判断は出さない。--json も)
```

開発時は `pnpm dev` でビューアを Vite で起動できます(同梱のサンプルの文書を表示)。

## Claude Code で使う

スキルは `devview` と `devview-review` の2つです。`devview` は、見せたいことを伝えると、文書(と要るならデータ)を書いて `check` を通し、単一 HTML に書き出して開く(claude.ai のアーティファクトを使える環境ではアーティファクトとして公開する)ところまでを行います。書き方の手引きは `.claude/skills/devview/` にあり、エージェントが1回の読み取りで切られずに読める大きさに分けてあります(核の `devview.md`、型ごとの `types/<型>.md`、部品の書き方の `syntax.md`、データの `data.md`・`data-sections.md`)。
`devview-review` は、書いた文書を書いた本人と別の文脈(サブエージェント)でレビューし、中身(結論が本文の数で成り立つか・前提のぶれ・決めるのに要る数と決めてほしいこと・抜け)と見せ方(部品の選び方・流用・意味のない部品・読む順)の直す所を返します。文書は直しません。`devview` の手順の「確かめる」から、重い指摘がなくなるまで繰り返し呼ばれ、「この devview の文書をレビューして」でも使えます。手引きとカタログは `devview` のフォルダのものをリンクで読みます。

```text
/devview SHI-123 の設計を起こして
/devview このブランチを実装レビューして
/devview 先週の障害を振り返りにまとめて
/devview-review .devview/<id>.md をレビューして
```

このリポジトリの中ではそのまま使えます。ほかのリポジトリで使うには、下の手順で CLI とスキルをユーザー全体に入れます。
例は `examples/` の `cloudflare-upload`(小さな機能の実装レビュー)と `devview`(このツール自身)です。それぞれ `.md` が文書、`.json` がデータです。

## エージェント向け: インストール手順

「devview のスキルをインストールして」「devview を最新にして」と頼まれたら、この手順をそのまま実行してください。インストールと更新は同じ手順で、いつ実行しても origin main の最新版になります。

1. 前提: Node.js 22 以上、pnpm(`corepack enable` で入ります)、git。リポジトリは非公開なので、そのPCで GitHub に読める状態にしておきます(`gh auth login` 済み、または SSH 鍵を登録済み)。取得が認証で失敗したら、利用者に GitHub へのログインを頼んで止まります。
2. インストール(または更新)のスクリプトを実行します。初めてのPCでは GitHub から直接実行し、2回目以降は手元のものを実行します。

   ```sh
   gh api repos/shinaps/devview/contents/scripts/install.sh -H "Accept: application/vnd.github.raw" | bash
   # 2回目以降: "${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/scripts/install.sh"
   ```

   スクリプトがすること:
   - リポジトリを `DEVVIEW_HOME`(既定は `~/shinaps/devview-project/devview`)に clone する。既にあれば `git pull --ff-only` で最新にする(手元の変更は消さず、早送りできなければ止まる)。
   - `pnpm install` と `pnpm build`。
   - CLI を `~/.local/bin/devview` に、スキルを `~/.claude/skills/devview` と `~/.claude/skills/devview-review` にリンクする。別の場所の devview を指すリンク(フォルダを移したときなど)は張り替え、前の名前のリンク(`~/.local/bin/specview`、`~/.claude/skills/design-spec`・`devview-design`・`devview-doctor`)は外す。CLI とスキルはリポジトリへのリンクなので、リポジトリを最新にすれば両方とも最新版になる。既に別のファイルや別の場所へのリンクがあれば上書きせず、伝えて止まる。
   - 別のディレクトリから `devview check` が通ることを確かめる。
   - 入れた版(`devview --version`)を表示する。版ごとの変更は `CHANGELOG.md` にある。

   置き場所を変えるときは `DEVVIEW_HOME`、リンクの置き場所を変えるときは `DEVVIEW_BIN_DIR`・`DEVVIEW_SKILLS_DIR` を指定します。既定と別の場所なら、シェルの設定にも `DEVVIEW_HOME` を入れます(スキルは CLI が PATH にないとき `DEVVIEW_HOME` を使います)。Codex など別のエージェントでは、スキルのフォルダごと(`SKILL.md` は同じフォルダの手引き(`devview.md`・`types/`・`syntax.md`・`data.md` など)を読むので、`SKILL.md` だけでは足りません)そのツールのスキルの置き場所にリンクします: `ln -s "${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/.claude/skills/devview" <スキルの置き場所>/devview`。レビューのスキルも同じくフォルダごとリンクします: `ln -s "${DEVVIEW_HOME:-$HOME/shinaps/devview-project/devview}/.claude/skills/devview-review" <スキルの置き場所>/devview-review`(手引きとカタログは、リポジトリの中の `devview` のフォルダへのリンクで読むので、`devview` と同じリポジトリを指していれば足ります)。リンクなので、更新の手順でそちらも最新になります。

3. 確かめる。git の入った作業用リポジトリで、新しいセッションから `/devview ボタンを押すと挨拶を返す API を足す設計を起こして` のような小さな依頼を出し、`.devview/<id>.md` と `.devview/<id>.html` ができて開かれることを見ます。

使いながらの改善: ほかのプロジェクトで devview の問題に気づいたら、`DEVVIEW_HOME` のリポジトリで直します。手順はリポジトリの `CLAUDE.md` のとおりで、`pnpm verify` を通して `origin main` に push します。CLI とスキルはこのリポジトリへのリンクなので、build すれば次の publish から反映されます。

更新: 上の手順 2 のスクリプトをもう一度実行します。

アンインストール:

```sh
rm ~/.local/bin/devview             # リンクだけを消す
rm ~/.claude/skills/devview   # リンクだけを消す
rm ~/.claude/skills/devview-review   # リンクだけを消す
```

## 部品カタログ

文書(`.devview/<id>.md`)で使える表現を、名前を付けて伝えたいこと(構造・つながり、流れ・手順、量・割合・推移など)ごとに並べた1枚のページを書き出せます。頭に名前の一覧があり、利用者は「手順図で」「サンキーで」のように名前で頼めます。人が見るページなので書き方は出さず、名前・向くこと・描かれ方だけを並べます。名前と書き方と描かれ方の正本は `catalog/parts.md`(書き手のエージェントが読む資料。頭の「表現の名前」の表が名前・まとめ・書き方・向くこと)です。

```sh
pnpm catalog -o devview-catalog.html
```

## 構成

| パッケージ | 役割 |
| --- | --- |
| `packages/schema` | データの Zod スキーマ、文書の読み方と参照チェック |
| `packages/cli` | `check` / `serve` / `publish` / `image` / `outline` / `icons` |
| `packages/viewer` | React + shadcn/ui(Base UI)+ Tailwind CSS v4 + React Flow(ELK で自動配置)+ lucide-react のビューア |
| `examples` | サンプル(文書とデータ) |
| `catalog` | 部品カタログの文書 |
| `.claude/skills/devview` | エージェントに文書を書かせるスキル |
| `.claude/skills/devview-review` | 書いた文書を別の文脈でレビューし、直す所を返させるスキル |

## 画面

- 文書1枚。目次は文書の右に置き、スクロールに合わせて読んでいる見出しが光る。上の細いバーに検索と、複数の文書をまとめた HTML ではその切り替えがある。続きのページでは、同じバーに最初のページから今のページまでの道筋(パンくず)が出て、押すと上のページへ戻れる。
- 本文の列は左右の端をドラッグして幅を変えられ(ダブルクリックで元の幅)、幅は次に開いたときも使う。目次の横に入らない幅まで広げると目次を畳み、画面の幅いっぱいまで広がる。狭めると目次が戻る。
- 部品は詳しい中身(API の入出力・エラー、テーブルの列、影響の戻せるか・範囲・費用、判断の理由と見送った案など)を最初から全部出す。押して開く所はない。`⌘K` / `Ctrl+K` の検索や `#E-1` のような要素の ID のリンクで、文書の中のその要素へ移れる。
- 手順図: 流れを、たどる線に番号を振った大きな構成図で描く。再生すると手順が時間で進み、線の上を点が流れ、その線のそばに場面の説明が吹き出しで出る。
- 実装レビュー: レビューの注目点のカードと差分、結果の一覧(設計どおり / 設計と違う / 未実装)。差分は左右に並べ、行番号を出す。
- 文書だけで使える部品: チェックリスト・注記・比較表・タイムライン・状態遷移図・ファイルツリー・指標のカード・前後の比較など。
- 画像: 図・グラフの枠の右上の「画像をコピー」(PNG)「画像で保存」(WebP)で、部品を画像(図の全体を等倍の2倍、今の配色の背景・見出し付き。今見えている本文の列の幅で描く。列を広げていればその幅のまま、狭い画面では本文の既定の列の幅まで広げる)にする。上のバーの保存のメニューの「ページを画像で保存」(と検索の操作)で、ページ全体(題から終わりまで)を縦長の WebP にする(長くて1枚に入らない文書は見出しの前で区切り、zip にまとめる)。本文の見出し(# 〜 ###)を右クリック(フォーカスして Shift+F10・メニューキー)すると「この節を画像で保存」「この節の画像をコピー」で、その節だけを同じ写し方で画像にする。広い表・コード・横に送る図は、画像を本文の列より広げて(既定の列の2倍か、見えている列の幅の広いほうまで。地の文は列の幅のまま)右端まで入れ、それでも入らない表はセルの中で、コードは行を折り返す(切らない)。構成図などの図は、本文の配置ではなく「大きく見る」と同じ組み方で 16:10 に収まる向きに描き直す(マウスの強調は写らない)。GitHub の PR やコメントの欄にそのまま貼れる。ブラウザの中だけで作り、外へは送らない。
- HTML: 上のバーの保存のメニューの「このページを HTML で保存」(と検索の操作)で、`devview publish` と同じ1枚で開ける HTML(全ページ・データ・アイコン・画像入り、手元のパスや開いた人の画面の状態は入らない)を `<id>.html` で保存し、そのまま人に渡せる。外へのリンク(https)の前に出すサイトのアイコンは、書き出す時(publish・serve・HTML で保存・image)に CLI がリンク先のサイト自身から取って HTML に埋め込み(第三者のサービスや手元・社内のアドレスには取りに行かず、開いた人の画面は外へ通信しない)、`--no-link-icons` か環境変数 `DEVVIEW_LINK_ICONS=0` で取りに行かないようにできる。
- コピー: 要素・注目点・コードの場所を右クリックすると、名前と「会話の書き出し」をコピーできる(エディタのチャットに貼ってそのまま質問を続けられる)。
