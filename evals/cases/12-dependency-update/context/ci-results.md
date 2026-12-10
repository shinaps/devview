# CI の結果(失敗した PR の抜粋)

## #812 @kumo/http v5

```
FAIL apps/api/test/routes/notes.test.ts
  ● DELETE /notes/:id › 204 を返す
    ERR_REPLY_UNDEFINED: reply.send() was called with undefined
      at apps/api/src/routes/notes.ts:88:13
FAIL apps/api/test/routes/tags.test.ts (同じエラー 6 件)
FAIL apps/api/test/hooks/auth.test.ts
  ● onRequest(auth) › トークンがなければ 401
    TypeError: done is not a function
      at apps/api/src/hooks/auth.ts:21:5
Tests: 14 failed, 402 passed
```

`grep -rn "reply.send()" apps/api/src` → 9 か所(notes.ts 3、tags.ts 4、folders.ts 2)。`done(` を使う onRequest は auth.ts の 1 か所だけ。

## #816 swiftest v2

```
Error: Unknown option "globals" in swiftest.config.ts
```
テストファイル 188 個すべてが `describe` を import せずに使っている。

## #820 eslint-cfg 6.2.0

新しい規則 `no-floating-promises` が 37 件。自動修正できない。

## #821 typescript 6

型エラー 212 件。主に `moduleResolution: node` の廃止(tsconfig 3 つ)と、strict の追加の検査。
