# specview

依頼(Linear のイシューでも、その場の依頼でもよい)を実装する前の設計を、1つの JSON(設計スペック)から図と表に描き分けるレビュー用ビューアです。
Claude Code がスペックを書き、人間はビューアで構成・ストーリーとフロー・API・データを行き来してレビューします。
指摘はビューアには持たず、ホストのコメント機能(claude.ai のアーティファクトのコメントなど)かチャットで Claude Code に伝えます。
スペックはレビューしたら捨てる使い捨てで、`.specview/<id>.json` に置き、git には入れません。

> 開発中(v0.1)。名前は仮です。

## 使い方

```sh
pnpm install
pnpm build                       # ビューアをビルド(単一 HTML)
pnpm check                       # .specview のスペックを検証
pnpm serve                       # http://127.0.0.1:4173 で表示(保存すると自動更新)
pnpm example                     # 同梱サンプル(このツール自身の設計)を表示
node packages/cli/bin/specview.js publish .specview/<id>.json -o out.html
```

開発時は `pnpm dev` でビューアを Vite で起動できます(同梱のサンプルスペックを表示)。

## Claude Code で使う

スキル `design-spec`(`.claude/skills/design-spec/SKILL.md`)が、依頼を読んで設計スペックを書き、`check` を通し、単一 HTML に書き出して開く(claude.ai のアーティファクトを使える環境ではアーティファクトとして公開する)ところまでを行います。

```text
/design-spec SHI-123
/design-spec 写真をアップロードして一覧で見られるようにしたい
```

このリポジトリの中ではそのまま使えます。ほかのリポジトリで使うには、下の手順で CLI とスキルをユーザー全体に入れます。
スペックの書き方の例は `examples/cloudflare-upload.json`(小さな機能)と `examples/design-spec-viewer.json`(このツール自身)です。

## エージェント向け: インストール手順

「specview のスキルをインストールして」「specview を最新にして」と頼まれたら、この手順をそのまま実行してください。インストールと更新は同じ手順で、いつ実行しても origin main の最新版になります。

1. 前提: Node.js 22 以上、pnpm(`corepack enable` で入ります)、git。リポジトリは非公開なので、そのPCで GitHub に読める状態にしておきます(`gh auth login` 済み、または SSH 鍵を登録済み)。取得が認証で失敗したら、利用者に GitHub へのログインを頼んで止まります。
2. インストール(または更新)のスクリプトを実行します。初めてのPCでは GitHub から直接実行し、2回目以降は手元のものを実行します。

   ```sh
   gh api repos/shinaps/specview/contents/scripts/install.sh -H "Accept: application/vnd.github.raw" | bash
   # 2回目以降: "${SPECVIEW_HOME:-$HOME/shinaps/specview-project/specview}/scripts/install.sh"
   ```

   スクリプトがすること:
   - リポジトリを `SPECVIEW_HOME`(既定は `~/shinaps/specview-project/specview`)に clone する。既にあれば `git pull --ff-only` で最新にする(手元の変更は消さず、早送りできなければ止まる)。
   - `pnpm install` と `pnpm build`。
   - CLI を `~/.local/bin/specview` に、スキルを `~/.claude/skills/design-spec` にリンクする。CLI とスキルはリポジトリへのリンクなので、リポジトリを最新にすれば両方とも最新版になる。既に別のファイルや別の場所へのリンクがあれば上書きせず、伝えて止まる。
   - 別のディレクトリから `specview check` が通ることを確かめる。

   置き場所を変えるときは `SPECVIEW_HOME`、リンクの置き場所を変えるときは `SPECVIEW_BIN_DIR`・`SPECVIEW_SKILLS_DIR` を指定します。既定と別の場所なら、シェルの設定にも `SPECVIEW_HOME` を入れます(スキルは CLI が PATH にないとき `SPECVIEW_HOME` を使います)。Codex など別のエージェントでは、`SKILL.md` をそのツールのスキル(またはプロンプト)の置き場所にコピーします。

