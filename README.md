# specview

依頼(Linear のイシューでも、その場の依頼でもよい)を実装する前の設計を、1つの JSON(設計スペック)から図と表に描き分けるレビュー用ビューアです。
Claude Code がスペックを書き、人間はビューアで構成・ストーリー・フロー・API・データを行き来してレビューします。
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

「specview のスキルをインストールして」と頼まれたら、この手順をそのまま実行してください。既にあるファイルやリンクは上書きせず、利用者に伝えて止まります。

1. 前提: Node.js 22 以上、pnpm(`corepack enable` で入ります)、git。リポジトリは非公開なので、そのPCで GitHub に読める状態にしておきます(`gh auth login` 済み、または SSH 鍵を登録済み)。clone が認証で失敗したら、利用者に GitHub へのログインを頼んで止まります。
2. 取得とビルド。置き場所は任意で、既定は `~/shinaps/specview-project/specview`。別の場所なら、シェルの設定で `SPECVIEW_HOME` にそのパスを入れます(スキルは CLI が PATH にないとき `SPECVIEW_HOME` を使います)。

   ```sh
   export SPECVIEW_HOME="$HOME/shinaps/specview-project/specview"
   gh repo clone shinaps/specview "$SPECVIEW_HOME" || git clone git@github.com:shinaps/specview.git "$SPECVIEW_HOME"
   pnpm --dir "$SPECVIEW_HOME" install
   pnpm --dir "$SPECVIEW_HOME" build
   ```

3. CLI を PATH に置く。PATH 上の書き込める場所(例: `~/.local/bin`)にリンクを作ります。

   ```sh
   ls -la ~/.local/bin/specview      # 既にあれば止まる
   ln -s "$SPECVIEW_HOME/packages/cli/bin/specview.js" ~/.local/bin/specview
   ```

   `pnpm link --global` でも構いません(`pnpm setup` で pnpm のグローバル bin を設定済みの場合)。

4. 確かめる。別のディレクトリから呼べることを見ます。

   ```sh
   cd /tmp && specview && specview check "$SPECVIEW_HOME/examples"
   ```

5. スキルを入れる。Claude Code ならユーザーのスキルにリンクします(リポジトリを更新すれば、スキルもそのまま新しくなります)。

   ```sh
   ls -la ~/.claude/skills/design-spec   # 既にあれば止まる
   ln -s "$SPECVIEW_HOME/.claude/skills/design-spec" ~/.claude/skills/design-spec
   ```

   Codex など別のエージェントでは、`SKILL.md` をそのツールのスキル(またはプロンプト)の置き場所にコピーします。

6. 確かめる。git の入った作業用リポジトリで、新しいセッションから `/design-spec ボタンを押すと挨拶を返す API を足したい` のような小さな依頼を出し、`.specview/<id>.json` と `.specview/<id>.html` ができて開かれることを見ます。

使いながらの改善: ほかのプロジェクトで specview の問題に気づいたら、`SPECVIEW_HOME` のリポジトリで直し、`pnpm typecheck && pnpm build && node packages/cli/bin/specview.js check examples && pnpm smoke` を通してコミットします(メッセージに見つけたプロジェクト・イシューを書く)、そのまま `origin main` に push します。CLI とスキルはこのリポジトリへのリンクなので、build すれば次の publish から反映されます。

更新: `git -C "$SPECVIEW_HOME" pull && pnpm --dir "$SPECVIEW_HOME" install && pnpm --dir "$SPECVIEW_HOME" build`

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

- 概要と構成: 部品とつながり。部品の種類は色付きアイコン、新規・変更はピル。選ぶと関連がインディゴで浮かぶ
- ストーリー: 受け入れ条件とトレーサビリティ表
- フロー: シーケンス図
- API: エンドポイントの入出力とエラー
- データ: ストアごとのデータの形
- 削除・リファクタリング: 消える部品・つながり・API・データ・ステップ・項目は取り消し線で描き、概要の「なくなるもの」に置き換え先と一緒に集める
- 実装レビュー: 実装後にエージェントが差分全体から人が判断すべき所(体験・設計・拡張性・性能など)だけを選び、説明・決めてほしいこと・設計の要素・差分を1枚ずつに並べる。要素ごとの「設計どおり / 設計と違う / 未実装」も書き足し、図や一覧に状態のアイコンが付く。コードは色付きで出し、場所を押すと右のパネルにファイル全体が開く。手元で開いた HTML からは、選んだエディタ(VS Code・Cursor・Windsurf・Zed・WebStorm・IntelliJ IDEA)でその行を開ける(アーティファクトの中ではパスと行をコピーする)

`⌘K` / `Ctrl+K` で検索・移動、`1`〜`5` でビュー切替、`Esc` で選択解除。
