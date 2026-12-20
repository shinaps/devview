# 保存した文書がブラウザに届くまで

`devview serve` で文書を開いている間は、Markdown を保存すると表示中の文書が自動で更新されます。

## 保存後の流れ

```devview
{
  "components": [
    {"id":"disk","name":"文書フォルダ","kind":"file","tech":"Markdown・JSON"},
    {"id":"server","name":"ローカルサーバー","kind":"cli","tech":"devview serve"},
    {"id":"browser","name":"ビューア","kind":"browser","tech":"React"}
  ],
  "flows":[
    {"id":"F-1","title":"保存から表示更新まで","participants":["disk","server","browser"],"steps":[
      {"from":"disk","to":"server","label":"ファイルの変更を通知","say":"保存された文書を検査し直します。"},
      {"from":"server","to":"browser","label":"変更を通知","say":"ブラウザに再読み込みのきっかけを送ります。","type":"async"},
      {"from":"browser","to":"server","label":"表示中の文書を要求","say":"いま開いている文書の最新版を取得します。"},
      {"from":"server","to":"browser","label":"一覧と本文を返す","say":"選択中の文書を保ったまま表示を更新できます。","type":"return"}
    ]}
  ]
}
```

ブラウザは初回の文書取得後に `/api/events` へ接続し、更新の通知を待ちます。通知を受け取ると、`/api/specs` に文書の識別子とファイル名を送ります。サーバーはファイル名を優先するので、編集中に識別子が変わっても同じ文書を読み直せます。

## 接続が切れたら

再接続時にサーバーが送る版と、画面が最後に受け取った版を比べます。異なれば、切断中の通知を受け取れなくても読み直します。

## コードで確かめる

```tree
packages/
  cli/
    src/
      watch.ts ファイルの変更を検知
      server.ts 通知を配信し、一覧と本文を返す
  viewer/
    src/
      lib/
        useDocuments.ts 接続を監視し、古い要求を取り消す
        load.ts 文書を取得して描画用のデータを作る
```
