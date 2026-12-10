# devview

- やりとりとUI文言は日本語。
- 文書は見せるたびの使い捨て。保守・版管理はしない。置き場所は文書 `.devview/<id>.md` と、部品の材料(データ)`.devview/<id>.json`(データは文書で使う分だけ、なくてもよい。利用者のグローバルの git ignore で無視する。`check` が未登録なら登録する)。id はイシューIDか、依頼内容を表す短い英小文字のスラッグ。
- 文書を書くときは `.claude/skills/devview` を使い、`pnpm check` を通す。サンプルは `examples/`。
- スキルはほかのリポジトリからも使われる(ユーザーのスキルへのリンクで入れる)。このリポジトリのパスに頼る書き方をしない。CLI とスキルのインストール手順は README の「エージェント向け: インストール手順」。手引き(`devview/devview.md`)の早見表はスキーマ(`meta({ doc })`)から、カタログの節と行の範囲は `catalog/parts.md` から `pnpm skill` で作る(手で直さない)。スキーマや CLI を変えたらひな形も合わせる。早見表・カタログの節のずれとひな形の check は smoke が確かめる。
- ほかのプロジェクトで見つかった問題もこのリポジトリで直す。push の前は速い確かめの `pnpm verify`(typecheck・lint・build・check examples・smoke の通常の表示のライトと主な幅・テーマ、30 秒が目安)を通し、コミットメッセージに見つけたプロジェクト・イシューを書き、確認なしで `origin main` に push してよい。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- 変更を push したら、言われなくても版を上げて出す: CHANGELOG の「次の版」に書き、`pnpm release patch`(修正)か `pnpm release minor`(機能追加)。release は全部の確かめ `pnpm verify --full`(smoke は publish した HTML を通常の表示とサンドボックスの枠で、serve を編集中の保存で、実際のブラウザで全部触る)を通す。版を揃え、verify --full・コミット・push・タグ・GitHub リリース・このMacでの `scripts/install.sh` と `devview --version` の確かめまでをまとめて行う。
- 文書(`.devview/<id>.md`)の書き方や埋め込める部品を足したら、部品カタログ `catalog/parts.md` にも「書き方」と「描かれ方」を足す(`pnpm catalog` で書き出し、smoke が check を通るか確かめる。行がずれるので `pnpm skill` で手引きの節の一覧も作り直す)。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + shadcn/ui + Tailwind CSS v4)。
- ビューアの部品は shadcn/ui(Base UI 版、`components.json` は base-nova)。`src/components/ui/` に置き、見た目は variants で直す。共通の組み合わせは `src/components/parts.tsx`。アイコンは lucide-react。
- `src/styles.css` は Tailwind の設定とトークンだけ。部品の CSS は書かない。shadcn のテーマ変数(background, muted, primary など)は既存のトークンを指すだけにして、別のパレットを作らない。
- 見た目: コントラストははっきり。部品の種類は色付きのアイコン、新規・変更はピル。UIを見ればわかるラベルや説明文は付けない。余白は詰めすぎない。
