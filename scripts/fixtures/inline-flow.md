# 投稿が一覧に出るまで

書き順の要は、本文の確定より前に画像を置くことです。

```devview
{
  "components": [
    {"id": "photos", "name": "写真", "kind": "storage", "service": "cloudflare/r2"},
    {"id": "events", "name": "変更の配送", "kind": "queue", "service": "cloudflare/queues"},
    {"id": "feed-db", "name": "一覧 D1", "kind": "db", "service": "cloudflare/d1"}
  ],
  "flows": [
    {"id": "F-1", "title": "投稿の確定から一覧への反映", "participants": ["api", "photos", "posts-db", "events", "feed-db"], "steps": [
      {"from": "api", "to": "photos", "label": "画像を保存する"},
      {"from": "api", "to": "posts-db", "label": "本文と写真の参照を確定する", "must": true, "say": "本文と変更の記録を同じ書き込みで確定し、送り損ねても後で拾えるようにします。"},
      {"from": "api", "to": "events", "label": "投稿IDと版を送る", "type": "async"},
      {"from": "events", "to": "feed-db", "label": "古い版を捨てて反映する"}
    ]}
  ]
}
```

確定した投稿は [[api]] が送り直すので、配送が止まっても一覧は追いつきます。
