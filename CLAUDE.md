# specview

- やりとりとUI文言は日本語。
- 機能の設計を始めるときは `.claude/skills/design-spec` を使い、`docs/design/<id>.json` を書く。書いたら `pnpm check` を通す。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + UI SDK)。
- UI SDK(`@ui-sdk/react`)は beta。直接使うのはビューアのコンポーネント層に留める。アイコンは lucide-react。
- 見た目: 細い罫線、アクセントはインディゴ1色、新規=緑・変更=橙の点。説明文は最小限にする。
