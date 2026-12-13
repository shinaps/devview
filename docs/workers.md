# Cloudflare Workers で画像を作る

集計したデータを渡すと、画像のバイト列（Uint8Array）が返ります。[バッチの例](render.md)と同じ指標、折れ線グラフ、トレースを組み合わせられます。描画方法は import で選びます。失敗時に別の方法へ自動で切り替わることはありません。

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

## Worker 内で PNG を作る

Wasm で軽量なレイアウトを描きます。表示言語に合うフォントを一つ同梱します。

```sh
bun add @shinaps/devview @resvg/resvg-wasm@2.6.2 @expo-google-fonts/biz-udpgothic
```

wrangler.jsonc にフォントの読み込み規則を加えます。

```json
{
  "rules": [{ "type": "Data", "globs": ["**/*.ttf"], "fallthrough": true }]
}
```

```ts
import { render } from "@shinaps/devview/worker"
import font from "@expo-google-fonts/biz-udpgothic/400Regular/BIZUDPGothic_400Regular.ttf"

export default {
  async fetch() {
    const png = await render(
      { type: "stats", data: [{ label: "注文数", value: 1250 }] },
      { font, family: "BIZ UDPGothic" }
    )
    return new Response(png, { headers: { "Content-Type": "image/png" } })
  }
}
```

幅は 960 px、高さは最大 2,400 px、フォントは 6 MiB までです。グラフは最大 6 系列、1,000 行です。収まらないときはデータを分けてください。画像は一枚ずつ生成して送ると、メモリに複数枚を保持せずに済みます。

[Workers の上限](https://developers.cloudflare.com/workers/platform/limits/)はメモリ、CPU 時間、圧縮後のコードとフォントの合計サイズに適用されます。Free プランでは描画が CPU 時間を超える場合があります。公開 URL に置く場合は認証を設け、定期集計だけなら scheduled ハンドラから呼び出してください。
