
```devview E-1 E-3
```

```devview E-9 E-11 E-10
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
