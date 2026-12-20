# 吹き出しの置き場所の確かめ

狭い枠で大きな吹き出し(分岐の場面)を出しても、図の中のラベル・箱の文字を隠さないかを見る。

## 一覧の候補

```devview
{
  "components": [
    {"id":"client","name":"アプリ","kind":"client","desc":"一覧を開くと、候補の投稿IDを頼む。"},
    {"id":"api","name":"API Worker","kind":"worker","tech":"Cloudflare Workers","desc":"候補を絞り、許可を確かめてから本文を返す。"},
    {"id":"feed","name":"一覧・関係D1","kind":"db"},
    {"id":"posts","name":"担当の投稿D1","kind":"db"},
    {"id":"auth","name":"認証 Worker","kind":"worker"}
  ],
  "flows": [{
    "id":"F-4","title":"一覧の候補から返せる投稿IDを選ぶ",
    "participants":["client","api","feed","posts","auth"],
    "steps":[
      {"from":"client","to":"api","timer":"毎日","label":"台別の容量・書込結果と匿名の移設試算を取得","say":"毎日1回まとめて取る。"},
      {"from":"api","to":"feed","when":"投稿一覧","label":"関係で絞ってから表示件数を制限","say":"フォロー・ブロックを候補の絞り込みに使う。"},
      {"from":"api","to":"posts","when":"店舗検索","label":"個人向け順位に本人の履歴を使う","must":true,"say":"本人以外の履歴を混ぜると、他人の行動が順位から読めてしまう。"},
      {"from":"api","to":"client","when":"店舗検索","label":"店舗を返す", "say": "店舗の検索結果だけを返してこの枝を終えます。","type":"return","end":true},
      {"from":"api","to":"auth","label":"退会確定を一括確認","must":true,"say":"退会者の投稿を返すと削除の約束を破る。","attach":"V-1"},
      {"from":"api","to":"api","timer":"5分たったら","label":"許可の結果をまとめる","must":true,"say":"許可されないIDは本文の取得より前に落とす。"},
      {"from":"api","to":"feed","label":"不足分は上限付きで補充・再照合", "say": "取得量を抑えながら表示できる投稿を補います。"},
      {"from":"api","to":"posts","label":"許可済みでキャッシュにない本文を一括取得", "say": "権限を確認した後に必要な本文だけを読みます。","change":"new"},
      {"from":"api","to":"client","label":"許可済みID・版・不足本文・カーソルを返す", "say": "端末が手元の本文を再利用して次のページに進めます。","type":"return"}
    ]
  }]
}
```
