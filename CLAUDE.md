# specview

- やりとりとUI文言は日本語。
- 設計スペックはチケットごとの使い捨て。保守・版管理はしない。置き場所は `.specview/<イシューID>.json`(gitignore)。
- 設計を起こすときは `.claude/skills/design-spec` を使い、`pnpm check` を通す。サンプルは `examples/`。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + shadcn/ui + Tailwind CSS v4)。
- ビューアの部品は shadcn/ui(Base UI 版、`components.json` は base-nova)。`src/components/ui/` に置き、見た目は variants で直す。共通の組み合わせは `src/components/parts.tsx`。アイコンは lucide-react。
- `src/styles.css` は Tailwind の設定とトークンだけ。部品の CSS は書かない。shadcn のテーマ変数(background, muted, primary など)は既存のトークンを指すだけにして、別のパレットを作らない。
- 見た目: コントラストははっきり。部品の種類は色付きのアイコン、新規・変更はピル。UIを見ればわかるラベルや説明文は付けない。余白は詰めすぎない。
