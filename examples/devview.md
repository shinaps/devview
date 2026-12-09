## 結論

第一版の設計は、ひととおり実装できました。設計になかったものとして、実装レビュー・削除の表示・要素 ID のリンクを足しています。ビューアは「依存の少ない静的 HTML」ではなく、React と自動配置のライブラリで作りました。

決めてほしいのは次の3つです。

1. 実装レビューを、スペックの中(`review`)に持たせる形でよいか([[R-1]])
2. 書き出す HTML が約 2.5MB あるが、このままでよいか([[R-2]])
3. 部品の種類の名前を、Cloudflare 由来から中立な名前に変えるか([[R-5]])

## 決めてほしいこと

```devview R-1
```

```devview R-2
```

設計では、軽い静的 HTML にするつもりでした。

```devview D-2
```

```devview R-5
```

## 全体の形

Claude Code がスキルに沿ってスペックを書き、`check` で確かめ、`serve` か書き出した HTML で人が見ます。

```devview arch skill spec check serve viewer
```

```devview US-1
```

serve 中にスペックを保存すると、開いているビューアがすべて読み直します。

```devview I-1
```

```devview E-1 E-2 E-3
```

## そのほか

```devview R-3 R-4 Q-2 Q-4
```

スペックは1つの JSON([[設計スペック]])で、依頼ごとの使い捨てです。

## 実装レビューの結果

```devview list review
```

## ストーリーと判断

```devview list stories
```

```devview list decisions
```
