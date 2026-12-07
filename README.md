# specview

ソフトウェアの機能設計を、1つの JSON(設計スペック)から図と表に描き分けるレビュー用ビューアです。
Claude Code がスペックを書き、人間はビューアで構成・ストーリー・フロー・API・データを行き来してレビューします。

> 開発中(v0.1)。名前は仮です。

## 使い方

```sh
pnpm install
pnpm build                       # ビューアをビルド(単一 HTML)
pnpm check                       # docs/design のスペックを検証
pnpm serve                       # http://localhost:4173 で表示(保存すると自動更新)
node packages/cli/bin/specview.js publish docs/design/<id>.json -o out.html
```

開発時は `pnpm dev` でビューアを Vite で起動できます(同梱のサンプルスペックを表示)。

## 構成

| パッケージ | 役割 |
| --- | --- |
| `packages/schema` | 設計スペックの Zod スキーマと参照チェック |
| `packages/cli` | `check` / `serve` / `publish` |
| `packages/viewer` | React + UI SDK + React Flow(ELK で自動配置)+ lucide-react のビューア |
| `docs/design` | このツール自身の設計スペック(ドッグフーディング) |
| `.claude/skills/design-spec` | Claude Code にスペックを書かせるスキル |

## ビュー

- 概要と構成: 部品とつながり。新規は緑、変更は橙の点。選ぶと関連がインディゴで浮かぶ
- ストーリー: 受け入れ条件とトレーサビリティ表
- フロー: シーケンス図
- API: エンドポイントの入出力とエラー
- データ: ストアごとのデータの形
- 仕組み: 使い方とビューの対応

`⌘K` / `Ctrl+K` で検索・移動、`1`〜`6` でビュー切替、`]` でインスペクタの開閉。
