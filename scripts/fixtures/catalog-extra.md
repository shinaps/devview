
```devview E-1 E-3
```

```devview E-9 E-11 E-10
```

```devview review
```

```devview Q-1 Q-9
```

```journey
section 探す
写真を選ぶ | 4 | 利用者
アップロードを押す | 3 | 利用者
section 待つ
送り終わるのを待つ | 2.4 | 利用者
大きすぎて [[api]] に断られる | 1 | 利用者
section 見る
一覧に出る | 5 | 利用者, 家族
```

```trace
POST /photos | 0 | 420
  認証 | 2 | 12
  R2 にあるか確かめる | 16 | 28
  photos に INSERT | 46 | 360 | slow
  署名付き URL を作る | 408 | 9
```

```trace
夜間の集計ジョブ | 0 | 7min
  対象の抽出 | 0 | 850
  集計 | 1s | 6min | slow
  書き出し | 6.2min | 45s
```

```trace
直す前 GET /photos | 0 | 1800
  photos を1件ずつ読む | 4 | 1500 | slow
  JSON にする | 1510 | 280
直した後 GET /photos | 0 | 240
  photos を IN で1回 | 4 | 90
  JSON にする | 100 | 130
```
