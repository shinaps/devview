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
pnpm serve                       # http://localhost:4173 で表示(保存すると自動更新)
pnpm example                     # 同梱サンプル(このツール自身の設計)を表示
node packages/cli/bin/specview.js publish .specview/<id>.json -o out.html
```

開発時は `pnpm dev` でビューアを Vite で起動できます(同梱のサンプルスペックを表示)。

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

`⌘K` / `Ctrl+K` で検索・移動、`1`〜`5` でビュー切替、`Esc` で選択解除。
