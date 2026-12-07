# specview

- やりとりとUI文言は日本語。
- 設計スペックはチケットごとの使い捨て。保守・版管理はしない。置き場所は `.specview/<イシューID>.json`(gitignore)。
- 設計を起こすときは `.claude/skills/design-spec` を使い、`pnpm check` を通す。サンプルは `examples/`。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + UI SDK)。
- UI SDK(`@ui-sdk/react`)は beta。直接使うのはビューアのコンポーネント層に留める。アイコンは lucide-react。
- 見た目: コントラストははっきり。部品の種類は色付きのアイコン、新規・変更はピル。UIを見ればわかるラベルや説明文は付けない。余白は詰めすぎない。
