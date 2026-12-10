# CHANGELOG の抜粋(各ライブラリのリリースノートから)

## @kumo/http 5.0.0 (2026-11-27) / 5.0.1 (2026-12-06)

### 破壊的変更
- `reply.send()` に `undefined` を渡したとき、これまでは 200 で空の本文を返していたが、5.0 からは例外を投げる(`ERR_REPLY_UNDEFINED`)。
- `onRequest` フックの `done` コールバックを廃止。async 関数を返すこと。
- Node.js 22 未満のサポートを終了。
- 型: `RouteOptions.schema.querystring` を `schema.query` に改名(古い名前は 5.x の間は警告つきで動く)。

### 5.0.1
- `schema.query` の型の誤りを修正。

## orbit-orm 2.12 〜 2.14

- 2.12.0: `findMany` の `take` に負の値を渡すと例外(以前は無視)。
- 2.13.0: 接続プールの既定の最大数を 10 → 20 に変更。
- 2.14.0: 生成するクライアントのファイル名を変更(`.orbit/client` → `.orbit/client/index`)。import パスを書いている場合は直す(通常の `import { db } from "orbit-orm"` は影響なし)。
- 2.14.3 (2026-12-04): 2.14.0 の移行のバグ修正。

## swiftest 2.0.0 (2026-12-08)

- `--threads` を既定に。テスト間でグローバル変数を共有していると壊れる。
- 設定ファイル `swiftest.config.ts` の `globals: true` を廃止。`import { describe } from "swiftest"` を書く。
- スナップショットの書式が変わる(全部更新が要る)。

## yaml-lite 3.2.1 (2026-12-02)

- セキュリティ修正: 細工したアンカーで CPU を食いつぶす問題(下の advisory を参照)。

## tokei-date 1.21.0
- 和暦の表示に令和以降の元号を設定から足せるように。挙動の変更なし。

## devtunnel-cli 1.0.0 (2026-12-09)
- 正式版。設定ファイルの形式を変更。

## typescript 6.0.0 (2026-12-05)
- `--strict` の既定化、古い `moduleResolution: node` の廃止 など(詳細は公式の移行ガイド)。
