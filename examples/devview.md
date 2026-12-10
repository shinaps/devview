## 結論

第一版の設計は、ひととおり実装できました。設計になかったものとして、実装レビュー・削除の表示・要素 ID のリンクを足しています。ビューアは「依存の少ない静的 HTML」ではなく、React と自動配置のライブラリで作りました。

決めてほしいのは、次の節の5つ([[R-1]]・[[R-2]]・[[R-5]]・[[R-3]]・[[Q-2]])です。

## 決めてほしいこと

```devview R-1
```

```devview R-2
```

設計では、軽い静的 HTML にするつもりでした。

```devview D-2
```

```devview R-5 R-3 Q-2
```

## 全体の形

Claude Code がスキルに沿ってスペックを書き、`check` で確かめ、`serve` か書き出した HTML で人が見ます。

```devview skill spec check serve viewer
```

```devview US-1
```

serve 中にスペックを保存すると、開いているビューアがすべて読み直します。

```devview I-1
```

```devview E-1 E-2 E-3
```

## そのほか

```devview R-4
```

スペックは1つの JSON([[設計スペック]])で、依頼ごとの使い捨てです。

## 実装レビューの結果

```devview review
```

## ストーリーと判断

```devview stories
```

```devview decisions
```
