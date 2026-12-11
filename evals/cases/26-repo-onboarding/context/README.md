# hakobi

配送の予約サービス「ハコビ」のモノレポです。

## 動かす

```sh
pnpm install
docker compose up -d db redis
pnpm db:migrate
pnpm dev          # web・admin・booking・dispatch・notify をまとめて起動
```

- dispatch は Go なので、`go 1.23` が要ります(`mise install` で入ります)。
- driver アプリは `pnpm --filter driver ios`。

## 構成

- apps/: 画面(web・admin・driver)
- services/: API と裏の処理
- packages/: 共有するコード。配送の枠の決まりは packages/domain にだけ書く
- docs/adr/: 設計の判断の記録
