# バッチから画像を作る

[Cloudflare Workers での画像生成](workers.md)には Wasm と Browser Run を選べます。

ライブラリは Node.js または Bun の ESM から使えます。CLI を使う場合は Bun 1.4 以上が必要です。Chrome か Chromium と、表示する言語のフォントを用意してください。ブラウザの実行ファイルは `DEVVIEW_CHROME` でも指定できます。

```sh
bun add @shinaps/devview @slack/web-api
```

## Slack に送る

Slack アプリに `files:write` を付け、投稿先に招待します。ボットのトークンとチャンネル ID は実行環境で設定してください。

```ts
import { render } from "@shinaps/devview"
import { WebClient } from "@slack/web-api"

const token = process.env.SLACK_BOT_TOKEN
const channel = process.env.SLACK_CHANNEL_ID
if (!token || !channel) throw new Error("Slack の投稿先とトークンを設定してください")

const image = await render({
  type: "report",
  title: "注文処理の日次レポート",
  data: [
    { type: "stats", data: [{ label: "注文数", value: 1250 }, { label: "成功率", value: "99.8%", tone: "good" }] },
    {
      type: "chart",
      data: {
        x: "曜日",
        series: ["注文数(件)"],
        rows: [{ at: "月", values: [840] }, { at: "火", values: [950] }, { at: "水", values: [1250] }],
      },
    },
    { type: "trace", data: [{ name: "集計", start: 0, ms: 340 }, { name: "送信", start: 340, ms: 155, color: "teal" }] },
  ],
})

await new WebClient(token).files.uploadV2({ channel_id: channel, file: image, filename: "orders.png" })
```

各部品は単体でも渡せます。戻り値は PNG の `Buffer` です。`format: "webp"` で WebP、`dark: true` で暗い配色になります。グラフは2行以上で、系列の順に値を並べます。欠測は `null`、トレースの開始位置と所要時間はミリ秒です。指標の値がカードからはみ出す場合は桁数や単位を調整してください。高さが1枚に収まらない場合はエラーになるので、集計期間や部品を分けてください。

## 連続生成

複数の集計を順に処理する場合は、Chrome を使い回して、1枚ずつ送信します。並列に呼び出しても同じレンダラーでは順番に描画します。

```ts
import { createRenderer } from "@shinaps/devview"
import { writeFile } from "node:fs/promises"

const renderer = createRenderer()
try {
  for (const [day, value] of [["月", 840], ["火", 950]] as const) {
    const image = await renderer.render({ type: "stats", title: day, data: [{ label: "注文数", value }] })
    await writeFile(day + ".png", image)
  }
} finally {
  await renderer.close()
}
```

ライブラリはインストールした版を使います。更新するときは `bun update @shinaps/devview` を実行してください。
