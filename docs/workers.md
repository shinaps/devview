# Cloudflare Workers で画像を作る

集計したデータを渡すと、画像のバイト列（Uint8Array）が返ります。[バッチの例](render.md)と同じ指標、折れ線グラフ、トレースを組み合わせられます。

## DevView と同じ表示で作る

[Browser Run](https://developers.cloudflare.com/browser-run/puppeteer/) の Chromium で描画します。呼び出しごとにブラウザを起動し、終了時に閉じます。ブラウザの利用枠を消費します。

```sh
bun add @shinaps/devview @cloudflare/puppeteer@2.0.1
```

wrangler.jsonc の設定に以下を加えます。

```json
{
  "compatibility_flags": ["nodejs_compat"],
  "browser": { "binding": "BROWSER" }
}
```

```ts
import { render } from "@shinaps/devview/cloudflare"

export default {
  async fetch(_request: Request, env: Env) {
    const png = await render({ type: "stats", data: [{ label: "注文数", value: 1250 }] }, env.BROWSER)
    return new Response(png, { headers: { "Content-Type": "image/png" } })
  }
}
```

Env は設定後に `wrangler types` で生成します。WebP の場合は入力に `format: "webp"` を加え、Content-Type も image/webp にします。

## 一度に複数の画像を作る

同じバッチ内でブラウザとページを使い回せます。Worker の外側の変数にブラウザを保持せず、fetch または scheduled の中で作り、最後に閉じます。画像を一枚ずつ送るとメモリの消費を抑えられます。

```ts
import { createRenderer, type RenderInput } from "@shinaps/devview/cloudflare"

async function sendReports(env: Env, reports: RenderInput[], send: (image: Uint8Array) => Promise<void>) {
  const renderer = createRenderer(env.BROWSER)
  try {
    for (const report of reports) await send(await renderer.render(report))
  } finally {
    await renderer.close()
  }
}
```

公開 URL には認証を設けてください。旧版の Wasm 用の import は `@shinaps/devview/cloudflare` に変更し、フォントの代わりに `env.BROWSER` を渡します。

## 定期集計を Slack に送る

Cron Trigger を設定し、Slack アプリを投稿先に招待します。`files:write` を持つボットのトークンは Worker の Secret `SLACK_BOT_TOKEN`、チャンネル ID は `SLACK_CHANNEL_ID` に設定します。次の例の件数は集計結果に置き換えてください。

```ts
import { render } from "@shinaps/devview/cloudflare"

type Settings = Env & { SLACK_BOT_TOKEN: string; SLACK_CHANNEL_ID: string }

export default {
  async scheduled(_event: ScheduledController, env: Settings) {
    const png = await render({ type: "stats", data: [{ label: "注文数", value: 1250 }] }, env.BROWSER)
    async function slack(method: string, fields: Record<string, string>) {
      const res = await fetch("https://slack.com/api/" + method, {
        method: "POST",
        headers: { Authorization: "Bearer " + env.SLACK_BOT_TOKEN },
        body: new URLSearchParams(fields),
        redirect: "manual",
      })
      const data = await res.json<{ ok: boolean; error?: string; upload_url?: string; file_id?: string }>()
      if (!res.ok || !data.ok) throw new Error(method + " " + (data.error ?? res.status))
      return data
    }
    const { upload_url, file_id } = await slack("files.getUploadURLExternal", {
      filename: "orders.png",
      length: String(png.byteLength),
    })
    if (!upload_url || !file_id) throw new Error("送信先を取得できません")
    const upload = await fetch(upload_url, { method: "POST", body: png, redirect: "manual" })
    if (upload.status !== 200) throw new Error("画像の送信に失敗しました")
    await slack("files.completeUploadExternal", {
      channel_id: env.SLACK_CHANNEL_ID,
      files: JSON.stringify([{ id: file_id, title: "注文数" }]),
    })
  },
}
```

[アップロード先の取得](https://docs.slack.dev/reference/methods/files.getUploadURLExternal/)と[投稿の確定](https://docs.slack.dev/reference/methods/files.completeUploadExternal/)にだけボットのトークンを使います。画像の送信先 URL はログに残さないでください。