3. 確かめる。git の入った作業用リポジトリで、新しいセッションから `/design-spec ボタンを押すと挨拶を返す API を足したい` のような小さな依頼を出し、`.specview/<id>.json` と `.specview/<id>.html` ができて開かれることを見ます。

使いながらの改善: ほかのプロジェクトで specview の問題に気づいたら、`SPECVIEW_HOME` のリポジトリで直し、`pnpm typecheck && pnpm build && node packages/cli/bin/specview.js check examples && pnpm smoke` を通してコミットします(メッセージに見つけたプロジェクト・イシューを書く)、そのまま `origin main` に push します。CLI とスキルはこのリポジトリへのリンクなので、build すれば次の publish から反映されます。

更新: 上の手順 2 のスクリプトをもう一度実行します。

アンインストール:

```sh
rm ~/.local/bin/specview             # リンクだけを消す(pnpm link の場合は pnpm rm --global specview)
rm ~/.claude/skills/design-spec      # リンクだけを消す
```

## 構成

| パッケージ | 役割 |
| --- | --- |
| `packages/schema` | 設計スペックの Zod スキーマと参照チェック |
| `packages/cli` | `check` / `serve` / `publish` |
| `packages/viewer` | React + shadcn/ui(Base UI)+ Tailwind CSS v4 + React Flow(ELK で自動配置)+ lucide-react のビューア |
| `examples` | このツール自身の設計スペック(サンプル) |
| `.claude/skills/design-spec` | Claude Code にスペックを書かせるスキル |

## ビュー

- 概要と構成: いちばん上に「影響」(ある変更が別のデータ・処理・費用に波及すること。例: 列を更新すると AI で作った内容が消えて作り直される)。範囲・元に戻せるか・費用も添え、戻せない・費用が増えるものは強い色で出す。対象の部品・API・テーブル・列にも印が付き、影響を選ぶと構成図で波及する部品とつながりが浮かぶ。その下に部品とつながり。部品の種類は色付きアイコン、新規・変更はピル。選ぶと関連がインディゴで浮かぶ
- ストーリー: 受け入れ条件と、それを実現するフロー(シーケンス図)・API・部品。どのストーリーにも属さないフローは下にまとめる
- API: エンドポイントの入出力とエラー。キャッシュのしかた(`cache`)は一覧の行にも出る。処理がたどる部品(`calls`)を、概要と同じ描き方の構成図で API ごとに出す
- データ: ストアごとのデータの形
- 削除・リファクタリング: 消える部品・つながり・API・データ・ステップ・項目は取り消し線で描き、概要の「なくなるもの」に置き換え先と一緒に集める
- 実装レビュー: 実装後にエージェントが差分全体から人が判断すべき所(体験・設計・拡張性・性能など)だけを選び、説明・決めてほしいこと・設計の要素・差分を1枚ずつに並べる。要素ごとの「設計どおり / 設計と違う / 未実装」も書き足し、図や一覧に状態のアイコンが付く。コードは色付きで出し、場所を押すと右のパネルにファイル全体が開く。手元で開いた HTML からは、選んだエディタ(VS Code・Cursor・Windsurf・Zed・WebStorm・IntelliJ IDEA)でその行を開ける(アーティファクトの中ではパスと行をコピーする)。設計の影響に書いていない影響がコードにあれば「設計にない影響」として出す
- コピー: 要素(部品・API・ストーリー・データなど)、実装レビューの見るべき所、コードの場所を右クリックすると、名前と「会話の書き出し」をコピーできる。書き出しはスペックのファイル・説明・変更・実装レビューの状態・差分を含み、エディタのチャット(Claude Code など)に貼ってそのまま質問や依頼を続けられる。インスペクタの右上からも同じ書き出しをコピーできる

`⌘K` / `Ctrl+K` で検索・移動、`1`〜`5` でビュー切替(中身のないビューは出さない)、`Esc` で選択解除。
