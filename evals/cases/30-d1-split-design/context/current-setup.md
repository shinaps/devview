# 今の構成(Cloudflare)

- iOS アプリ・ブラウザ → 認証 Worker(auth.tabememo.jp)・API Worker(api.tabememo.jp)・Web Worker(tabememo.jp。共有レビューとサイト)
- 運営の MCP の入口(Cloudflare Access)→ API Worker の /mcp
- Web Worker → API Worker(共有の本文・画像を取る)
- 認証 Worker → 認証 D1、Queues(退会の処理)
- API Worker → 業務 D1(公開店舗・投稿・保存)、R2(写真)、Cache API(写真のバイト列)、AI Worker(審査・解析。Service Binding)、Queues(店舗の解決・退会のジョブ)
- 店舗の正本は今も PostgreSQL。外部は OpenAI・Google Places・Upstash

D1 は1台 10 GB が上限(有料)。
