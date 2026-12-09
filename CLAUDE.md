# devview

- やりとりとUI文言は日本語。
- 設計スペックは依頼ごとの使い捨て(Linearのイシューでも、その場の依頼でもよい)。保守・版管理はしない。置き場所は `.devview/<id>.json` と、人が最初に読む文書 `.devview/<id>.md`(利用者のグローバルの git ignore で無視する。`check` が未登録なら登録する)。id はイシューIDか、依頼内容を表す短い英小文字のスラッグ。
- 設計を起こすときは `.claude/skills/devview-design`、実装レビューは `.claude/skills/devview-review` を使い、`pnpm check` を通す。サンプルは `examples/`。
- スキルはほかのリポジトリからも使われる(ユーザーのスキルへのリンクで入れる)。このリポジトリのパスに頼る書き方をしない。CLI とスキルのインストール手順は README の「エージェント向け: インストール手順」。共通の手引き(`devview-design/devview.md`)の早見表はスキーマ(`meta({ doc })`)から `pnpm skill` で作る(手で直さない)。スキーマや CLI を変えたらひな形も合わせる。早見表のずれとひな形の check は smoke が確かめる。
- ほかのプロジェクトで見つかった問題もこのリポジトリで直す。`pnpm verify`(typecheck・lint・build・check examples・smoke)を通し(smoke は publish した HTML を通常の表示とサンドボックスの枠で、serve を編集中の保存で、実際のブラウザで全部触る)、コミットメッセージに見つけたプロジェクト・イシューを書き、確認なしで `origin main` に push してよい。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- 文書(`.devview/<id>.md`)の書き方や埋め込める部品を足したら、部品カタログ `catalog/parts.md` にも「書き方」と「描かれ方」を足す(`pnpm catalog` で書き出し、smoke が check を通るか確かめる)。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + shadcn/ui + Tailwind CSS v4)。
- ビューアの部品は shadcn/ui(Base UI 版、`components.json` は base-nova)。`src/components/ui/` に置き、見た目は variants で直す。共通の組み合わせは `src/components/parts.tsx`。アイコンは lucide-react。
- `src/styles.css` は Tailwind の設定とトークンだけ。部品の CSS は書かない。shadcn のテーマ変数(background, muted, primary など)は既存のトークンを指すだけにして、別のパレットを作らない。
- 見た目: コントラストははっきり。部品の種類は色付きのアイコン、新規・変更はピル。UIを見ればわかるラベルや説明文は付けない。余白は詰めすぎない。
